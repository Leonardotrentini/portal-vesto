-- Portal Vesto v4 — Etapa 4: base de IA

alter table public.integration_settings
  add column if not exists ai_config jsonb not null default jsonb_build_object(
    'model', 'gpt-4o-mini',
    'temperature', 0.4,
    'max_tokens', 4096
  );

-- ─── Execuções de IA ─────────────────────────────────────────────────────────

create table if not exists public.ai_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  task text not null check (task in (
    'raio_x_material', 'raio_x_plano', 'cronograma', 'mensagem_cliente',
    'resumo_cliente', 'analise_criativo', 'test'
  )),
  model text not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  total_tokens int not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  latency_ms int,
  ok boolean not null default true,
  error_message text,
  input_summary jsonb not null default '{}'::jsonb,
  output_preview text,
  created_at timestamptz not null default now()
);

create index if not exists ai_runs_created_at_idx on public.ai_runs (created_at desc);
create index if not exists ai_runs_task_created_idx on public.ai_runs (task, created_at desc);
create index if not exists ai_runs_user_id_idx on public.ai_runs (user_id);

alter table public.ai_runs enable row level security;

drop policy if exists ai_runs_admin on public.ai_runs;
create policy ai_runs_admin on public.ai_runs for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists ai_runs_staff_select on public.ai_runs;
create policy ai_runs_staff_select on public.ai_runs for select to authenticated
  using (public.is_staff());

-- Clientes não recebem políticas → sem acesso