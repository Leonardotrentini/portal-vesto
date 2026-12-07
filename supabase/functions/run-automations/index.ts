import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

const MAX_DEPTH = 3;
const BATCH = 40;

function todaySP(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function addBusinessDays(from: string, days: number): string {
  const d = new Date(from + "T12:00:00");
  let left = Math.max(0, days);
  while (left > 0) {
    d.setDate(d.getDate() + 1);
    const wd = d.getDay();
    if (wd >= 1 && wd <= 5) left--;
  }
  return d.toISOString().slice(0, 10);
}

function jsonVal(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "object" && v !== null && "key" in (v as Record<string, unknown>)) {
    return String((v as Record<string, unknown>).key);
  }
  return JSON.stringify(v);
}

function matchTrigger(
  auto: { trigger_type: string; trigger_config: Record<string, unknown> },
  event: { event_type: string; payload: Record<string, unknown> },
  item: Record<string, unknown> | null,
): boolean {
  const cfg = auto.trigger_config || {};
  const p = event.payload || {};

  switch (auto.trigger_type) {
    case "item_created":
      return event.event_type === "item_created";
    case "status_changed": {
      if (event.event_type !== "status_changed") return false;
      const want = cfg.status as string | undefined;
      if (want && p.to !== want) return false;
      const titleContains = cfg.title_contains as string | undefined;
      if (titleContains && item && !String(item.title || "").includes(titleContains)) return false;
      return true;
    }
    case "assignee_changed":
      return event.event_type === "assignee_changed";
    case "due_changed":
      return event.event_type === "due_changed";
    case "due_arrives":
      return event.event_type === "due_arrives";
    case "overdue":
      return event.event_type === "overdue";
    case "column_changed": {
      if (event.event_type !== "column_changed") return false;
      if (cfg.column_id && p.column_id !== cfg.column_id) return false;
      const toWant = cfg.value ?? cfg.to;
      if (toWant !== undefined && jsonVal(p.to) !== String(toWant)) return false;
      return true;
    }
    default:
      return false;
  }
}

async function resolveProfileId(
  sb: ReturnType<typeof createClient>,
  mode: string,
  fixedId: string | undefined,
  item: Record<string, unknown>,
): Promise<string | null> {
  if (mode === "fixed" && fixedId) return fixedId;
  if (!item.client_id) return fixedId || null;
  const { data: client } = await sb.from("clients").select("owner_id,executor_id").eq("id", item.client_id).maybeSingle();
  if (!client) return fixedId || null;
  if (mode === "client_owner") return client.owner_id;
  if (mode === "client_executor") return client.executor_id;
  return fixedId || null;
}

async function withSkip<T>(sb: ReturnType<typeof createClient>, fn: () => Promise<T>): Promise<T> {
  await sb.rpc("automation_skip_on", { p_on: true });
  try {
    return await fn();
  } finally {
    await sb.rpc("automation_skip_on", { p_on: false });
  }
}

async function getDoneStatus(sb: ReturnType<typeof createClient>, boardId: string): Promise<string> {
  const { data } = await sb
    .from("board_columns")
    .select("settings")
    .eq("board_id", boardId)
    .eq("system_key", "status")
    .maybeSingle();
  const opts = (data?.settings as { options?: { key: string; is_done?: boolean }[] })?.options || [];
  const done = opts.find((o) => o.is_done);
  return done?.key || "done";
}

async function executeAction(
  sb: ReturnType<typeof createClient>,
  auto: { action_type: string; action_config: Record<string, unknown> },
  item: Record<string, unknown>,
  event: { id: string; chain_depth: number },
  depth: number,
): Promise<{ ok: boolean; detail?: Record<string, unknown>; error?: string }> {
  if (depth >= MAX_DEPTH) {
    return { ok: false, error: "Profundidade máxima de automação atingida" };
  }

  const cfg = auto.action_config || {};

  try {
    switch (auto.action_type) {
      case "set_status": {
        const status = cfg.status as string;
        if (!status) return { ok: false, error: "status ausente" };
        await withSkip(sb, () => sb.from("items").update({ status }).eq("id", item.id));
        return { ok: true, detail: { status } };
      }
      case "assign": {
        const profileId = await resolveProfileId(sb, String(cfg.mode || "fixed"), cfg.profile_id as string, item);
        if (!profileId) return { ok: false, error: "responsável não resolvido" };
        const mode = cfg.assign_mode as string;
        let ids = Array.isArray(item.assignee_ids) ? [...(item.assignee_ids as string[])] : [];
        if (mode === "replace") ids = [profileId];
        else if (!ids.includes(profileId)) ids.push(profileId);
        await withSkip(sb, () => sb.from("items").update({ assignee_ids: ids }).eq("id", item.id));
        return { ok: true, detail: { assignee_ids: ids } };
      }
      case "move_group": {
        const groupId = cfg.group_id as string;
        if (!groupId) return { ok: false, error: "group_id ausente" };
        await withSkip(sb, () => sb.from("items").update({ group_id: groupId }).eq("id", item.id));
        return { ok: true, detail: { group_id: groupId } };
      }
      case "move_board": {
        const boardId = cfg.board_id as string;
        if (!boardId) return { ok: false, error: "board_id ausente" };
        const patch: Record<string, unknown> = { board_id: boardId };
        if (cfg.group_id) patch.group_id = cfg.group_id;
        await withSkip(sb, () => sb.from("items").update(patch).eq("id", item.id));
        return { ok: true, detail: patch };
      }
      case "create_item": {
        const boardId = (cfg.board_id as string) || (item.board_id as string);
        const title = (cfg.title as string) || `Follow-up: ${item.title}`;
        const { data: created, error } = await withSkip(sb, async () => {
          return await sb.from("items").insert({
            board_id: boardId,
            group_id: (cfg.group_id as string) || item.group_id,
            title,
            status: (cfg.status as string) || "todo",
            priority: (cfg.priority as string) || item.priority || "media",
            client_id: item.client_id,
            visible_to_client: item.visible_to_client,
            assignee_ids: (cfg.assignee_ids as string[]) || item.assignee_ids || [],
            created_by: item.created_by,
          }).select("id").single();
        });
        if (error) return { ok: false, error: error.message };
        await sb.from("automation_events").insert({
          board_id: boardId,
          item_id: created!.id,
          event_type: "item_created",
          payload: { source_item_id: item.id },
          chain_depth: depth + 1,
          source_event_id: event.id,
        });
        return { ok: true, detail: { created_item_id: created!.id } };
      }
      case "notify": {
        const profileId = await resolveProfileId(sb, String(cfg.mode || "fixed"), cfg.profile_id as string, item);
        if (!profileId) return { ok: false, error: "destinatário não resolvido" };
        const title = (cfg.title as string) || "Automação do quadro";
        const body = (cfg.body as string) || String(item.title || "");
        await sb.from("notifications").insert({
          recipient_id: profileId,
          type: "automation",
          title,
          body,
          item_id: item.id,
          client_id: item.client_id,
        });

        const sendWa = cfg.whatsapp !== false;
        if (sendWa) {
          const { data: prof } = await sb.from("profiles").select("whatsapp,role,notify_prefs").eq("id", profileId).maybeSingle();
          if (prof?.whatsapp && prof.role !== "client") {
            const { data: settings } = await sb.from("app_settings").select("portal_base_url").eq("id", 1).maybeSingle();
            const base = settings?.portal_base_url || "https://portalvesto.vercel.app";
            const msg =
              (cfg.whatsapp_message as string) ||
              `🔔 *${title}*\n\n${body}\n\n🔗 ${base}/quadros/${item.board_id}?item=${item.id}`;
            const sched = (cfg.bypass_quiet_hours ? new Date() : new Date()).toISOString();
            await sb.from("whatsapp_outbox").upsert({
              recipient_id: profileId,
              to_number: prof.whatsapp,
              message: msg,
              kind: cfg.bypass_quiet_hours ? "automation_urgent" : "automation",
              dedupe_key: `automation:${event.id}:${profileId}`,
              scheduled_for: sched,
              status: "pending",
            }, { onConflict: "dedupe_key" });
          }
        }
        return { ok: true, detail: { recipient_id: profileId } };
      }
      case "set_due": {
        const days = Number(cfg.business_days ?? 1);
        const base = (item.due_date as string) || todaySP();
        const due = addBusinessDays(base, days);
        await withSkip(sb, () => sb.from("items").update({ due_date: due }).eq("id", item.id));
        return { ok: true, detail: { due_date: due } };
      }
      case "add_comment": {
        const body = (cfg.body as string) || "Atualização automática.";
        await sb.from("item_updates").insert({
          item_id: item.id,
          author_id: null,
          kind: "activity",
          body,
        });
        return { ok: true, detail: { body } };
      }
      case "create_recurrence": {
        const { data: template, error: tErr } = await withSkip(sb, () =>
          sb.from("items").update({ archived: true }).eq("id", item.id).select().single()
        );
        if (tErr) return { ok: false, error: tErr.message };
        const rule = (cfg.rule as string) || "daily";
        const { data: rec, error: rErr } = await sb.from("item_recurrences").insert({
          template_item_id: template!.id,
          rule,
          weekdays: (cfg.weekdays as number[]) || [1, 2, 3, 4, 5],
          due_time: (cfg.due_time as string) || "09:00",
          start_date: todaySP(),
          end_date: null,
          active: true,
          created_by: item.created_by,
        }).select().single();
        if (rErr) return { ok: false, error: rErr.message };

        const occTitle = (cfg.occurrence_title as string) || item.title;
        const { data: occ } = await withSkip(sb, () =>
          sb.from("items").insert({
            board_id: item.board_id,
            group_id: item.group_id,
            title: occTitle,
            status: "todo",
            priority: item.priority || "media",
            assignee_ids: item.assignee_ids || [],
            due_date: todaySP(),
            client_id: item.client_id,
            visible_to_client: item.visible_to_client,
            created_by: item.created_by,
            recurrence_id: rec!.id,
          }).select("id").single()
        );
        await sb.from("item_recurrences").update({ last_generated_for: todaySP() }).eq("id", rec!.id);
        return { ok: true, detail: { recurrence_id: rec!.id, occurrence_id: occ?.id } };
      }
      default:
        return { ok: false, error: `ação desconhecida: ${auto.action_type}` };
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

async function scanDueEvents(sb: ReturnType<typeof createClient>, dateStr: string) {
  const { data: items } = await sb
    .from("items")
    .select("id,board_id,due_date,status")
    .eq("archived", false)
    .eq("due_date", dateStr)
    .limit(200);

  for (const it of items || []) {
    const doneKey = await getDoneStatus(sb, it.board_id);
    if (it.status === doneKey) continue;
    await sb.from("automation_events").upsert({
      board_id: it.board_id,
      item_id: it.id,
      event_type: "due_arrives",
      payload: { due_date: it.due_date },
      dedupe_key: `due_arrives:${it.id}:${dateStr}`,
      status: "pending",
    }, { onConflict: "dedupe_key", ignoreDuplicates: true });
  }

  const { data: overdue } = await sb
    .from("items")
    .select("id,board_id,due_date,status")
    .eq("archived", false)
    .lt("due_date", dateStr)
    .limit(200);

  for (const it of overdue || []) {
    const doneKey = await getDoneStatus(sb, it.board_id);
    if (it.status === doneKey) continue;
    await sb.from("automation_events").upsert({
      board_id: it.board_id,
      item_id: it.id,
      event_type: "overdue",
      payload: { due_date: it.due_date },
      dedupe_key: `overdue:${it.id}:${it.due_date}`,
      status: "pending",
    }, { onConflict: "dedupe_key", ignoreDuplicates: true });
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const cronSecret = Deno.env.get("CRON_SECRET");
  const header = req.headers.get("x-cron-secret");
  const auth = req.headers.get("Authorization");
  if (cronSecret && header !== cronSecret && !auth) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: cors });
  }

  const sb = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const dateStr = todaySP();
  await scanDueEvents(sb, dateStr);

  const { data: events, error: evErr } = await sb
    .from("automation_events")
    .select("*")
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(BATCH);

  if (evErr) {
    return new Response(JSON.stringify({ error: evErr.message }), { status: 500, headers: cors });
  }

  let processed = 0;
  let actionsRun = 0;

  for (const event of events || []) {
    const { data: claimed } = await sb
      .from("automation_events")
      .update({ status: "processing" })
      .eq("id", event.id)
      .eq("status", "pending")
      .select()
      .maybeSingle();

    if (!claimed) continue;

    let item: Record<string, unknown> | null = null;
    if (event.item_id) {
      const { data } = await sb.from("items").select("*").eq("id", event.item_id).maybeSingle();
      item = data;
    }

    if (!item && event.item_id) {
      await sb.from("automation_events").update({
        status: "skipped",
        processed_at: new Date().toISOString(),
        error: "Item não encontrado",
      }).eq("id", event.id);
      processed++;
      continue;
    }

    const depth = Math.max(event.chain_depth || 0, 0);
    if (depth >= MAX_DEPTH) {
      await sb.from("automation_events").update({
        status: "skipped",
        processed_at: new Date().toISOString(),
        error: "Profundidade máxima",
      }).eq("id", event.id);
      processed++;
      continue;
    }

    const { data: automations } = await sb
      .from("board_automations")
      .select("*")
      .eq("board_id", event.board_id)
      .eq("active", true)
      .order("position");

    let hadMatch = false;
    let hadFailure = false;

    for (const auto of automations || []) {
      if (!matchTrigger(auto, event, item)) continue;
      hadMatch = true;
      const result = await executeAction(sb, auto, item!, event, depth);
      actionsRun++;
      await sb.from("automation_runs").insert({
        automation_id: auto.id,
        event_id: event.id,
        item_id: item?.id,
        status: result.ok ? "success" : "failed",
        detail: result.detail || {},
        error: result.error || null,
      });
      if (!result.ok) hadFailure = true;
    }

    await sb.from("automation_events").update({
      status: hadFailure ? "failed" : hadMatch ? "done" : "skipped",
      processed_at: new Date().toISOString(),
      error: hadFailure ? "Uma ou mais ações falharam" : hadMatch ? null : "Nenhuma automação correspondente",
    }).eq("id", event.id);

    processed++;
  }

  return new Response(JSON.stringify({
    ok: true,
    date: dateStr,
    events_processed: processed,
    actions_run: actionsRun,
  }), {
    headers: { ...cors, "Content-Type": "application/json" },
  });
});