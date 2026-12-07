import { supabase } from "../supabase.js";
import { runAiTask } from "./ai.js";
import { uploadToFilesBucket } from "./fileStorage.js";

export async function listLibraryItems(filters = {}) {
  let q = supabase.from("library_items").select("*, clients(company)").order("created_at", { ascending: false });
  if (filters.format) q = q.eq("format", filters.format);
  if (filters.nicho) q = q.eq("nicho", filters.nicho);
  if (filters.objetivo) q = q.eq("objetivo", filters.objetivo);
  if (filters.platform) q = q.eq("platform", filters.platform);
  if (filters.client_id) q = q.eq("client_id", filters.client_id);
  if (filters.is_champion === true) q = q.eq("is_champion", true);
  if (filters.source) q = q.eq("source", filters.source);
  const { data, error } = await q;
  if (error) throw error;
  let rows = data || [];
  if (filters.q) {
    const ql = filters.q.toLowerCase();
    rows = rows.filter((r) =>
      [r.title, r.hook, r.why_it_works, r.structure, ...(r.tags || [])].some((x) => String(x || "").toLowerCase().includes(ql)),
    );
  }
  return rows;
}

export async function getLibraryItem(id) {
  const { data, error } = await supabase.from("library_items").select("*, clients(company)").eq("id", id).maybeSingle();
  if (error) throw error;
  return data;
}

export async function createLibraryItem(payload) {
  const { data, error } = await supabase.from("library_items").insert(payload).select().single();
  if (error) throw error;
  return data;
}

export async function updateLibraryItem(id, patch) {
  const { data, error } = await supabase.from("library_items").update(patch).eq("id", id).select().single();
  if (error) throw error;
  return data;
}

export async function uploadLibraryMedia(itemId, file, kind = "media") {
  const folder = `library/${itemId}/${kind}`;
  const path = await uploadToFilesBucket(file, folder);
  return path;
}

export async function analyzeCreative(draft) {
  return runAiTask("analise_criativo", {
    transcription: draft.transcription,
    caption: draft.transcription,
    format: draft.format,
    nicho: draft.nicho,
  });
}

export async function createDraftsFromLinks(linksText, addedBy) {
  const urls = (linksText || "")
    .split(/\s+/)
    .map((s) => s.trim())
    .filter((s) => /^https?:\/\//i.test(s));
  if (!urls.length) return [];
  const rows = urls.map((url) => ({
    title: url.slice(0, 80),
    source: "mineracao",
    url,
    added_by: addedBy,
    platform: url.includes("tiktok") ? "tiktok" : url.includes("youtube") ? "youtube" : "instagram",
  }));
  const { data, error } = await supabase.from("library_items").insert(rows).select();
  if (error) throw error;
  return data || [];
}

export async function createFromBoardItem(item, files, profileId) {
  const media_paths = (files || []).map((f) => f.storage_path);
  const thumb_path = media_paths[0] || null;
  return createLibraryItem({
    title: item.title || "Criativo",
    source: item.client_id ? "cliente" : "vesto",
    client_id: item.client_id || null,
    url: item.reference_link || null,
    media_paths,
    thumb_path,
    added_by: profileId,
    is_champion: true,
    format: "criativo_anuncio",
    hook: item.description?.slice(0, 120) || null,
  });
}