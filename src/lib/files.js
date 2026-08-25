import { supabase, supabaseConfigured } from "./supabase.js";

export const CATALOG_BUCKET = "catalogos";
export const MAX_CATALOG_BYTES = 50 * 1024 * 1024; // 50MB
export const MAX_CATALOG_LABEL = "50MB";

function sanitizeFileName(name) {
  return (name || "catalogo.pdf")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 120);
}

/** Upload de PDF de catálogo. Retorna { url, fileName } ou lança Error. */
export async function uploadCatalogPdf(file, clientId = "tmp") {
  if (!file) throw new Error("Nenhum arquivo selecionado");
  if (file.type && file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
    throw new Error("Envie um arquivo PDF");
  }
  if (file.size > MAX_CATALOG_BYTES) {
    throw new Error(`PDF muito grande. Máximo: ${MAX_CATALOG_LABEL}`);
  }

  if (!supabaseConfigured || !supabase) {
    // Fallback local (só para arquivos menores — base64 no JSON)
    if (file.size > 8 * 1024 * 1024) {
      throw new Error("Sem Supabase Storage, o limite local é 8MB. Use Link/Drive ou configure o Storage.");
    }
    const dataUrl = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(new Error("Falha ao ler o arquivo"));
      r.readAsDataURL(file);
    });
    return { url: dataUrl, fileName: file.name, storage: false };
  }

  const path = `${clientId}/${Date.now()}-${sanitizeFileName(file.name)}`;
  const { error } = await supabase.storage.from(CATALOG_BUCKET).upload(path, file, {
    cacheControl: "3600",
    upsert: false,
    contentType: "application/pdf",
  });

  if (error) {
    throw new Error(error.message || "Falha no upload do catálogo");
  }

  const { data } = supabase.storage.from(CATALOG_BUCKET).getPublicUrl(path);
  if (!data?.publicUrl) throw new Error("Não foi possível obter a URL do arquivo");

  return { url: data.publicUrl, fileName: file.name, storage: true, path };
}
