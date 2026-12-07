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