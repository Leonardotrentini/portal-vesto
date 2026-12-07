import { supabase } from "../supabase.js";

export const TRIGGER_OPTS = [
  { value: "item_created", label: "item for criado" },
  { value: "status_changed", label: "status mudar para" },
  { value: "assignee_changed", label: "responsável mudar" },
  { value: "column_changed", label: "coluna mudar para" },
  { value: "due_arrives", label: "prazo chegar (hoje)" },
  { value: "overdue", label: "ficar atrasado" },
];

export const ACTION_OPTS = [
  { value: "notify", label: "notificar" },
  { value: "set_status", label: "mudar status para" },
  { value: "assign", label: "atribuir" },
  { value: "move_group", label: "mover para grupo" },
  { value: "move_board", label: "mover para quadro" },
  { value: "set_due", label: "definir prazo (+ dias úteis)" },
  { value: "add_comment", label: "adicionar comentário" },
  { value: "create_item", label: "criar item em outro quadro" },
  { value: "create_recurrence", label: "criar recorrência diária" },
];

export const RECIPIENT_OPTS = [
  { value: "fixed", label: "pessoa" },
  { value: "client_owner", label: "dono da conta" },
  { value: "client_executor", label: "executor da conta" },
];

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

export function describeAutomation(auto, { statusOptions = [], columns = [], staff = [], groups = [] } = {}) {
  const trig = TRIGGER_OPTS.find((t) => t.value === auto.trigger_type)?.label || auto.trigger_type;
  const act = ACTION_OPTS.find((a) => a.value === auto.action_type)?.label || auto.action_type;
  const tc = auto.trigger_config || {};
  const ac = auto.action_config || {};

  let when = trig;
  if (auto.trigger_type === "status_changed") {
    const label = statusOptions.find((o) => o.key === tc.status)?.label || tc.status || "…";
    when = `status mudar para ${label}`;
  } else if (auto.trigger_type === "column_changed") {
    const col = columns.find((c) => c.id === tc.column_id)?.title || "coluna";
    const val = tc.value ?? tc.to ?? "…";
    when = `${col} mudar para ${val}`;
  }

  let then = act;
  if (auto.action_type === "notify") {
    const mode = RECIPIENT_OPTS.find((r) => r.value === ac.mode)?.label || "";
    const person = ac.mode === "fixed" ? (staff.find((s) => s.id === ac.profile_id)?.name || "…") : mode;
    then = `notificar ${person}`;
  } else if (auto.action_type === "set_status") {
    const label = statusOptions.find((o) => o.key === ac.status)?.label || ac.status || "…";
    then = `mudar status para ${label}`;
  } else if (auto.action_type === "assign") {
    const person = ac.mode === "client_owner" ? "dono da conta"
      : ac.mode === "client_executor" ? "executor"
        : staff.find((s) => s.id === ac.profile_id)?.name || "…";
    then = `atribuir ${person}`;
  } else if (auto.action_type === "move_group") {
    const g = groups.find((x) => x.id === ac.group_id)?.name || "…";
    then = `mover para grupo ${g}`;
  }

  return { when, then, phrase: `Quando ${when}, ${then}` };
}