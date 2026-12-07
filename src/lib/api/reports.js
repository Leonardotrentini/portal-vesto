import { supabase } from "../supabase.js";

export async function listReports(clientId) {
  let q = supabase.from("reports").select("*").order("year", { ascending: false }).order("month", { ascending: false });
  if (clientId) q = q.eq("client_id", clientId);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

export async function createReport(payload) {
  const { data, error } = await supabase.from("reports").insert(payload).select().single();
  if (error) throw error;
  return data;
}
