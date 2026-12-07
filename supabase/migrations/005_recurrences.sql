-- Portal Vesto v4 — Etapa 1: tarefas recorrentes

alter table public.items
  add column if not exists recurrence_id uuid;

create table if not exists public.item_recurrences (
  id uuid primary key default gen_random_uuid(),
  template_item_id uuid not null references public.items(id) on delete cascade,
  rule text not null check (rule in ('daily','weekdays','weekly','monthly')),
  weekdays int[] default '{}',
  month_day int,
  due_time time,
  start_date date not null default current_date,
  end_date date,
  active boolean not null default true,
  last_generated_for date,
  created_by uuid references public.profiles(id),
  created_at timestamptz default now()
);

do $$ begin
  alter table public.items
    add constraint items_recurrence_id_fkey
    foreign key (recurrence_id) references public.item_recurrences(id) on delete set null;
exception when duplicate_object then null;
end $$;

create index if not exists items_recurrence_id_idx on public.items (recurrence_id);
create index if not exists item_recurrences_active_idx on public.item_recurrences (active) where active = true;

alter table public.item_recurrences enable row level security;

drop policy if exists item_recurrences_staff on public.item_recurrences;
create policy item_recurrences_staff on public.item_recurrences for all to authenticated
  using (public.is_staff())
  with check (public.is_staff());

drop policy if exists item_recurrences_admin on public.item_recurrences;
create policy item_recurrences_admin on public.item_recurrences for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

grant select, insert, update, delete on public.item_recurrences to authenticated;
