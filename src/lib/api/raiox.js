import { supabase } from "../supabase.js";
import { runAiTask } from "./ai.js";
import { createItem, updateItem } from "./items.js";
import { updateClient } from "./clients.js";
import { LOGO_URL } from "../../theme.js";

const BLOCK_LABELS = {
  posicionamento: "Posicionamento",
  comercial: "Comercial",
  pos_venda: "Pós-venda",
};

export function blockLabel(block) {
  return BLOCK_LABELS[block] || block;
}

export async function listCriteria(activeOnly = true) {
  let q = supabase.from("raiox_criteria").select("*").order("block").order("position");
  if (activeOnly) q = q.eq("active", true);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

export async function upsertCriterion(row) {
  if (row.id) {
    const { data, error } = await supabase.from("raiox_criteria").update(row).eq("id", row.id).select().single();
    if (error) throw error;
    return data;
  }
  const { data, error } = await supabase.from("raiox_criteria").insert(row).select().single();
  if (error) throw error;
  return data;
}

export async function listSessionsForClient(clientId) {
  const { data, error } = await supabase
    .from("raiox_sessions")
    .select("*")
    .eq("client_id", clientId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function getPublishedSessionForClient(clientId) {
  const { data, error } = await supabase
    .from("raiox_sessions")
    .select("*")
    .eq("client_id", clientId)
    .eq("status", "publicado")
    .order("published_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function getSessionBundle(sessionId) {
  const [sessionRes, findingsRes] = await Promise.all([
    supabase.from("raiox_sessions").select("*").eq("id", sessionId).maybeSingle(),
    supabase.from("raiox_findings").select("*").eq("session_id", sessionId).order("position"),
  ]);
  if (sessionRes.error) throw sessionRes.error;
  if (findingsRes.error) throw findingsRes.error;
  return { session: sessionRes.data, findings: findingsRes.data || [] };
}

export async function createSession(clientId, performedBy) {
  const criteria = await listCriteria(true);
  const { data: session, error } = await supabase
    .from("raiox_sessions")
    .insert({
      client_id: clientId,
      status: "rascunho",
      performed_by: performedBy,
    })
    .select()
    .single();
  if (error) throw error;

  const findings = criteria.map((c, i) => ({
    session_id: session.id,
    criteria_id: c.id,
    block: c.block,
    item: c.item,
    score: "amarelo",
    position: i,
  }));
  const { error: fErr } = await supabase.from("raiox_findings").insert(findings);
  if (fErr) throw fErr;
  return getSessionBundle(session.id);
}

export async function updateSession(id, patch) {
  const { data, error } = await supabase.from("raiox_sessions").update(patch).eq("id", id).select().single();
  if (error) throw error;
  return data;
}

export async function updateFinding(id, patch) {
  const { data, error } = await supabase.from("raiox_findings").update(patch).eq("id", id).select().single();
  if (error) throw error;
  return data;
}

export async function appendFindingEvidence(findingId, path) {
  const { data: row, error: gErr } = await supabase.from("raiox_findings").select("evidence_paths").eq("id", findingId).single();
  if (gErr) throw gErr;
  const next = [...(row.evidence_paths || []), path];
  return updateFinding(findingId, { evidence_paths: next });
}

export function findingIsEvaluated(f) {
  if (!f) return false;
  if (f.score === "verde") return true;
  return Boolean(f.failure?.trim());
}

export function countProgress(findings) {
  const total = findings.length || 1;
  const done = findings.filter(findingIsEvaluated).length;
  return { done, total, pct: Math.round((done / total) * 100) };
}

function blockScoreboard(findings) {
  const blocks = {};
  for (const f of findings) {
    if (!blocks[f.block]) blocks[f.block] = { verde: 0, amarelo: 0, vermelho: 0 };
    blocks[f.block][f.score] = (blocks[f.block][f.score] || 0) + 1;
  }
  return blocks;
}

export function buildMaterialHtml(client, session, findings, ai, evidenceUrls = {}) {
  const board = blockScoreboard(findings);
  const summary = session.summary || ai?.resumo_executivo || "";
  const prios = ai?.top3_prioridades || [];

  const blockRows = Object.entries(board)
    .map(([b, counts]) => `<tr><td>${blockLabel(b)}</td><td>🟢 ${counts.verde || 0}</td><td>🟡 ${counts.amarelo || 0}</td><td>🔴 ${counts.vermelho || 0}</td></tr>`)
    .join("");

  const detailBlocks = findings
    .filter((f) => f.score !== "verde")
    .map((f) => {
      const imgs = (f.evidence_paths || [])
        .map((p) => evidenceUrls[p])
        .filter(Boolean)
        .map((url) => `<img src="${url}" alt="evidência" style="max-width:100%;border-radius:8px;margin:8px 0;" />`)
        .join("");
      const narrative = f.narrative || ai?.findings_text?.[f.id]?.explicacao || f.failure || "";
      const rec = f.recommendation || ai?.findings_text?.[f.id]?.recomendacao_curta || "";
      return `
        <section style="margin-bottom:28px;padding:16px;border:1px solid #ddd;border-radius:10px;">
          <h3 style="margin:0 0 8px;color:#061a10;">${f.item} <span style="font-size:14px;">(${f.score === "vermelho" ? "🔴" : "🟡"})</span></h3>
          <p style="color:#444;margin:0 0 8px;"><strong>O que vimos:</strong> ${narrative}</p>
          ${imgs}
          ${rec ? `<p style="color:#444;"><strong>Recomendação:</strong> ${rec}</p>` : ""}
          ${f.reference ? `<p style="color:#666;font-size:13px;">Referência: ${f.reference}</p>` : ""}
        </section>`;
    })
    .join("");

  const actionRows = findings
    .filter((f) => f.score !== "verde")
    .map((f) => `<tr>
      <td>${f.item}</td>
      <td>${f.recommendation || "—"}</td>
      <td>${f.owner_side || "—"}</td>
      <td>${f.due_date || "—"}</td>
    </tr>`)
    .join("");

  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"/>
<style>
@media print { .no-print { display:none } body { color:#000 } }
body { font-family: Inter, system-ui, sans-serif; background:#f7f5ef; color:#1a1a1a; margin:0; padding:32px; }
.cover { text-align:center; margin-bottom:32px; }
.cover img { height:48px; margin:0 12px; object-fit:contain; }
h1 { font-family: Georgia, serif; color:#061a10; }
table { width:100%; border-collapse:collapse; margin:16px 0; font-size:13px; }
th, td { border:1px solid #ddd; padding:8px; text-align:left; }
th { background:#ede8dc; }
</style></head><body>
<div class="cover">
  <img src="${LOGO_URL}" alt="Vesto" />
  <h1>Raio-X — ${client?.company || "Cliente"}</h1>
  <p style="color:#666;">${new Date().toLocaleDateString("pt-BR")}</p>
</div>
<h2>Resumo executivo</h2>
<p>${summary}</p>
${prios.length ? `<h3>Top prioridades</h3><ol>${prios.map((p) => `<li>${p}</li>`).join("")}</ol>` : ""}
<h2>Placar por bloco</h2>
<table><thead><tr><th>Bloco</th><th>Verde</th><th>Amarelo</th><th>Vermelho</th></tr></thead><tbody>${blockRows}</tbody></table>
<h2>Diagnóstico detalhado</h2>
${detailBlocks || "<p>Nenhum ponto crítico além dos itens verdes.</p>"}
<h2>Plano de ação</h2>
<table><thead><tr><th>Item</th><th>Ação</th><th>Responsável</th><th>Prazo</th></tr></thead><tbody>${actionRows}</tbody></table>
</body></html>`;
}

export async function generateMaterial(sessionId, client, findings) {
  const ai = await runAiTask("raio_x_material", { client, findings });
  const narratives = ai?.findings_text || {};
  for (const f of findings) {
    const patch = {};
    if (narratives[f.id]?.explicacao && !f.narrative) patch.narrative = narratives[f.id].explicacao;
    if (narratives[f.id]?.recomendacao_curta && !f.recommendation) {
      patch.recommendation = narratives[f.id].recomendacao_curta;
    }
    if (Object.keys(patch).length) await updateFinding(f.id, patch);
  }
  const refreshed = (await getSessionBundle(sessionId)).findings;
  const html = buildMaterialHtml(client, { summary: ai.resumo_executivo }, refreshed, ai);
  await updateSession(sessionId, { summary: ai.resumo_executivo, material_html: html });
  return { ai, html, findings: refreshed };
}

export async function generateActionPlan(sessionId, client, findings, boards, profiles) {
  const ai = await runAiTask("raio_x_plano", { client, findings });
  const board = boards.find((b) => b.client_id === client.id && b.kind === "client") || boards.find((b) => b.client_id === client.id);
  if (!board) throw new Error("Nenhum quadro do cliente para criar tarefas.");

  const { data: groups } = await supabase.from("board_groups").select("id,name").eq("board_id", board.id).order("position");
  const groupId = groups?.[0]?.id || null;

  const clientProfile = profiles.find((p) => p.client_id === client.id && p.role === "client");
  const vestoId = client.executor_id || client.owner_id;

  const planItems = ai?.items || findings
    .filter((f) => f.score === "amarelo" || f.score === "vermelho")
    .map((f) => ({
      finding_id: f.id,
      title: `Raio-X: ${f.item}`,
      instructions: f.recommendation || f.failure || "",
      priority: f.impact === "alto" ? "urgente" : f.impact === "medio" ? "alta" : "media",
    }));

  const created = [];
  for (const row of planItems) {
    const finding = findings.find((f) => f.id === row.finding_id);
    if (!finding || finding.generated_item_id) continue;
    const assignee = finding.owner_side === "cliente" && clientProfile ? [clientProfile.id] : vestoId ? [vestoId] : [];
    const item = await createItem({
      board_id: board.id,
      group_id: groupId,
      client_id: client.id,
      title: row.title,
      instructions: row.instructions,
      priority: row.priority || "media",
      due_date: finding.due_date || null,
      assignee_ids: assignee,
      visible_to_client: finding.owner_side === "cliente",
      status: "todo",
    });
    await updateFinding(finding.id, { generated_item_id: item.id });
    created.push(item);
  }
  return created;
}

export async function publishSession(session, client) {
  const published_at = new Date().toISOString();
  await updateSession(session.id, { status: "publicado", published_at });
  await updateClient(client.id, { phase: "implementacao" });
  if (client.owner_id) {
    await supabase.from("notifications").insert({
      recipient_id: client.owner_id,
      type: "raiox_published",
      title: `Raio-X publicado — ${client.company}`,
      body: "O diagnóstico está disponível para o cliente na fase de implementação.",
      client_id: client.id,
    });
  }
}

export async function getRaioxStats() {
  const { data: findings, error } = await supabase
    .from("raiox_findings")
    .select("item, block, score, recommendation")
    .in("score", ["amarelo", "vermelho"]);
  if (error) throw error;
  const rows = findings || [];
  const rank = {};
  const recs = {};
  for (const f of rows) {
    const key = `${f.block}::${f.item}`;
    rank[key] = rank[key] || { block: f.block, item: f.item, total: 0, vermelho: 0, amarelo: 0 };
    rank[key].total += 1;
    rank[key][f.score] += 1;
    if (f.recommendation?.trim()) {
      recs[f.item] = recs[f.item] || {};
      const t = f.recommendation.trim();
      recs[f.item][t] = (recs[f.item][t] || 0) + 1;
    }
  }
  const ranking = Object.values(rank).sort((a, b) => b.vermelho - a.vermelho || b.total - a.total);
  const suggestions = Object.fromEntries(
    Object.entries(recs).map(([item, map]) => {
      const top = Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([text]) => text);
      return [item, top];
    }),
  );
  return { ranking, suggestions };
}