# AUDITORIA — Portal Vesto v4

Data: 2026-12-07  
Branch: `main`  
Escopo: etapas 1–12 do prompt v4 (operação completa)

---

## 1. Correções da v3

| Item v3 | Status | Como foi resolvido |
|---|---|---|
| Migração / schema aplicado | ✅ | `003_schema_v3.sql` no SQL Editor + `migrate-v3.mjs` (23 clientes, 4 itens, 5 relatórios, 28 arquivos) |
| `window.prompt` no Painel/Admin | ✅ | Substituído por modais (`fix(v3): atualiza auditoria pos-migracao e remove window.prompt`) |
| RLS script sem execução | ⚠️ | `scripts/test-rls.mjs` estendido para tabelas v4; execução ainda depende de `TEST_*` no `.env.local` + schema v4 aplicado |
| Storage anon upload | ⚠️ | Não retestado nesta sessão (DB direto inacessível da máquina do agente) |
| Senhas legadas | ⚠️ | Fluxo de rotação em massa implementado na Etapa 11; Leo ainda precisa rodar em produção |

---

## 2. Build

| Item | Status | Detalhe |
|---|---|---|
| `npm run build` | ✅ | Vite 6 OK (~649 kB JS gzip ~183 kB); warning de chunk > 500 kB |
| Rotas staff | ✅ | `/meu-dia`, `/painel-geral`, `/quadros`, `/clientes/:id/:tab`, `/admin`, `/biblioteca`, `/conteudo-vesto`, `/indicadores`, `/playbooks` |
| Portal cliente | ✅ | `/portal` com Para aprovar, Diagnóstico, Plano de ação, Conteúdo |

---

## 3. Migrations novas

Arquivos: `005` … `015` + bundle `supabase/APPLY-V4.sql` (gerar/atualizar com `node scripts/concat-v4-migrations.mjs`).

| Migration | Tabelas / objetos principais |
|---|---|
| `005_recurrences.sql` | `item_recurrences`; `items.recurrence_id`; RLS staff |
| `006_automations.sql` | `board_automations`, `automation_events`, `automation_runs`; triggers; `automation_skip_on` |
| `007_client_profile.sql` | `client_profile`, `client_contracts` (admin-only), view `client_contract_admin` |
| `008_ai.sql` | `ai_runs`; `integration_settings.ai_config` |
| `009_raiox.sql` | `raiox_criteria`, `raiox_sessions`, `raiox_findings` + seed critérios |
| `010_library.sql` | `library_items` |
| `011_content.sql` | `content_plans`, `content_entries`; colunas de aprovação em `items`; RPCs cliente |
| `012_accounts_scan.sql` | `anomaly_rules` (9 seeds), `account_snapshots`, `meta_config` (default **api_version v27.0**) |
| `013_checkins_indicators.sql` | `daily_checkins`, `sales_weekly`, `indicator_goals` |
| `014_playbooks.sql` | `playbooks`, `playbook_versions` + seed 6 páginas; `items.playbook_id` |
| `015_cron_v4.sql` | Extensões + **jobs comentados** (descomentar com secret) |

### Aplicação nesta sessão

| Item | Status | Detalhe |
|---|---|---|
| DDL no projeto `ovgjuyjdczbrbmgupbok` | ❌ / pendente manual | Pooler/DB host inacessíveis daqui (`tenant not found` / `ENOENT`); MCP Supabase aponta para outro projeto |
| Seeds API (recorrências) | ⚠️ | Templates de itens criados via service role, mas `item_recurrences` ainda não existia no schema cache |
| `select * from cron.job` | ⚠️ | Não consultável daqui; jobs v4 estão comentados em `015` até o Leo descomentar |

**Ação obrigatória do Leo:** colar `supabase/APPLY-V4.sql` no SQL Editor (como na v3) e só então rodar seeds/deploys.

### Policies (padrão)

- Staff (`is_staff`): CRUD nas tabelas operacionais novas.
- Admin (`is_admin`): `client_contracts`, metas, critérios Raio-X editáveis, playbooks write, integration secrets.
- Cliente: só Raio-X **publicado** do próprio `client_id`; cronogramas `enviado_cliente`/`aprovado` próprios; itens `visible_to_client` / aprovação; **não** vê contratos, snapshots, library, ai_runs, anomaly_rules, playbooks, automações, recorrências.

### Cron jobs previstos (após descomentar `015`)

| Job | Schedule (UTC approx) | Function |
|---|---|---|
| `generate-recurrences-0530` | 05:30 SP | `generate-recurrences` |
| `run-automations-minutely` | `* * * * *` | `run-automations` |
| `accounts-scan-0815-weekdays` | 08:15 SP dias úteis | `accounts-scan` |
| (v3) WhatsApp / daily-reports | ver `004_cron.sql` | `whatsapp-dispatch`, `daily-reports` |

---

## 4. RLS (`scripts/test-rls.mjs`)

Estendido para v4:

- cliente não vê: `client_contracts`, `account_snapshots`, `library_items`, `ai_runs`, `anomaly_rules`, `item_recurrences`, automações, playbooks, check-ins, sales_weekly, indicator_goals;
- cliente não vê Raio-X em `rascunho`;
- cliente A não vê Raio-X / cronograma / aprovações do cliente B;
- team não vê `client_contracts`; team lê `library_items`.

| Execução | Status |
|---|---|
| Rodar após APPLY-V4 + `TEST_*` | ⚠️ pendente (schema v4 ainda não aplicado no projeto) |

---

## 5. Fluxos ponta a ponta

| Fluxo | Status | Resultado |
|---|---|---|
| Tarefa recorrente + `generate-recurrences` | ⚠️ | UI + Edge Function + seed script prontos; bloquear até DDL `005` + deploy |
| Automação status→Revisão notificar | ⚠️ | `006` + `run-automations` + UI Automações + seed; aguarda DDL/deploy |
| Raio-X completo (preencher → material → plano → publicar → portal) | ⚠️ | UI/API/`ai` tasks prontas; depende de `009` + `OPENAI_API_KEY` |
| Biblioteca (link, campeão, IA) | ⚠️ | `/biblioteca` + ItemDrawer; mineração Meta Ads **fora** (limitação API) |
| Cronograma IA → produção → cliente aprova/ajusta | ⚠️ | `011` + portal + RPCs; quadro “Fila de produção criativa” e Gustavo necessários |
| `accounts-scan` conta real | ⚠️ | Token Meta não configurado nesta sessão; Graph/Marketing API default **v27.0** (v21 Marketing já expirou) |
| Check-in manhã/fechamento + relatório | ⚠️ | Cards Meu dia + `daily-reports` atualizado; texto gerado só após deploy + cron |
| Indicadores com dados reais | ⚠️ | `/indicadores` pronto; precisa dados pós-migração |
| Rotação acessos legados (1 cliente teste) | ⚠️ | Admin → filtro + `rotate_legacy_credentials`; não executado em produção nesta sessão |

---

## 6. Custos (estimativa)

| Recurso | Estimativa |
|---|---|
| IA (`ai_runs`) | Sem runs reais ainda. Ordem de grandeza pós go-live: Raio-X (~2–4k tokens/sessão), mensagem_cliente (~300–800), cronograma (~1–2k), analise_criativo (~500–1k). Com ~20 clientes/mês: **US$ 5–25** em `gpt-4o-mini` (ajustar após 1ª semana de `ai_runs`) |
| Graph API / dia | 1 scan × N contas × (~3–5 calls: account, insights ontem, insights 7d, ads reprovados). Ex.: 20 contas ≈ **60–100 calls/dia** nos dias úteis; backoff na Edge Function |

---

## 7. Pendências manuais para o Leo

1. **Aplicar** `supabase/APPLY-V4.sql` no SQL Editor do projeto `ovgjuyjdczbrbmgupbok`.
2. **Secrets** Edge Functions: `OPENAI_API_KEY`, `CRON_SECRET`; token Meta em Admin → Rotina de contas (`meta_config.system_user_token`, service_role only).
3. **Deploy** functions: `generate-recurrences`, `run-automations`, `ai`, `accounts-scan`, `daily-reports`, `admin-users` (atualizada), `whatsapp-dispatch`.
4. **Descomentar** jobs em `015_cron_v4.sql` (e conferir `select * from cron.job`).
5. Seeds: `node scripts/seed-recurrences.mjs` e `node scripts/seed-automations.mjs`.
6. Preencher `ad_account_ids` / ficha dos clientes; revisar critérios Raio-X e `anomaly_rules`.
7. Revisar playbooks seed; criar/confirmar quadro **Fila de produção criativa**.
8. Rodar `node scripts/test-rls.mjs` com credenciais `TEST_*`.
9. Rotacionar senhas legadas no Admin e enviar mensagens.
10. **Limitação documentada:** busca automática na Biblioteca de Anúncios da Meta **fora** da v4 (API pública limitada para anúncios comerciais no Brasil); mineração = colar links em lote.

---

## 8. Arquivos criados / alterados (resumo)

### Commits desta entrega

1. `feat: tarefas recorrentes`
2. `feat: automacoes de quadro`
3. `feat: ficha do cliente e contrato`
4. `feat: base de IA`
5. `feat: Raio-X com material e plano gerados por IA`
6. `feat: biblioteca de campeoes`
7. `feat: cronogramas de conteudo`
8. `feat: aprovacoes e portal do cliente ampliado`
9. `feat: varredura automatica das contas Meta`
10. `feat: check-in diario e indicadores`
11. `feat: playbooks, rotacao de acessos, PWA e busca global`
12. *(este)* `docs: AUDITORIA-V4`

### Principais artefatos

- Migrations `005`–`015`, `APPLY-V4.sql`
- Edge: `generate-recurrences`, `run-automations`, `ai`, `accounts-scan`, `_shared/tom-vesto.ts`, updates em `daily-reports` / `admin-users`
- Features: boards (Repetir, Automações), Raio-X, Biblioteca, Conteúdo, Indicadores, Playbooks, Check-in, PWA, Ctrl/⌘K
- Scripts: `seed-recurrences`, `seed-automations`, `apply-sql`, `concat-v4-migrations`, `test-rls` (v4)

### Próximos passos sugeridos

1. APPLY-V4 + deploy functions + secrets.  
2. Seeds + 1 cliente de teste atravessando Raio-X → cronograma → aprovação.  
3. Configurar Meta token e um `ad_account_ids` real; rodar `accounts-scan` manual.  
4. Validar RLS e WhatsApp (check-in / anomalia vermelha).  
5. Code-split do bundle (>500 kB) quando houver folga.

---

## Meta Graph / Marketing API

Default no código e `meta_config`: **`v27.0`** (versão atual em dez/2026). Marketing API `v21.0` já expirou; não usar como default novo.
