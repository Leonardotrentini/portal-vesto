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
