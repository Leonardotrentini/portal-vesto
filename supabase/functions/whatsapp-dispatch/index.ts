import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { sendWhatsApp } from "../_shared/whatsapp.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const cronSecret = Deno.env.get("CRON_SECRET");
  if (cronSecret && req.headers.get("x-cron-secret") !== cronSecret) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: cors });
  }

  const sb = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const { data: rows } = await sb
    .from("whatsapp_outbox")
    .select("*")
    .eq("status", "pending")
    .lte("scheduled_for", new Date().toISOString())
    .order("scheduled_for")
    .limit(30);

  const results = [];
  for (const row of rows || []) {
    await sb.from("whatsapp_outbox").update({ status: "sending" }).eq("id", row.id);

    const { data: integ } = await sb.from("integration_settings").select("whatsapp_enabled,whatsapp_provider").eq("id", 1).maybeSingle();
    if (!integ?.whatsapp_enabled || integ.whatsapp_provider === "disabled") {
      await sb.from("whatsapp_outbox").update({ status: "skipped" }).eq("id", row.id);
      results.push({ id: row.id, status: "skipped" });
      continue;
    }

    const sent = await sendWhatsApp(row.to_number, row.message);
    if (sent.ok) {
      await sb.from("whatsapp_outbox").update({ status: "sent", sent_at: new Date().toISOString(), last_error: null }).eq("id", row.id);
      results.push({ id: row.id, status: "sent" });
    } else {
      const attempts = (row.attempts || 0) + 1;
      const backoffMin = attempts === 1 ? 1 : attempts === 2 ? 5 : 15;
      const status = attempts >= 3 ? "failed" : "pending";
      const scheduled = new Date(Date.now() + backoffMin * 60_000).toISOString();
      await sb.from("whatsapp_outbox").update({
        status,
        attempts,
        last_error: sent.error || "erro",
        scheduled_for: status === "pending" ? scheduled : row.scheduled_for,
      }).eq("id", row.id);
      results.push({ id: row.id, status, error: sent.error });
    }

    await new Promise((r) => setTimeout(r, 1500));
  }

  return new Response(JSON.stringify({ ok: true, processed: results.length, results }), {
    headers: { ...cors, "Content-Type": "application/json" },
  });
});
