import { authorizeCronOrStaff, cronCors } from "./_lib/cronAuth.js";

/**
 * Gera a ocorrência do dia de cada recorrência ativa (item_recurrences).
 * Chamado de hora em hora pelo pg_cron; é idempotente (last_generated_for).
 */

function todaySP() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** 0 = domingo … 6 = sábado, para uma data YYYY-MM-DD. */
function weekdayOf(dateStr) {
  return new Date(`${dateStr}T12:00:00Z`).getUTCDay();
}

export function shouldGenerate(rec, dateStr) {
  if (!rec.active) return false;
  if (rec.start_date && dateStr < rec.start_date) return false;
  if (rec.end_date && dateStr > rec.end_date) return false;
  if (rec.last_generated_for === dateStr) return false;

  const wd = weekdayOf(dateStr);
  const days = Array.isArray(rec.weekdays) ? rec.weekdays : [];
  // "daily" com dias marcados respeita os dias (ex.: cobrança de seg a sex)
  if (rec.rule === "daily") return days.length ? days.includes(wd) : true;
  if (rec.rule === "weekdays") return wd >= 1 && wd <= 5;
  if (rec.rule === "weekly") return days.includes(wd);
  if (rec.rule === "monthly") return Number(dateStr.slice(-2)) === Number(rec.month_day);
  return false;
}

export default async function handler(req, res) {
  Object.entries(cronCors).forEach(([k, v]) => res.setHeader(k, v));
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    const auth = await authorizeCronOrStaff(req);
    if (!auth.admin) return res.status(auth.status).json({ error: auth.error });
    const sb = auth.admin;

    const dateStr = todaySP();
    const { data: recs, error } = await sb
      .from("item_recurrences")
      .select("*, template:items!template_item_id(*)")
      .eq("active", true);
    if (error) return res.status(500).json({ error: error.message });

    const created = [];
    const errors = [];

    for (const rec of recs || []) {
      if (!shouldGenerate(rec, dateStr)) continue;
      const t = rec.template;
      if (!t) continue;

      // Não duplicar a ocorrência do dia
      const { data: existing } = await sb.from("items").select("id").eq("recurrence_id", rec.id).eq("due_date", dateStr).limit(1);
      if (existing?.length) {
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

      if (iErr) {
        errors.push({ recurrence_id: rec.id, error: iErr.message });
        continue;
      }

      const { data: vals } = await sb.from("item_values").select("column_id,value").eq("item_id", t.id);
      if (vals?.length) {
        await sb.from("item_values").insert(vals.map((v) => ({ item_id: item.id, column_id: v.column_id, value: v.value })));
      }

      await sb.from("item_recurrences").update({ last_generated_for: dateStr }).eq("id", rec.id);
      created.push(item.id);
    }

    return res.status(200).json({ ok: true, date: dateStr, created: created.length, ids: created, errors });
  } catch (e) {
    return res.status(500).json({ error: e?.message || String(e) });
  }
}
