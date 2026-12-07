-- Portal Vesto v4 — Etapa 10: check-in e indicadores

create table if not exists public.daily_checkins (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  date date not null,
  morning_focus text,
  morning_at timestamptz,
  done_summary text,
  blockers text,
  evening_at timestamptz,
  created_at timestamptz default now(),
  unique (profile_id, date)
);

create index if not exists daily_checkins_date_idx on public.daily_checkins (date desc);
create index if not exists daily_checkins_profile_date_idx on public.daily_checkins (profile_id, date desc);

create table if not exists public.sales_weekly (
  id uuid primary key default gen_random_uuid(),
  week_start date not null,
  profile_id uuid references public.profiles(id) on delete set null,
  leads int not null default 0,
  ligacoes int not null default 0,
  calls_agendadas int not null default 0,
  show_up int not null default 0,
  fechamentos int not null default 0,
  valor_fechado numeric(14, 2) not null default 0,
  notes text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique (week_start, profile_id)
);

drop trigger if exists sales_weekly_updated_at on public.sales_weekly;
create trigger sales_weekly_updated_at
  before update on public.sales_weekly
  for each row execute function public.set_updated_at();

create table if not exists public.indicator_goals (
  id uuid primary key default gen_random_uuid(),
  key text unique not null,
  label text not null,
  target numeric not null,
  role_scope text,
  updated_at timestamptz default now()
);

drop trigger if exists indicator_goals_updated_at on public.indicator_goals;
create trigger indicator_goals_updated_at
  before update on public.indicator_goals
  for each row execute function public.set_updated_at();

alter table public.items
  add column if not exists approved_first_try boolean;

alter table public.daily_checkins enable row level security;
alter table public.sales_weekly enable row level security;
alter table public.indicator_goals enable row level security;

drop policy if exists daily_checkins_self on public.daily_checkins;
create policy daily_checkins_self on public.daily_checkins for all to authenticated
  using (public.is_admin() or profile_id = auth.uid())
  with check (public.is_admin() or profile_id = auth.uid());

drop policy if exists daily_checkins_admin_select on public.daily_checkins;
create policy daily_checkins_admin_select on public.daily_checkins for select to authenticated
  using (public.is_admin());

drop policy if exists sales_weekly_staff on public.sales_weekly;
create policy sales_weekly_staff on public.sales_weekly for all to authenticated
  using (public.is_staff())
  with check (public.is_staff());

drop policy if exists indicator_goals_staff_read on public.indicator_goals;
create policy indicator_goals_staff_read on public.indicator_goals for select to authenticated
  using (public.is_staff());

drop policy if exists indicator_goals_admin on public.indicator_goals;
create policy indicator_goals_admin on public.indicator_goals for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

grant select, insert, update, delete on public.daily_checkins to authenticated;
grant select, insert, update, delete on public.sales_weekly to authenticated;
grant select on public.indicator_goals to authenticated;

insert into public.indicator_goals (key, label, target, role_scope) values
  ('tasks_on_time_pct', '% tarefas no prazo', 85, null),
  ('checkin_pct', '% check-ins feitos', 90, null),
  ('accounts_green_pct', '% contas verdes', 80, 'accounts'),
  ('client_charged_count', 'Cliente cobrou antes (meta)', 0, 'accounts'),
  ('gustavo_content_weekly', 'Conteúdos Vesto / semana', 3, 'gustavo'),
  ('gustavo_first_try_pct', '% aprovados de primeira', 70, 'gustavo'),
  ('library_items_month', 'Itens na biblioteca / mês', 8, 'gustavo')
on conflict (key) do update set label = excluded.label, target = excluded.target, role_scope = excluded.role_scope;