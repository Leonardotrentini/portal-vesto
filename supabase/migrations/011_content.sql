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