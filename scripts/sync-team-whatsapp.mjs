/**
 * Sincroniza WhatsApp da equipe + from_number operacional (45 9906-1907).
 * node scripts/sync-team-whatsapp.mjs
 */
import { admin } from "./supabase-admin.mjs";

const PHONES = {
  "leo@vesto.com": "5545999049134",
  "gutinho@vesto.com": "554598519097",
  "raul@vesto.com": "554896928657",
  "thiago@vesto.com": "554598219410",
};
const FROM = "554599061907";

for (const [email, whatsapp] of Object.entries(PHONES)) {
  const { data, error } = await admin.from("profiles").update({ whatsapp }).eq("email", email).select("id,name,email,whatsapp").maybeSingle();
  if (error) console.error(email, error.message);
  else console.log("✅", data?.name, data?.whatsapp);
}

const { data: cur } = await admin.from("integration_settings").select("whatsapp_config").eq("id", 1).maybeSingle();
const cfg = { ...(cur?.whatsapp_config || {}), from_number: FROM, from_label: "45 9906-1907" };
const { error: sErr } = await admin.from("integration_settings").update({ whatsapp_config: cfg }).eq("id", 1);
if (sErr) console.error("settings", sErr.message);
else console.log("✅ from_number", FROM);
