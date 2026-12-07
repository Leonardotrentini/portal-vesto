import { supabase } from "../supabase.js";

export async function getClientProfile(clientId) {
  const { data, error } = await supabase
    .from("client_profile")
    .select("*")
    .eq("client_id", clientId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function upsertClientProfile(clientId, patch) {
  const { data, error } = await supabase
    .from("client_profile")
    .upsert({ client_id: clientId, ...patch }, { onConflict: "client_id" })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function getClientContract(clientId) {
  const { data, error } = await supabase
    .from("client_contracts")
    .select("*")
    .eq("client_id", clientId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function upsertClientContract(clientId, patch) {
  const { data, error } = await supabase
    .from("client_contracts")
    .upsert({ client_id: clientId, ...patch }, { onConflict: "client_id" })
    .select()
    .single();
  if (error) throw error;
  return data;
}

/** Contratos com renovação entre hoje e +30 dias (admin). */
export async function listContractRenewalsNext30Days() {
  const today = new Date();
  const end = new Date(today);
  end.setDate(end.getDate() + 30);
  const toKey = (d) => d.toISOString().slice(0, 10);

  const { data, error } = await supabase
    .from("client_contract_admin")
    .select("client_id, company, renovacao_em, status_contrato, fee_mensal, modelo")
    .not("renovacao_em", "is", null)
    .gte("renovacao_em", toKey(today))
    .lte("renovacao_em", toKey(end))
    .order("renovacao_em");
  if (error) throw error;
  return data || [];
}