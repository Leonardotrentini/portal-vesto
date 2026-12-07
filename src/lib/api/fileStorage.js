import { supabase, supabaseConfigured } from "../supabase.js";

const BUCKET = "files";
const MAX_BYTES = 25 * 1024 * 1024;

function sanitizeName(name) {
  return (name || "arquivo")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 120);
}

export async function uploadToFilesBucket(file, folder) {
  if (!file) throw new Error("Nenhum arquivo");
  if (file.size > MAX_BYTES) throw new Error("Arquivo muito grande (máx. 25MB)");
  if (!supabaseConfigured || !supabase) throw new Error("Storage não configurado");

  const path = `${folder}/${Date.now()}-${sanitizeName(file.name)}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
    cacheControl: "3600",
    upsert: false,
    contentType: file.type || undefined,
  });
  if (error) throw new Error(error.message || "Falha no upload");
  return path;
}

export async function signedFileUrl(path, expiresIn = 3600) {
  if (!path || !supabase) return null;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, expiresIn);
  if (error) return null;
  return data?.signedUrl || null;
}

export async function signedFileUrls(paths) {
  const list = paths || [];
  const entries = await Promise.all(list.map(async (p) => [p, await signedFileUrl(p)]));
  return Object.fromEntries(entries);
}