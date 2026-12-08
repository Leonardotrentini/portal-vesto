import pg from "pg";
import { readFileSync, existsSync } from "fs";
import { join } from "path";

const FALLBACK_SQL = `
create or replace function public._notify_profile(
  p_recipient_id uuid, p_type text, p_title text, p_body text,
  p_item_id uuid default null, p_client_id uuid default null
) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_recipient_id is null then return; end if;
  insert into public.notifications (recipient_id, type, title, body, item_id, client_id)
  values (p_recipient_id, p_type, p_title, p_body, p_item_id, p_client_id);
end; $$;

create or replace function public._whatsapp_staff(
  p_recipient_id uuid, p_message text, p_kind text, p_dedupe text
) returns void language plpgsql security definer set search_path = public as $$
declare v_whatsapp text; v_role text;
begin
  if p_recipient_id is null then return; end if;
  select whatsapp, role into v_whatsapp, v_role from public.profiles where id = p_recipient_id;
  if v_whatsapp is null or v_role = 'client' then return; end if;
  insert into public.whatsapp_outbox (recipient_id, to_number, message, kind, dedupe_key, scheduled_for, status)
  values (p_recipient_id, v_whatsapp, p_message, p_kind, p_dedupe, now(), 'pending')
  on conflict (dedupe_key) do nothing;
end; $$;

create or replace function public.notify_item_assignees(
  p_item_id uuid, p_assignee_ids uuid[] default null, p_reason text default 'assign'
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_item public.items%rowtype; v_base text; v_ids uuid[]; v_id uuid;
  v_title text; v_body text; v_msg text; v_prio text; v_status text; v_due text; v_count int := 0;
begin
  if not public.is_staff() then raise exception 'Sem permissão'; end if;
  select * into v_item from public.items where id = p_item_id;
  if not found then raise exception 'Item não encontrado'; end if;
  v_ids := coalesce(nullif(p_assignee_ids, '{}'::uuid[]), coalesce(v_item.assignee_ids, '{}'::uuid[]));
  if v_ids is null or array_length(v_ids, 1) is null then
    return jsonb_build_object('notified', 0);
  end if;
  select coalesce(portal_base_url, 'https://portalvesto.vercel.app') into v_base from public.app_settings where id = 1;
  v_prio := case v_item.priority when 'urgente' then 'Urgente' when 'alta' then 'Alta' when 'baixa' then 'Baixa' else 'Média' end;
  v_status := case v_item.status when 'doing' then 'Em Andamento' when 'waiting' then 'Aguardando Cliente' when 'review' then 'Em Revisão' when 'done' then 'Concluído' else 'A Fazer' end;
  v_due := case when v_item.due_date is null then 'sem prazo' else to_char(v_item.due_date, 'DD/MM/YYYY') end;
  if p_reason = 'due_change' then
    v_title := 'Prazo atualizado'; v_body := format('%s · prazo %s', v_item.title, v_due);
    v_msg := format(E'📅 *Prazo atualizado — Portal Vesto*\\n\\n*Tarefa:* %s\\n*Prazo:* %s\\n*Prioridade:* %s\\n*Status:* %s\\n\\n🔗 %s/meu-dia', v_item.title, v_due, v_prio, v_status, v_base);
  else
    v_title := 'Nova tarefa atribuída'; v_body := format('%s · prazo %s', v_item.title, v_due);
    v_msg := format(E'📋 *Nova tarefa — Portal Vesto*\\n\\n*Tarefa:* %s\\n*Prazo:* %s\\n*Prioridade:* %s\\n*Status:* %s\\n\\n🔗 %s/meu-dia', v_item.title, v_due, v_prio, v_status, v_base);
  end if;
  foreach v_id in array v_ids loop
    if v_id is null then continue; end if;
    perform public._notify_profile(v_id, 'task_assigned', v_title, v_body, v_item.id, v_item.client_id);
    perform public._whatsapp_staff(v_id, v_msg, case when p_reason = 'due_change' then 'task_due' else 'task_assigned' end, format('task:%s:%s:%s:%s', p_reason, p_item_id, v_id, to_char(now(), 'YYYYMMDDHH24MI')));
    v_count := v_count + 1;
  end loop;
  return jsonb_build_object('notified', v_count, 'reason', p_reason);
end; $$;

grant execute on function public.notify_item_assignees(uuid, uuid[], text) to authenticated;

create or replace function public.enqueue_task_assigned()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  assignee uuid; old_ids uuid[] := coalesce(old.assignee_ids, '{}'::uuid[]);
  profile_row public.profiles%rowtype; client_name text; settings public.app_settings%rowtype; msg text;
begin
  if tg_op = 'UPDATE' and new.assignee_ids is not distinct from old.assignee_ids then return new; end if;
  select * into settings from public.app_settings where id = 1;
  if new.client_id is not null then select company into client_name from public.clients where id = new.client_id; end if;
  foreach assignee in array coalesce(new.assignee_ids, '{}') loop
    if assignee is null then continue; end if;
    if tg_op = 'UPDATE' and assignee = any (old_ids) then continue; end if;
    select * into profile_row from public.profiles where id = assignee and active = true;
    if not found then continue; end if;
    perform public._notify_profile(assignee, 'task_assigned', 'Nova tarefa atribuída', new.title, new.id, new.client_id);
    if profile_row.role = 'client' or profile_row.whatsapp is null then continue; end if;
    msg := format(E'📋 *Nova tarefa — Portal Vesto*\\n\\n*Tarefa:* %s\\n🏢 Cliente: %s\\n📅 Prazo: %s\\n⚡ Prioridade: %s\\n\\n🔗 %s/meu-dia',
      new.title, coalesce(client_name, 'Interna Vesto'), coalesce(to_char(new.due_date, 'DD/MM/YYYY'), 'Sem prazo'), new.priority,
      coalesce(settings.portal_base_url, 'https://portalvesto.vercel.app'));
    perform public._whatsapp_staff(assignee, msg, 'task_assigned', format('task_assigned:%s:%s:%s', new.id, assignee, to_char(now(), 'YYYYMMDDHH24MI')));
  end loop;
  return new;
end; $$;

drop trigger if exists items_enqueue_assigned on public.items;
create trigger items_enqueue_assigned after insert or update of assignee_ids on public.items
  for each row execute function public.enqueue_task_assigned();

create or replace function public.enqueue_task_due_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare assignee uuid; settings public.app_settings%rowtype; msg text; due_txt text;
begin
  if new.due_date is not distinct from old.due_date then return new; end if;
  select * into settings from public.app_settings where id = 1;
  due_txt := coalesce(to_char(new.due_date, 'DD/MM/YYYY'), 'sem prazo');
  msg := format(E'📅 *Prazo atualizado — Portal Vesto*\\n\\n*Tarefa:* %s\\n*Prazo:* %s\\n\\n🔗 %s/meu-dia',
    new.title, due_txt, coalesce(settings.portal_base_url, 'https://portalvesto.vercel.app'));
  foreach assignee in array coalesce(new.assignee_ids, '{}') loop
    if assignee is null then continue; end if;
    perform public._notify_profile(assignee, 'task_due', 'Prazo atualizado', new.title || ' · ' || due_txt, new.id, new.client_id);
    perform public._whatsapp_staff(assignee, msg, 'task_due', format('task_due:%s:%s:%s', new.id, assignee, to_char(now(), 'YYYYMMDDHH24MI')));
  end loop;
  return new;
end; $$;

drop trigger if exists items_enqueue_due on public.items;
create trigger items_enqueue_due after update of due_date on public.items
  for each row execute function public.enqueue_task_due_change();

update public.profiles set whatsapp = '5545999049134' where lower(email) = 'leo@vesto.com';
update public.profiles set whatsapp = '554598519097' where lower(email) = 'gutinho@vesto.com';
update public.profiles set whatsapp = '554896928657' where lower(email) = 'raul@vesto.com';

update public.integration_settings
set whatsapp_config = coalesce(whatsapp_config, '{}'::jsonb) || jsonb_build_object('from_number', '554599061907', 'from_label', '45 9906-1907'),
    updated_at = now()
where id = 1;
`;

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const secret = process.env.CRON_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const auth = req.headers.authorization || "";
  const cron = req.headers["x-cron-secret"];
  const ok = (secret && cron === secret) || (secret && auth === `Bearer ${secret}`);
  if (!ok) return res.status(401).json({ error: "Unauthorized" });

  const connectionString = process.env.DATABASE_POOLER_URL || process.env.DATABASE_URL;
  if (!connectionString) return res.status(500).json({ error: "DATABASE_URL ausente" });

  let sql = FALLBACK_SQL;
  const filePath = join(process.cwd(), "supabase", "APPLY-TASK-NOTIFY.sql");
  if (existsSync(filePath)) {
    try { sql = readFileSync(filePath, "utf8"); } catch { /* use fallback */ }
  }

  const client = new pg.Client({
    connectionString,
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 25000,
  });

  try {
    await client.connect();
    await client.query(sql);
    const phones = await client.query(
      `select name, email, whatsapp from public.profiles where role in ('admin','team') order by name`,
    );
    const integ = await client.query(
      `select whatsapp_enabled, whatsapp_provider, whatsapp_config from public.integration_settings where id = 1`,
    );
    return res.status(200).json({ ok: true, phones: phones.rows, integration: integ.rows[0] });
  } catch (e) {
    return res.status(500).json({ error: e.message, code: e.code });
  } finally {
    try { await client.end(); } catch { /* */ }
  }
}
