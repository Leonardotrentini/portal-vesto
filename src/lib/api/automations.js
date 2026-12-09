import { supabase } from "../supabase.js";

export const TRIGGER_OPTS = [
  { value: "item_created", label: "um item for criado" },
  { value: "status_changed", label: "o status mudar" },
  { value: "assignee_changed", label: "o responsável mudar" },
  { value: "due_changed", label: "o prazo for alterado" },
  { value: "column_changed", label: "uma coluna mudar" },
  { value: "due_arrives", label: "o prazo chegar (hoje)" },
  { value: "overdue", label: "o item ficar atrasado" },
];

export const ACTION_OPTS = [
  { value: "notify", label: "notificar alguém" },
  { value: "set_status", label: "mudar o status" },
  { value: "assign", label: "atribuir responsável" },
  { value: "move_group", label: "mover para um grupo" },
  { value: "move_board", label: "mover para outro quadro" },
  { value: "set_due", label: "definir o prazo" },
  { value: "add_comment", label: "adicionar comentário" },
  { value: "create_item", label: "criar outro item" },
  { value: "create_recurrence", label: "criar cobrança diária" },
];

/** Quem pode receber uma notificação. */
export const RECIPIENT_OPTS = [
  { value: "assignees", label: "os responsáveis da tarefa" },
  { value: "client_owner", label: "o dono da conta" },
  { value: "client_executor", label: "o executor da conta" },
  { value: "fixed", label: "uma pessoa específica" },
];

/** Quem pode ser atribuído (não faz sentido "os responsáveis"). */
export const ASSIGN_OPTS = RECIPIENT_OPTS.filter((o) => o.value !== "assignees");

export const RUN_STATUS_LABEL = { success: "Executada", failed: "Falhou", skipped: "Ignorada" };

export async function listBoardAutomations(boardId) {
  const { data, error } = await supabase
    .from("board_automations")
    .select("*")
    .eq("board_id", boardId)
    .order("position")
    .order("created_at");
  if (error) throw error;
  return data || [];
}

export async function listAutomationRuns(automationId, limit = 30) {
  const { data, error } = await supabase
    .from("automation_runs")
    .select("*")
    .eq("automation_id", automationId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data || [];
}

export async function listBoardAutomationRuns(boardId, limit = 50) {
  const autos = await listBoardAutomations(boardId);
  if (!autos.length) return [];
  const ids = autos.map((a) => a.id);
  const { data, error } = await supabase
    .from("automation_runs")
    .select("*, board_automations(name, trigger_type, action_type)")
    .in("automation_id", ids)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data || [];
}

export async function createAutomation(payload) {
  const { data, error } = await supabase.from("board_automations").insert(payload).select().single();
  if (error) throw error;
  return data;
}

export async function updateAutomation(id, patch) {
  const { data, error } = await supabase.from("board_automations").update(patch).eq("id", id).select().single();
  if (error) throw error;
  return data;
}

export async function deleteAutomation(id) {
  const { error } = await supabase.from("board_automations").delete().eq("id", id);
  if (error) throw error;
}

export async function toggleAutomation(id, active) {
  return updateAutomation(id, { active });
}

/** Processa a fila agora (o cron já faz isso a cada minuto). */
export async function runAutomationsNow() {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData?.session?.access_token;
  if (!token) throw new Error("Sessão inválida");
  const res = await fetch("/api/run-automations", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: "{}",
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || "Não foi possível processar as automações");
  return body;
}

const recipientPhrase = (ac, staff) => {
  if (ac.mode === "fixed") return staff.find((s) => s.id === ac.profile_id)?.name || "…";
  return RECIPIENT_OPTS.find((r) => r.value === ac.mode)?.label || "…";
};

export function describeAutomation(auto, { statusOptions = [], columns = [], staff = [], groups = [], boards = [] } = {}) {
  const tc = auto.trigger_config || {};
  const ac = auto.action_config || {};
  const statusLabel = (key) => statusOptions.find((o) => o.key === key)?.label || key || "…";
  const boardName = (id) => boards.find((b) => b.id === id)?.name || "outro quadro";

  let when = TRIGGER_OPTS.find((t) => t.value === auto.trigger_type)?.label || auto.trigger_type;
  if (auto.trigger_type === "status_changed") {
    when = tc.status ? `o status mudar para ${statusLabel(tc.status)}` : "o status mudar";
    if (tc.title_contains) when += ` em itens com "${tc.title_contains}" no título`;
  } else if (auto.trigger_type === "column_changed") {
    const col = columns.find((c) => c.id === tc.column_id);
    const raw = tc.value ?? tc.to;
    const val = col?.settings?.options?.find((o) => o.key === raw)?.label || raw;
    when = val === undefined || val === "" ? `${col?.title || "uma coluna"} mudar` : `${col?.title || "coluna"} mudar para ${val}`;
  }

  let then = ACTION_OPTS.find((a) => a.value === auto.action_type)?.label || auto.action_type;
  if (auto.action_type === "notify") {
    then = `notificar ${recipientPhrase(ac, staff)}${ac.whatsapp === false ? " (só no portal)" : " por WhatsApp"}`;
  } else if (auto.action_type === "set_status") {
    then = `mudar o status para ${statusLabel(ac.status)}`;
  } else if (auto.action_type === "assign") {
    then = `${ac.assign_mode === "replace" ? "trocar o responsável por" : "adicionar como responsável"} ${recipientPhrase(ac, staff)}`;
  } else if (auto.action_type === "move_group") {
    then = `mover para o grupo ${groups.find((x) => x.id === ac.group_id)?.name || "…"}`;
  } else if (auto.action_type === "move_board") {
    then = `mover para o quadro ${boardName(ac.board_id)}`;
  } else if (auto.action_type === "set_due") {
    const n = Number(ac.business_days ?? 1);
    then = n === 0 ? "definir o prazo para hoje" : `definir o prazo para daqui a ${n === 1 ? "1 dia útil" : `${n} dias úteis`}`;
  } else if (auto.action_type === "add_comment") {
    then = `comentar "${ac.body || "Atualização automática."}"`;
  } else if (auto.action_type === "create_item") {
    then = `criar o item "${ac.title || "Follow-up"}"${ac.board_id ? ` no quadro ${boardName(ac.board_id)}` : " neste quadro"}`;
  } else if (auto.action_type === "create_recurrence") {
    then = `criar a cobrança diária "${ac.occurrence_title || "mesmo título"}" (seg a sex)`;
  }

  return { when, then, phrase: `Quando ${when}, ${then}` };
}
