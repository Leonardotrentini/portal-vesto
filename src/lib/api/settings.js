import { supabase } from "../supabase.js";

export async function getAppSettings() {
  const { data, error } = await supabase.from("app_settings").select("*").eq("id", 1).maybeSingle();
  if (error) throw error;
  return data;
}

export async function updateAppSettings(patch) {
  const { data, error } = await supabase.from("app_settings").update(patch).eq("id", 1).select().single();
  if (error) throw error;
  return data;
}

export async function getIntegrationSettings() {
  const { data, error } = await supabase.from("integration_settings").select("*").eq("id", 1).maybeSingle();
  if (error) throw error;
  return data;
}

export async function updateIntegrationSettings(patch) {
  const { data, error } = await supabase.from("integration_settings").update(patch).eq("id", 1).select().single();
  if (error) throw error;
  return data;
}
