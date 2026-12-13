import { supabase } from "../supabase.js";

export async function listBoards() {
  const { data, error } = await supabase
    .from("boards")
    .select("id,name,description,icon,color,owner_id,visibility,kind,client_id,position,archived,updated_at")
    .eq("archived", false)
    .order("position")
    .order("name");
  if (error) throw error;
  return data || [];
}

export async function getBoard(boardId) {
  const { data, error } = await supabase.from("boards").select("*").eq("id", boardId).maybeSingle();
  if (error) throw error;
  return data;
}

export async function getBoardBundle(boardId) {
  const [board, groups, columns, views, items] = await Promise.all([
    getBoard(boardId),
    supabase.from("board_groups").select("*").eq("board_id", boardId).order("position"),
    supabase.from("board_columns").select("*").eq("board_id", boardId).order("position"),
    supabase.from("board_views").select("*").eq("board_id", boardId).order("position"),
    supabase.from("items").select("*").eq("board_id", boardId).eq("archived", false).order("position"),
  ]);
  if (!board) throw new Error("Quadro não encontrado");
  if (groups.error) throw groups.error;
  if (columns.error) throw columns.error;
  if (views.error) throw views.error;
  if (items.error) throw items.error;
  return {
    board,
    groups: groups.data || [],
    columns: columns.data || [],
    views: views.data || [],
    items: items.data || [],
  };
}

export async function createBoard(payload) {
  const { data, error } = await supabase.from("boards").insert(payload).select().single();
  if (error) throw error;
  return data;
}

export async function updateBoard(id, patch) {
  const { data, error } = await supabase.from("boards").update(patch).eq("id", id).select().single();
  if (error) throw error;
  return data;
}

export async function archiveBoard(id) {
  return updateBoard(id, { archived: true });
}

export const DEFAULT_STATUS_OPTIONS = [
  { key: "todo", label: "A Fazer", color: "#9c9787" },
  { key: "doing", label: "Em Andamento", color: "#c4a35a" },
  { key: "waiting", label: "Aguardando Cliente", color: "#5a8a8a" },
  { key: "review", label: "Em Revisão", color: "#a08050" },
  { key: "done", label: "Concluído", color: "#6b9e78", is_done: true },
];

export async function seedDefaultBoardStructure(boardId) {
  const groups = [
    { board_id: boardId, name: "A fazer", color: "#9c9787", position: 0 },
    { board_id: boardId, name: "Em andamento", color: "#c4a35a", position: 1 },
    { board_id: boardId, name: "Concluído", color: "#6b9e78", position: 2 },
  ];
  const columns = [
    { board_id: boardId, title: "Status", type: "status", system_key: "status", position: 0, settings: { options: DEFAULT_STATUS_OPTIONS } },
    { board_id: boardId, title: "Responsável", type: "person", system_key: "assignees", position: 1, settings: { multiple: true } },
    { board_id: boardId, title: "Prazo", type: "date", system_key: "due", position: 2, settings: { with_time: true } },
    { board_id: boardId, title: "Prioridade", type: "priority", system_key: "priority", position: 3, settings: {
      options: [
        { key: "urgente", label: "Urgente", color: "#c47070" },
        { key: "alta", label: "Alta", color: "#c4a35a" },
        { key: "media", label: "Média", color: "#9a9588" },
        { key: "baixa", label: "Baixa", color: "#5c5749" },
      ],
    } },
    { board_id: boardId, title: "Cliente", type: "client", system_key: "client", position: 4, settings: {} },
  ];
  const [{ error: gErr }, { error: cErr }] = await Promise.all([
    supabase.from("board_groups").insert(groups),
    supabase.from("board_columns").insert(columns),
  ]);
  if (gErr) throw gErr;
  if (cErr) throw cErr;
  await supabase.from("board_views").insert({
    board_id: boardId,
    name: "Tabela",
    type: "table",
    config: {},
    position: 0,
  });
}

/**
 * Quadro pessoal ("Meu checklist") da pessoa. Cria na primeira vez, já com
 * grupos e colunas padrão. Cada pessoa só enxerga e usa o próprio.
 */
export async function ensurePersonalBoard(profileId, boards = null) {
  if (!profileId) return null;
  const list = boards || (await listBoards());
  const own = list
    .filter((b) => b.kind === "personal" && b.owner_id === profileId && !b.archived)
    .sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || "")))[0];
  if (own) return own;

  const board = await createBoard({
    name: "Meu checklist",
    kind: "personal",
    visibility: "private",
    owner_id: profileId,
  });
  await seedDefaultBoardStructure(board.id);
  return board;
}
