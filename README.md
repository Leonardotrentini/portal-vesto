# Portal Vesto v3

Sistema interno da Vesto Co. — gestão de equipe, quadros estilo Monday, portal do cliente e avisos WhatsApp.

## Stack

React 19 + Vite 6 + Supabase (Auth, Postgres, Storage, Realtime, Edge Functions) + react-router-dom.

## Setup local

1. Copie `.env.example` → `.env.local` e preencha `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` e `DATABASE_POOLER_URL`.
2. `npm install`
3. Aplique as migrations no SQL Editor (ou `npm run supabase:migrate` com pooler IPv4):
   - `supabase/migrations/003_schema_v3.sql`
   - `supabase/migrations/004_cron.sql` (ajuste PROJECT_REF / CRON_SECRET)
4. `npm run migrate:v3:dry` depois `npm run migrate:v3`
5. `npm run supabase:seed-admins` (se a equipe ainda não existir)
6. `npm run dev`

## Edge Functions

```bash
supabase functions deploy admin-users
supabase functions deploy whatsapp-dispatch
supabase functions deploy daily-reports
supabase secrets set CRON_SECRET=... SUPABASE_SERVICE_ROLE_KEY=... 
```

Ative `pg_cron` e `pg_net` no Dashboard e rode o agendamento em `004_cron.sql`.

## Rotas

| Rota | Papel |
|---|---|
| `/login` | todos |
| `/meu-dia` | admin/team |
| `/painel-geral` | admin (+ team se liberado) |
| `/quadros`, `/quadros/:id` | admin/team |
| `/clientes`, `/clientes/:id/:tab?` | admin/team |
| `/admin` | admin |
| `/portal` | client |
| `?item=` | drawer do item |

## Segurança

- Nunca commitar `.env*` (exceto `.env.example`)
- Só anon key no frontend
- `service_role` apenas em scripts locais e Edge Functions
- Após validar a migração, apague `portal_storage` manualmente
