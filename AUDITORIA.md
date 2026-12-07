# AUDITORIA — Portal Vesto v3

Data: 2026-12-07  
Branch: `main`  
Escopo: etapas 1–10 do prompt v3

---

## 1. Build

| Item | Status | Detalhe |
|---|---|---|
| `npm run build` | ✅ | Vite build OK (chunk ~536 kB; warning de tamanho, sem erro) |
| Warnings relevantes | ⚠️ | Apenas aviso de chunk > 500 kB |

---

## 2. Migração

| Item | Status | Detalhe |
|---|---|---|
| Script `scripts/migrate-v3.mjs` | ✅ | Criado, idempotente via `legacy_id`, `--dry-run`, backup em `backups/` + `portal_storage_backup` |
| `migrate-v3.mjs --dry-run` (execução real) | ❌ | Não executado: conexão Postgres falhou (`ENOENT` no host direto; pooler retornou `tenant/user not found`). Precisa `DATABASE_POOLER_URL` válida / projeto ativo |
| Execução real da migração | ❌ | Bloqueada pelo mesmo motivo |
| Contagens JSON vs tabelas | ❌ | Pendente da execução |
| Clientes `credentials_legacy=true` | ⚠️ | Serão listados no relatório `backups/migracao-v3-relatorio.json` após rodar a migração (só e-mails) |

**Ação do Leo:** corrigir URI do Session Pooler no `.env.local`, aplicar `003_schema_v3.sql` no SQL Editor, depois `npm run migrate:v3:dry` e `npm run migrate:v3`.

---

## 3. Teste de RLS (`scripts/test-rls.mjs`)

| Item | Status | Detalhe |
|---|---|---|
| Script criado | ✅ | Cobre anon, admin, team, 2 clientes |
| Execução | ❌ | Requer schema aplicado + `TEST_*_EMAIL/PASSWORD` no `.env.local` |

Checklist esperado (a validar após setup):

- anon não lê tabelas nem `portal_storage`
- cliente A não lê dados do cliente B
- cliente não lê touchpoints / integration / outbox / quadros internos
- team não lê `integration_settings`, não edita `app_settings`
- admin lê tudo

⚠️ RLS de coluna: `notes` em `clients` ainda pode vir na row para o role client se ele der `select *` — o app do portal usa campos explícitos; view `client_self_view` existe para uso seguro.

---

## 4. Storage

| Item | Status | Detalhe |
|---|---|---|
| Policies no SQL (`003`) | ✅ | `catalogos`: leitura pública; escrita só staff. Bucket `files` privado; staff full; client paths próprios |
| Teste prático anon upload | ❌ | Não executado (DB inacessível nesta sessão) |

---

## 5. Varredura de segredos

Comando: `git grep -nE "password|Vesto@|service_role|apikey|token"`

| Item | Status | Detalhe |
|---|---|---|
| Chaves reais no repo | ✅ | Não há service_role/JWT commitados |
| `Vesto@123` | ⚠️ | Pode restar em arquivos `.bak` / histórico legado — `PortalApp.jsx.bak` e `storage.js.bak` **não devem ser commitados**; confirmar no commit final |
| Nomes de variáveis / docs | ✅ | Esperado (`SERVICE_ROLE_KEY`, `apikey` header Evolution, etc.) |

`.gitignore` atualizado: `.env*`, `!.env.example`, `backups/`.

---

## 6. Fluxos manuais

| Fluxo | Status | Resultado |
|---|---|---|
| Login 4 usuários + troca de senha | ⚠️ | UI Auth + `ChangePasswordScreen` prontas; usuários só existem após seed/migração no projeto |
| Login cliente legado | ⚠️ | Coberto no `migrate-v3.mjs` (mesma senha + `credentials_legacy`) — não testado ao vivo |
| Quadro em branco / colunas / grupos / kanban / calendário / visão | ⚠️ | MVP funcional (tabela, kanban drag, calendário, drawer, realtime subscribe). Faltam: resize colunas, subitens completos, multi-select bulk, templates ricos D0–D21, virtualização >200 |
| Novo cliente + onboarding board | ⚠️ | Checkbox cria quadro client + `create_user`; template completo D0–D21 ainda não seedado como `kind=template` |
| Atribuir task → notificação + outbox | ⚠️ | Trigger SQL em `004_cron.sql`; depende de migration aplicada + WhatsApp config |
| Prévia relatórios manhã/fechamento | ⚠️ | Textos placeholder no Admin; Edge `daily-reports` gera versão resumida |
| Enviar teste WhatsApp | ⚠️ | Botão no Admin enfileira `kind=test`; envio real depende de provedor |
| Realtime 2 abas | ⚠️ | Subscribe em items do quadro; não testado ao vivo |
| Portal cliente só o dele | ⚠️ | Query `visible_to_client` + `client_id`; depende RLS |

### Prévia gerada no Admin (texto de exemplo)

```
☀️ Prévia manhã — (data local)
Equipe hoje: (gere via Edge Function daily-reports)
🔗 {portal_base_url}/painel-geral
```

```
🌙 Prévia fechamento — (data local)
Concluídas/previstas (via daily-reports)
🔗 {portal_base_url}/painel-geral
```

---

## 7. Pendências e riscos

1. **Aplicar** `003_schema_v3.sql` e `004_cron.sql` no projeto `ovgjuyjdczbrbmgupbok` (MCP desta sessão aponta para **outro** projeto — não usar).
2. Configurar `DATABASE_POOLER_URL` (Session pooler IPv4).
3. Rodar migração + seed; guardar senhas temporárias impressas.
4. Deploy Edge Functions + `supabase secrets set CRON_SECRET=...`
5. Preencher provedor WhatsApp e números E.164 da equipe.
6. Rotacionar senhas dos clientes `credentials_legacy`.
7. Deixar o GitHub **privado**.
8. Após validar, apagar `portal_storage` / backups locais se desejado.
9. Templates ricos (Onboarding D0–D21, fila criativa, rotina, conteúdo) — estrutura pronta, seed de templates ainda parcial.
10. Remover arquivos `.bak` locais (`PortalApp.jsx.bak`, `storage.js.bak`) do working tree antes do push.
11. Substituir `window.prompt` residual no painel geral / admin WhatsApp por modais do design (Etapa 9 parcial).

---

## 8. Resumo final

### Commits desta entrega (ordem)

1. `refactor: modulariza portal e adiciona router`
2. `feat(db): schema v3 relacional com RLS`
3. `feat(auth): supabase auth, perfis e gestao de usuarios`
4. (+ seguintes) migração, boards, painéis, admin, automações, limpeza, auditoria

### Arquivos principais criados

- `src/App.jsx`, `src/theme.js`, `src/lib/dates.js`, `src/lib/phone.js`, `src/lib/api/*`
- `src/features/auth/*`, `layout/AppShell.jsx`, `my-day`, `boards`, `clients`, `general-panel`, `admin`, `client-portal`
- `supabase/migrations/003_schema_v3.sql`, `004_cron.sql`
- `supabase/functions/admin-users`, `whatsapp-dispatch`, `daily-reports`, `_shared/whatsapp.ts`
- `scripts/migrate-v3.mjs`, `scripts/test-rls.mjs`, `scripts/seed-admins.mjs` (Auth)
- `AUDITORIA.md`, `README.md`

### Próximos passos sugeridos

1. SQL Editor → colar `003_schema_v3.sql` → Run  
2. `npm run migrate:v3`  
3. `supabase functions deploy ...` + secrets  
4. `npm run test:rls` com usuários de teste  
5. Configurar WhatsApp e validar outbox  
6. Apagar legado JSON após 1 semana estável  
