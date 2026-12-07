import { supabase } from "../supabase.js";

export async function listPlaybooks() {
  const { data, error } = await supabase.from("playbooks").select("*").order("position");
  if (error) {
    // Tabela ainda não migrada (v4) — devolve vazio em vez de quebrar a tela
    if (/schema cache|does not exist|Could not find/i.test(error.message)) return [];
    throw error;
  }
  return data || [];
}

export async function getPlaybook(idOrSlug) {
  const isUuid = /^[0-9a-f-]{36}$/i.test(idOrSlug);
  const { data, error } = await supabase
    .from("playbooks")
    .select("*")
    .eq(isUuid ? "id" : "slug", idOrSlug)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function updatePlaybook(id, patch, editedBy) {
  if (patch.body_md !== undefined) {
    const { data: prev } = await supabase.from("playbooks").select("body_md").eq("id", id).maybeSingle();
    if (prev && prev.body_md !== patch.body_md) {
      await supabase.from("playbook_versions").insert({
        playbook_id: id,
        body_md: prev.body_md,
        edited_by: editedBy,
      });
    }
  }
  const { data, error } = await supabase.from("playbooks").update(patch).eq("id", id).select().single();
  if (error) throw error;
  return data;
}

export async function listPlaybookVersions(playbookId) {
  const { data, error } = await supabase
    .from("playbook_versions")
    .select("*, editor:profiles!edited_by(name)")
    .eq("playbook_id", playbookId)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw error;
  return data || [];
}

export async function searchPlaybooks(q) {
  const term = `%${q}%`;
  const { data, error } = await supabase
    .from("playbooks")
    .select("id, slug, title, category")
    .or(`title.ilike.${term},body_md.ilike.${term}`)
    .limit(20);
  if (error) throw error;
  return data || [];
}