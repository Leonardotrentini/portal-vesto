import { supabase } from "../supabase.js";

export async function listIndicatorGoals() {
  const { data, error } = await supabase.from("indicator_goals").select("*").order("key");
  if (error) throw error;
  return data || [];
}

export async function upsertIndicatorGoal(key, patch) {
  const { data, error } = await supabase
    .from("indicator_goals")
    .upsert({ key, ...patch }, { onConflict: "key" })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function listSalesWeekly(from, to, profileId = null) {
  let q = supabase.from("sales_weekly").select("*").gte("week_start", from).lte("week_start", to);
  if (profileId) q = q.eq("profile_id", profileId);
  const { data, error } = await q.order("week_start");
  if (error) throw error;
  return data || [];
}

export async function upsertSalesWeekly(row) {
  const { data, error } = await supabase
    .from("sales_weekly")
    .upsert(row, { onConflict: "week_start,profile_id" })
    .select()
    .single();
  if (error) throw error;
  return data;
}

function daysBetween(a, b) {
  return Math.round((new Date(b) - new Date(a)) / 86400000) + 1;
}

/** Métricas agregadas para /indicadores — período inclusivo em YYYY-MM-DD */
export async function computeIndicators({ from, to, profileId, isAdmin }) {
  const goals = await listIndicatorGoals().catch(() => []);
  const goalMap = Object.fromEntries(goals.map((g) => [g.key, g]));

  let itemsQ = supabase
    .from("items")
    .select("id, due_date, completed_at, status, assignee_ids, client_id, approved_first_try, created_at, labels")
    .eq("archived", false)
    .gte("due_date", from)
    .lte("due_date", to);
  if (!isAdmin && profileId) {
    itemsQ = itemsQ.contains("assignee_ids", [profileId]);
  }
  let { data: items, error: itemsErr } = await itemsQ;
  if (itemsErr) {
    // Coluna approved_first_try pode ainda não existir pré-v4
    let q2 = supabase
      .from("items")
      .select("id, due_date, completed_at, status, assignee_ids, client_id, created_at, labels")
      .eq("archived", false)
      .gte("due_date", from)
      .lte("due_date", to);
    if (!isAdmin && profileId) q2 = q2.contains("assignee_ids", [profileId]);
    const r2 = await q2;
    items = r2.data;
  }

  const scoped = items || [];
  const withDue = scoped.filter((i) => i.due_date);
  const onTime = withDue.filter((i) => i.status === "done" && i.completed_at && i.completed_at.slice(0, 10) <= i.due_date);
  const overduePerDay = withDue.filter((i) => i.status !== "done" && i.due_date < to).length;

  let checkins = [];
  {
    let checkinsQ = supabase.from("daily_checkins").select("*").gte("date", from).lte("date", to);
    if (!isAdmin && profileId) checkinsQ = checkinsQ.eq("profile_id", profileId);
    const { data, error } = await checkinsQ;
    if (!error) checkins = data || [];
  }

  const workDays = daysBetween(from, to);
  const morningDone = (checkins || []).filter((c) => c.morning_at).length;
  const eveningDone = (checkins || []).filter((c) => c.evening_at).length;

  let clients = [];
  {
    const r = await supabase.from("clients").select("id, health, client_charged_count, last_contact_at, owner_id, executor_id, phase, updated_at");
    if (r.error) {
      const r2 = await supabase.from("clients").select("id, health, last_contact_at, owner_id, executor_id, phase, updated_at");
      clients = r2.data || [];
    } else {
      clients = r.data || [];
    }
  }
  let myClients = clients || [];
  if (!isAdmin && profileId) {
    myClients = myClients.filter((c) => c.owner_id === profileId || c.executor_id === profileId);
  }

  const greenPct = myClients.length
    ? (myClients.filter((c) => c.health === "verde").length / myClients.length) * 100
    : 0;
  const charged = myClients.reduce((s, c) => s + (c.client_charged_count || 0), 0);

  let libItems = [];
  {
    const { data, error } = await supabase
      .from("library_items")
      .select("id, created_at, is_champion")
      .gte("created_at", from)
      .lte("created_at", to + "T23:59:59");
    if (!error) libItems = data || [];
  }

  const creativeItems = scoped.filter((i) => (i.labels || []).includes("criativos") || false);
  const creativeOnTime = creativeItems.filter((i) => i.status === "done" && i.due_date && i.completed_at?.slice(0, 10) <= i.due_date);
  const firstTry = scoped.filter((i) => i.approved_first_try === true);

  const sales = await listSalesWeekly(from, to, isAdmin ? null : profileId).catch(() => []);

  return {
    goals: goalMap,
    period: { from, to, workDays },
    all: {
      tasks_on_time_pct: withDue.length ? Math.round((onTime.length / withDue.length) * 100) : null,
      overdue_avg: workDays ? overduePerDay / workDays : 0,
      checkin_morning_pct: workDays ? Math.round((morningDone / workDays) * 100) : null,
      checkin_evening_pct: workDays ? Math.round((eveningDone / workDays) * 100) : null,
    },
    accounts: {
      green_pct: Math.round(greenPct),
      client_charged: charged,
      no_contact_2d: myClients.filter((c) => {
        if (!c.last_contact_at) return true;
        const days = (Date.now() - new Date(c.last_contact_at).getTime()) / 86400000;
        return days > 2;
      }).length,
    },
    gustavo: {
      creative_on_time_pct: creativeItems.length ? Math.round((creativeOnTime.length / creativeItems.length) * 100) : null,
      first_try_pct: scoped.length ? Math.round((firstTry.length / scoped.length) * 100) : null,
      library_added: (libItems || []).length,
    },
    commercial: {
      sales_rows: sales,
      totals: sales.reduce((acc, r) => ({
        leads: acc.leads + (r.leads || 0),
        ligacoes: acc.ligacoes + (r.ligacoes || 0),
        calls_agendadas: acc.calls_agendadas + (r.calls_agendadas || 0),
        show_up: acc.show_up + (r.show_up || 0),
        fechamentos: acc.fechamentos + (r.fechamentos || 0),
        valor_fechado: acc.valor_fechado + Number(r.valor_fechado || 0),
      }), { leads: 0, ligacoes: 0, calls_agendadas: 0, show_up: 0, fechamentos: 0, valor_fechado: 0 }),
    },
  };
}