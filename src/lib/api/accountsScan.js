import { supabase } from "../supabase.js";

export async function listAnomalyRules() {
  const { data, error } = await supabase.from("anomaly_rules").select("*").order("key");
  if (error) throw error;
  return data || [];
}

export async function updateAnomalyRule(id, patch) {
  const { data, error } = await supabase.from("anomaly_rules").update(patch).eq("id", id).select().single();
  if (error) throw error;
  return data;
}

export async function listAccountSnapshots(clientId, days = 14) {
  const { data, error } = await supabase
    .from("account_snapshots")
    .select("*")
    .eq("client_id", clientId)
    .order("date", { ascending: false })
    .limit(days);
  if (error) throw error;
  return (data || []).reverse();
}

export async function listTodaySnapshots(date) {
  const { data, error } = await supabase
    .from("account_snapshots")
    .select("*, clients(id, company, health, health_note, owner_id, executor_id)")
    .eq("date", date);
  if (error) throw error;
  return data || [];
}

export function maskMetaToken(token) {
  if (!token || token.length < 8) return token ? "••••" : "";
  return `${token.slice(0, 4)}••••${token.slice(-4)}`;
}

export async function invokeAccountsScan(body = {}) {
  const { data, error } = await supabase.functions.invoke("accounts-scan", { body });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function testMetaToken(actId) {
  return invokeAccountsScan({ action: "test_token", act_id: actId });
}