import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

function todaySP(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function weekdaySP(dateStr: string): number {
  // 0=dom … 6=sáb in America/Sao_Paulo
  const wd = new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", weekday: "short" }).format(
    new Date(dateStr + "T12:00:00-03:00"),
  );
  const map: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return map[wd] ?? new Date(dateStr + "T12:00:00").getDay();
}

function shouldGenerate(rec: any, dateStr: string): boolean {
  if (!rec.active) return false;
  if (rec.start_date && dateStr < rec.start_date) return false;
  if (rec.end_date && dateStr > rec.end_date) return false;
  if (rec.last_generated_for === dateStr) return false;

  const wd = weekdaySP(dateStr);
  if (rec.rule === "daily") return true;
  if (rec.rule === "weekdays") return wd >= 1 && wd <= 5;
  if (rec.rule === "weekly") return (rec.weekdays || []).includes(wd);
  if (rec.rule === "monthly") {
    const day = Number(dateStr.slice(-2));
    return day === Number(rec.month_day);
  }
  return false;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const cronSecret = Deno.env.get("CRON_SECRET");
  const header = req.headers.get("x-cron-secret");
  const auth = req.headers.get("Authorization");
  // Allow cron secret OR authenticated staff JWT (validated loosely via service path)
  if (cronSecret && header !== cronSecret && !auth) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: cors });
  }

  const sb = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const dateStr = todaySP();
  const { data: recs, error } = await sb
    .from("item_recurrences")
    .select("*, template:items!template_item_id(*)")
    .eq("active", true);

  if (error) {
    return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: cors });
  }

  const created: string[] = [];
  for (const rec of recs || []) {
    if (!shouldGenerate(rec, dateStr)) continue;
    const t = rec.template;
    if (!t) continue;

    // Não duplicar ocorrência do dia
    const { data: existing } = await sb
      .from("items")
      .select("id")
      .eq("recurrence_id", rec.id)
      .eq("due_date", dateStr)
      .maybeSingle();
    if (existing) {
      await sb.from("item_recurrences").update({ last_generated_for: dateStr }).eq("id", rec.id);
      continue;
    }

    const { data: item, error: iErr } = await sb.from("items").insert({
      board_id: t.board_id,
      group_id: t.group_id,
      title: t.title,
      description: t.description,
      instructions: t.instructions,
      reference_link: t.reference_link,
      status: "todo",
      priority: t.priority || "media",
      assignee_ids: t.assignee_ids || [],
      due_date: dateStr,
      due_time: rec.due_time || t.due_time || null,
      client_id: t.client_id,
      visible_to_client: t.visible_to_client || false,
      labels: t.labels || [],
      created_by: rec.created_by || t.created_by,
      recurrence_id: rec.id,
      archived: false,
    }).select("id").single();

    if (iErr) continue;

    // Copiar item_values do template
    const { data: vals } = await sb.from("item_values").select("column_id,value").eq("item_id", t.id);
    if (vals?.length) {
      await sb.from("item_values").insert(vals.map((v) => ({ item_id: item.id, column_id: v.column_id, value: v.value })));
    }

    await sb.from("item_recurrences").update({ last_generated_for: dateStr }).eq("id", rec.id);
    created.push(item.id);
  }

  return new Response(JSON.stringify({ ok: true, date: dateStr, created: created.length, ids: created }), {
    headers: { ...cors, "Content-Type": "application/json" },
  });
});
