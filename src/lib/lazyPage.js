import { lazy } from "react";

const RELOAD_KEY = "vesto:chunk-reload";

/** Erro típico de quando o portal foi atualizado e a aba aberta pede um arquivo da versão antiga. */
export function isChunkLoadError(error) {
  const msg = String(error?.message || error || "");
  return /dynamically imported module|Importing a module script failed|Failed to fetch|error loading dynamically|ChunkLoadError|Unable to preload CSS/i.test(msg);
}

/** Recarrega a página uma única vez por janela de 30s (evita laço de recarga). */
export function reloadOnce() {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
    if (Date.now() - last < 30_000) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    /* sem sessionStorage: recarrega mesmo assim */
  }
  window.location.reload();
  return true;
}

/**
 * React.lazy que sobrevive a um deploy: se o arquivo da página não existe
 * mais (versão antiga em aba aberta), recarrega para pegar a versão nova.
 */
export function lazyPage(importer) {
  return lazy(() =>
    importer().catch((error) => {
      if (isChunkLoadError(error) && reloadOnce()) {
        // Mantém o carregando na tela enquanto a página recarrega
        return new Promise(() => {});
      }
      throw error;
    }),
  );
}
