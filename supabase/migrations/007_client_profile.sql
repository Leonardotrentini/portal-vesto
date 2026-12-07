-- Portal Vesto v4 — Etapa 3: ficha do cliente e contrato

-- ─── Ficha (1:1 com cliente) ─────────────────────────────────────────────────

create table if not exists public.client_profile (
  client_id uuid primary key references public.clients(id) on delete cascade,
  faixa_faturamento text,
  ticket_medio numeric,
  pedido_minimo numeric,
  canais text[] not null default '{}'::text[],
  dor_principal text,
  meta_90_dias text,
  ja_tentou text,
  usa_crm_vesto boolean not null default false,
  usa_catalogo_vesto boolean not null default false,
  ad_account_ids text[] not null default '{}'::text[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists client_profile_updated_at on public.client_profile;
create trigger client_profile_updated_at
  before update on public.client_profile
  for each row execute function public.set_updated_at();

alter table public.client_profile enable row level security;

drop policy if exists client_profile_admin on public.client_profile;
create policy client_profile_admin on public.client_profile for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists client_profile_staff on public.client_profile;
create policy client_profile_staff on public.client_profile for select to authenticated
  using (public.is_staff());

drop policy if exists client_profile_staff_write on public.client_profile;
create policy client_profile_staff_write on public.client_profile for insert to authenticated
  with check (public.is_staff());

drop policy if exists client_profile_staff_update on public.client_profile;
create policy client_profile_staff_update on public.client_profile for update to authenticated
  using (public.is_staff())
  with check (public.is_staff());

-- ─── Contrato (somente admin) ────────────────────────────────────────────────

create table if not exists public.client_contracts (
  client_id uuid primary key references public.clients(id) on delete cascade,
  fee_mensal numeric,
  modelo text check (modelo is null or modelo in ('fixo', 'percentual', 'hibrido', 'outro')),
  percentual numeric,
  inicio date,
  renovacao_em date,
  status_contrato text not null default 'ativo'
    check (status_contrato in ('ativo', 'renovacao', 'pausado', 'encerrado', 'churn')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists client_contracts_updated_at on public.client_contracts;
create trigger client_contracts_updated_at
  before update on public.client_contracts
  for each row execute function public.set_updated_at();

alter table public.client_contracts enable row level security;

drop policy if exists client_contracts_admin on public.client_contracts;
create policy client_contracts_admin on public.client_contracts for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create or replace view public.client_contract_admin as
select
  c.id as client_id,
  c.company,
  c.name,
  c.phase,
  cc.fee_mensal,
  cc.modelo,
  cc.percentual,
  cc.inicio,
  cc.renovacao_em,
  cc.status_contrato,
  cc.notes,
  cc.updated_at
from public.clients c
left join public.client_contracts cc on cc.client_id = c.id
where c.active = true;

grant select on public.client_contract_admin to authenticated;