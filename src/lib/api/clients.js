import { supabase } from "../supabase.js";

/** Lista leve para sidebar / Meu dia / selects. */
export async function listClientsLite() {
  const { data, error } = await supabase
    .from("clients")
    .select("id,name,company,owner_id,executor_id,phase,health,health_note,active")
    .eq("active", true)
    .order("company");
  if (error) throw error;
  return data || [];
}

export async function listClients() {
  const { data, error } = await supabase
    .from("clients")
    .select("id,name,company,logo_path,nicho,login_email,bm,pixel,orcamento_mensal,drive_link,instagram,catalogo,vendedores,notes,owner_id,executor_id,phase,health,health_note,last_contact_at,client_charged_count,active,created_at,updated_at")
    .eq("active", true)
    .order("company");
  if (error) throw error;
  return data || [];
}

export async function getClient(id) {
  const { data, error } = await supabase.from("clients").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data;
}

export async function createClient(payload) {
  const { data, error } = await supabase.from("clients").insert(payload).select().single();
  if (error) throw error;
  return data;
}

export async function updateClient(id, patch) {
  const { data, error } = await supabase.from("clients").update(patch).eq("id", id).select().single();
  if (error) throw error;
  return data;
}

export async function addTouchpoint(clientId, { kind, note, author_id }) {
  const { data, error } = await supabase
    .from("client_touchpoints")
    .insert({ client_id: clientId, kind, note, author_id })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function listTouchpoints(clientId) {
  const { data, error } = await supabase
    .from("client_touchpoints")
    .select("*, author:profiles!author_id(id,name)")
    .eq("client_id", clientId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}
