-- Portal Vesto v4 — aplicar no SQL Editor (005→015)
-- Gerado por scripts/concat-v4-migrations.mjs


-- ========== 005_recurrences.sql ==========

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



-- ========== 006_automations.sql ==========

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



-- ========== 007_client_profile.sql ==========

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



-- ========== 008_ai.sql ==========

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



-- ========== 009_raiox.sql ==========

-- Portal Vesto v4 — Etapa 5: Raio-X

create table if not exists public.raiox_criteria (
  id uuid primary key default gen_random_uuid(),
  block text not null check (block in ('posicionamento','comercial','pos_venda')),
  item text not null,
  good_when text not null,
  guidance text,
  position int not null default 0,
  active boolean not null default true,
  created_at timestamptz default now(),
  unique (block, item)
);

create table if not exists public.raiox_sessions (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  status text not null default 'rascunho' check (status in ('rascunho','em_revisao','publicado')),
  performed_by uuid references public.profiles(id),
  reviewed_by uuid references public.profiles(id),
  summary text,
  material_html text,
  published_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

drop trigger if exists raiox_sessions_updated_at on public.raiox_sessions;
create trigger raiox_sessions_updated_at
  before update on public.raiox_sessions
  for each row execute function public.set_updated_at();

create table if not exists public.raiox_findings (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.raiox_sessions(id) on delete cascade,
  criteria_id uuid references public.raiox_criteria(id) on delete set null,
  block text not null,
  item text not null,
  score text not null check (score in ('verde','amarelo','vermelho')),
  evidence_paths text[] not null default '{}',
  evidence_text text,
  failure text,
  impact text check (impact in ('alto','medio','baixo')),
  recommendation text,
  reference text,
  owner_side text check (owner_side in ('cliente','vesto')),
  due_date date,
  generated_item_id uuid references public.items(id) on delete set null,
  position int not null default 0,
  narrative text
);

create index if not exists raiox_sessions_client_idx on public.raiox_sessions (client_id, status);
create index if not exists raiox_findings_session_idx on public.raiox_findings (session_id);

alter table public.raiox_criteria enable row level security;
alter table public.raiox_sessions enable row level security;
alter table public.raiox_findings enable row level security;

-- Critérios: staff lê; admin gerencia
drop policy if exists raiox_criteria_staff_select on public.raiox_criteria;
create policy raiox_criteria_staff_select on public.raiox_criteria for select to authenticated
  using (public.is_staff());

drop policy if exists raiox_criteria_admin_all on public.raiox_criteria;
create policy raiox_criteria_admin_all on public.raiox_criteria for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Sessões
drop policy if exists raiox_sessions_staff_all on public.raiox_sessions;
create policy raiox_sessions_staff_all on public.raiox_sessions for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

drop policy if exists raiox_sessions_client_published on public.raiox_sessions;
create policy raiox_sessions_client_published on public.raiox_sessions for select to authenticated
  using (
    public.my_role() = 'client'
    and status = 'publicado'
    and client_id = public.my_client_id()
  );

-- Findings
drop policy if exists raiox_findings_staff_all on public.raiox_findings;
create policy raiox_findings_staff_all on public.raiox_findings for all to authenticated
  using (
    public.is_staff()
    and exists (select 1 from public.raiox_sessions s where s.id = session_id)
  )
  with check (
    public.is_staff()
    and exists (select 1 from public.raiox_sessions s where s.id = session_id)
  );

drop policy if exists raiox_findings_client_published on public.raiox_findings;
create policy raiox_findings_client_published on public.raiox_findings for select to authenticated
  using (
    public.my_role() = 'client'
    and exists (
      select 1 from public.raiox_sessions s
      where s.id = session_id
        and s.status = 'publicado'
        and s.client_id = public.my_client_id()
    )
  );

-- Staff pode criar notificações (ex.: publicar Raio-X)
drop policy if exists notifications_staff_insert on public.notifications;
create policy notifications_staff_insert on public.notifications for insert to authenticated
  with check (public.is_staff());

-- Leitura de evidências no storage para cliente (sessão publicada)
drop policy if exists files_client_raiox_read on storage.objects;
create policy files_client_raiox_read on storage.objects for select to authenticated
  using (
    bucket_id = 'files'
    and public.my_role() = 'client'
    and name like 'raiox/%'
    and exists (
      select 1 from public.raiox_sessions s
      where s.status = 'publicado'
        and s.client_id = public.my_client_id()
        and name like ('raiox/' || s.id::text || '/%')
    )
  );

-- ─── Seed critérios ──────────────────────────────────────────────────────────
insert into public.raiox_criteria (block, item, good_when, guidance, position)
values
  ('posicionamento', 'Bio', 'Diz que é atacado, o pedido mínimo, de onde envia, e tem CTA para WhatsApp ou catálogo', 'Olhar a bio do Instagram e do WhatsApp Business.', 0),
  ('posicionamento', 'Destaques', 'Tem novidades/catálogo, como comprar, pedido mínimo, prova (clientes, envios, fábrica), sobre a marca', 'Revisar capas e ordem dos destaques.', 1),
  ('posicionamento', 'Stories', 'Postagem diária, misturando bastidores, produto e prova, não só oferta', 'Ver últimos 7 dias de stories.', 2),
  ('posicionamento', 'Reels', 'Pelo menos 1 por semana, com trends e conteúdo de conexão, não só venda', 'Aba Reels do perfil.', 3),
  ('posicionamento', 'Feed', 'Visual coerente, fotos/vídeos com qualidade, mostra o produto vestido', 'Grade do feed e consistência visual.', 4),
  ('comercial', 'Atendimento', 'Resposta rápida, coleta dados, qualifica e termina toda mensagem com pergunta', 'Simular compra ou revisar conversas reais.', 0),
  ('comercial', 'Catálogo', 'Digital, atualizado, com fotos e vídeos bons (não PDF nem Drive)', 'Link do catálogo e última atualização.', 1),
  ('comercial', 'Pedido mínimo', 'Claro e comunicado logo no início', 'Bio, destaques, primeira mensagem.', 2),
  ('comercial', 'Preços', 'Tabela clara, competitiva, com desconto progressivo', 'Catálogo e mensagens de venda.', 3),
  ('comercial', 'Grupos', 'Têm regras, um responsável e frequência definida', 'Grupos ativos de WhatsApp.', 4),
  ('comercial', 'Conteúdo grupos', 'Lançamentos, prova social e escassez, não só foto solta', 'Últimos posts nos grupos.', 5),
  ('pos_venda', 'Recompra', 'Existe ação ativa para o cliente comprar de novo (lista, grupo VIP, lançamento)', 'Fluxo pós-entrega e campanhas de recompra.', 0)
on conflict (block, item) do update set
  good_when = excluded.good_when,
  guidance = excluded.guidance,
  position = excluded.position,
  active = true;



-- ========== 010_library.sql ==========

-- Portal Vesto v4 — Etapa 6: Biblioteca de campeões

create table if not exists public.library_items (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  source text not null check (source in ('cliente','vesto','mineracao')),
  client_id uuid references public.clients(id) on delete set null,
  platform text check (platform in ('instagram','tiktok','meta_ads','youtube','outro')),
  format text check (format in ('reels','estatico','carrossel','stories','criativo_anuncio','ugc')),
  url text,
  media_paths text[] not null default '{}',
  thumb_path text,
  nicho text,
  objetivo text check (objetivo in ('conexao','autoridade','prova','venda','trend','bastidores')),
  hook text,
  structure text,
  why_it_works text,
  transcription text,
  metrics jsonb not null default '{}'::jsonb,
  is_champion boolean not null default false,
  tags text[] not null default '{}',
  added_by uuid references public.profiles(id),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

drop trigger if exists library_items_updated_at on public.library_items;
create trigger library_items_updated_at
  before update on public.library_items
  for each row execute function public.set_updated_at();

create index if not exists library_items_nicho_idx on public.library_items (nicho);
create index if not exists library_items_format_idx on public.library_items (format);
create index if not exists library_items_champion_idx on public.library_items (is_champion) where is_champion = true;

alter table public.library_items enable row level security;

drop policy if exists library_items_staff_all on public.library_items;
create policy library_items_staff_all on public.library_items for all to authenticated
  using (public.is_staff()) with check (public.is_staff());



-- ========== 011_content.sql ==========

-- Portal Vesto v4 — Etapas 7 (Cronogramas) e 8 (Aprovações portal)

-- ─── Aprovação em items ─────────────────────────────────────────────────────
alter table public.items
  add column if not exists requires_client_approval boolean not null default false,
  add column if not exists client_approval_status text
    check (client_approval_status is null or client_approval_status in ('pendente','aprovado','ajuste_solicitado')),
  add column if not exists client_approved_at timestamptz,
  add column if not exists client_approved_by uuid references public.profiles(id),
  add column if not exists approved_first_try boolean;

-- ─── Planos de conteúdo ─────────────────────────────────────────────────────
create table if not exists public.content_plans (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references public.clients(id) on delete cascade,
  channel text not null check (channel in ('feed','stories','reels','grupos_whatsapp')),
  period_label text,
  period_start date not null,
  period_end date not null,
  status text not null default 'rascunho'
    check (status in ('rascunho','enviado_cliente','aprovado')),
  notes text,
  requires_client_approval boolean not null default false,
  client_approval_status text
    check (client_approval_status is null or client_approval_status in ('pendente','aprovado','ajuste_solicitado')),
  client_approved_at timestamptz,
  client_approved_by uuid references public.profiles(id),
  approved_first_try boolean,
  sent_to_client_at timestamptz,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists content_plans_updated_at on public.content_plans;
create trigger content_plans_updated_at
  before update on public.content_plans
  for each row execute function public.set_updated_at();

create index if not exists content_plans_client_idx on public.content_plans (client_id, period_start);
create index if not exists content_plans_status_idx on public.content_plans (status);

create table if not exists public.content_entries (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.content_plans(id) on delete cascade,
  title text not null,
  publish_date date not null,
  hook text,
  caption text,
  reference_library_id uuid references public.library_items(id) on delete set null,
  item_id uuid references public.items(id) on delete set null,
  status text not null default 'planejado'
    check (status in ('planejado','produzindo','pronto','publicado')),
  position int not null default 0,
  preview_paths text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists content_entries_updated_at on public.content_entries;
create trigger content_entries_updated_at
  before update on public.content_entries
  for each row execute function public.set_updated_at();

create index if not exists content_entries_plan_date_idx on public.content_entries (plan_id, publish_date);

-- ─── Leitura de item (portal: aprovação + visível) ───────────────────────────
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
      and (
        p_item.visible_to_client = true
        or (
          p_item.requires_client_approval = true
          and p_item.client_approval_status is not null
        )
      )
    );
$$;

-- Arquivos de itens em aprovação para o cliente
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
          and (
            (i.visible_to_client = true)
            or (i.requires_client_approval = true and i.client_approval_status is not null)
          )
          and name like ('items/' || i.id::text || '/%')
      )
    )
  );

-- ─── Helpers internos (notificações / WhatsApp) ──────────────────────────────
create or replace function public._notify_profile(
  p_recipient_id uuid,
  p_type text,
  p_title text,
  p_body text,
  p_item_id uuid default null,
  p_client_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_recipient_id is null then return; end if;
  insert into public.notifications (recipient_id, type, title, body, item_id, client_id)
  values (p_recipient_id, p_type, p_title, p_body, p_item_id, p_client_id);
end;
$$;

create or replace function public._whatsapp_staff(
  p_recipient_id uuid,
  p_message text,
  p_kind text,
  p_dedupe text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_whatsapp text;
  v_role text;
begin
  if p_recipient_id is null then return; end if;
  select whatsapp, role into v_whatsapp, v_role from public.profiles where id = p_recipient_id;
  if v_whatsapp is null or v_role = 'client' then return; end if;
  insert into public.whatsapp_outbox (recipient_id, to_number, message, kind, dedupe_key, scheduled_for, status)
  values (p_recipient_id, v_whatsapp, p_message, p_kind, p_dedupe, now(), 'pending')
  on conflict (dedupe_key) do nothing;
end;
$$;

create or replace function public._gustavo_profile_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from public.profiles
  where role in ('admin','team') and active is distinct from false
    and lower(name) like '%gustavo%'
  order by case when lower(name) like 'gustavo%' then 0 else 1 end
  limit 1;
$$;

-- ─── RPC: aprovação de item pelo cliente ────────────────────────────────────
create or replace function public.client_approve_item(p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item public.items%rowtype;
  v_client public.clients%rowtype;
  v_uid uuid := auth.uid();
  v_first_try boolean;
  v_base text;
begin
  if public.my_role() <> 'client' then raise exception 'Sem permissão'; end if;
  select * into v_item from public.items where id = p_item_id for update;
  if not found then raise exception 'Item não encontrado'; end if;
  if v_item.client_id is distinct from public.my_client_id() then raise exception 'Sem permissão'; end if;
  if not coalesce(v_item.requires_client_approval, false) then raise exception 'Item não requer aprovação'; end if;
  if v_item.client_approval_status not in ('pendente', 'ajuste_solicitado') then
    raise exception 'Item não está aguardando aprovação';
  end if;

  v_first_try := (v_item.client_approval_status = 'pendente');

  update public.items set
    client_approval_status = 'aprovado',
    client_approved_at = now(),
    client_approved_by = v_uid,
    approved_first_try = v_first_try
  where id = p_item_id;

  select * into v_client from public.clients where id = v_item.client_id;
  select coalesce(portal_base_url, 'https://portalvesto.vercel.app') into v_base from public.app_settings where id = 1;

  perform public._notify_profile(v_client.executor_id, 'approval', 'Cliente aprovou', v_item.title, v_item.id, v_item.client_id);
  perform public._notify_profile(v_client.owner_id, 'approval', 'Cliente aprovou', v_item.title, v_item.id, v_item.client_id);
  perform public._notify_profile(public._gustavo_profile_id(), 'approval', 'Cliente aprovou', v_item.title, v_item.id, v_item.client_id);

  perform public._whatsapp_staff(
    public._gustavo_profile_id(),
    format('✅ *Aprovação — %s*\n\n"%s" foi aprovado pelo cliente.\n\n🔗 %s/portal',
      coalesce(v_client.company, 'Cliente'), v_item.title, v_base),
    'approval',
    format('approve:item:%s:%s', p_item_id, to_char(now(), 'YYYYMMDDHH24MISS'))
  );
end;
$$;

create or replace function public.client_request_item_adjustment(p_item_id uuid, p_comment text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item public.items%rowtype;
  v_client public.clients%rowtype;
  v_uid uuid := auth.uid();
  v_base text;
  v_body text;
begin
  if public.my_role() <> 'client' then raise exception 'Sem permissão'; end if;
  if p_comment is null or trim(p_comment) = '' then raise exception 'Comentário obrigatório'; end if;

  select * into v_item from public.items where id = p_item_id for update;
  if not found then raise exception 'Item não encontrado'; end if;
  if v_item.client_id is distinct from public.my_client_id() then raise exception 'Sem permissão'; end if;
  if not coalesce(v_item.requires_client_approval, false) then raise exception 'Item não requer aprovação'; end if;
  if v_item.client_approval_status <> 'pendente' and v_item.client_approval_status <> 'ajuste_solicitado' then
    raise exception 'Item não está aguardando aprovação';
  end if;

  v_body := trim(p_comment);

  update public.items set client_approval_status = 'ajuste_solicitado' where id = p_item_id;
  insert into public.item_updates (item_id, author_id, kind, body)
  values (p_item_id, v_uid, 'comment', v_body);

  select * into v_client from public.clients where id = v_item.client_id;
  select coalesce(portal_base_url, 'https://portalvesto.vercel.app') into v_base from public.app_settings where id = 1;

  perform public._notify_profile(public._gustavo_profile_id(), 'approval_adjustment', 'Ajuste solicitado', v_item.title || ': ' || v_body, v_item.id, v_item.client_id);
  perform public._notify_profile(v_client.executor_id, 'approval_adjustment', 'Ajuste solicitado', v_item.title, v_item.id, v_item.client_id);

  perform public._whatsapp_staff(
    public._gustavo_profile_id(),
    format('✏️ *Ajuste solicitado — %s*\n\n"%s"\n\nCliente pediu: %s\n\n🔗 %s/quadros/%s',
      coalesce(v_client.company, 'Cliente'), v_item.title, v_body, v_base, v_item.board_id),
    'approval_adjustment',
    format('adjust:item:%s:%s', p_item_id, to_char(now(), 'YYYYMMDDHH24MISS'))
  );
end;
$$;

create or replace function public.client_approve_content_plan(p_plan_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan public.content_plans%rowtype;
  v_client public.clients%rowtype;
  v_uid uuid := auth.uid();
  v_first_try boolean;
  v_base text;
begin
  if public.my_role() <> 'client' then raise exception 'Sem permissão'; end if;
  select * into v_plan from public.content_plans where id = p_plan_id for update;
  if not found then raise exception 'Plano não encontrado'; end if;
  if v_plan.client_id is distinct from public.my_client_id() then raise exception 'Sem permissão'; end if;
  if v_plan.status <> 'enviado_cliente' then raise exception 'Plano não enviado para aprovação'; end if;
  if v_plan.client_approval_status not in ('pendente', 'ajuste_solicitado') then
    raise exception 'Plano não está aguardando aprovação';
  end if;

  v_first_try := (v_plan.client_approval_status = 'pendente');

  update public.content_plans set
    status = 'aprovado',
    client_approval_status = 'aprovado',
    client_approved_at = now(),
    client_approved_by = v_uid,
    approved_first_try = v_first_try
  where id = p_plan_id;

  select * into v_client from public.clients where id = v_plan.client_id;
  select coalesce(portal_base_url, 'https://portalvesto.vercel.app') into v_base from public.app_settings where id = 1;

  perform public._notify_profile(public._gustavo_profile_id(), 'content_plan', 'Cronograma aprovado', coalesce(v_plan.period_label, 'Cronograma'), null, v_plan.client_id);
  perform public._notify_profile(v_client.executor_id, 'content_plan', 'Cronograma aprovado', coalesce(v_plan.period_label, 'Cronograma'), null, v_plan.client_id);
end;
$$;

create or replace function public.client_request_content_plan_adjustment(p_plan_id uuid, p_comment text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan public.content_plans%rowtype;
  v_client public.clients%rowtype;
  v_uid uuid := auth.uid();
  v_base text;
  v_body text;
begin
  if public.my_role() <> 'client' then raise exception 'Sem permissão'; end if;
  if p_comment is null or trim(p_comment) = '' then raise exception 'Comentário obrigatório'; end if;

  select * into v_plan from public.content_plans where id = p_plan_id for update;
  if not found then raise exception 'Plano não encontrado'; end if;
  if v_plan.client_id is distinct from public.my_client_id() then raise exception 'Sem permissão'; end if;
  if v_plan.status <> 'enviado_cliente' then raise exception 'Plano não enviado'; end if;

  v_body := trim(p_comment);

  update public.content_plans set client_approval_status = 'ajuste_solicitado' where id = p_plan_id;

  select * into v_client from public.clients where id = v_plan.client_id;
  select coalesce(portal_base_url, 'https://portalvesto.vercel.app') into v_base from public.app_settings where id = 1;

  perform public._notify_profile(public._gustavo_profile_id(), 'content_plan', 'Ajuste no cronograma', v_body, null, v_plan.client_id);
  perform public._whatsapp_staff(
    public._gustavo_profile_id(),
    format('✏️ *Cronograma — ajuste*\n\n%s pediu alteração no cronograma (%s):\n\n%s',
      coalesce(v_client.company, 'Cliente'), coalesce(v_plan.period_label, v_plan.channel), v_body),
    'content_plan_adjustment',
    format('adjust:plan:%s:%s', p_plan_id, to_char(now(), 'YYYYMMDDHH24MISS'))
  );
end;
$$;

grant execute on function public.client_approve_item(uuid) to authenticated;
grant execute on function public.client_request_item_adjustment(uuid, text) to authenticated;
grant execute on function public.client_approve_content_plan(uuid) to authenticated;
grant execute on function public.client_request_content_plan_adjustment(uuid, text) to authenticated;

-- ─── RLS content ─────────────────────────────────────────────────────────────
alter table public.content_plans enable row level security;
alter table public.content_entries enable row level security;

drop policy if exists content_plans_staff on public.content_plans;
create policy content_plans_staff on public.content_plans for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

drop policy if exists content_plans_client_select on public.content_plans;
create policy content_plans_client_select on public.content_plans for select to authenticated
  using (
    public.my_role() = 'client'
    and client_id = public.my_client_id()
    and status in ('enviado_cliente', 'aprovado')
  );

drop policy if exists content_entries_staff on public.content_entries;
create policy content_entries_staff on public.content_entries for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

drop policy if exists content_entries_client_select on public.content_entries;
create policy content_entries_client_select on public.content_entries for select to authenticated
  using (
    public.my_role() = 'client'
    and exists (
      select 1 from public.content_plans p
      where p.id = plan_id
        and p.client_id = public.my_client_id()
        and p.status in ('enviado_cliente', 'aprovado')
    )
  );



-- ========== 012_accounts_scan.sql ==========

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



-- ========== 013_checkins_indicators.sql ==========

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



-- ========== 014_playbooks.sql ==========

-- Portal Vesto v4 — Etapa 11: playbooks

alter table public.items
  add column if not exists playbook_id uuid;

create table if not exists public.playbooks (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  title text not null,
  category text not null check (category in ('funcoes','onboarding','raiox','rotina','conteudo','comercial')),
  body_md text not null default '',
  position int not null default 0,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

drop trigger if exists playbooks_updated_at on public.playbooks;
create trigger playbooks_updated_at
  before update on public.playbooks
  for each row execute function public.set_updated_at();

create table if not exists public.playbook_versions (
  id uuid primary key default gen_random_uuid(),
  playbook_id uuid not null references public.playbooks(id) on delete cascade,
  body_md text not null,
  edited_by uuid references public.profiles(id),
  created_at timestamptz default now()
);

create index if not exists playbook_versions_playbook_idx on public.playbook_versions (playbook_id, created_at desc);

do $$ begin
  alter table public.items
    add constraint items_playbook_id_fkey
    foreign key (playbook_id) references public.playbooks(id) on delete set null;
exception when duplicate_object then null;
end $$;

alter table public.playbooks enable row level security;
alter table public.playbook_versions enable row level security;

drop policy if exists playbooks_staff_read on public.playbooks;
create policy playbooks_staff_read on public.playbooks for select to authenticated
  using (public.is_staff());

drop policy if exists playbooks_admin_write on public.playbooks;
create policy playbooks_admin_write on public.playbooks for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists playbook_versions_staff_read on public.playbook_versions;
create policy playbook_versions_staff_read on public.playbook_versions for select to authenticated
  using (public.is_staff());

drop policy if exists playbook_versions_admin_insert on public.playbook_versions;
create policy playbook_versions_admin_insert on public.playbook_versions for insert to authenticated
  with check (public.is_admin());

grant select on public.playbooks to authenticated;
grant select on public.playbook_versions to authenticated;

insert into public.playbooks (slug, title, category, position, body_md) values
(
  'funcoes-responsabilidades',
  'Funções e responsabilidades',
  'funcoes',
  1,
  $pb$# Funções e responsabilidades

## Leo (admin)
- Produto: CRM Vesto, catálogo, downsell.
- Processos, playbooks e padronização da operação.
- Closer e dono das contas **antigas dele** e das **grandes** (investimento acima de R$ 3k).

## Raul (admin)
- Pré-venda: monitora o SDR de IA, intervém, liga para leads quentes e agenda calls.
- Fecha clientes mais simples.
- Dono das contas antigas dele.

## Thiago (equipe)
- Executor nas contas do Leo e do Raul.
- Dono das contas **novas** (até ~20 clientes).

## Gustavo (equipe)
- Criativos dos clientes, creator da Vesto, curador da biblioteca de campeões.

## Dono da conta × Executor
- **Dono** fala com o cliente, decide estratégia e faz o report oficial.
- **Executor** varre contas, ajusta campanhas, sobe anúncios, rascunha mensagens e levanta alertas.
- O cliente **nunca** pode sentir que foi “repassado” para outra pessoa — uma só voz, um só relacionamento.
$pb$
),
(
  'onboarding-d0-d21',
  'Onboarding (D0 → D21)',
  'onboarding',
  2,
  $pb$# Onboarding — D0 a D21

## D0 — Fechamento
- O closer cria o grupo de WhatsApp, preenche a ficha no portal e marca o onboarding para o **dia seguinte**.

## D1 — Kickoff
- Call de onboarding: explicar o trabalho e cada etapa do método.
- Checklist de acessos (BM, pixel, catálogo, CRM). Acesso pendente vira **cobrança diária** até liberar.

## D3–D7 — Estrutura
- Análise da conta existente ou criação da estrutura do zero.
- 1º feedback ao cliente, script comercial e referências de criativos.
- Pedido formal para o Gustavo (prazos claros no quadro).

## D7–D14 — Raio-X
- Raio-X completo (critérios no playbook de Raio-X).

## D14 — Plano
- Material de falhas + plano de ação + cronogramas de conteúdo.

## Até D21 — Go live
- Criativos entregues, eventos/CAPI testados, campanha no ar.
- Números de referência registrados na ficha do cliente.
$pb$
),
(
  'raio-x-operacao',
  'Raio-X — como operar',
  'raiox',
  3,
  $pb$# Raio-X na operação

Use os critérios configurados no Admin (aba Raio-X). Para cada item:

1. **Pontue com honestidade** (verde / amarelo / vermelho).
2. Registre **evidência** — print, link, número.
3. Priorize impacto em **conversão e recompra**.

## Regra de ouro
> **Primeiro arruma a casa, depois traz gente.**

Não escale tráfego com atendimento quebrado, catálogo confuso ou CRM sem follow-up.

## Onde olhar
- **Anúncios:** criativo, oferta, público, frequência.
- **Site/landing:** velocidade, prova social, CTA.
- **WhatsApp:** tempo de resposta, script, etiquetas.
- **CRM:** etapas, taxa por etapa, vendedores.

Publique no portal só o que o cliente precisa ver; o resto fica interno.
$pb$
),
(
  'rotina-diaria-contas',
  'Rotina diária de contas',
  'rotina',
  4,
  $pb$# Rotina diária de contas

## 09:00 — Varredura (executor)
- Varre todas as contas (scan automático + olho humano).
- Marca 🟢🟡🔴 pela tabela de anomalias.
- Para cada 🟡/🔴: o que aconteceu, causa provável, o que vai fazer, **rascunho da mensagem** (tom do dono da conta).

## 10:00 — Revisão (dono)
- Revisa itens da “Rotina diária de contas”.
- Ajusta texto e **envia no grupo** do cliente.
- Ao enviar: registra touchpoint `alerta_anomalia` e confirma o semáforo no portal.

## Relacionamento
- Pedido de feedback **2–3x/semana** em dias fixos (grupo A seg/qui, grupo B ter/sex).
- Clientes no CRM: report semanal.
- **REGRA ABSOLUTA:** antecipar. Se o cliente cobrar antes, registrar **“cliente cobrou”** (meta zero).
- Nenhuma conta passa de **2 dias úteis** sem contato.

> Relacionamento é o sucesso.
$pb$
),
(
  'fila-gustavo',
  'Fila e rotina do Gustavo',
  'conteudo',
  5,
  $pb$# Fila e rotina — Gustavo

## Ordem fixa de prioridade
1. **Criativos de clientes com prazo** (quadro / Meu dia).
2. **Conteúdo Vesto** (banco de pautas + meta semanal).
3. **Ferramentas e biblioteca** (minerar, catalogar campeões).

## Banco de pautas
- Alimentar ideias durante a semana (notas rápidas, links, referências).
- Nunca começar gravação sem pauta aprovada.

## Janelas de gravação
- 2× 20 min/semana com o Leo.
- 1× com o Raul.

## Regra
Se a fila 1 estiver vazia, **desce para a fila 2**. Nunca ficar parado sem entrega na semana.
$pb$
),
(
  'tom-whatsapp',
  'Tom de voz no WhatsApp',
  'comercial',
  6,
  $pb$# Tom de voz no WhatsApp (Vesto)

## Como o Leo fala
- Direto, humano, parceiro — não “robô de agência”.
- Frases curtas. Explica o **porquê** antes do pedido.
- Assume responsabilidade: “a gente ajusta”, “já estou vendo”.

## O que denuncia automação
- Textões genéricos, emojis em excesso, “Prezado cliente”.
- Copiar/colar igual para todo mundo sem contexto.

## Estrutura sugerida
1. Contexto (o que vimos nos números).
2. O que isso significa para o negócio deles.
3. Próximo passo claro (e prazo se houver).
4. Pergunta aberta ou confirmação.

## Assinatura
Mensagens ao cliente saem **em nome do dono da conta**, mesmo quando o executor rascunhou. Revise sempre antes de enviar.
$pb$
)
on conflict (slug) do update set
  title = excluded.title,
  category = excluded.category,
  body_md = excluded.body_md,
  position = excluded.position;



-- ========== 015_cron_v4.sql ==========

-- Portal Vesto v4 — cron jobs (rodar no SQL Editor com privilégios de postgres)
-- Ajuste PROJECT_URL e CRON_SECRET antes de descomentar.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- generate-recurrences — 05:30 America/Sao_Paulo (08:30 UTC em horário padrão; ajuste DST se necessário)
-- select cron.schedule(
--   'generate-recurrences-0530',
--   '30 8 * * *',
--   $$
--   select net.http_post(
--     url := 'https://ovgjuyjdczbrbmgupbok.supabase.co/functions/v1/generate-recurrences',
--     headers := jsonb_build_object(
--       'Content-Type','application/json',
--       'x-cron-secret', current_setting('app.settings.cron_secret', true)
--     ),
--     body := '{}'::jsonb
--   );
--   $$
-- );

-- run-automations — a cada minuto
-- select cron.schedule(
--   'run-automations-minutely',
--   '* * * * *',
--   $$
--   select net.http_post(
--     url := 'https://ovgjuyjdczbrbmgupbok.supabase.co/functions/v1/run-automations',
--     headers := jsonb_build_object(
--       'Content-Type','application/json',
--       'x-cron-secret', current_setting('app.settings.cron_secret', true)
--     ),
--     body := '{}'::jsonb
--   );
--   $$
-- );

-- accounts-scan — 08:15 America/Sao_Paulo dias úteis (11:15 UTC approx)
-- select cron.schedule(
--   'accounts-scan-0815-weekdays',
--   '15 11 * * 1-5',
--   $$
--   select net.http_post(
--     url := 'https://ovgjuyjdczbrbmgupbok.supabase.co/functions/v1/accounts-scan',
--     headers := jsonb_build_object(
--       'Content-Type','application/json',
--       'x-cron-secret', current_setting('app.settings.cron_secret', true)
--     ),
--     body := '{}'::jsonb
--   );
--   $$
-- );

-- Verificar: select * from cron.job;

