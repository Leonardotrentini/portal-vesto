import { supabase } from "../supabase.js";

async function authHeaders() {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData?.session?.access_token;
  if (!token) throw new Error("Sessão inválida");
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
}

/** Notifica in-app + envia WhatsApp na hora (saída 45 9906-1907). */
export async function notifyItemAssignees(itemId, assigneeIds = null, reason = "assign", extra = {}) {
  const payload = {
    item_id: itemId,
    assignee_ids: assigneeIds?.length ? assigneeIds : null,
    reason,
    ...extra,
  };

  const headers = await authHeaders();
  const res = await fetch("/api/notify-assignees", {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || "Falha ao notificar");
  return body;
}

export async function notifyTaskCompleted(itemId, observation = "") {
  return notifyItemAssignees(itemId, null, "completed", { observation: observation || "" });
}

export async function notifyMentions(itemId, mentionIds, message) {
  if (!mentionIds?.length) return { notified: 0 };
  return notifyItemAssignees(itemId, mentionIds, "mention", { message: message || "" });
}

/** Extrai IDs mencionados via @Nome no texto, batendo com a equipe. */
export function extractMentionIds(text, staff = []) {
  if (!text || !staff.length) return [];
  const found = new Set();
  const re = /@([A-Za-zÀ-ÿ0-9._-]+)/g;
  let m;
  while ((m = re.exec(text))) {
    const token = m[1].toLowerCase();
    const hit = staff.find((p) => {
      const name = String(p.name || "").toLowerCase();
      const first = name.split(/\s+/)[0];
      return name === token || first === token || name.replace(/\s+/g, "") === token;
    });
    if (hit?.id) found.add(hit.id);
  }
  return [...found];
}
