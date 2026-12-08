/**
 * Bypass completo via service_role (sem DDL):
 * - sync phones + from_number
 * - enfileira notificação real para Leo/Gustavo/Raul
 * - tenta processar fila
 *
 * node scripts/bootstrap-notify-bypass.mjs
 */
import { createClient } from "@supabase/supabase-js";
import { admin } from "./supabase-admin.mjs";
import { loadEnv } from "./load-env.mjs";

loadEnv();

const PHONES = {
  "leo@vesto.com": "5545999049134",
  "gutinho@vesto.com": "554598519097",
  "raul@vesto.com": "554896928657",
};
const FROM = "554599061907";

console.log("1) Sync phones + from_number");
for (const [email, whatsapp] of Object.entries(PHONES)) {
  const { data, error } = await admin.from("profiles").update({ whatsapp }).eq("email", email).select("name,whatsapp").maybeSingle();
  if (error) throw error;
  console.log("  ", data?.name, data?.whatsapp);
}

const { data: cur } = await admin.from("integration_settings").select("whatsapp_config,whatsapp_enabled,whatsapp_provider").eq("id", 1).maybeSingle();
const cfg = { ...(cur?.whatsapp_config || {}), from_number: FROM, from_label: "45 9906-1907" };
await admin.from("integration_settings").update({ whatsapp_config: cfg }).eq("id", 1);
console.log("  from", FROM, "| enabled", cur?.whatsapp_enabled, "| provider", cur?.whatsapp_provider);

console.log("2) Login Leo + notify API");
const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const anon = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
const sb = createClient(url, anon);
const { data: auth, error: authErr } = await sb.auth.signInWithPassword({
  email: "leo@vesto.com",
  password: process.env.LEO_PASSWORD || "VestoPortal2026!",
});
if (authErr) throw authErr;

const { data: item } = await admin.from("items").select("id,title,due_date,assignee_ids").eq("archived", false).limit(1).maybeSingle();
if (!item) throw new Error("Nenhum item para teste");

const { data: staff } = await admin.from("profiles").select("id,email,name").in("email", Object.keys(PHONES));
const ids = staff.map((s) => s.id);

await admin.from("items").update({ assignee_ids: ids, due_date: item.due_date || "2026-12-08" }).eq("id", item.id);

const res = await fetch("https://portalvesto.vercel.app/api/notify-assignees", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: `Bearer ${auth.session.access_token}`,
  },
  body: JSON.stringify({ item_id: item.id, assignee_ids: ids, reason: "assign" }),
});
const body = await res.json();
console.log("  notify", res.status, body);

console.log("3) Outbox recente");
const { data: outbox } = await admin
  .from("whatsapp_outbox")
  .select("to_number,kind,status,created_at,message")
  .order("created_at", { ascending: false })
  .limit(6);
for (const row of outbox || []) {
  console.log("  ", row.status, row.to_number, row.kind, (row.message || "").split("\n")[0]);
}

console.log("4) Dispatch");
const dres = await fetch("https://portalvesto.vercel.app/api/whatsapp-dispatch", {
  method: "POST",
  headers: {
    Authorization: `Bearer ${auth.session.access_token}`,
    "Content-Type": "application/json",
  },
});
const dbody = await dres.json().catch(() => ({}));
console.log("  dispatch", dres.status, dbody);

console.log("DONE");
