import { supabase } from "../supabase.js";

export async function listStaff() {
  const { data, error } = await supabase
    .from("profiles")
    .select("id,email,name,role,whatsapp,avatar_color,job_title,active,notify_prefs,created_at")
    .in("role", ["admin", "team"])
    .order("name");
  if (error) throw error;
  return data || [];
}

export async function listAllProfiles() {
  const { data, error } = await supabase
    .from("profiles")
    .select("id,email,name,role,client_id,whatsapp,avatar_color,job_title,active,must_change_password,notify_prefs,created_at")
    .order("name");
  if (error) throw error;
  return data || [];
}

export async function updateMyProfile(id, patch) {
  const allowed = (({ name, whatsapp, avatar_color, notify_prefs, job_title }) => ({ name, whatsapp, avatar_color, notify_prefs, job_title }))(patch);
  const { data, error } = await supabase.from("profiles").update(allowed).eq("id", id).select().single();
  if (error) throw error;
  return data;
}
