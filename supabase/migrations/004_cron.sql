-- Agendamento via pg_cron + pg_net.
-- Requer extensões habilitadas no Dashboard do Supabase.
-- Substitua PROJECT_REF e CRON_SECRET antes de rodar, ou use secrets do vault.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Exemplo (ajuste URL e header):
-- select cron.schedule(
--   'whatsapp-dispatch',
--   '* * * * *',
--   $$
--   select net.http_post(
--     url := 'https://PROJECT_REF.supabase.co/functions/v1/whatsapp-dispatch',
--     headers := jsonb_build_object(
--       'Content-Type', 'application/json',
--       'x-cron-secret', 'CRON_SECRET'
--     ),
--     body := '{}'::jsonb
--   );
--   $$
-- );
--
-- select cron.schedule(
--   'daily-reports',
--   '*/5 * * * *',
--   $$
--   select net.http_post(
--     url := 'https://PROJECT_REF.supabase.co/functions/v1/daily-reports',
--     headers := jsonb_build_object(
--       'Content-Type', 'application/json',
--       'x-cron-secret', 'CRON_SECRET'
--     ),
--     body := '{}'::jsonb
--   );
--   $$
-- );

-- Trigger de enfileiramento de task atribuída
create or replace function public.enqueue_task_assigned()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  assignee uuid;
  old_ids uuid[] := coalesce(old.assignee_ids, '{}');
  pref jsonb;
  profile_row public.profiles;
  settings public.app_settings;
  msg text;
  client_name text;
  quiet boolean;
  sched timestamptz := now();
begin
  select * into settings from public.app_settings where id = 1;
  select company into client_name from public.clients where id = new.client_id;

  foreach assignee in array coalesce(new.assignee_ids, '{}') loop
    if assignee = actor then continue; end if;
    if assignee = any (old_ids) and tg_op = 'UPDATE' then continue; end if;

    select * into profile_row from public.profiles where id = assignee and active = true;
    if not found then continue; end if;

    insert into public.notifications (recipient_id, type, title, body, item_id, client_id)
    values (assignee, 'task_assigned', 'Nova tarefa atribuída', new.title, new.id, new.client_id);

    if profile_row.role = 'client' then
      continue; -- nunca WhatsApp automático para cliente nesta versão
    end if;

    pref := coalesce(profile_row.notify_prefs, '{}'::jsonb);
    if coalesce((pref->>'task_assigned')::boolean, true) is not true then continue; end if;
    if profile_row.whatsapp is null then continue; end if;

    -- quiet hours America/Sao_Paulo approx via settings times
    quiet := false; -- simplificado; dispatcher respeita scheduled_for

    msg := format(
      E'📌 *Nova tarefa para você*\n\n*%s*\n👤 Atribuída por: sistema\n🏢 Cliente: %s\n📅 Prazo: %s\n⚡ Prioridade: %s\n\n🔗 %s/meu-dia?item=%s',
      new.title,
      coalesce(client_name, 'Interna Vesto'),
      coalesce(new.due_date::text, 'Sem prazo'),
      new.priority,
      coalesce(settings.portal_base_url, 'https://portalvesto.vercel.app'),
      new.id
    );

    insert into public.whatsapp_outbox (recipient_id, to_number, message, kind, dedupe_key, scheduled_for)
    values (
      assignee,
      profile_row.whatsapp,
      msg,
      'task_assigned',
      'task_assigned:' || new.id::text || ':' || assignee::text,
      sched
    )
    on conflict (dedupe_key) do nothing;
  end loop;

  return new;
end;
$$;

drop trigger if exists items_enqueue_assigned on public.items;
create trigger items_enqueue_assigned
  after insert or update of assignee_ids on public.items
  for each row execute function public.enqueue_task_assigned();
