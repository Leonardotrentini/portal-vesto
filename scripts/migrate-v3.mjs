/**
 * Migra portal_storage JSON (vesto:portal-v2) → schema relacional v3.
 * Idempotente via legacy_id. Aceita --dry-run.
 *
 * Uso:
 *   node scripts/migrate-v3.mjs --dry-run
 *   node scripts/migrate-v3.mjs
 */
import { createClient } from "@supabase/supabase-js";
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "fs";
import { resolve, dirname, join } from "path";
import { fileURLToPath } from "url";
import { loadEnv } from "./load-env.mjs";

const __dir = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dir, "..");
const dryRun = process.argv.includes("--dry-run");

loadEnv();

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("❌ SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY obrigatórios");
  process.exit(1);
}

const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const TEAM = [
  { email: "leo@vesto.com", name: "Leo", role: "admin", job_title: "Produto, processos e closer", morning: true, closing: true },
  { email: "raul@vesto.com", name: "Raul", role: "admin", job_title: "Pré-venda e contas" },
  { email: "thiago@vesto.com", name: "Thiago", role: "team", job_title: "Gestor de tráfego" },
  { email: "gutinho@vesto.com", name: "Gustavo", role: "team", job_title: "Creator / Editor" },
];

const DEFAULT_STATUS_OPTIONS = [
  { key: "todo", label: "A Fazer", color: "#9c9787" },
  { key: "doing", label: "Em Andamento", color: "#c4a35a" },
  { key: "waiting", label: "Aguardando Cliente", color: "#5a8a8a" },
  { key: "review", label: "Em Revisão", color: "#a08050" },
  { key: "done", label: "Concluído", color: "#6b9e78", is_done: true },
];

function strongTempPassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";
  let out = "";
  for (let i = 0; i < 14; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out + "Aa1!";
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function dataUrlToBuffer(dataUrl) {
  if (!dataUrl || typeof dataUrl !== "string") return null;
  if (!dataUrl.includes(",")) return null;
  const [meta, b64] = dataUrl.split(",");
  const mime = meta.match(/data:([^;]+)/)?.[1] || "application/octet-stream";
  return { buffer: Buffer.from(b64, "base64"), mime };
}

function extFromMime(mime, fallback = "bin") {
  const map = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "application/pdf": "pdf",
    "text/html": "html",
  };
  return map[mime] || fallback;
}

async function ensureTeam(report) {
  const ids = {};
  const { data: listed } = await sb.auth.admin.listUsers({ page: 1, perPage: 200 });
  const users = listed?.users || [];

  for (const member of TEAM) {
    let user = users.find((u) => u.email?.toLowerCase() === member.email);
    let temp = null;
    if (!user) {
      temp = strongTempPassword();
      if (dryRun) {
        console.log(`[dry-run] criaria usuário ${member.email}`);
        ids[member.email] = `dry-${member.email}`;
        report.teamCreated.push({ email: member.email, temporary_password: temp });
        continue;
      }
      const { data, error } = await sb.auth.admin.createUser({
        email: member.email,
        password: temp,
        email_confirm: true,
        user_metadata: { name: member.name },
        app_metadata: { role: member.role },
      });
      if (error) throw new Error(`Auth ${member.email}: ${error.message}`);
      user = data.user;
      report.teamCreated.push({ email: member.email, temporary_password: temp });
    }
    ids[member.email] = user.id;
    if (!dryRun) {
      await sb.from("profiles").upsert({
        id: user.id,
        email: member.email,
        name: member.name,
        role: member.role,
        job_title: member.job_title,
        active: true,
        must_change_password: Boolean(temp),
        notify_prefs: {
          task_assigned: true,
          task_due_today: true,
          task_overdue: true,
          morning_personal: true,
          receives_morning_report: Boolean(member.morning),
          receives_closing_report: Boolean(member.closing),
        },
      });
    }
  }
  return ids;
}

async function ensureBoardColumns(boardId, extraStatuses = []) {
  const options = [...DEFAULT_STATUS_OPTIONS];
  for (const st of extraStatuses) {
    if (!options.find((o) => o.key === st.id)) {
      options.splice(options.length - 1, 0, {
        key: st.id,
        label: st.label || st.id,
        color: st.color || "#9c9787",
      });
    }
  }
  const cols = [
    { title: "Status", type: "status", system_key: "status", position: 0, settings: { options } },
    { title: "Responsável", type: "person", system_key: "assignees", position: 1, settings: { multiple: true } },
    { title: "Prazo", type: "date", system_key: "due", position: 2, settings: { with_time: true } },
    { title: "Prioridade", type: "priority", system_key: "priority", position: 3, settings: {
      options: [
        { key: "urgente", label: "Urgente", color: "#c47070" },
        { key: "alta", label: "Alta", color: "#c4a35a" },
        { key: "media", label: "Média", color: "#9a9588" },
        { key: "baixa", label: "Baixa", color: "#5c5749" },
      ],
    } },
    { title: "Cliente", type: "client", system_key: "client", position: 4, settings: {} },
  ];
  if (dryRun) return;
  const { data: existing } = await sb.from("board_columns").select("id,system_key").eq("board_id", boardId);
  if (existing?.length) return existing;
  const { data, error } = await sb.from("board_columns").insert(cols.map((c) => ({ ...c, board_id: boardId }))).select();
  if (error) throw error;
  return data;
}

async function ensureClientBoard(client, ownerId, statuses) {
  const { data: existing } = await sb.from("boards").select("id").eq("client_id", client.id).eq("kind", "client").maybeSingle();
  if (existing) return existing.id;
  if (dryRun) return `dry-board-${client.legacy_id}`;

  const { data: board, error } = await sb.from("boards").insert({
    name: client.company,
    kind: "client",
    visibility: "team",
    owner_id: ownerId,
    client_id: client.id,
    icon: "Building2",
    color: "#c4a962",
  }).select().single();
  if (error) throw error;

  const groups = [
    { name: "A fazer", color: "#9c9787", position: 0 },
    { name: "Em andamento", color: "#c4a35a", position: 1 },
    { name: "Concluído", color: "#6b9e78", position: 2 },
  ];
  const { data: gRows, error: gErr } = await sb.from("board_groups").insert(
    groups.map((g) => ({ ...g, board_id: board.id }))
  ).select();
  if (gErr) throw gErr;

  await ensureBoardColumns(board.id, statuses);
  return { boardId: board.id, groups: gRows };
}

async function uploadDataUrl(path, dataUrl) {
  const parsed = dataUrlToBuffer(dataUrl);
  if (!parsed) return null;
  if (dryRun) return path;
  const { error } = await sb.storage.from("files").upload(path, parsed.buffer, {
    contentType: parsed.mime,
    upsert: true,
  });
  if (error) {
    console.warn("upload fail", path, error.message);
    return null;
  }
  return path;
}

async function main() {
  const report = {
    dryRun,
    startedAt: new Date().toISOString(),
    teamCreated: [],
    clients: 0,
    items: 0,
    reports: 0,
    files: 0,
    notes: 0,
    checklist: 0,
    legacyCredentials: [],
    errors: [],
  };

  console.log(dryRun ? "=== DRY-RUN migração v3 ===\n" : "=== Migração v3 ===\n");

  // 1. Backup
  const { data: row, error: readErr } = await sb.from("portal_storage").select("key,value,updated_at").eq("key", "vesto:portal-v2").maybeSingle();
  if (readErr) throw readErr;
  if (!row?.value) {
    console.error("portal_storage vazio — nada a migrar");
    process.exit(1);
  }
  const portal = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
  const backupsDir = join(root, "backups");
  mkdirSync(backupsDir, { recursive: true });
  const backupFile = join(backupsDir, `portal-v2-${stamp()}.json`);
  writeFileSync(backupFile, JSON.stringify(portal, null, 2));
  console.log("Backup local:", backupFile);

  if (!dryRun) {
    await sb.from("portal_storage_backup").insert({
      key: "vesto:portal-v2",
      value: portal,
      backed_up_at: new Date().toISOString(),
    });
  }

  // 2. Team
  const teamIds = await ensureTeam(report);
  const leoId = teamIds["leo@vesto.com"];
  const raulId = teamIds["raul@vesto.com"];

  // 3. Clients
  const clients = Object.values(portal.clients || {});
  const clientMap = {}; // legacy_id → uuid
  const clientProfileMap = {}; // legacy_id → profile uuid

  for (const c of clients) {
    try {
      const owner_id = c.adminId === "admin-raul" ? raulId : leoId;
      const { data: existing } = await sb.from("clients").select("id").eq("legacy_id", c.id).maybeSingle();
      let clientId = existing?.id;

      if (!clientId && !dryRun) {
        let logo_path = null;
        if (c.logo?.startsWith("data:")) {
          const ext = extFromMime(c.logo.split(";")[0].replace("data:", ""), "png");
          // temp id path — update after insert
          logo_path = `clients/tmp-${c.id}/logo.${ext}`;
        }

        const { data: inserted, error } = await sb.from("clients").insert({
          legacy_id: c.id,
          name: c.name || c.company || "Cliente",
          company: c.company || c.name || "Empresa",
          nicho: c.nicho || null,
          login_email: c.email || null,
          bm: c.bm || null,
          pixel: c.pixel || null,
          orcamento_mensal: c.orcamentoMensal ? Number(String(c.orcamentoMensal).replace(/[^\d.,]/g, "").replace(",", ".")) || null : null,
          drive_link: c.driveLink || null,
          instagram: c.instagram || null,
          catalogo: c.catalogo || { type: "link", value: "", fileName: "" },
          vendedores: c.vendedores || [],
          notes: c.notes || null,
          owner_id,
          phase: "rotina",
          health: "verde",
          active: true,
        }).select().single();
        if (error) throw error;
        clientId = inserted.id;

        if (c.logo?.startsWith("data:")) {
          const ext = extFromMime(c.logo.split(";")[0].replace("data:", ""), "png");
          const path = `clients/${clientId}/logo.${ext}`;
          const up = await uploadDataUrl(path, c.logo);
          if (up) {
            await sb.from("clients").update({ logo_path: path }).eq("id", clientId);
            report.files++;
          }
        }
      } else if (dryRun) {
        clientId = `dry-${c.id}`;
      }

      clientMap[c.id] = clientId;
      report.clients++;

      // Auth user for client — same email/password
      if (c.email && c.password) {
        const email = c.email.toLowerCase().trim();
        const { data: listed } = await sb.auth.admin.listUsers({ page: 1, perPage: 200 });
        let user = listed?.users?.find((u) => u.email?.toLowerCase() === email);
        if (!user && !dryRun) {
          const { data, error } = await sb.auth.admin.createUser({
            email,
            password: c.password,
            email_confirm: true,
            app_metadata: { role: "client", credentials_legacy: true },
            user_metadata: { name: c.name || c.company },
          });
          if (error && !error.message.includes("already")) {
            report.errors.push(`client auth ${email}: ${error.message}`);
          } else {
            user = data?.user;
          }
        }
        if (user && !dryRun) {
          await sb.from("profiles").upsert({
            id: user.id,
            email,
            name: c.name || c.company || email,
            role: "client",
            client_id: clientId,
            active: true,
            must_change_password: false,
          });
          await sb.auth.admin.updateUserById(user.id, {
            app_metadata: { role: "client", credentials_legacy: true },
          });
          clientProfileMap[c.id] = user.id;
          report.legacyCredentials.push(email);
        }
      }

      // Client board + tasks
      const boardInfo = await ensureClientBoard(
        { id: clientId, company: c.company, legacy_id: c.id },
        owner_id,
        portal.statuses || []
      );
      const boardId = typeof boardInfo === "string" ? boardInfo : boardInfo.boardId || boardInfo;
      let groups = typeof boardInfo === "object" ? boardInfo.groups : null;
      if (!groups && !dryRun) {
        const { data: g } = await sb.from("board_groups").select("*").eq("board_id", boardId).order("position");
        groups = g || [];
      }

      const tasks = portal.tasks?.[c.id] || [];
      for (const t of tasks) {
        const { data: existingItem } = await sb.from("items").select("id").eq("legacy_id", t.id).maybeSingle();
        if (existingItem) {
          report.items++;
          continue;
        }
        if (dryRun) {
          report.items++;
          continue;
        }

        let assignee_ids = [];
        if (t.responsible === "vesto") assignee_ids = owner_id ? [owner_id] : [];
        else if (t.responsible === "cliente" || t.responsible === `client:${c.id}` || t.responsible?.startsWith("client:")) {
          if (clientProfileMap[c.id]) assignee_ids = [clientProfileMap[c.id]];
        }

        const status = t.status || "todo";
        const group = groups?.find((g) => {
          if (status === "done") return g.name === "Concluído";
          if (status === "doing") return g.name === "Em andamento";
          return g.name === "A fazer";
        }) || groups?.[0];

        const { data: item, error: iErr } = await sb.from("items").insert({
          legacy_id: t.id,
          board_id: boardId,
          group_id: group?.id || null,
          title: t.title || "Sem título",
          description: t.description || null,
          instructions: t.instructions || null,
          reference_link: t.referenceLink || null,
          status,
          priority: "media",
          assignee_ids,
          due_date: t.deadline || null,
          client_id: clientId,
          visible_to_client: true,
          labels: t.label ? [t.label] : [],
          created_by: owner_id,
          completed_at: t.completedAt || null,
          created_at: t.createdAt || new Date().toISOString(),
          archived: false,
        }).select().single();
        if (iErr) {
          report.errors.push(`item ${t.id}: ${iErr.message}`);
          continue;
        }
        report.items++;

        for (const att of t.attachments || []) {
          const dataUrl = typeof att === "string" ? att : att.data || att.url;
          const fileName = typeof att === "object" ? (att.name || att.fileName || "anexo") : "anexo";
          if (!dataUrl?.startsWith?.("data:")) continue;
          const path = `items/${item.id}/${fileName}`;
          const up = await uploadDataUrl(path, dataUrl);
          if (up) {
            await sb.from("item_files").insert({
              item_id: item.id,
              storage_path: path,
              file_name: fileName,
              uploaded_by: owner_id,
            });
            report.files++;
          }
        }
      }

      // Reports
      for (const r of portal.reports?.[c.id] || []) {
        const { data: ex } = await sb.from("reports").select("id").eq("legacy_id", r.id).maybeSingle();
        if (ex) {
          report.reports++;
          continue;
        }
        if (dryRun) {
          report.reports++;
          continue;
        }
        let storage_path = null;
        if (r.file?.startsWith?.("data:")) {
          const fileName = r.fileName || "relatorio.bin";
          storage_path = `reports/${clientId}/${fileName}`;
          const up = await uploadDataUrl(storage_path, r.file);
          if (up) report.files++;
          else storage_path = null;
        }
        const { error: rErr } = await sb.from("reports").insert({
          legacy_id: r.id,
          client_id: clientId,
          month: r.month,
          year: r.year,
          title: r.title || null,
          link: r.link || null,
          storage_path,
          file_name: r.fileName || null,
          notes: r.notes || null,
          created_by: owner_id,
          created_at: r.createdAt || new Date().toISOString(),
        });
        if (rErr) report.errors.push(`report ${r.id}: ${rErr.message}`);
        else report.reports++;
      }
    } catch (e) {
      report.errors.push(`client ${c.id}: ${e.message}`);
    }
  }

  // 7. Checklist + notes → Leo
  if (!dryRun && leoId) {
    const { data: personal } = await sb.from("boards").select("id").eq("owner_id", leoId).eq("kind", "personal").eq("name", "Meu checklist").maybeSingle();
    let personalId = personal?.id;
    if (!personalId) {
      const { data: b } = await sb.from("boards").insert({
        name: "Meu checklist",
        kind: "personal",
        visibility: "private",
        owner_id: leoId,
      }).select().single();
      personalId = b.id;
      const prios = [
        { name: "Alta", color: "#c47070", position: 0 },
        { name: "Média", color: "#c4a35a", position: 1 },
        { name: "Baixa", color: "#5c5749", position: 2 },
      ];
      const { data: gs } = await sb.from("board_groups").insert(prios.map((g) => ({ ...g, board_id: personalId }))).select();
      await ensureBoardColumns(personalId);
      for (const item of portal.adminChecklist || []) {
        const g = gs.find((x) => x.name === (item.priority === "high" ? "Alta" : item.priority === "low" ? "Baixa" : "Média")) || gs[1];
        await sb.from("items").insert({
          board_id: personalId,
          group_id: g.id,
          title: item.text,
          status: item.done ? "done" : "todo",
          priority: item.priority === "high" ? "alta" : item.priority === "low" ? "baixa" : "media",
          assignee_ids: [leoId],
          created_by: leoId,
          completed_at: item.done ? item.createdAt : null,
          created_at: item.createdAt || new Date().toISOString(),
        });
        report.checklist++;
      }
    }

    for (const n of portal.adminNotes || []) {
      await sb.from("personal_notes").insert({
        owner_id: leoId,
        text: n.text,
        pinned: Boolean(n.pinned),
        created_at: n.createdAt || new Date().toISOString(),
      });
      report.notes++;
    }

    // Seed team board
    const { data: teamBoard } = await sb.from("boards").select("id").eq("name", "Tarefas da equipe").eq("kind", "custom").maybeSingle();
    if (!teamBoard) {
      const { data: b } = await sb.from("boards").insert({
        name: "Tarefas da equipe",
        kind: "custom",
        visibility: "team",
        owner_id: leoId,
        description: "Destino padrão de tarefas avulsas do painel geral",
      }).select().single();
      await sb.from("board_groups").insert([
        { board_id: b.id, name: "A fazer", position: 0 },
        { board_id: b.id, name: "Em andamento", position: 1 },
        { board_id: b.id, name: "Concluído", position: 2 },
      ]);
      await ensureBoardColumns(b.id);
    }
  }

  report.finishedAt = new Date().toISOString();
  const reportPath = join(backupsDir, "migracao-v3-relatorio.json");
  writeFileSync(reportPath, JSON.stringify(report, null, 2));

  console.log("\n—— Resumo ——");
  console.log("Clientes:", report.clients);
  console.log("Itens:", report.items);
  console.log("Relatórios:", report.reports);
  console.log("Arquivos:", report.files);
  console.log("Checklist:", report.checklist);
  console.log("Notas:", report.notes);
  console.log("Erros:", report.errors.length);
  if (report.teamCreated.length) {
    console.log("\nSenhas temporárias da equipe:");
    for (const t of report.teamCreated) console.log(`  ${t.email} → ${t.temporary_password}`);
  }
  if (report.legacyCredentials.length) {
    console.log("\nClientes com credentials_legacy=true (rotacionar depois):");
    report.legacyCredentials.forEach((e) => console.log(" ", e));
  }
  console.log("\nRelatório:", reportPath);
  if (report.errors.length) {
    console.log("\nErros:");
    report.errors.forEach((e) => console.log(" -", e));
  }
}

main().catch((e) => {
  console.error("❌", e.message || e);
  process.exit(1);
});
