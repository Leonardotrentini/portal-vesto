import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

function spNowParts() {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(new Date()).map((p) => [p.type, p.value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
    weekday: parts.weekday,
  };
}

function timeToMinutes(t: string) {
  const [h, m] = String(t).slice(0, 5).split(":").map(Number);
  return h * 60 + m;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const cronSecret = Deno.env.get("CRON_SECRET");
  if (cronSecret && req.headers.get("x-cron-secret") !== cronSecret) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: cors });
  }

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: settings } = await sb.from("app_settings").select("*").eq("id", 1).maybeSingle();
  if (!settings) return new Response(JSON.stringify({ error: "settings missing" }), { status: 500, headers: cors });

  const now = spNowParts();
  const dow = new Date(`${now.date}T12:00:00-03:00`).getDay();
  if (!(settings.report_days || []).includes(dow)) {
    return new Response(JSON.stringify({ ok: true, skipped: "day" }), { headers: { ...cors, "Content-Type": "application/json" } });
  }

  const nowMin = timeToMinutes(now.time);
  const morningMin = timeToMinutes(settings.morning_report_time);
  const closingMin = timeToMinutes(settings.closing_report_time);
  const within = (target: number) => nowMin >= target && nowMin <= target + 60;

  const { data: staff } = await sb.from("profiles").select("*").in("role", ["admin", "team"]).eq("active", true);
  const queued: string[] = [];

  async function enqueue(profile: any, kind: string, message: string, dedupe: string) {
    if (!profile.whatsapp) return;
    const { error } = await sb.from("whatsapp_outbox").upsert({
      recipient_id: profile.id,
      to_number: profile.whatsapp,
      message,
      kind,
      dedupe_key: dedupe,
      status: "pending",
      scheduled_for: new Date().toISOString(),
    }, { onConflict: "dedupe_key", ignoreDuplicates: true });
    if (!error) queued.push(dedupe);
  }

  if (within(morningMin)) {
    for (const p of staff || []) {
      const prefs = p.notify_prefs || {};
      if (prefs.receives_morning_report) {
        await enqueue(
          p,
          "morning_report",
          `☀️ *Bom dia, ${p.name}! Plano do dia — ${now.date}*\n\nAbra o painel: ${settings.portal_base_url}/painel-geral`,
          `morning_report:${now.date}:${p.id}`,
        );
      }
      if (prefs.morning_personal) {
        await enqueue(
          p,
          "morning_personal",
          `☀️ *Bom dia, ${p.name}!* Seu dia — ${now.date}\n\nFaça o check-in (foco do dia):\n🔗 ${settings.portal_base_url}/meu-dia`,
          `morning_personal:${now.date}:${p.id}`,
        );
      }
    }
  }

  const reminderMin = closingMin - 30;
  if (nowMin >= reminderMin && nowMin < closingMin) {
    for (const p of staff || []) {
      const { data: chk } = await sb.from("daily_checkins").select("evening_at").eq("profile_id", p.id).eq("date", now.date).maybeSingle();
      if (chk?.evening_at) continue;
      await enqueue(
        p,
        "checkin_reminder",
        `⏰ *Fechamento em breve* — ${now.date}\n\nComplete seu check-in de fechamento no portal:\n🔗 ${settings.portal_base_url}/meu-dia`,
        `checkin_reminder:${now.date}:${p.id}`,
      );
    }
  }

  if (within(closingMin)) {
    const { data: allCheckins } = await sb.from("daily_checkins").select("*, profile:profiles(id,name)").eq("date", now.date);
    const chkByProfile = Object.fromEntries((allCheckins || []).map((c) => [c.profile_id, c]));
    const lines: string[] = [];
    for (const p of staff || []) {
      const c = chkByProfile[p.id];
      if (!c?.morning_at && !c?.evening_at) {
        lines.push(`• ${p.name}: sem check-in`);
      } else {
        const bits = [
          c.morning_focus ? `foco: ${c.morning_focus.slice(0, 80)}` : null,
          c.blockers ? `bloqueio: ${c.blockers.slice(0, 80)}` : null,
        ].filter(Boolean);
        lines.push(`• ${p.name}: ${bits.length ? bits.join(" | ") : "ok"}`);
      }
      if (c?.blockers?.trim()) {
        const { data: admins } = await sb.from("profiles").select("id").eq("role", "admin").eq("active", true);
        for (const ad of admins || []) {
          await sb.from("notifications").insert({
            recipient_id: ad.id,
            type: "checkin_blocker",
            title: `Bloqueio — ${p.name}`,
            body: c.blockers.slice(0, 500),
          });
        }
      }
    }
    const summary = lines.length ? `\n\nCheck-ins:\n${lines.join("\n")}` : "";

    for (const p of staff || []) {
      const prefs = p.notify_prefs || {};
      if (prefs.receives_closing_report) {
        await enqueue(
          p,
          "closing_report",
          `🌙 *Fechamento do dia — ${now.date}*${summary}\n\n🔗 ${settings.portal_base_url}/painel-geral`,
          `closing_report:${now.date}:${p.id}`,
        );
      }
    }
  }

  return new Response(JSON.stringify({ ok: true, queued }), {
    headers: { ...cors, "Content-Type": "application/json" },
  });
});
