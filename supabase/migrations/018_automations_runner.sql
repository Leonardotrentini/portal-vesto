-- 018 — Automações: motor em /api/run-automations (Vercel) + agendamento
--
-- Até aqui as automações nunca rodaram: a edge function run-automations não
-- estava publicada e não havia job no pg_cron. Esta migration:
--   1. cria RPCs que alteram/criam itens SEM re-enfileirar eventos (a flag
--      vesto.skip_automation é local à transação, então precisa valer na
--      mesma chamada — o par automation_skip_on(true/false) via REST não valia)
--   2. guarda um segredo para o cron chamar o endpoint
--   3. agenda o pg_cron (a cada minuto) chamando o endpoint via pg_net
--   4. descarta a fila antiga, para não disparar avisos atrasados

-- ─── 1. Alterar / criar item a partir de uma automação ───────────────────────

create or replace function public.automation_item_update(p_item_id uuid, p_patch jsonb)
returns public.items
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.items;
begin
  perform set_config('vesto.skip_automation', 'true', true);

  update public.items i set
    status = case when p_patch ? 'status' then p_patch->>'status' else i.status end,
    assignee_ids = case
      when p_patch ? 'assignee_ids'
        then coalesce(array(select jsonb_array_elements_text(p_patch->'assignee_ids'))::uuid[], '{}'::uuid[])
      else i.assignee_ids end,
    group_id = case when p_patch ? 'group_id' then nullif(p_patch->>'group_id', '')::uuid else i.group_id end,
    board_id = case when p_patch ? 'board_id' then (p_patch->>'board_id')::uuid else i.board_id end,
    due_date = case when p_patch ? 'due_date' then nullif(p_patch->>'due_date', '')::date else i.due_date end,
    archived = case when p_patch ? 'archived' then (p_patch->>'archived')::boolean else i.archived end
  where i.id = p_item_id
  returning i.* into v_row;

  perform set_config('vesto.skip_automation', 'false', true);

  if v_row.id is null then
    raise exception 'Item não encontrado';
  end if;
  return v_row;
end;
$$;

create or replace function public.automation_item_insert(p_row jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  perform set_config('vesto.skip_automation', 'true', true);

  insert into public.items (
    board_id, group_id, title, status, priority, assignee_ids, due_date,
    client_id, visible_to_client, created_by, recurrence_id
  ) values (
    (p_row->>'board_id')::uuid,
    nullif(p_row->>'group_id', '')::uuid,
    p_row->>'title',
    coalesce(nullif(p_row->>'status', ''), 'todo'),
    coalesce(nullif(p_row->>'priority', ''), 'media'),
    coalesce(array(select jsonb_array_elements_text(coalesce(p_row->'assignee_ids', '[]'::jsonb)))::uuid[], '{}'::uuid[]),
    nullif(p_row->>'due_date', '')::date,
    nullif(p_row->>'client_id', '')::uuid,
    coalesce((p_row->>'visible_to_client')::boolean, false),
    nullif(p_row->>'created_by', '')::uuid,
    nullif(p_row->>'recurrence_id', '')::uuid
  )
  returning id into v_id;

  perform set_config('vesto.skip_automation', 'false', true);
  return v_id;
end;
$$;

revoke all on function public.automation_item_update(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.automation_item_insert(jsonb) from public, anon, authenticated;
grant execute on function public.automation_item_update(uuid, jsonb) to service_role;
grant execute on function public.automation_item_insert(jsonb) to service_role;

-- ─── 2. Segredo do cron (só service_role enxerga) ────────────────────────────

create table if not exists public.automation_runner_config (
  id int primary key default 1 check (id = 1),
  secret text not null,
  created_at timestamptz not null default now()
);

alter table public.automation_runner_config enable row level security;
revoke all on public.automation_runner_config from anon, authenticated;
grant select on public.automation_runner_config to service_role;

insert into public.automation_runner_config (id, secret)
values (1, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (id) do nothing;

-- ─── 3. Agendamento ──────────────────────────────────────────────────────────

create or replace function public.trigger_run_automations()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_secret text;
  v_base text;
begin
  select secret into v_secret from public.automation_runner_config where id = 1;
  select portal_base_url into v_base from public.app_settings where id = 1;
  if v_secret is null then return; end if;

  perform net.http_post(
    url := rtrim(coalesce(v_base, 'https://portalvesto.vercel.app'), '/') || '/api/run-automations',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    body := '{}'::jsonb
  );
end;
$$;

revoke all on function public.trigger_run_automations() from public, anon, authenticated;

do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'run-automations-minutely';
  perform cron.schedule('run-automations-minutely', '* * * * *', 'select public.trigger_run_automations()');
end $$;

-- ─── 4. Fila antiga: nunca foi processada, não disparar retroativo ───────────

update public.automation_events
set status = 'skipped',
    processed_at = now(),
    error = 'Evento anterior à ativação do motor de automações'
where status in ('pending', 'processing');
