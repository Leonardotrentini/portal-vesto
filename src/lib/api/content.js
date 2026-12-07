import { supabase } from "../supabase.js";
import { runAiTask } from "./ai.js";
import { createItem } from "./items.js";
import { subtractBusinessDays } from "../dates.js";

const CHANNEL_OPTS = [
  { value: "feed", label: "Feed" },
  { value: "stories", label: "Stories" },
  { value: "reels", label: "Reels" },
  { value: "grupos_whatsapp", label: "Grupos WhatsApp" },
];

export { CHANNEL_OPTS };

export const PLAN_STATUS_LABEL = {
  rascunho: "Rascunho",
  enviado_cliente: "Enviado ao cliente",
  aprovado: "Aprovado",
};

export const ENTRY_STATUS_LABEL = {
  planejado: "Planejado",
  produzindo: "Produzindo",
  pronto: "Pronto",
  publicado: "Publicado",
};

export async function listContentPlans(filters = {}) {
  let q = supabase
    .from("content_plans")
    .select("*, content_entries(*)")
    .order("period_start", { ascending: false });
  if (filters.client_id === null) q = q.is("client_id", null);
  else if (filters.client_id) q = q.eq("client_id", filters.client_id);
  if (filters.status) q = q.eq("status", filters.status);
  if (filters.channel) q = q.eq("channel", filters.channel);
  const { data, error } = await q;
  if (error) throw error;
  const rows = (data || []).map((p) => ({
    ...p,
    content_entries: (p.content_entries || []).sort(
      (a, b) => a.publish_date.localeCompare(b.publish_date) || a.position - b.position,
    ),
  }));
  return rows;
}

export async function getContentPlan(id) {
  const { data, error } = await supabase
    .from("content_plans")
    .select("*, content_entries(*), clients(company)")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (data?.content_entries) {
    data.content_entries.sort((a, b) => a.publish_date.localeCompare(b.publish_date) || a.position - b.position);
  }
  return data;
}

export async function createContentPlan(payload) {
  const { data, error } = await supabase.from("content_plans").insert(payload).select().single();
  if (error) throw error;
  return data;
}

export async function updateContentPlan(id, patch) {
  const { data, error } = await supabase.from("content_plans").update(patch).eq("id", id).select().single();
  if (error) throw error;
  return data;
}

export async function createContentEntry(payload) {
  const { data, error } = await supabase.from("content_entries").insert(payload).select().single();
  if (error) throw error;
  return data;
}

export async function updateContentEntry(id, patch) {
  const { data, error } = await supabase.from("content_entries").update(patch).eq("id", id).select().single();
  if (error) throw error;
  return data;
}

export async function deleteContentEntry(id) {
  const { error } = await supabase.from("content_entries").delete().eq("id", id);
  if (error) throw error;
}

async function findCreativeQueueBoard() {
  const { data, error } = await supabase
    .from("boards")
    .select("id, name")
    .eq("archived", false)
    .ilike("name", "%produção criativa%")
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (data) return data;
  const { data: alt } = await supabase
    .from("boards")
    .select("id, name")
    .eq("archived", false)
    .ilike("name", "%producao criativa%")
    .limit(1)
    .maybeSingle();
  return alt;
}

async function findGustavoProfile() {
  const { data: rows } = await supabase
    .from("profiles")
    .select("id, name, whatsapp")
    .in("role", ["admin", "team"])
    .ilike("name", "%gustavo%")
    .limit(3);
  return (rows || [])[0] || null;
}

export async function generatePlanWithAi(planId, context = {}) {
  const plan = await getContentPlan(planId);
  if (!plan) throw new Error("Plano não encontrado");
  const ai = await runAiTask("cronograma", {
    client: context.client || {},
    channel: plan.channel,
    period_start: plan.period_start,
    period_end: plan.period_end,
    notes: plan.notes,
    briefing: context.briefing,
    library_refs: context.library_refs,
  });
  const entradas = ai?.entradas || ai?.entries || [];
  if (!entradas.length) throw new Error("A IA não retornou entradas para o cronograma.");

  let pos = (plan.content_entries?.length || 0);
  const created = [];
  for (const row of entradas) {
    const publish_date = row.publish_date || row.data || row.date;
    if (!publish_date || !row.titulo && !row.title) continue;
    const entry = await createContentEntry({
      plan_id: planId,
      title: row.titulo || row.title,
      publish_date,
      hook: row.hook || row.gancho || null,
      caption: row.caption || row.legenda || null,
      reference_library_id: row.reference_library_id || null,
      status: "planejado",
      position: pos++,
    });
    created.push(entry);
  }
  return { ai, created };
}

export async function createProductionTasksForPlan(planId, createdBy) {
  const plan = await getContentPlan(planId);
  if (!plan) throw new Error("Plano não encontrado");
  const board = await findCreativeQueueBoard();
  if (!board) throw new Error('Quadro "Fila de produção criativa" não encontrado. Crie o quadro com esse nome.');
  const gustavo = await findGustavoProfile();

  const { data: groups } = await supabase.from("board_groups").select("id").eq("board_id", board.id).order("position").limit(1);
  const groupId = groups?.[0]?.id || null;

  const created = [];
  for (const entry of plan.content_entries || []) {
    if (entry.item_id) continue;
    const due = subtractBusinessDays(entry.publish_date, 2);
    const item = await createItem({
      board_id: board.id,
      group_id: groupId,
      client_id: plan.client_id,
      title: `[${plan.channel}] ${entry.title}`,
      description: [entry.hook, entry.caption].filter(Boolean).join("\n\n") || null,
      instructions: `Publicação prevista: ${entry.publish_date}. Produzir e enviar para aprovação se necessário.`,
      due_date: due,
      assignee_ids: gustavo?.id ? [gustavo.id] : [],
      priority: "alta",
      status: "todo",
      created_by: createdBy,
      labels: ["conteudo", plan.channel],
    });
    await updateContentEntry(entry.id, { item_id: item.id, status: "produzindo" });
    created.push(item);
  }
  return created;
}

export async function sendPlanToClient(planId) {
  const plan = await getContentPlan(planId);
  if (!plan) throw new Error("Plano não encontrado");
  if (!plan.client_id) throw new Error("Plano da Vesto não é enviado ao cliente por este fluxo.");
  if (!plan.content_entries?.length) throw new Error("Adicione entradas antes de enviar.");

  const updated = await updateContentPlan(planId, {
    status: "enviado_cliente",
    requires_client_approval: true,
    client_approval_status: "pendente",
    sent_to_client_at: new Date().toISOString(),
  });

  const { data: clients } = await supabase
    .from("profiles")
    .select("id")
    .eq("client_id", plan.client_id)
    .eq("role", "client");
  const title = `Cronograma de conteúdo — ${plan.period_label || plan.channel}`;
  const body = "Seu cronograma está disponível no portal para revisão e aprovação.";
  for (const p of clients || []) {
    await supabase.from("notifications").insert({
      recipient_id: p.id,
      type: "content_plan",
      title,
      body,
      client_id: plan.client_id,
    });
  }
  return updated;
}

export async function clientApprovePlan(planId) {
  const { error } = await supabase.rpc("client_approve_content_plan", { p_plan_id: planId });
  if (error) throw error;
}

export async function clientRequestPlanAdjustment(planId, comment) {
  const { error } = await supabase.rpc("client_request_content_plan_adjustment", {
    p_plan_id: planId,
    p_comment: comment,
  });
  if (error) throw error;
}