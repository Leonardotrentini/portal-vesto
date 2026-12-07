import { supabase } from "../supabase.js";

export const APPROVAL_STATUS_LABEL = {
  pendente: "Aguardando aprovação",
  aprovado: "Aprovado",
  ajuste_solicitado: "Ajuste solicitado",
};

export async function listPendingApprovalsForClient(clientId) {
  const { data, error } = await supabase
    .from("items")
    .select("id,title,description,instructions,status,client_approval_status,requires_client_approval,board_id,created_at")
    .eq("client_id", clientId)
    .eq("requires_client_approval", true)
    .in("client_approval_status", ["pendente", "ajuste_solicitado"])
    .eq("archived", false)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function listItemFilesForPreview(itemId) {
  const { data, error } = await supabase.from("item_files").select("*").eq("item_id", itemId).order("created_at");
  if (error) throw error;
  return data || [];
}

export async function submitItemForClientApproval(itemId) {
  const { data, error } = await supabase
    .from("items")
    .update({
      requires_client_approval: true,
      client_approval_status: "pendente",
    })
    .eq("id", itemId)
    .select("*, clients(company)")
    .single();
  if (error) throw error;

  const { data: clients } = await supabase
    .from("profiles")
    .select("id")
    .eq("client_id", data.client_id)
    .eq("role", "client");
  for (const p of clients || []) {
    await supabase.from("notifications").insert({
      recipient_id: p.id,
      type: "approval",
      title: "Nova peça para aprovar",
      body: data.title,
      item_id: data.id,
      client_id: data.client_id,
    });
  }
  return data;
}

export async function clientApproveItem(itemId) {
  const { error } = await supabase.rpc("client_approve_item", { p_item_id: itemId });
  if (error) throw error;
}

export async function clientRequestItemAdjustment(itemId, comment) {
  if (!comment?.trim()) throw new Error("Descreva o ajuste desejado.");
  const { error } = await supabase.rpc("client_request_item_adjustment", {
    p_item_id: itemId,
    p_comment: comment.trim(),
  });
  if (error) throw error;
}