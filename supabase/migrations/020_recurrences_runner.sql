-- 020 — Recorrências: gerador em /api/generate-recurrences (Vercel) + agendamento
--
-- A edge function generate-recurrences nunca foi publicada, então nenhuma
-- recorrência gerava a tarefa do dia. O gerador passa a rodar na Vercel e o
-- pg_cron chama de hora em hora (minuto 5). É idempotente: cada recorrência
-- gera no máximo uma tarefa por dia.

create or replace function public.trigger_generate_recurrences()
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
    url := rtrim(coalesce(v_base, 'https://portalvesto.vercel.app'), '/') || '/api/generate-recurrences',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    body := '{}'::jsonb
  );
end;
$$;

revoke all on function public.trigger_generate_recurrences() from public, anon, authenticated;

do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'generate-recurrences-hourly';
  perform cron.schedule('generate-recurrences-hourly', '5 * * * *', 'select public.trigger_generate_recurrences()');
end $$;

-- Recorrências que já existiam e nunca geraram: começam no próximo dia, para
-- não criar agora tarefas de um dia que já está acabando.
update public.item_recurrences
set last_generated_for = (now() at time zone 'America/Sao_Paulo')::date
where active = true and last_generated_for is null;
