import { supabase } from "../supabase.js";

export async function listMyDayItems(profileId) {
  const { data, error } = await supabase
    .from("items")
    .select("id,title,status,priority,due_date,due_time,client_id,board_id,assignee_ids,completed_at,boards(name),clients(company)")
    .contains("assignee_ids", [profileId])
    .eq("archived", false)
    .neq("status", "done");
  if (error) throw error;
  return data || [];
}

export async function listItemsByClient(clientId) {
  const { data, error } = await supabase
    .from("items")
    .select("*")
    .eq("client_id", clientId)
    .eq("archived", false)
    .order("due_date", { ascending: true, nullsFirst: false });
  if (error) throw error;
  return data || [];
}

export async function getItem(id) {
  const { data, error } = await supabase.from("items").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data;
}

export async function createItem(payload) {
  const { data, error } = await supabase.from("items").insert(payload).select().single();
  if (error) throw error;
  return data;
}

export async function updateItem(id, patch) {
  const { data, error } = await supabase.from("items").update(patch).eq("id", id).select().single();
  if (error) throw error;
  return data;
}

export async function completeItem(id, profileId) {
  return updateItem(id, { status: "done", completed_at: new Date().toISOString(), completed_by: profileId });
}

export async function listItemUpdates(itemId) {
  const { data, error } = await supabase
    .from("item_updates")
    .select("*, author:profiles!author_id(id,name,avatar_color)")
    .eq("item_id", itemId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function addComment(itemId, authorId, body) {
  const { data, error } = await supabase
    .from("item_updates")
    .insert({ item_id: itemId, author_id: authorId, kind: "comment", body })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export function subscribeItems(boardId, onChange) {
  return supabase
    .channel(`items-board-${boardId}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "items", filter: `board_id=eq.${boardId}` }, onChange)
    .subscribe();
}
