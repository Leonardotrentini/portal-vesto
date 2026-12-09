import { createClient } from "@supabase/supabase-js";
import { sendWhatsApp } from "./_lib/sendWhatsApp.js";

/**
 * Motor das automações de quadro.
 * Chamado a cada minuto pelo pg_cron (x-cron-secret) e, sob demanda, pelo
 * botão "Processar agora" do painel (Bearer de admin/equipe).
 */

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MAX_DEPTH = 3;
const BATCH = 40;
const TIME_BUDGET_MS = 45_000;

function todaySP() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function addBusinessDays(from, days) {
  const d = new Date(`${from}T12:00:00Z`);
  let left = Math.max(0, Math.floor(Number(days) || 0));
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd >= 1 && wd <= 5) left--;
  }
  return d.toISOString().slice(0, 10);
}

function jsonVal(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "boolean" || typeof v === "number") return String(v);
  if (typeof v === "object" && "key" in v) return String(v.key);
  return JSON.stringify(v);
}

const isBlank = (v) => v === undefined || v === null || String(v).trim() === "";

function matchTrigger(auto, event, item) {
  const cfg = auto.trigger_config || {};
  const p = event.payload || {};

  switch (auto.trigger_type) {
    case "item_created":
      return event.event_type === "item_created";
    case "status_changed": {
      if (event.event_type !== "status_changed") return false;
      if (!isBlank(cfg.status) && p.to !== cfg.status) return false;
      if (!isBlank(cfg.title_contains) && !String(item?.title || "").includes(cfg.title_contains)) return false;
      return true;
    }
    case "assignee_changed":
      return event.event_type === "assignee_changed";
    case "due_changed":
      return event.event_type === "due_changed";
    case "due_arrives":
      return event.event_type === "due_arrives";
    case "overdue":
      return event.event_type === "overdue";
    case "column_changed": {
      if (event.event_type !== "column_changed") return false;
      if (!isBlank(cfg.column_id) && p.column_id !== cfg.column_id) return false;
      const want = cfg.value ?? cfg.to;
      if (!isBlank(want) && jsonVal(p.to).toLowerCase() !== String(want).trim().toLowerCase()) return false;
      return true;
    }
    default:
      return false;
  }
}

async function resolveRecipients(sb, cfg, item) {
  const mode = String(cfg.mode || "fixed");
  if (mode === "fixed") return cfg.profile_id ? [cfg.profile_id] : [];
  if (mode === "assignees") return Array.isArray(item.assignee_ids) ? item.assignee_ids.filter(Boolean) : [];
  if (!item.client_id) return [];
  const { data: client } = await sb.from("clients").select("owner_id,executor_id").eq("id", item.client_id).maybeSingle();
  if (!client) return [];
  const id = mode === "client_executor" ? client.executor_id : client.owner_id;
  return id ? [id] : [];
}

function recipientError(cfg, item) {
  const mode = String(cfg.mode || "fixed");
  if (mode === "fixed") return "Pessoa não definida na regra";
  if (mode === "assignees") return "A tarefa não tem responsável";
  if (!item.client_id) return "A tarefa não tem cliente vinculado";
  return mode === "client_executor" ? "O cliente não tem executor definido" : "O cliente não tem dono da conta definido";
}

async function patchItem(sb, itemId, patch) {
  const { data, error } = await sb.rpc("automation_item_update", { p_item_id: itemId, p_patch: patch });
  if (error) throw new Error(error.message);
  return data;
}

async function insertItem(sb, row) {
  const { data, error } = await sb.rpc("automation_item_insert", { p_row: row });
  if (error) throw new Error(error.message);
  return data;
}

async function firstGroupId(sb, boardId) {
  const { data } = await sb.from("board_groups").select("id").eq("board_id", boardId).order("position").limit(1).maybeSingle();
  return data?.id || null;
}

async function executeAction(sb, auto, item, event, depth, ctx) {
  const cfg = auto.action_config || {};

  switch (auto.action_type) {
    case "set_status": {
      if (isBlank(cfg.status)) return { ok: false, error: "Status não definido na regra" };
      await patchItem(sb, item.id, { status: cfg.status });
      return { ok: true, detail: { status: cfg.status } };
    }

    case "assign": {
      const [profileId] = await resolveRecipients(sb, cfg, item);
      if (!profileId) return { ok: false, error: recipientError(cfg, item) };
      const current = Array.isArray(item.assignee_ids) ? item.assignee_ids : [];
      const ids = cfg.assign_mode === "replace" ? [profileId] : Array.from(new Set([...current, profileId]));
      await patchItem(sb, item.id, { assignee_ids: ids });
      return { ok: true, detail: { assignee_ids: ids } };
    }

    case "move_group": {
      if (isBlank(cfg.group_id)) return { ok: false, error: "Grupo não definido na regra" };
      await patchItem(sb, item.id, { group_id: cfg.group_id });
      return { ok: true, detail: { group_id: cfg.group_id } };
    }

    case "move_board": {
      if (isBlank(cfg.board_id)) return { ok: false, error: "Quadro de destino não definido na regra" };
      // O grupo antigo pertence ao quadro de origem: usa o informado ou o primeiro do destino
      const groupId = cfg.group_id || (await firstGroupId(sb, cfg.board_id));
      const patch = { board_id: cfg.board_id, group_id: groupId || "" };
      await patchItem(sb, item.id, patch);
      return { ok: true, detail: patch };
    }

    case "create_item": {
      const boardId = cfg.board_id || item.board_id;
      const sameBoard = boardId === item.board_id;
      const groupId = cfg.group_id || (sameBoard ? item.group_id : await firstGroupId(sb, boardId));
      const title = isBlank(cfg.title) ? `Follow-up: ${item.title}` : String(cfg.title);
      const createdId = await insertItem(sb, {
        board_id: boardId,
        group_id: groupId || "",
        title,
        status: cfg.status || "todo",
        priority: cfg.priority || item.priority || "media",
        client_id: item.client_id || "",
        visible_to_client: Boolean(item.visible_to_client),
        assignee_ids: cfg.assignee_ids || item.assignee_ids || [],
        created_by: item.created_by || "",
      });
      // Encadeia de propósito (com profundidade controlada)
      await sb.from("automation_events").insert({
        board_id: boardId,
        item_id: createdId,
        event_type: "item_created",
        payload: { source_item_id: item.id },
        chain_depth: depth + 1,
        source_event_id: event.id,
      });
      return { ok: true, detail: { created_item_id: createdId } };
    }

    case "notify": {
      const recipients = await resolveRecipients(sb, cfg, item);
      if (!recipients.length) return { ok: false, error: recipientError(cfg, item) };

      const title = isBlank(cfg.title) ? "Automação do quadro" : String(cfg.title);
      const lines = [];
      if (!isBlank(cfg.body)) lines.push(String(cfg.body));
      lines.push(`*Tarefa:* ${item.title}`);
      if (ctx.clientName) lines.push(`*Cliente:* ${ctx.clientName}`);
      const body = lines.join("\n");
      const link = `${ctx.baseUrl}/quadros/${item.board_id}?item=${item.id}`;
      const waMsg = isBlank(cfg.whatsapp_message)
        ? `🔔 *${title} — Portal Vesto*\n\n${body}\n\n🔗 ${link}`
        : String(cfg.whatsapp_message);

      const results = [];
      for (const profileId of recipients) {
        const { error: nErr } = await sb.from("notifications").insert({
          recipient_id: profileId,
          type: "automation",
          title,
          body: body.replace(/\*/g, ""),
          item_id: item.id,
          client_id: item.client_id,
        });
        if (nErr) throw new Error(nErr.message);

        if (cfg.whatsapp === false) {
          results.push({ recipient_id: profileId, whatsapp: "desligado" });
          continue;
        }
        const { data: prof } = await sb.from("profiles").select("name,whatsapp,role").eq("id", profileId).maybeSingle();
        if (!prof?.whatsapp || prof.role === "client") {
          results.push({ recipient_id: profileId, name: prof?.name, whatsapp: "sem_numero" });
          continue;
        }
        // dedupe_key garante um envio por evento/regra/pessoa
        const { data: row } = await sb.from("whatsapp_outbox").upsert({
          recipient_id: profileId,
          to_number: prof.whatsapp,
          message: waMsg,
          kind: "automation",
          dedupe_key: `automation:${event.id}:${auto.id}:${profileId}`,
          scheduled_for: new Date().toISOString(),
          status: "sending",
        }, { onConflict: "dedupe_key", ignoreDuplicates: true }).select("id").maybeSingle();
        if (!row?.id) {
          results.push({ recipient_id: profileId, name: prof.name, whatsapp: "duplicado" });
          continue;
        }
        const sent = await sendWhatsApp(sb, prof.whatsapp, waMsg);
        await sb.from("whatsapp_outbox").update(
          sent.ok
            ? { status: "sent", sent_at: new Date().toISOString(), last_error: null }
            : { status: sent.error === "WhatsApp desativado" ? "skipped" : "pending", last_error: sent.error || "erro" },
        ).eq("id", row.id);
        results.push({ recipient_id: profileId, name: prof.name, whatsapp: sent.ok ? "enviado" : (sent.error || "erro") });
      }
      return { ok: true, detail: { recipients: results } };
    }

    case "set_due": {
      const days = Number(cfg.business_days ?? 1);
      const due = addBusinessDays(todaySP(), days);
      await patchItem(sb, item.id, { due_date: due });
      return { ok: true, detail: { due_date: due } };
    }

    case "add_comment": {
      const body = isBlank(cfg.body) ? "Atualização automática." : String(cfg.body);
      const { error } = await sb.from("item_updates").insert({ item_id: item.id, author_id: null, kind: "activity", body: `⚡ ${body}` });
      if (error) throw new Error(error.message);
      return { ok: true, detail: { body } };
    }

    case "create_recurrence": {
      const today = todaySP();
      // O item que disparou vira o modelo (arquivado) da recorrência
      await patchItem(sb, item.id, { archived: true });
      const { data: rec, error: rErr } = await sb.from("item_recurrences").insert({
        template_item_id: item.id,
        rule: cfg.rule || "daily",
        weekdays: cfg.weekdays || [1, 2, 3, 4, 5],
        due_time: cfg.due_time || "09:00",
        start_date: today,
        end_date: null,
        active: true,
        created_by: item.created_by,
      }).select("id").single();
      if (rErr) throw new Error(rErr.message);

      const occId = await insertItem(sb, {
        board_id: item.board_id,
        group_id: item.group_id || "",
        title: isBlank(cfg.occurrence_title) ? item.title : String(cfg.occurrence_title),
        status: "todo",
        priority: item.priority || "media",
        assignee_ids: item.assignee_ids || [],
        due_date: today,
        client_id: item.client_id || "",
        visible_to_client: Boolean(item.visible_to_client),
        created_by: item.created_by || "",
        recurrence_id: rec.id,
      });
      await sb.from("item_recurrences").update({ last_generated_for: today }).eq("id", rec.id);
      return { ok: true, detail: { recurrence_id: rec.id, occurrence_id: occId } };
    }

    default:
      return { ok: false, error: `Ação desconhecida: ${auto.action_type}` };
  }
}

/** Gera eventos de "prazo chegou" / "atrasou" só para quadros que têm regra disso. */
async function scanDueEvents(sb, dateStr) {
  const { data: autos } = await sb
    .from("board_automations")
    .select("board_id,trigger_type")
    .eq("active", true)
    .in("trigger_type", ["due_arrives", "overdue"]);
  if (!autos?.length) return 0;

  const boardsFor = (type) => [...new Set(autos.filter((a) => a.trigger_type === type).map((a) => a.board_id))];
  const allBoards = [...new Set(autos.map((a) => a.board_id))];

  const { data: cols } = await sb.from("board_columns").select("board_id,settings").eq("system_key", "status").in("board_id", allBoards);
  const doneKey = {};
  for (const c of cols || []) doneKey[c.board_id] = (c.settings?.options || []).find((o) => o.is_done)?.key || "done";

  let created = 0;
  const enqueue = async (type, items, keyOf) => {
    const rows = (items || [])
      .filter((it) => it.status !== (doneKey[it.board_id] || "done"))
      .map((it) => ({
        board_id: it.board_id,
        item_id: it.id,
        event_type: type,
        payload: { due_date: it.due_date },
        dedupe_key: keyOf(it),
        status: "pending",
      }));
    if (!rows.length) return;
    const { data, error } = await sb.from("automation_events").upsert(rows, { onConflict: "dedupe_key", ignoreDuplicates: true }).select("id");
    if (error) throw new Error(`Varredura de prazos: ${error.message}`);
    created += data?.length || 0;
  };

  const arriveBoards = boardsFor("due_arrives");
  if (arriveBoards.length) {
    const { data } = await sb.from("items").select("id,board_id,due_date,status").eq("archived", false).eq("due_date", dateStr).in("board_id", arriveBoards).limit(500);
    await enqueue("due_arrives", data, (it) => `due_arrives:${it.id}:${dateStr}`);
  }
  const overdueBoards = boardsFor("overdue");
  if (overdueBoards.length) {
    const { data } = await sb.from("items").select("id,board_id,due_date,status").eq("archived", false).lt("due_date", dateStr).in("board_id", overdueBoards).limit(500);
    await enqueue("overdue", data, (it) => `overdue:${it.id}:${it.due_date}`);
  }
  return created;
}

async function authorize(req, { url, anon, service }) {
  const admin = createClient(url, service, { auth: { persistSession: false } });
  const header = req.headers["x-cron-secret"];
  if (header) {
    const { data } = await admin.from("automation_runner_config").select("secret").eq("id", 1).maybeSingle();
    const envSecret = process.env.CRON_SECRET;
    if ((data?.secret && header === data.secret) || (envSecret && header === envSecret)) return { admin };
    return { status: 401, error: "Unauthorized" };
  }
  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ") || !anon) return { status: 401, error: "Unauthorized" };
  const userClient = createClient(url, anon, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } });
  const { data: { user } = {} } = await userClient.auth.getUser();
  if (!user) return { status: 401, error: "Unauthorized" };
  const { data: me } = await admin.from("profiles").select("role,active").eq("id", user.id).maybeSingle();
  if (!me || me.active === false || (me.role !== "admin" && me.role !== "team")) return { status: 403, error: "Sem permissão" };
  return { admin };
}

export default async function handler(req, res) {
  Object.entries(cors).forEach(([k, v]) => res.setHeader(k, v));
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const started = Date.now();
  try {
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
    const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !service) return res.status(500).json({ error: "Supabase env ausente" });

    const auth = await authorize(req, { url, anon, service });
    if (!auth.admin) return res.status(auth.status).json({ error: auth.error });
    const sb = auth.admin;

    const dateStr = todaySP();
    let scanned = 0;
    let scanError = null;
    try { scanned = await scanDueEvents(sb, dateStr); } catch (e) { scanError = e?.message || String(e); }

    const { data: settings } = await sb.from("app_settings").select("portal_base_url").eq("id", 1).maybeSingle();
    const baseUrl = String(settings?.portal_base_url || "https://portalvesto.vercel.app").replace(/\/+$/, "");

    const { data: events, error: evErr } = await sb
      .from("automation_events")
      .select("*")
      .eq("status", "pending")
      .order("created_at", { ascending: true })
      .limit(BATCH);
    if (evErr) return res.status(500).json({ error: evErr.message });

    const autosByBoard = {};
    const loadAutos = async (boardId) => {
      if (!autosByBoard[boardId]) {
        const { data } = await sb.from("board_automations").select("*").eq("board_id", boardId).eq("active", true).order("position").order("created_at");
        autosByBoard[boardId] = data || [];
      }
      return autosByBoard[boardId];
    };

    let processed = 0;
    let actionsRun = 0;
    let failures = 0;

    for (const event of events || []) {
      if (Date.now() - started > TIME_BUDGET_MS) break;

      const finish = (status, error = null) =>
        sb.from("automation_events").update({ status, error, processed_at: new Date().toISOString() }).eq("id", event.id);

      const automations = await loadAutos(event.board_id);
      if (!automations.length) {
        await sb.from("automation_events").update({ status: "skipped", error: "Nenhuma automação correspondente", processed_at: new Date().toISOString() }).eq("id", event.id).eq("status", "pending");
        processed++;
        continue;
      }

      const { data: claimed } = await sb
        .from("automation_events")
        .update({ status: "processing" })
        .eq("id", event.id)
        .eq("status", "pending")
        .select("id")
        .maybeSingle();
      if (!claimed) continue;

      let item = null;
      if (event.item_id) {
        const { data } = await sb.from("items").select("*").eq("id", event.item_id).maybeSingle();
        item = data;
      }
      if (!item) {
        await finish("skipped", "Item não encontrado");
        processed++;
        continue;
      }

      const depth = Math.max(event.chain_depth || 0, 0);
      if (depth >= MAX_DEPTH) {
        await finish("skipped", "Profundidade máxima de automações encadeadas");
        processed++;
        continue;
      }

      let clientName = null;
      if (item.client_id) {
        const { data: c } = await sb.from("clients").select("company").eq("id", item.client_id).maybeSingle();
        clientName = c?.company || null;
      }

      let hadMatch = false;
      let hadFailure = false;

      for (const auto of automations) {
        if (!matchTrigger(auto, event, item)) continue;
        hadMatch = true;
        let result;
        try {
          result = await executeAction(sb, auto, item, event, depth, { baseUrl, clientName });
        } catch (e) {
          result = { ok: false, error: e?.message || String(e) };
        }
        actionsRun++;
        if (!result.ok) { hadFailure = true; failures++; }
        await sb.from("automation_runs").insert({
          automation_id: auto.id,
          event_id: event.id,
          item_id: item.id,
          status: result.ok ? "success" : "failed",
          detail: { ...(result.detail || {}), item_title: item.title },
          error: result.error || null,
        });
        // Mantém o item em memória coerente para a próxima regra do mesmo evento
        if (result.ok && result.detail) {
          for (const k of ["status", "assignee_ids", "group_id", "board_id", "due_date"]) {
            if (k in result.detail) item[k] = result.detail[k];
          }
        }
      }

      await finish(
        hadFailure ? "failed" : hadMatch ? "done" : "skipped",
        hadFailure ? "Uma ou mais ações falharam" : hadMatch ? null : "Nenhuma automação correspondente",
      );
      processed++;
    }

    return res.status(200).json({
      ok: true,
      date: dateStr,
      due_events_created: scanned,
      scan_error: scanError,
      events_processed: processed,
      actions_run: actionsRun,
      failures,
      more: (events || []).length === BATCH,
    });
  } catch (e) {
    return res.status(500).json({ error: e?.message || String(e) });
  }
}
