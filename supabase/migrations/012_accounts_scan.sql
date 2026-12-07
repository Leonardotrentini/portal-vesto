-- Portal Vesto v4 — Etapa 9: varredura Meta Ads

alter table public.integration_settings
  add column if not exists meta_config jsonb not null default jsonb_build_object(
    'api_version', 'v27.0',
    'system_user_token', ''
  );

alter table public.items
  add column if not exists scan_meta jsonb;

create table if not exists public.anomaly_rules (
  id uuid primary key default gen_random_uuid(),
  key text unique not null,
  label text not null,
  severity text not null check (severity in ('amarelo','vermelho')),
  params jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

drop trigger if exists anomaly_rules_updated_at on public.anomaly_rules;
create trigger anomaly_rules_updated_at
  before update on public.anomaly_rules
  for each row execute function public.set_updated_at();

create table if not exists public.account_snapshots (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  date date not null,
  metrics jsonb not null default '{}'::jsonb,
  anomalies jsonb not null default '[]'::jsonb,
  suggested_health text check (suggested_health in ('verde','amarelo','vermelho')),
  created_at timestamptz default now(),
  unique (client_id, date)
);

create index if not exists account_snapshots_client_date_idx on public.account_snapshots (client_id, date desc);
create index if not exists account_snapshots_date_idx on public.account_snapshots (date desc);

alter table public.anomaly_rules enable row level security;
alter table public.account_snapshots enable row level security;

drop policy if exists anomaly_rules_staff_select on public.anomaly_rules;
create policy anomaly_rules_staff_select on public.anomaly_rules for select to authenticated
  using (public.is_staff());

drop policy if exists anomaly_rules_admin_all on public.anomaly_rules;
create policy anomaly_rules_admin_all on public.anomaly_rules for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists account_snapshots_staff on public.account_snapshots;
create policy account_snapshots_staff on public.account_snapshots for all to authenticated
  using (public.is_staff())
  with check (public.is_staff());

-- Seeds de regras
insert into public.anomaly_rules (key, label, severity, params) values
  ('conta_bloqueada', 'Conta bloqueada / inativa', 'vermelho', '{"account_status_active": 1}'::jsonb),
  ('problema_pagamento', 'Problema de pagamento', 'vermelho', '{"payment_statuses": [3]}'::jsonb),
  ('gasto_zerado', 'Gasto zerado ontem com campanha ativa', 'vermelho', '{}'::jsonb),
  ('anuncio_reprovado', 'Anúncio reprovado', 'vermelho', '{}'::jsonb),
  ('custo_resultado_alto_forte', 'Custo por resultado muito alto', 'vermelho', '{"pct_above_avg": 50}'::jsonb),
  ('custo_resultado_alto', 'Custo por resultado elevado', 'amarelo', '{"pct_above_avg": 30}'::jsonb),
  ('queda_volume', 'Queda de volume de resultados', 'amarelo', '{"pct_drop": 30, "days": 2}'::jsonb),
  ('frequencia_alta', 'Frequência alta (7d)', 'amarelo', '{"min_frequency": 3.5}'::jsonb),
  ('saldo_baixo', 'Saldo baixo (pré-pago)', 'amarelo', '{"days_of_spend": 2}'::jsonb)
on conflict (key) do update set
  label = excluded.label,
  severity = excluded.severity,
  params = excluded.params;

grant select on public.anomaly_rules to authenticated;
grant select, insert, update, delete on public.account_snapshots to authenticated;

-- Cron sugerido (pg_cron + pg_net) — dias úteis 08:15 America/Sao_Paulo ≈ 11:15 UTC
-- select cron.schedule(
--   'accounts-scan',
--   '15 11 * * 1-5',
--   $$
--   select net.http_post(
--     url := 'https://PROJECT_REF.supabase.co/functions/v1/accounts-scan',
--     headers := jsonb_build_object(
--       'Content-Type', 'application/json',
--       'x-cron-secret', 'CRON_SECRET'
--     ),
--     body := '{}'::jsonb
--   );
--   $$
-- );