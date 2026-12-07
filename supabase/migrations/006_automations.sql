-- Portal Vesto v4 — Etapa 2: automações de quadro (estilo Monday)
--
-- Cron sugerido (pg_cron + pg_net, a cada minuto):
-- select cron.schedule(
--   'run-automations',
--   '* * * * *',
--   $$
--   select net.http_post(
--     url := 'https://PROJECT_REF.supabase.co/functions/v1/run-automations',
--     headers := jsonb_build_object(
--       'Content-Type', 'application/json',
--       'x-cron-secret', 'CRON_SECRET'
--     ),
--     body := '{}'::jsonb
--   );
--   $$
-- );

-- ─── Tabelas ─────────────────────────────────────────────────────────────────

create table if not exists public.board_automations (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.boards(id) on delete cascade,
  name text not null default 'Automação',
  trigger_type text not null check (trigger_type in (
    'item_created','status_changed','assignee_changed','due_changed',
    'due_arrives','overdue','column_changed'
  )),
  trigger_config jsonb not null default '{}'::jsonb,
  action_type text not null check (action_type in (
    'set_status','assign','move_group','move_board','create_item',
    'notify','set_due','add_comment','create_recurrence'
  )),
  action_config jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  position int not null default 0,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists board_automations_board_active_idx
  on public.board_automations (board_id, active, position)
  where active = true;

drop trigger if exists board_automations_updated_at on public.board_automations;
create trigger board_automations_updated_at
  before update on public.board_automations
  for each row execute function public.set_updated_at();

create table if not exists public.automation_events (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.boards(id) on delete cascade,
  item_id uuid references public.items(id) on delete cascade,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in (
    'pending','processing','done','failed','skipped'
  )),
  chain_depth int not null default 0,
  source_event_id uuid references public.automation_events(id) on delete set null,
  dedupe_key text,
  error text,
  processed_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists automation_events_dedupe_key_idx
  on public.automation_events (dedupe_key)
  where dedupe_key is not null;

create index if not exists automation_events_pending_idx
  on public.automation_events (created_at)
  where status = 'pending';

create table if not exists public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  automation_id uuid not null references public.board_automations(id) on delete cascade,
  event_id uuid references public.automation_events(id) on delete set null,
  item_id uuid references public.items(id) on delete set null,
  status text not null check (status in ('success','failed','skipped')),
  detail jsonb not null default '{}'::jsonb,
  error text,
  created_at timestamptz not null default now()
);

create index if not exists automation_runs_automation_idx
  on public.automation_runs (automation_id, created_at desc);

-- ─── Skip flag (ações da edge function não re-enfileiram) ────────────────────

create or replace function public.automation_should_skip_enqueue()
returns boolean
language sql
stable
as $$
  select coalesce(nullif(current_setting('vesto.skip_automation', true), ''), 'false') = 'true';
$$;

create or replace function public.automation_skip_on(p_on boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform set_config('vesto.skip_automation', case when p_on then 'true' else 'false' end, true);
end;
$$;

revoke all on function public.automation_skip_on(boolean) from public;
grant execute on function public.automation_skip_on(boolean) to service_role;

-- ─── Enfileirar eventos (items) ─────────────────────────────────────────────

create or replace function public.enqueue_automation_item_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  done_status text;
begin
  if public.automation_should_skip_enqueue() then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    insert into public.automation_events (board_id, item_id, event_type, payload)
    values (new.board_id, new.id, 'item_created', jsonb_build_object('status', new.status));
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.status is distinct from old.status then
      insert into public.automation_events (board_id, item_id, event_type, payload)
      values (
        new.board_id, new.id, 'status_changed',
        jsonb_build_object('from', old.status, 'to', new.status, 'title', new.title)
      );
    end if;

    if new.assignee_ids is distinct from old.assignee_ids then
      insert into public.automation_events (board_id, item_id, event_type, payload)
      values (
        new.board_id, new.id, 'assignee_changed',
        jsonb_build_object('from', to_jsonb(old.assignee_ids), 'to', to_jsonb(new.assignee_ids))
      );
    end if;

    if new.due_date is distinct from old.due_date then
      insert into public.automation_events (board_id, item_id, event_type, payload)
      values (
        new.board_id, new.id, 'due_changed',
        jsonb_build_object('from', old.due_date, 'to', new.due_date)
      );
    end if;

    done_status := public.board_done_status(new.board_id);
    if new.due_date is not null
       and new.due_date < current_date
       and new.status is distinct from done_status
       and (old.due_date is null or old.due_date >= current_date or old.status = done_status) then
      insert into public.automation_events (board_id, item_id, event_type, payload, dedupe_key)
      values (
        new.board_id, new.id, 'overdue',
        jsonb_build_object('due_date', new.due_date, 'status', new.status),
        'overdue:' || new.id::text || ':' || new.due_date::text
      )
      on conflict (dedupe_key) do nothing;
    end if;

    if new.due_date = current_date
       and new.status is distinct from done_status
       and (old.due_date is distinct from new.due_date) then
      insert into public.automation_events (board_id, item_id, event_type, payload, dedupe_key)
      values (
        new.board_id, new.id, 'due_arrives',
        jsonb_build_object('due_date', new.due_date),
        'due_arrives:' || new.id::text || ':' || new.due_date::text
      )
      on conflict (dedupe_key) do nothing;
    end if;

    return new;
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists items_automation_events on public.items;
create trigger items_automation_events
  after insert or update on public.items
  for each row execute function public.enqueue_automation_item_event();

-- ─── Enfileirar eventos (colunas custom) ─────────────────────────────────────

create or replace function public.enqueue_automation_value_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_board_id uuid;
  v_old jsonb;
  v_new jsonb;
begin
  if public.automation_should_skip_enqueue() then
    return coalesce(new, old);
  end if;

  if tg_op = 'DELETE' then
    select board_id into v_board_id from public.items where id = old.item_id;
    if v_board_id is null then return old; end if;
    v_old := old.value;
    v_new := null;
  else
    select board_id into v_board_id from public.items where id = new.item_id;
    if v_board_id is null then return coalesce(new, old); end if;
    v_new := new.value;
    v_old := case when tg_op = 'UPDATE' then old.value else null end;
  end if;

  if v_old is not distinct from v_new then
    return coalesce(new, old);
  end if;

  insert into public.automation_events (board_id, item_id, event_type, payload)
  values (
    v_board_id,
    coalesce(new.item_id, old.item_id),
    'column_changed',
    jsonb_build_object(
      'column_id', coalesce(new.column_id, old.column_id),
      'from', v_old,
      'to', v_new
    )
  );

  return coalesce(new, old);
end;
$$;

drop trigger if exists item_values_automation_events on public.item_values;
create trigger item_values_automation_events
  after insert or update or delete on public.item_values
  for each row execute function public.enqueue_automation_value_event();

-- ─── RLS ─────────────────────────────────────────────────────────────────────

alter table public.board_automations enable row level security;
alter table public.automation_events enable row level security;
alter table public.automation_runs enable row level security;

drop policy if exists board_automations_staff on public.board_automations;
create policy board_automations_staff on public.board_automations for all to authenticated
  using (public.is_staff())
  with check (public.is_staff());

drop policy if exists automation_runs_staff on public.automation_runs;
create policy automation_runs_staff on public.automation_runs for select to authenticated
  using (public.is_staff());

drop policy if exists automation_events_staff on public.automation_events;
create policy automation_events_staff on public.automation_events for select to authenticated
  using (public.is_staff());

grant select, insert, update, delete on public.board_automations to authenticated;
grant select on public.automation_runs to authenticated;
grant select on public.automation_events to authenticated;