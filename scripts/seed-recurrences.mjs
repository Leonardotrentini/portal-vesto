/**
 * Seeds de recorrência da rotina diária de contas.
 * Uso: node scripts/seed-recurrences.mjs
 */
import { createClient } from "@supabase/supabase-js";
import { loadEnv } from "./load-env.mjs";

loadEnv();
const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const { data: profiles } = await sb.from("profiles").select("id,email,name").in("role", ["admin", "team"]);
const byEmail = Object.fromEntries((profiles || []).map((p) => [p.email, p]));
const leo = byEmail["leo@vesto.com"];
const raul = byEmail["raul@vesto.com"];
const thiago = byEmail["thiago@vesto.com"];
const gustavo = byEmail["gutinho@vesto.com"];
if (!leo || !thiago) {
  console.error("Perfis da equipe não encontrados. Rode a migração/seed primeiro.");
  process.exit(1);
}

let { data: board } = await sb.from("boards").select("id").eq("name", "Rotina diária de contas").maybeSingle();
if (!board) {
  const { data: b, error } = await sb.from("boards").insert({
    name: "Rotina diária de contas",
    kind: "custom",
    visibility: "team",
    owner_id: leo.id,
    description: "Varredura diária, semáforos e alertas",
    icon: "Activity",
  }).select().single();
  if (error) throw error;
  board = b;
  await sb.from("board_groups").insert([
    { board_id: board.id, name: "A fazer", position: 0 },
    { board_id: board.id, name: "Em andamento", position: 1 },
    { board_id: board.id, name: "Concluído", position: 2 },
  ]);
  // colunas padrão mínimas
  await sb.from("board_columns").insert([
    { board_id: board.id, title: "Status", type: "status", system_key: "status", position: 0, settings: { options: [
      { key: "todo", label: "A Fazer", color: "#9c9787" },
      { key: "doing", label: "Em Andamento", color: "#c4a35a" },
      { key: "done", label: "Concluído", color: "#6b9e78", is_done: true },
    ] } },
    { board_id: board.id, title: "Responsável", type: "person", system_key: "assignees", position: 1, settings: { multiple: true } },
    { board_id: board.id, title: "Prazo", type: "date", system_key: "due", position: 2, settings: { with_time: true } },
    { board_id: board.id, title: "Prioridade", type: "priority", system_key: "priority", position: 3, settings: {} },
    { board_id: board.id, title: "Cliente", type: "client", system_key: "client", position: 4, settings: {} },
    { board_id: board.id, title: "Semáforo", type: "dropdown", position: 5, settings: { options: [
      { key: "verde", label: "Verde", color: "#6b9e78" },
      { key: "amarelo", label: "Amarelo", color: "#c4a35a" },
      { key: "vermelho", label: "Vermelho", color: "#c47070" },
    ] } },
    { board_id: board.id, title: "Anomalia", type: "long_text", position: 6, settings: {} },
    { board_id: board.id, title: "Mensagem para o cliente", type: "long_text", position: 7, settings: {} },
    { board_id: board.id, title: "Enviado", type: "checkbox", position: 8, settings: {} },
  ]);
  console.log("Quadro 'Rotina diária de contas' criado");
}

const { data: groups } = await sb.from("board_groups").select("id,name").eq("board_id", board.id);
const todoGroup = groups?.find((g) => g.name === "A fazer") || groups?.[0];

const seeds = [
  {
    title: "Varredura das contas (abrir todas, marcar 🟢🟡🔴, rascunhar mensagens)",
    assignees: [thiago.id],
    rule: "weekdays",
    due_time: "09:00",
    priority: "alta",
  },
  {
    title: "Revisar alertas do Thiago e enviar nos grupos",
    assignees: [leo.id, ...(raul ? [raul.id] : [])],
    rule: "weekdays",
    due_time: "10:00",
    priority: "alta",
  },
  {
    title: "Pedido de feedback — grupo A (seg/qui)",
    assignees: [leo.id],
    rule: "weekly",
    weekdays: [1, 4],
    due_time: "11:00",
    priority: "media",
  },
  {
    title: "Pedido de feedback — grupo B (ter/sex)",
    assignees: [raul?.id || leo.id],
    rule: "weekly",
    weekdays: [2, 5],
    due_time: "11:00",
    priority: "media",
  },
  {
    title: "Report semanal dos clientes no CRM",
    assignees: [thiago.id],
    rule: "weekly",
    weekdays: [4],
    due_time: "16:00",
    priority: "media",
  },
  {
    title: "Conteúdo Vesto: janela de gravação (Leo)",
    assignees: [gustavo?.id, leo.id].filter(Boolean),
    rule: "weekly",
    weekdays: [2],
    due_time: "15:00",
    priority: "media",
  },
  {
    title: "Conteúdo Vesto: janela de gravação (Raul)",
    assignees: [gustavo?.id, raul?.id || leo.id].filter(Boolean),
    rule: "weekly",
    weekdays: [4],
    due_time: "15:00",
    priority: "media",
  },
  {
    title: "Curadoria da biblioteca (mín. 10 itens)",
    assignees: [gustavo?.id || thiago.id],
    rule: "weekly",
    weekdays: [5],
    due_time: "14:00",
    priority: "media",
  },
];

for (const s of seeds) {
  const { data: existing } = await sb.from("items").select("id").eq("board_id", board.id).eq("title", s.title).eq("archived", true).maybeSingle();
  if (existing) {
    console.log("↷ já existe:", s.title);
    continue;
  }
  const { data: template, error } = await sb.from("items").insert({
    board_id: board.id,
    group_id: todoGroup?.id,
    title: s.title,
    status: "todo",
    priority: s.priority,
    assignee_ids: s.assignees,
    archived: true,
    created_by: leo.id,
  }).select().single();
  if (error) {
    console.error(s.title, error.message);
    continue;
  }
  await sb.from("item_recurrences").insert({
    template_item_id: template.id,
    rule: s.rule,
    weekdays: s.weekdays || [],
    due_time: s.due_time,
    start_date: new Date().toISOString().slice(0, 10),
    active: true,
    created_by: leo.id,
  });
  console.log("✅", s.title);
}

console.log("\nSeeds de recorrência ok.");
