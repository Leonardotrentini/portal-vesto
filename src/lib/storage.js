import { supabase, supabaseConfigured } from "./supabase.js";

const TABLE = "portal_storage";
const PORTAL_KEY = "vesto:portal-v2";

/** @type {{ mode: "supabase" | "local" | "none", warning: string | null }} */
export const storageStatus = {
  mode: "none",
  warning: null,
};

function emptyPortalData() {
  return {
    clients: {},
    tasks: {},
    reports: {},
    labels: [
      { id: "conteudo", name: "Conteúdo", color: "#7c9a5e" },
      { id: "criativos", name: "Criativos", color: "#c4a35a" },
      { id: "estrutura", name: "Estrutura", color: "#5a8a8a" },
      { id: "vendas", name: "Vendas", color: "#8ab05a" },
      { id: "estrategia", name: "Estratégia", color: "#a08050" },
      { id: "urgente", name: "Urgente", color: "#c45a5a" },
    ],
    statuses: [
      { id: "todo", label: "A Fazer", color: "#9c9787" },
      { id: "doing", label: "Em Andamento", color: "#c4a35a" },
      { id: "done", label: "Concluído", color: "#4ade80" },
    ],
    events: [],
    adminName: "",
    adminNotes: [],
    adminChecklist: [],
    admins: [
      { id: "admin-leo", email: "leo@vesto.com", password: "Vesto@123", name: "Leo" },
      { id: "admin-raul", email: "raul@vesto.com", password: "Vesto@123", name: "Raul" },
    ],
  };
}

function parsePortalValue(raw) {
  if (raw == null) return null;
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function clientCount(data) {
  return Object.keys(data?.clients || {}).length;
}

function hasMeaningfulData(data) {
  if (!data || typeof data !== "object") return false;
  if (clientCount(data) > 0) return true;
  if (Object.keys(data.tasks || {}).some((k) => (data.tasks[k] || []).length > 0)) return true;
  if (Object.keys(data.reports || {}).some((k) => (data.reports[k] || []).length > 0)) return true;
  if ((data.adminNotes || []).length > 0) return true;
  if ((data.adminChecklist || []).length > 0) return true;
  return false;
}

/** Escolhe o snapshot mais completo (evita sobrescrever clientes com esqueleto vazio). */
function pickRicher(a, b) {
  if (!a) return b;
  if (!b) return a;
  const score = (d) =>
    clientCount(d) * 1000 +
    Object.values(d.tasks || {}).reduce((n, t) => n + (t?.length || 0), 0) +
    Object.values(d.reports || {}).reduce((n, t) => n + (t?.length || 0), 0) +
    (d.adminNotes?.length || 0) +
    (d.adminChecklist?.length || 0);
  return score(a) >= score(b) ? a : b;
}

function readLocalRaw(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocalRaw(key, value) {
  try {
    localStorage.setItem(key, typeof value === "string" ? value : JSON.stringify(value));
    return true;
  } catch (e) {
    console.warn("[Vesto] Backup localStorage falhou:", e?.message || e);
    return false;
  }
}

function setOfflineWarning(reason) {
  storageStatus.mode = "local";
  storageStatus.warning =
    "Banco online indisponível no momento. Continuando com backup local deste navegador — suas alterações não serão perdidas aqui." +
    (reason ? ` (${reason})` : "");
}

function setOnlineOk() {
  storageStatus.mode = "supabase";
  storageStatus.warning = null;
}

async function fetchRemote(key) {
  const { data, error } = await supabase
    .from(TABLE)
    .select("value, updated_at")
    .eq("key", key)
    .maybeSingle();
  if (error) throw error;
  return {
    value: parsePortalValue(data?.value),
    updatedAt: data?.updated_at || null,
  };
}

async function upsertRemote(key, parsed) {
  const { error } = await supabase.from(TABLE).upsert(
    { key, value: parsed, updated_at: new Date().toISOString() },
    { onConflict: "key" }
  );
  if (error) throw error;
}

/**
 * Adapter resiliente:
 * - Sempre grava no localStorage (backup)
 * - Tenta Supabase; se cair/pausar, segue no local sem apagar dados
 * - Na volta do cloud, sincroniza o snapshot mais rico
 */
function resilientAdapter() {
  return {
    async get(key) {
      const local = parsePortalValue(readLocalRaw(key));

      try {
        const { value: remote } = await fetchRemote(key);

        if (!hasMeaningfulData(remote) && hasMeaningfulData(local)) {
          console.warn("[Vesto] Cloud vazio — restaurando backup local");
          await upsertRemote(key, local);
          writeLocalRaw(key, JSON.stringify(local));
          setOnlineOk();
          return { value: JSON.stringify(local) };
        }

        const chosen = pickRicher(remote, local);
        if (chosen) {
          // Se o local era mais rico, reenvia para o cloud.
          if (chosen === local && local !== remote && hasMeaningfulData(local) && clientCount(local) > clientCount(remote || {})) {
            try {
              await upsertRemote(key, local);
            } catch (e) {
              console.warn("[Vesto] Falha ao reenviar backup local:", e?.message || e);
            }
          }
          const serialized = JSON.stringify(chosen);
          writeLocalRaw(key, serialized);
          setOnlineOk();
          return { value: serialized };
        }

        setOnlineOk();
        return null;
      } catch (e) {
        console.warn("[Vesto] Leitura cloud falhou, usando local:", e?.message || e);
        setOfflineWarning(e?.message || "offline");
        if (local) return { value: JSON.stringify(local) };
        return null;
      }
    },

    async set(key, value) {
      let parsed;
      try {
        parsed = JSON.parse(value);
      } catch {
        parsed = value;
      }

      // Backup local SEMPRE — prioridade máxima para não perder dados.
      const localOk = writeLocalRaw(key, typeof value === "string" ? value : JSON.stringify(value));
      if (!localOk) {
        // Sem backup local, tenta cloud obrigatoriamente.
        await upsertRemote(key, parsed);
        setOnlineOk();
        return;
      }

      try {
        await upsertRemote(key, parsed);
        setOnlineOk();
      } catch (e) {
        console.warn("[Vesto] Escrita cloud falhou; backup local mantido:", e?.message || e);
        setOfflineWarning(e?.message || "offline");
        // Não propaga erro: UI e dados locais continuam ok.
      }
    },
  };
}

function localStorageAdapter() {
  return {
    async get(key) {
      const value = localStorage.getItem(key);
      return value == null ? null : { value };
    },
    async set(key, value) {
      localStorage.setItem(key, value);
    },
  };
}

async function syncLocalBackupFromCloud(key) {
  try {
    const { value: remote } = await fetchRemote(key);
    const local = parsePortalValue(readLocalRaw(key));

    if (hasMeaningfulData(remote)) {
      const chosen = pickRicher(remote, local);
      writeLocalRaw(key, JSON.stringify(chosen));
      if (chosen === local && clientCount(local) > clientCount(remote)) {
        await upsertRemote(key, local);
      }
      return;
    }

    if (hasMeaningfulData(local)) {
      await upsertRemote(key, local);
      return;
    }

    if (!remote) {
      await upsertRemote(key, emptyPortalData());
    }
  } catch (e) {
    // Se sync falhar, initStorage trata o fallback.
    throw e;
  }
}

export async function initStorage() {
  if (window.storage) return;

  if (supabaseConfigured) {
    try {
      const { error: pingError } = await supabase.from(TABLE).select("key").limit(1);
      if (pingError) throw pingError;

      window.storage = resilientAdapter();
      await syncLocalBackupFromCloud(PORTAL_KEY);
      setOnlineOk();
      console.info("[Vesto] Storage: Supabase + backup local");
      return;
    } catch (e) {
      const msg = e?.message || String(e);
      setOfflineWarning(msg);
      console.warn("[Vesto] Supabase indisponível, usando localStorage:", msg);
    }
  } else {
    storageStatus.warning = "Supabase não configurado. Dados ficam só neste navegador.";
  }

  window.storage = localStorageAdapter();
  storageStatus.mode = "local";
  console.info("[Vesto] Storage: localStorage");
}

export { PORTAL_KEY, hasMeaningfulData, clientCount };
