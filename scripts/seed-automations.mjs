/**
 * Seeds de automações de quadro (Etapa 2).
 * Uso: node scripts/seed-automations.mjs
 */
import { createClient } from "@supabase/supabase-js";
import { loadEnv } from "./load-env.mjs";
loadEnv();

const DEFAULT_STATUS_OPTIONS = [
  { key: "todo", label: "A Fazer", color: "#9c9787" },
  { key: "doing", label: "Em Andamento", color: "#c4a35a" },
  { key: "waiting", label: "Aguardando Cliente", color: "#5a8a8a" },
  { key: "review", label: "Em Revisão", color: "#a08050" },
  { key: "done", label: "Concluído", color: "#6b9e78", is_done: true },
];
const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const { data: profiles } = await sb.from("profiles").select("id,email,name").in("role", ["admin", "team"]);
const byEmail = Object.fromEntries((profiles || []).map((p) => [p.email, p]));
const leo = byEmail["leo@vesto.com"];
const thiago = byEmail["thiago@vesto.com"];
if (!leo) {
  console.error("Perfil leo@vesto.com não encontrado.");
  process.exit(1);
}

async function ensureBoard(name, extra = {}) {
  let { data: board } = await sb.from("boards").select("id").eq("name", name).maybeSingle();
  if (board) return board;
  const { data: b, error } = await sb.from("boards").insert({
    name,
    kind: "custom",
    visibility: "team",
    owner_id: leo.id,
    ...extra,
  }).select().single();
  if (error) throw error;
  board = b;
  await sb.from("board_groups").insert([
    { board_id: board.id, name: "A fazer", position: 0 },
    { board_id: board.id, name: "Em andamento", position: 1 },
    { board_id: board.id, name: "Concluído", position: 2 },
  ]);
  return board;
}

async function ensureColumns(boardId, columns) {
  const { data: existing } = await sb.from("board_columns").select("id,title,system_key").eq("board_id", boardId);
  if ((existing || []).length >= columns.length) return existing || [];
  await sb.from("board_columns").delete().eq("board_id", boardId);
  const { data, error } = await sb.from("board_columns").insert(columns.map((c) => ({ board_id: boardId, ...c }))).select();
  if (error) throw error;
  return data || [];
}

async function upsertAutomation(boardId, key, payload) {
  const { data: existing } = await sb
    .from("board_automations")
    .select("id")
    .eq("board_id", boardId)
    .eq("name", payload.name)
    .maybeSingle();
  if (existing) {
    await sb.from("board_automations").update({ ...payload, active: true }).eq("id", existing.id);
    console.log(`  atualizado: ${key}`);
    return existing.id;
  }
  const { data, error } = await sb.from("board_automations").insert({ board_id: boardId, ...payload }).select("id").single();
  if (error) throw error;
  console.log(`  criado: ${key}`);
  return data.id;
}

// ─── Fila de produção criativa ───────────────────────────────────────────────

const creativeOpts = [
  ...DEFAULT_STATUS_OPTIONS.filter((o) => o.key !== "done"),
  { key: "approved", label: "Aprovado", color: "#6b9e78" },
  { key: "done", label: "Concluído", color: "#6b9e78", is_done: true },
];

const creativeBoard = await ensureBoard("Fila de produção criativa", {
  description: "Demandas criativas, revisão e aprovação",
  icon: "Palette",
});
await ensureColumns(creativeBoard.id, [
  { title: "Status", type: "status", system_key: "status", position: 0, settings: { options: creativeOpts } },
  { title: "Responsável", type: "person", system_key: "assignees", position: 1, settings: { multiple: true } },
  { title: "Prazo", type: "date", system_key: "due", position: 2, settings: { with_time: true } },
  { title: "Prioridade", type: "priority", system_key: "priority", position: 3, settings: {} },
  { title: "Cliente", type: "client", system_key: "client", position: 4, settings: {} },
]);

console.log("Fila de produção criativa");
await upsertAutomation(creativeBoard.id, "review-notify-owner", {
  name: "Status → Em Revisão: notificar dono da conta",
  trigger_type: "status_changed",
  trigger_config: { status: "review" },
  action_type: "notify",
  action_config: {
    mode: "client_owner",
    title: "Criativo em revisão",
    body: "Um item entrou em Em Revisão na fila de produção.",
    whatsapp: true,
  },
  position: 0,
  created_by: leo.id,
});
await upsertAutomation(creativeBoard.id, "approved-notify-executor", {
  name: "Status → Aprovado: notificar executor",
  trigger_type: "status_changed",
  trigger_config: { status: "approved" },
  action_type: "notify",
  action_config: {
    mode: "client_executor",
    title: "Criativo aprovado",
    body: "Um criativo foi aprovado e pode seguir para publicação.",
    whatsapp: true,
  },
  position: 1,
  created_by: leo.id,
});

// ─── Rotina diária — semáforo vermelho ───────────────────────────────────────

let { data: rotina } = await sb.from("boards").select("id").eq("name", "Rotina diária de contas").maybeSingle();
if (!rotina) {
  rotina = await ensureBoard("Rotina diária de contas", {
    description: "Varredura diária, semáforos e alertas",
    icon: "Activity",
  });
  await ensureColumns(rotina.id, [
    { title: "Status", type: "status", system_key: "status", position: 0, settings: { options: DEFAULT_STATUS_OPTIONS } },
    { title: "Responsável", type: "person", system_key: "assignees", position: 1, settings: { multiple: true } },
    { title: "Prazo", type: "date", system_key: "due", position: 2, settings: { with_time: true } },
    { title: "Semáforo", type: "dropdown", position: 5, settings: { options: [
      { key: "verde", label: "Verde", color: "#6b9e78" },
      { key: "amarelo", label: "Amarelo", color: "#c4a35a" },
      { key: "vermelho", label: "Vermelho", color: "#c47070" },
    ] } },
  ]);
}

const { data: rotinaCols } = await sb.from("board_columns").select("id,title").eq("board_id", rotina.id);
const semaforoCol = rotinaCols?.find((c) => c.title === "Semáforo");
if (semaforoCol) {
  console.log("Rotina diária de contas");
  await upsertAutomation(rotina.id, "semaforo-vermelho", {
    name: "Semáforo vermelho: WhatsApp imediato ao dono",
    trigger_type: "column_changed",
    trigger_config: { column_id: semaforoCol.id, value: "vermelho" },
    action_type: "notify",
    action_config: {
      mode: "client_owner",
      title: "🔴 Semáforo vermelho",
      body: "Conta marcada em vermelho na rotina diária. Ação imediata necessária.",
      whatsapp: true,
      bypass_quiet_hours: true,
    },
    position: 0,
    created_by: leo.id,
  });
}

// ─── Onboarding — checklist de acessos ───────────────────────────────────────

const onboardBoard = await ensureBoard("Onboarding de clientes", {
  description: "Checklist de implantação e acessos",
  icon: "UserPlus",
});
await ensureColumns(onboardBoard.id, [
  { title: "Status", type: "status", system_key: "status", position: 0, settings: { options: DEFAULT_STATUS_OPTIONS } },
  { title: "Responsável", type: "person", system_key: "assignees", position: 1, settings: { multiple: true } },
  { title: "Prazo", type: "date", system_key: "due", position: 2, settings: { with_time: true } },
  { title: "Cliente", type: "client", system_key: "client", position: 4, settings: {} },
]);

console.log("Onboarding de clientes");
await upsertAutomation(onboardBoard.id, "checklist-recurrence", {
  name: "Concluir checklist de acessos → cobrança diária",
  trigger_type: "status_changed",
  trigger_config: { status: "done", title_contains: "Enviar checklist de acessos" },
  action_type: "create_recurrence",
  action_config: {
    rule: "daily",
    weekdays: [1, 2, 3, 4, 5],
    due_time: "10:00",
    occurrence_title: "Cobrar acessos pendentes",
  },
  position: 0,
  created_by: leo.id,
});

// Item modelo opcional
const { data: onboardGroups } = await sb.from("board_groups").select("id").eq("board_id", onboardBoard.id).limit(1);
const { data: existingItem } = await sb
  .from("items")
  .select("id")
  .eq("board_id", onboardBoard.id)
  .eq("title", "Enviar checklist de acessos")
  .maybeSingle();
if (!existingItem && onboardGroups?.[0]) {
  await sb.from("items").insert({
    board_id: onboardBoard.id,
    group_id: onboardGroups[0].id,
    title: "Enviar checklist de acessos",
    status: "todo",
    priority: "alta",
    assignee_ids: thiago ? [thiago.id] : [leo.id],
    created_by: leo.id,
  });
  console.log("  item modelo 'Enviar checklist de acessos' criado");
}

console.log("Seed de automações concluído.");