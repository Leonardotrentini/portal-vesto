import { createClient } from "@supabase/supabase-js";
import { sendWhatsApp } from "./_lib/sendWhatsApp.js";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export default async function handler(req, res) {
  Object.entries(cors).forEach(([k, v]) => res.setHeader(k, v));
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
    const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !service) return res.status(500).json({ error: "Supabase env ausente" });

    const cronSecret = process.env.CRON_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
    const authHeader = req.headers.authorization || "";
    const isCron =
      (cronSecret && req.headers["x-cron-secret"] === cronSecret) ||
      (cronSecret && authHeader === `Bearer ${cronSecret}`);

    if (!isCron) {
      if (!anon) return res.status(500).json({ error: "ANON key ausente" });
      if (!authHeader.startsWith("Bearer ")) return res.status(401).json({ error: "Unauthorized" });
      const userClient = createClient(url, anon, { global: { headers: { Authorization: authHeader } } });
      const { data: { user } } = await userClient.auth.getUser();
      if (!user) return res.status(401).json({ error: "Unauthorized" });
      const adminCheck = createClient(url, service, { auth: { persistSession: false } });
      const { data: me } = await adminCheck.from("profiles").select("role").eq("id", user.id).maybeSingle();
      if (me?.role !== "admin") return res.status(403).json({ error: "Somente admin" });
    }

    const admin = createClient(url, service, { auth: { persistSession: false } });
    const { data: rows } = await admin
      .from("whatsapp_outbox")
      .select("*")
      .eq("status", "pending")
      .lte("scheduled_for", new Date().toISOString())
      .order("scheduled_for")
      .limit(30);

    const results = [];
    for (const row of rows || []) {
      await admin.from("whatsapp_outbox").update({ status: "sending" }).eq("id", row.id);
      const sent = await sendWhatsApp(admin, row.to_number, row.message);
      if (sent.ok) {
        await admin.from("whatsapp_outbox").update({ status: "sent", sent_at: new Date().toISOString(), last_error: null }).eq("id", row.id);
        results.push({ id: row.id, status: "sent" });
      } else if (sent.error === "WhatsApp desativado") {
        await admin.from("whatsapp_outbox").update({ status: "skipped", last_error: sent.error }).eq("id", row.id);
        results.push({ id: row.id, status: "skipped" });
      } else {
        const attempts = (row.attempts || 0) + 1;
        const status = attempts >= 3 ? "failed" : "pending";
        const backoffMin = attempts === 1 ? 1 : attempts === 2 ? 5 : 15;
        await admin.from("whatsapp_outbox").update({
          status,
          attempts,
          last_error: sent.error || "erro",
          scheduled_for: status === "pending" ? new Date(Date.now() + backoffMin * 60_000).toISOString() : row.scheduled_for,
        }).eq("id", row.id);
        results.push({ id: row.id, status, error: sent.error });
      }
      await new Promise((r) => setTimeout(r, 400));
    }

    return res.status(200).json({ ok: true, processed: results.length, results, from: "554599061907" });
  } catch (e) {
    return res.status(500).json({ error: e?.message || String(e) });
  }
}
