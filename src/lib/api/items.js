import { supabase } from "../supabase.js";

export async function listMyDayItems(profileId) {
  const { data, error } = await supabase
    .from("items")
    .select("id,title,status,priority,due_date,due_time,client_id,board_id,assignee_ids,created_by,boards(name),clients(company)")
    .contains("assignee_ids", [profileId])
    .eq("archived", false)
    .neq("status", "done")
    .order("due_date", { ascending: true, nullsFirst: false })
    .limit(200);
  if (error) throw error;
  return data || [];
}

/** Visão admin: tarefas abertas de toda a equipe. */
export async function listTeamDayItems() {
  const { data, error } = await supabase
    .from("items")
    .select("id,title,status,priority,due_date,due_time,client_id,board_id,assignee_ids,created_by,boards(name),clients(company)")
    .eq("archived", false)
    .neq("status", "done")
    .order("due_date", { ascending: true, nullsFirst: false })
    .limit(500);
  if (error) throw error;
  return data || [];
}

/**
 * Tarefas finalizadas que ainda não receberam baixa (archived = false).
 * Sem profileId = toda a equipe (visão admin).
 */
export async function listDoneItems(profileId = null) {
  let q = supabase
    .from("items")
    .select("id,title,status,priority,due_date,client_id,board_id,assignee_ids,completed_at,completed_by,boards(name),clients(company)")
    .eq("archived", false)
    .eq("status", "done")
    .order("completed_at", { ascending: false, nullsFirst: false })
    .limit(300);
  if (profileId) q = q.contains("assignee_ids", [profileId]);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

/** Dar baixa: tira a tarefa finalizada da lista (fica arquivada no banco). */
export async function archiveItems(ids) {
  if (!ids?.length) return 0;
  const { data, error } = await supabase.from("items").update({ archived: true }).in("id", ids).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("Você não tem permissão para dar baixa nestas tarefas.");
  return data.length;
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
  // Sempre tenta WhatsApp automático quando há responsável
  if (data?.assignee_ids?.length) {
    try {
      const { notifyItemAssignees } = await import("./taskNotify.js");
      data._notify = await notifyItemAssignees(data.id, data.assignee_ids, "assign");
    } catch (e) {
      console.warn("WhatsApp automático:", e?.message || e);
      data._notify = { error: e?.message || String(e) };
    }
  }
  return data;
}

export async function updateItem(id, patch) {
  const { data, error } = await supabase.from("items").update(patch).eq("id", id).select().maybeSingle();
  if (error) throw error;
  // 0 linhas = RLS bloqueou a alteração (ou a tarefa não existe mais)
  if (!data) throw new Error("Você não tem permissão para alterar esta tarefa.");
  return data;
}

export async function completeItem(id, profileId, { observation = "" } = {}) {
  const obs = String(observation || "").trim();
  const data = await updateItem(id, {
    status: "done",
    completed_at: new Date().toISOString(),
    completed_by: profileId,
  });

  if (obs) {
    try {
      await addComment(id, profileId, `📋 Relatório de conclusão:\n${obs}`);
    } catch (e) {
      console.warn("Falha ao salvar relatório:", e?.message || e);
    }
  }

  // Sempre avisa o Leo no WhatsApp quem finalizou
  try {
    const { notifyTaskCompleted } = await import("./taskNotify.js");
    await notifyTaskCompleted(id, obs);
  } catch (e) {
    console.warn("Falha ao avisar conclusão no WhatsApp:", e?.message || e);
  }
  return data;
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

export async function addComment(itemId, authorId, body, { staff = [], skipNotify = false } = {}) {
  const { data, error } = await supabase
    .from("item_updates")
    .insert({ item_id: itemId, author_id: authorId, kind: "comment", body })
    .select()
    .single();
  if (error) throw error;

  if (!skipNotify && staff.length) {
    try {
      const { extractMentionIds, notifyMentions } = await import("./taskNotify.js");
      const mentionIds = extractMentionIds(body, staff).filter((id) => id !== authorId);
      if (mentionIds.length) {
        await notifyMentions(itemId, mentionIds, body);
      }
    } catch (e) {
      console.warn("Falha ao notificar menções:", e?.message || e);
    }
  }
  return data;
}

export function subscribeItems(boardId, onChange) {
  return supabase
    .channel(`items-board-${boardId}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "items", filter: `board_id=eq.${boardId}` }, onChange)
    .subscribe();
}
