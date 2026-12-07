-- Portal Vesto v3 — schema relacional com RLS
-- Idempotente onde possível. Requer pgcrypto/gen_random_uuid (Supabase já tem).

create extension if not exists "pgcrypto";

-- ─── Helpers: updated_at ─────────────────────────────────────────────────────
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ─── Enums ───────────────────────────────────────────────────────────────────
do $$ begin
  create type public.user_role as enum ('admin','team','client');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.board_visibility as enum ('private','team','custom');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.column_type as enum (
    'status','person','date','datetime','priority','client','label',
    'text','long_text','number','dropdown','link','file','checkbox'
  );
exception when duplicate_object then null;
end $$;

-- ─── Profiles ────────────────────────────────────────────────────────────────
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique not null,
  name text not null,
  role public.user_role not null,
  client_id uuid null,
  whatsapp text null,
  avatar_color text default '#c4a962',
  job_title text null,
  active boolean not null default true,
  must_change_password boolean not null default false,
  notify_prefs jsonb not null default '{
     "task_assigned": true,
     "task_due_today": true,
     "task_overdue": true,
     "morning_personal": true,
     "receives_morning_report": false,
     "receives_closing_report": false
  }'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

drop trigger if exists profiles_updated_at on public.profiles;
create trigger profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ─── Auth helpers (security definer, avoid RLS recursion) ────────────────────
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin' and p.active = true
  );
$$;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role in ('admin','team') and p.active = true
  );
$$;

create or replace function public.my_client_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select p.client_id from public.profiles p where p.id = auth.uid() limit 1;
$$;

create or replace function public.my_role()
returns public.user_role
language sql
stable
security definer
set search_path = public
as $$
  select p.role from public.profiles p where p.id = auth.uid() limit 1;
$$;

-- ─── Clients ─────────────────────────────────────────────────────────────────
create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  legacy_id text unique,
  name text not null,
  company text not null,
  logo_path text,
  nicho text,
  login_email text,
  bm text,
  pixel text,
  orcamento_mensal numeric,
  drive_link text,
  instagram text,
  catalogo jsonb default '{"type":"link","value":"","fileName":""}'::jsonb,
  vendedores jsonb default '[]'::jsonb,
  notes text,
  owner_id uuid references public.profiles(id),
  executor_id uuid references public.profiles(id),
  phase text not null default 'rotina'
    check (phase in ('onboarding','raio_x','implementacao','rotina','pausado','encerrado')),
  health text not null default 'verde'
    check (health in ('verde','amarelo','vermelho')),
  health_note text,
  health_updated_at timestamptz,
  last_contact_at timestamptz,
  client_charged_count int not null default 0,
  active boolean not null default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- FK profiles.client_id → clients (após clients existir)
do $$ begin
  alter table public.profiles
    add constraint profiles_client_id_fkey
    foreign key (client_id) references public.clients(id) on delete set null;
exception when duplicate_object then null;
end $$;

drop trigger if exists clients_updated_at on public.clients;
create trigger clients_updated_at
  before update on public.clients
  for each row execute function public.set_updated_at();

create table if not exists public.client_touchpoints (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  author_id uuid references public.profiles(id),
  kind text not null check (kind in ('alerta_anomalia','pedido_feedback','report','reuniao','mensagem','cliente_cobrou')),
  note text,
  created_at timestamptz default now()
);

create or replace function public.on_client_touchpoint()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.clients
  set last_contact_at = new.created_at,
      client_charged_count = case
        when new.kind = 'cliente_cobrou' then client_charged_count + 1
        else client_charged_count
      end,
      updated_at = now()
  where id = new.client_id;
  return new;
end;
$$;

drop trigger if exists client_touchpoints_after_insert on public.client_touchpoints;
create trigger client_touchpoints_after_insert
  after insert on public.client_touchpoints
  for each row execute function public.on_client_touchpoint();

-- View segura para o cliente (sem notes internas)
create or replace view public.client_self_view
with (security_invoker = true)
as
select
  id, name, company, logo_path, nicho, login_email, bm, pixel,
  orcamento_mensal, drive_link, instagram, catalogo, vendedores,
  owner_id, executor_id, phase, health, health_note, last_contact_at,
  active, created_at, updated_at
from public.clients
where id = public.my_client_id();

-- ─── Boards ──────────────────────────────────────────────────────────────────
create table if not exists public.boards (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  icon text default 'LayoutDashboard',
  color text default '#c4a962',
  owner_id uuid not null references public.profiles(id),
  visibility public.board_visibility not null default 'team',
  kind text not null default 'custom' check (kind in ('custom','client','personal','template')),
  client_id uuid references public.clients(id) on delete cascade,
  position int default 0,
  archived boolean default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

drop trigger if exists boards_updated_at on public.boards;
create trigger boards_updated_at
  before update on public.boards
  for each row execute function public.set_updated_at();

create table if not exists public.board_members (
  board_id uuid references public.boards(id) on delete cascade,
  profile_id uuid references public.profiles(id) on delete cascade,
  can_edit boolean default true,
  primary key (board_id, profile_id)
);

create table if not exists public.board_groups (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.boards(id) on delete cascade,
  name text not null,
  color text default '#c4a962',
  position int default 0,
  collapsed boolean default false
);

create table if not exists public.board_columns (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.boards(id) on delete cascade,
  title text not null,
  type public.column_type not null,
  settings jsonb not null default '{}'::jsonb,
  system_key text null,
  position int default 0,
  width int default 160,
  hidden boolean default false
);

create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  legacy_id text unique,
  board_id uuid not null references public.boards(id) on delete cascade,
  group_id uuid references public.board_groups(id) on delete set null,
  parent_item_id uuid references public.items(id) on delete cascade,
  title text not null,
  description text,
  instructions text,
  reference_link text,
  status text not null default 'todo',
  priority text not null default 'media' check (priority in ('urgente','alta','media','baixa')),
  assignee_ids uuid[] not null default '{}',
  due_date date,
  due_time time,
  client_id uuid references public.clients(id) on delete set null,
  visible_to_client boolean not null default false,
  labels text[] default '{}',
  position double precision default 0,
  created_by uuid references public.profiles(id),
  completed_at timestamptz,
  completed_by uuid references public.profiles(id),
  archived boolean default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create index if not exists items_assignee_ids_gin on public.items using gin (assignee_ids);
create index if not exists items_due_date_idx on public.items (due_date);
create index if not exists items_client_id_idx on public.items (client_id);
create index if not exists items_board_group_pos_idx on public.items (board_id, group_id, position);

drop trigger if exists items_updated_at on public.items;
create trigger items_updated_at
  before update on public.items
  for each row execute function public.set_updated_at();

create table if not exists public.item_values (
  item_id uuid references public.items(id) on delete cascade,
  column_id uuid references public.board_columns(id) on delete cascade,
  value jsonb,
  primary key (item_id, column_id)
);

create table if not exists public.item_updates (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items(id) on delete cascade,
  author_id uuid references public.profiles(id),
  kind text not null default 'comment' check (kind in ('comment','activity')),
  body text not null,
  created_at timestamptz default now()
);

create table if not exists public.item_files (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items(id) on delete cascade,
  storage_path text not null,
  file_name text not null,
  size_bytes bigint,
  uploaded_by uuid references public.profiles(id),
  created_at timestamptz default now()
);

create table if not exists public.board_views (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.boards(id) on delete cascade,
  name text not null,
  type text not null check (type in ('table','kanban','calendar')),
  config jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles(id),
  position int default 0
);

-- Status "done" helper: option with is_done true, default 'done'
create or replace function public.board_done_status(p_board_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v text;
begin
  select opt->>'key' into v
  from public.board_columns bc,
       lateral jsonb_array_elements(coalesce(bc.settings->'options','[]'::jsonb)) opt
  where bc.board_id = p_board_id
    and bc.system_key = 'status'
    and (opt->>'is_done')::boolean is true
  limit 1;
  return coalesce(v, 'done');
end;
$$;

create or replace function public.on_items_completed_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  done_status text;
  actor uuid := auth.uid();
begin
  done_status := public.board_done_status(new.board_id);
  if tg_op = 'INSERT' then
    if new.status = done_status then
      new.completed_at := coalesce(new.completed_at, now());
      new.completed_by := coalesce(new.completed_by, actor);
    end if;
    return new;
  end if;

  if old.status is distinct from new.status then
    if new.status = done_status and old.status is distinct from done_status then
      new.completed_at := now();
      new.completed_by := actor;
    elsif old.status = done_status and new.status is distinct from done_status then
      new.completed_at := null;
      new.completed_by := null;
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.on_items_activity_log()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    insert into public.item_updates (item_id, author_id, kind, body)
    values (new.id, actor, 'activity', 'Item criado');
    return new;
  end if;

  if old.status is distinct from new.status then
    insert into public.item_updates (item_id, author_id, kind, body)
    values (new.id, actor, 'activity', format('Status: %s → %s', old.status, new.status));
  end if;
  if old.assignee_ids is distinct from new.assignee_ids then
    insert into public.item_updates (item_id, author_id, kind, body)
    values (new.id, actor, 'activity', 'Responsáveis atualizados');
  end if;
  if old.due_date is distinct from new.due_date or old.due_time is distinct from new.due_time then
    insert into public.item_updates (item_id, author_id, kind, body)
    values (new.id, actor, 'activity', 'Prazo atualizado');
  end if;
  return new;
end;
$$;

drop trigger if exists items_activity_bi on public.items;
drop trigger if exists items_completed_bi on public.items;
create trigger items_completed_bi
  before insert or update on public.items
  for each row execute function public.on_items_completed_fields();

drop trigger if exists items_activity_ai on public.items;
create trigger items_activity_ai
  after insert or update on public.items
  for each row execute function public.on_items_activity_log();

-- ─── Reports / notes ─────────────────────────────────────────────────────────
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  legacy_id text unique,
  client_id uuid not null references public.clients(id) on delete cascade,
  month int not null,
  year int not null,
  title text,
  link text,
  storage_path text,
  file_name text,
  notes text,
  created_by uuid references public.profiles(id),
  created_at timestamptz default now()
);

create table if not exists public.personal_notes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  text text not null,
  pinned boolean default false,
  created_at timestamptz default now()
);

-- ─── Notifications / WhatsApp / settings ─────────────────────────────────────
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  type text not null,
  title text not null,
  body text,
  item_id uuid references public.items(id) on delete cascade,
  client_id uuid references public.clients(id) on delete cascade,
  read_at timestamptz,
  created_at timestamptz default now()
);

create table if not exists public.whatsapp_outbox (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid references public.profiles(id) on delete set null,
  to_number text not null,
  message text not null,
  kind text not null,
  dedupe_key text unique,
  status text not null default 'pending' check (status in ('pending','sending','sent','failed','skipped')),
  attempts int not null default 0,
  last_error text,
  scheduled_for timestamptz not null default now(),
  sent_at timestamptz,
  created_at timestamptz default now()
);

create table if not exists public.app_settings (
  id int primary key default 1 check (id = 1),
  morning_report_time time not null default '08:00',
  closing_report_time time not null default '18:00',
  report_days int[] not null default '{1,2,3,4,5}',
  quiet_hours_start time not null default '21:00',
  quiet_hours_end time not null default '07:30',
  team_can_see_general_panel boolean not null default true,
  portal_base_url text not null default 'https://portalvesto.vercel.app',
  updated_at timestamptz default now()
);

insert into public.app_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.integration_settings (
  id int primary key default 1 check (id = 1),
  whatsapp_provider text not null default 'evolution'
    check (whatsapp_provider in ('evolution','zapi','webhook','disabled')),
  whatsapp_config jsonb not null default '{}'::jsonb,
  whatsapp_enabled boolean not null default false,
  updated_at timestamptz default now()
);

insert into public.integration_settings (id) values (1) on conflict (id) do nothing;

-- Backup table for legacy JSON (no anon/auth access)
create table if not exists public.portal_storage_backup (
  key text not null,
  value jsonb not null default '{}'::jsonb,
  backed_up_at timestamptz not null default now(),
  primary key (key, backed_up_at)
);

-- ─── Board access helpers ────────────────────────────────────────────────────
create or replace function public.can_read_board(p_board_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin()
    or exists (
      select 1 from public.boards b
      where b.id = p_board_id
        and (
          b.owner_id = auth.uid()
          or b.visibility = 'team' and public.is_staff()
          or exists (
            select 1 from public.board_members m
            where m.board_id = b.id and m.profile_id = auth.uid()
          )
        )
    );
$$;

create or replace function public.can_edit_board(p_board_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin()
    or exists (
      select 1 from public.boards b
      where b.id = p_board_id
        and (
          b.owner_id = auth.uid()
          or exists (
            select 1 from public.board_members m
            where m.board_id = b.id and m.profile_id = auth.uid() and m.can_edit = true
          )
        )
    );
$$;

create or replace function public.can_read_item(p_item public.items)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_admin()
    or public.can_read_board(p_item.board_id)
    or (auth.uid() = any (p_item.assignee_ids))
    or (
      public.my_role() = 'client'
      and p_item.client_id = public.my_client_id()
      and p_item.visible_to_client = true
    );
$$;

-- ─── RLS ─────────────────────────────────────────────────────────────────────
alter table public.profiles enable row level security;
alter table public.clients enable row level security;
alter table public.client_touchpoints enable row level security;
alter table public.boards enable row level security;
alter table public.board_members enable row level security;
alter table public.board_groups enable row level security;
alter table public.board_columns enable row level security;
alter table public.items enable row level security;
alter table public.item_values enable row level security;
alter table public.item_updates enable row level security;
alter table public.item_files enable row level security;
alter table public.board_views enable row level security;
alter table public.reports enable row level security;
alter table public.personal_notes enable row level security;
alter table public.notifications enable row level security;
alter table public.whatsapp_outbox enable row level security;
alter table public.app_settings enable row level security;
alter table public.integration_settings enable row level security;
alter table public.portal_storage_backup enable row level security;

-- Lock down legacy portal_storage: remove anon/authenticated access
drop policy if exists "portal_storage_anon_all" on public.portal_storage;
alter table public.portal_storage enable row level security;
-- no policies for anon/authenticated → only service_role

-- profiles
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (
    public.is_admin()
    or id = auth.uid()
    or (public.is_staff() and role in ('admin','team'))
  );

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (public.is_admin() or id = auth.uid())
  with check (
    public.is_admin()
    or (
      id = auth.uid()
      -- self-edit limited fields enforced in app; role/active changes blocked by trigger below
    )
  );

-- profiles insert: sem policy para authenticated → só service_role / Edge Functions



create or replace function public.protect_profile_self_update()
returns trigger
language plpgsql
as $$
begin
  if public.is_admin() then
    return new;
  end if;
  if auth.uid() = old.id then
    new.role := old.role;
    new.active := old.active;
    new.client_id := old.client_id;
    new.email := old.email;
    new.must_change_password := case
      when new.must_change_password = false and old.must_change_password = true then false
      else old.must_change_password
    end;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_protect_self on public.profiles;
create trigger profiles_protect_self
  before update on public.profiles
  for each row execute function public.protect_profile_self_update();

-- clients
drop policy if exists clients_admin_all on public.clients;
create policy clients_admin_all on public.clients for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists clients_staff_select on public.clients;
create policy clients_staff_select on public.clients for select to authenticated
  using (public.is_staff());

drop policy if exists clients_staff_update on public.clients;
create policy clients_staff_update on public.clients for update to authenticated
  using (
    public.is_staff()
    and (owner_id = auth.uid() or executor_id = auth.uid() or public.is_admin())
  )
  with check (
    public.is_staff()
    and (owner_id = auth.uid() or executor_id = auth.uid() or public.is_admin())
  );

drop policy if exists clients_client_select on public.clients;
create policy clients_client_select on public.clients for select to authenticated
  using (id = public.my_client_id());

-- client_touchpoints
drop policy if exists touchpoints_admin on public.client_touchpoints;
create policy touchpoints_admin on public.client_touchpoints for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists touchpoints_staff on public.client_touchpoints;
create policy touchpoints_staff on public.client_touchpoints for select to authenticated
  using (public.is_staff());

drop policy if exists touchpoints_staff_insert on public.client_touchpoints;
create policy touchpoints_staff_insert on public.client_touchpoints for insert to authenticated
  with check (public.is_staff());

-- boards
drop policy if exists boards_admin on public.boards;
create policy boards_admin on public.boards for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists boards_staff_select on public.boards;
create policy boards_staff_select on public.boards for select to authenticated
  using (public.can_read_board(id));

drop policy if exists boards_staff_write on public.boards;
create policy boards_staff_write on public.boards for insert to authenticated
  with check (public.is_staff() and owner_id = auth.uid());

drop policy if exists boards_staff_update on public.boards;
create policy boards_staff_update on public.boards for update to authenticated
  using (public.can_edit_board(id))
  with check (public.can_edit_board(id));

drop policy if exists boards_staff_delete on public.boards;
create policy boards_staff_delete on public.boards for delete to authenticated
  using (public.is_admin() or owner_id = auth.uid());

-- board_members / groups / columns / views
drop policy if exists board_members_access on public.board_members;
create policy board_members_access on public.board_members for all to authenticated
  using (public.is_admin() or public.can_read_board(board_id))
  with check (public.is_admin() or public.can_edit_board(board_id));

drop policy if exists board_groups_access on public.board_groups;
create policy board_groups_access on public.board_groups for all to authenticated
  using (public.is_admin() or public.can_read_board(board_id))
  with check (public.is_admin() or public.can_edit_board(board_id));

drop policy if exists board_columns_access on public.board_columns;
create policy board_columns_access on public.board_columns for all to authenticated
  using (public.is_admin() or public.can_read_board(board_id))
  with check (public.is_admin() or public.can_edit_board(board_id));

drop policy if exists board_views_access on public.board_views;
create policy board_views_access on public.board_views for all to authenticated
  using (public.is_admin() or public.can_read_board(board_id))
  with check (public.is_admin() or public.can_edit_board(board_id));

-- items
drop policy if exists items_select on public.items;
create policy items_select on public.items for select to authenticated
  using (public.can_read_item(items));

drop policy if exists items_insert on public.items;
create policy items_insert on public.items for insert to authenticated
  with check (public.is_admin() or public.can_edit_board(board_id));

drop policy if exists items_update on public.items;
create policy items_update on public.items for update to authenticated
  using (
    public.is_admin()
    or public.can_edit_board(board_id)
    or (
      public.my_role() = 'client'
      and client_id = public.my_client_id()
      and visible_to_client = true
      and auth.uid() = any (assignee_ids)
    )
  )
  with check (
    public.is_admin()
    or public.can_edit_board(board_id)
    or (
      public.my_role() = 'client'
      and client_id = public.my_client_id()
      and visible_to_client = true
      and auth.uid() = any (assignee_ids)
    )
  );

drop policy if exists items_delete on public.items;
create policy items_delete on public.items for delete to authenticated
  using (public.is_admin() or public.can_edit_board(board_id));

-- item_values / updates / files
drop policy if exists item_values_access on public.item_values;
create policy item_values_access on public.item_values for all to authenticated
  using (exists (select 1 from public.items i where i.id = item_id and public.can_read_item(i)))
  with check (exists (
    select 1 from public.items i
    where i.id = item_id and (public.is_admin() or public.can_edit_board(i.board_id))
  ));

drop policy if exists item_updates_select on public.item_updates;
create policy item_updates_select on public.item_updates for select to authenticated
  using (exists (select 1 from public.items i where i.id = item_id and public.can_read_item(i)));

drop policy if exists item_updates_insert on public.item_updates;
create policy item_updates_insert on public.item_updates for insert to authenticated
  with check (
    exists (
      select 1 from public.items i
      where i.id = item_id
        and (
          public.is_admin()
          or public.can_edit_board(i.board_id)
          or (
            public.my_role() = 'client'
            and i.client_id = public.my_client_id()
            and i.visible_to_client
            and auth.uid() = any (i.assignee_ids)
          )
        )
    )
  );

drop policy if exists item_files_access on public.item_files;
create policy item_files_access on public.item_files for select to authenticated
  using (exists (select 1 from public.items i where i.id = item_id and public.can_read_item(i)));

drop policy if exists item_files_write on public.item_files;
create policy item_files_write on public.item_files for insert to authenticated
  with check (
    public.is_staff()
    and exists (select 1 from public.items i where i.id = item_id and public.can_edit_board(i.board_id))
  );

drop policy if exists item_files_delete on public.item_files;
create policy item_files_delete on public.item_files for delete to authenticated
  using (
    public.is_admin()
    or exists (select 1 from public.items i where i.id = item_id and public.can_edit_board(i.board_id))
  );

-- reports
drop policy if exists reports_admin on public.reports;
create policy reports_admin on public.reports for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists reports_staff on public.reports;
create policy reports_staff on public.reports for select to authenticated
  using (public.is_staff());

drop policy if exists reports_staff_insert on public.reports;
create policy reports_staff_insert on public.reports for insert to authenticated
  with check (public.is_staff());

drop policy if exists reports_client on public.reports;
create policy reports_client on public.reports for select to authenticated
  using (client_id = public.my_client_id());

-- personal_notes
drop policy if exists personal_notes_own on public.personal_notes;
create policy personal_notes_own on public.personal_notes for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

-- notifications
drop policy if exists notifications_own on public.notifications;
create policy notifications_own on public.notifications for select to authenticated
  using (recipient_id = auth.uid());

drop policy if exists notifications_own_update on public.notifications;
create policy notifications_own_update on public.notifications for update to authenticated
  using (recipient_id = auth.uid())
  with check (recipient_id = auth.uid());

-- whatsapp_outbox — admin read only (writes via service_role / triggers)
drop policy if exists whatsapp_outbox_admin on public.whatsapp_outbox;
create policy whatsapp_outbox_admin on public.whatsapp_outbox for select to authenticated
  using (public.is_admin());

drop policy if exists whatsapp_outbox_admin_update on public.whatsapp_outbox;
create policy whatsapp_outbox_admin_update on public.whatsapp_outbox for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- app_settings
drop policy if exists app_settings_staff_select on public.app_settings;
create policy app_settings_staff_select on public.app_settings for select to authenticated
  using (public.is_staff());

drop policy if exists app_settings_admin_update on public.app_settings;
create policy app_settings_admin_update on public.app_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- integration_settings — admin only
drop policy if exists integration_settings_admin on public.integration_settings;
create policy integration_settings_admin on public.integration_settings for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- portal_storage_backup: no policies → service_role only

-- ─── Storage: catalogos + files ──────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'files',
  'files',
  false,
  26214400, -- 25MB
  null
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit;

-- Harden catalogos: keep public read, staff-only writes
drop policy if exists "catalogos_anon_insert" on storage.objects;
drop policy if exists "catalogos_anon_update" on storage.objects;
drop policy if exists "catalogos_anon_delete" on storage.objects;

drop policy if exists catalogos_staff_insert on storage.objects;
create policy catalogos_staff_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'catalogos' and public.is_staff());

drop policy if exists catalogos_staff_update on storage.objects;
create policy catalogos_staff_update on storage.objects for update to authenticated
  using (bucket_id = 'catalogos' and public.is_staff())
  with check (bucket_id = 'catalogos' and public.is_staff());

drop policy if exists catalogos_staff_delete on storage.objects;
create policy catalogos_staff_delete on storage.objects for delete to authenticated
  using (bucket_id = 'catalogos' and public.is_staff());

-- files bucket policies
drop policy if exists files_staff_all on storage.objects;
create policy files_staff_all on storage.objects for all to authenticated
  using (bucket_id = 'files' and public.is_staff())
  with check (bucket_id = 'files' and public.is_staff());

drop policy if exists files_client_read on storage.objects;
create policy files_client_read on storage.objects for select to authenticated
  using (
    bucket_id = 'files'
    and public.my_role() = 'client'
    and (
      name like ('clients/' || public.my_client_id()::text || '/%')
      or name like ('reports/' || public.my_client_id()::text || '/%')
      or exists (
        select 1 from public.items i
        where i.client_id = public.my_client_id()
          and i.visible_to_client = true
          and name like ('items/' || i.id::text || '/%')
      )
    )
  );

-- ─── Realtime ────────────────────────────────────────────────────────────────
do $$ begin
  alter publication supabase_realtime add table public.items;
exception when duplicate_object then null;
end $$;
do $$ begin
  alter publication supabase_realtime add table public.item_updates;
exception when duplicate_object then null;
end $$;
do $$ begin
  alter publication supabase_realtime add table public.notifications;
exception when duplicate_object then null;
end $$;
do $$ begin
  alter publication supabase_realtime add table public.clients;
exception when duplicate_object then null;
end $$;
do $$ begin
  alter publication supabase_realtime add table public.boards;
exception when duplicate_object then null;
end $$;

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant select on public.client_self_view to authenticated;
