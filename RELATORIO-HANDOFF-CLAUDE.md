# Portal Vesto — Relatório completo para handoff (Claude)

**Produto:** Portal interno da agência Vesto (performance / moda atacado).  
**URL produção:** https://portalvesto.vercel.app  
**Data deste relatório:** 08/12/2026  
**Objetivo deste doc:** entregar contexto total do que o portal faz, o que foi implementado, como está ligado (Supabase / Vercel / WhatsApp / OpenAI), para continuidade de desenvolvimento.

---

## 1. Visão geral

O Portal Vesto é o sistema operacional da equipe: tarefas do dia, clientes, onboarding, quadros estilo Monday, Raio-X de contas, conteúdo, biblioteca de criativos campeões, playbooks, indicadores, check-in diário e notificações WhatsApp automáticas.

Hoje o uso principal é **interno** (admin + time). Existe portal do cliente (`/portal`), mas o fluxo recente removeu envio/aprovação obrigatória para cliente nas tarefas — foco em operação da equipe.

**Stack**
- Frontend: React 19 + Vite 6 + React Router 7 + Lucide (`src/`)
- Tema: verde floresta + dourado (`src/theme.js`), CSS em `src/styles/global.css`
- Auth/DB/Storage/RLS: Supabase (`ovgjuyjdczbrbmgupbok.supabase.co`)
- Hosting + serverless APIs: Vercel (`api/`)
- Edge Functions Deno: `supabase/functions/`
- WhatsApp: Evolution API (instância operacional, saída **45 9906-1907** / `554599061907`)
- IA: OpenAI via `api/ai.js` (+ Edge `ai` quando ativa)

---

## 2. Papéis e autenticação

Roles em `profiles.role`:
| Role | Acesso |
|------|--------|
| `admin` | Tudo + `/admin` + visão equipe no Meu Dia |
| `team` | App staff (Meu Dia, clientes, quadros, etc.) |
| `client` | Só `/portal` |

Arquivos-chave:
- `src/features/auth/AuthProvider.jsx`
- `src/features/auth/LoginScreen.jsx`
- `src/features/auth/ChangePasswordScreen.jsx` (força troca se `must_change_password`)
- `src/App.jsx` (AuthGate + rotas lazy)

**Equipe cadastrada (scripts / produção)**

| Nome | Email | Role | WhatsApp |
|------|-------|------|----------|
| Leo | leo@vesto.com | admin | 5545999049134 |
| Raul | raul@vesto.com | admin | 554896928657 |
| Gustavo | gutinho@vesto.com | team | 554598519097 |
| Thiago | thiago@vesto.com | team | 554598219410 |

Remetente WhatsApp das notificações: **554599061907** (45 9906-1907).  
Senha temporária usada em seeds/testes da equipe (histórico): `VestoPortal2026!` (trocar em produção se ainda ativa).

---

## 3. Mapa de rotas (staff)

| Rota | Arquivo | O que faz |
|------|---------|-----------|
| `/meu-dia` | `src/features/my-day/MyDayPage.jsx` | Tarefas do dia, filtros admin por pessoa, criar task, check-in, notas, concluir com relatório |
| `/painel-geral` | `src/features/general-panel/GeneralPanelPage.jsx` | Visão agregada da equipe / ritmo |
| `/quadros` | `src/features/boards/BoardsPage.jsx` | Lista de boards |
| `/quadros/:boardId` | idem + `ItemDrawer.jsx` | Quadro (itens, grupos, drawer) |
| `/clientes` | `src/features/clients/ClientsPage.jsx` | Lista + modal Novo Cliente (onboarding rico) |
| `/clientes/:id/:tab?` | idem | Workspace: dados, raiox, conteúdo, tarefas, relatórios |
| `/biblioteca` | `src/features/library/LibraryPage.jsx` | Criativos campeões |
| `/conteudo-vesto` | `src/features/content/ContentPage.jsx` | Conteúdo interno |
| `/indicadores` | `src/features/indicators/IndicadoresPage.jsx` | KPIs / metas |
| `/playbooks` | `src/features/playbooks/PlaybooksPage.jsx` | Playbooks Markdown |
| `/admin` | `src/features/admin/AdminPage.jsx` | Equipe, WhatsApp, IA, Raio-X, rotina contas, settings |
| `/portal` | `src/features/client-portal/ClientPortalPage.jsx` | Visão do cliente |

Shell: `src/features/layout/AppShell.jsx` + busca global `GlobalSearch.jsx` (Ctrl/Cmd+K).

---

## 4. Meu Dia e tarefas (núcleo operacional)

### 4.1 Criar tarefa
- Modal “Nova tarefa”: título, cliente, **múltiplos responsáveis** (chips), descrição (“o que fazer”), prioridade, prazo.
- Salva no quadro pessoal (`kind=personal` / “Meu checklist”).
- Se há `assignee_ids`, chama automaticamente `notifyItemAssignees` → WhatsApp + notificação in-app.
- Código: `createItem` em `src/lib/api/items.js` + `src/lib/api/taskNotify.js` + `api/notify-assignees.js`.

### 4.2 Multi-assignee
- Campo `items.assignee_ids` (uuid[]).
- UI chips no Meu Dia e no `ItemDrawer`.
- Cada responsável marcado recebe a task no Meu Dia e no WhatsApp.

### 4.3 Abrir / editar
- Clique na linha abre `ItemDrawer` (portal via `createPortal` no `Drawer`/`Modal` — `src/components/ui/index.jsx`).
- Edita título, status, prioridade, prazo, responsáveis, descrição, instruções, recorrência, updates.

### 4.4 Concluir tarefa (check / status Feito)
- Checkbox no Meu Dia **ou** botão “Marcar como feito” / status “Concluído” no drawer.
- Abre modal obrigando **Observação / relatório** (“descreva o que foi feito”).
- Fluxo `completeItem(id, profileId, { observation })`:
  1. `status=done`, `completed_at`, `completed_by`
  2. Comentário `📋 Relatório de conclusão: …` em `item_updates`
  3. Sempre notifica o **Leo** no WhatsApp (quem finalizou + tarefa + cliente + relatório), mesmo que Leo tenha sido o criador
- Removido do drawer (uso interno): “Visível para o cliente”, “Requer aprovação do cliente”.

### 4.5 @Menções
- Nos Updates do drawer: digitar `@Leo`, `@Thiago`, etc. (ou chips).
- `extractMentionIds` + `notifyMentions` → notificação no portal + WhatsApp para cada mencionado.
- Motivo API: `reason: "mention"`.

### 4.6 Admin no Meu Dia
- Leo/Raul (admin) veem tarefas de toda a equipe (`listTeamDayItems`).
- Filtros: Todos / Gustavo / Leo / Raul / Thiago.

### 4.7 Check-in
- `CheckinCards.jsx` + tabela `daily_checkins`.
- Manhã: foco do dia.
- Noite (perto do horário de fechamento): resumo + bloqueios; opção de reagendar pendentes.

---

## 5. WhatsApp — como funciona

**Arquitetura**
1. Evento no app (criar/atribuir/prazo/concluir/menção).
2. `POST /api/notify-assignees` (JWT staff).
3. Insere em `notifications` + `whatsapp_outbox`.
4. Envio imediato via Evolution (`api/_lib/sendWhatsApp.js`).
5. Fallback/lote: `POST /api/whatsapp-dispatch` (admin/cron).

**Config:** `integration_settings` (provider `evolution`, `whatsapp_config` com baseUrl, instance, apiKey, from_number). **Não** depende só de env — está no banco.

**Motivos (`reason`)**
| reason | Destinatário | Conteúdo |
|--------|--------------|----------|
| `assign` | assignees | Nova tarefa + lembrete de alterar status ao concluir |
| `due_change` | assignees | Prazo atualizado + mesmo lembrete |
| `completed` | **sempre Leo** | Quem finalizou + relatório |
| `mention` | IDs mencionados | Texto do comentário |

**Lembrete incluído nas mensagens de assign/due:**
> ⚠️ Lembrete: ao concluir, altere o status da tarefa para Concluído no Portal e descreva o que foi feito.

**Modelo — nova tarefa**
```
📋 *Nova tarefa — Portal Vesto*

*Tarefa:* …
*Cliente:* …
*Prazo:* …
*Prioridade:* …
*O que fazer:* … (se houver)

⚠️ *Lembrete:* ao concluir, altere o status…

🔗 https://portalvesto.vercel.app/meu-dia
```

**Modelo — concluída (para Leo)**
```
✅ *Tarefa finalizada — Portal Vesto*

*Quem finalizou:* …
*Tarefa:* …
*Cliente:* …
*Relatório:* …

🔗 …/meu-dia?item=…
```

Scripts úteis:
- `scripts/sync-team-whatsapp.mjs`
- `scripts/bootstrap-notify-bypass.mjs`

---

## 6. Clientes / onboarding

Modal **Onboarding — Novo Cliente** (`ClientsPage.jsx`) pede:

1. Nome (contato)
2. Empresa
3. Número da empresa (salvo em `notes` como `Telefone empresa: …` — coluna dedicada `phone` ainda não existe no schema)
4. E-mail de acesso (opcional → cria user role client + senha temp)
5. Nome do BM → `clients.bm`
6. ID da conta de anúncios → `clients.pixel` (campo reaproveitado)
7. Link Drive criativos → `drive_link`
8. Link Drive catálogo → `catalogo` jsonb `{ type: "drive", value }`
9. Orçamento mensal tráfego → `orcamento_mensal`
10. Vendedores (nome + número, lista dinâmica) → `vendedores` jsonb `[{name, phone}]`
11. Executor + checkbox “Criar quadro de onboarding”

Fases: `onboarding | raio_x | implementacao | rotina | pausado | encerrado`  
Saúde: `verde | amarelo | vermelho`

Workspace do cliente: ficha (`client_profile`), contrato (`client_contracts`), Raio-X, conteúdo, tarefas, relatórios, touchpoints.

---

## 7. Demais módulos (o que cada um faz)

### Quadros (`boards`)
- Tipos: personal, client, custom, template.
- Itens com grupos/colunas/views; drawer completo; recorrências (`item_recurrences`).
- Automações estilo Monday: `BoardAutomationsPanel.jsx` + Edge `run-automations`.

### Raio-X
- Critérios admin + sessão por cliente + findings.
- Pode gerar plano de ação / material.
- UI: `RaioxTab.jsx`, `RaioxAdminPanel.jsx`.

### Biblioteca
- Cards de criativos campeões (métricas, formato, objetivo).
- “Marcar como campeão” a partir do item do quadro.

### Conteúdo
- Planos e peças (`content_plans`, `content_entries`).
- Rota Vesto ou por cliente.

### Playbooks
- Markdown versionado (`playbooks`, `playbook_versions`).
- Seeds: onboarding D0–D21, rotina, tom WhatsApp, etc.

### Indicadores
- Check-in %, prazo, contas verdes, metas (ex.: Gustavo), `sales_weekly`.

### Admin
- Usuários, horários de check-in/fechamento, WhatsApp outbox, templates, IA, Raio-X, rotina de contas (`RotinaContasAdminPanel.jsx`), Meta/accounts scan.

### Painel geral
- Visão do ritmo da casa; criar task para pessoa.

### Portal do cliente
- Aprovações, plano, conteúdo, diagnóstico, tarefas visíveis, relatórios (quando habilitado).

### IA (`api/ai.js`)
- Tasks: análise criativa, mensagem cliente, etc. (OpenAI).
- Log em `ai_runs`.

### Accounts scan
- Snapshots Meta + `anomaly_rules` → saúde sugerida.

---

## 8. Banco de dados (principais tabelas)

**Core:** `profiles`, `clients`, `client_touchpoints`, `boards`, `board_*`, `items`, `item_updates`, `item_files`, `notifications`, `whatsapp_outbox`, `app_settings`, `integration_settings`, `personal_notes`, `reports`

**V4+:** `item_recurrences`, `board_automations`, `automation_*`, `client_profile`, `client_contracts`, `ai_runs`, `raiox_*`, `library_items`, `content_*`, `anomaly_rules`, `account_snapshots`, `daily_checkins`, `sales_weekly`, `indicator_goals`, `playbooks`, `playbook_versions`

Migrations: `supabase/migrations/001`…`016`  
Aplicação consolidada: `supabase/APPLY-V4.sql`, `APPLY-TASK-NOTIFY.sql`  
RLS: helpers `is_admin()`, `is_staff()`, `my_client_id()`, `can_read_board()`, etc.

**Nota operacional:** em várias sessões o agente **não conseguiu aplicar DDL remoto** (IPv6/pooler/MCP apontando projeto errado). Workarounds usaram APIs Vercel + `service_role` via scripts locais (`scripts/supabase-admin.mjs`).

---

## 9. APIs Vercel (`api/`)

| Arquivo | Função |
|---------|--------|
| `notify-assignees.js` | Notifica assign / due / completed / mention + WhatsApp imediato |
| `whatsapp-dispatch.js` | Processa fila `whatsapp_outbox` |
| `ai.js` | Proxy OpenAI autenticado |
| `apply-task-notify.js` | Setup SQL notify (quando DB acessível) |
| `_lib/sendWhatsApp.js` | Evolution / Z-API / webhook |

`vercel.json`: SPA rewrite, functions com memory/maxDuration; crons removidos em um momento porque `CRON_SECRET` com whitespace quebrava deploy — dispatch pode ser chamado sob demanda.

---

## 10. Variáveis de ambiente

**Frontend (Vercel)**
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

**Server**
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- `OPENAI_API_KEY`
- `CRON_SECRET` (se reativar crons)
- Opcional: `DATABASE_URL` / pooler para scripts de migration

WhatsApp e Meta ficam em **`integration_settings`** no Supabase (não só env).

---

## 11. O que foi implementado recentemente (sessão / rodada atual)

Prioridade desta rodada de evolução:

1. **Assignees + WhatsApp** da equipe (Leo, Gustavo, Raul, Thiago) saindo de **45 9906-1907**.
2. **Envio automático** ao criar task com responsável(is).
3. **Multi-responsável** por task (chips).
4. Número do Thiago atualizado para **45 9821-9410** + reenvio de tarefas abertas.
5. Correção tela branca Meu Dia (`myClients` undefined).
6. Correção cliques nas tasks (hit area, portal do Drawer/Modal, scroll 100vh, soft reload).
7. **Conclusão com relatório obrigatório** + aviso sempre ao Leo no WhatsApp.
8. Lembrete de status nas mensagens de assign/due.
9. **@menções** → notificação + WhatsApp.
10. Remoção das opções de cliente nas tasks (uso interno).
11. **Formulário Novo Cliente** expandido (BM, ads, drives, vendedores, orçamento, telefone).

Arquivos quentes dessa rodada:
- `src/features/my-day/MyDayPage.jsx`
- `src/features/boards/ItemDrawer.jsx`
- `src/lib/api/items.js`, `taskNotify.js`
- `api/notify-assignees.js`
- `src/components/ui/index.jsx` (Modal/Drawer via `createPortal`)
- `src/features/layout/AppShell.jsx`
- `src/features/clients/ClientsPage.jsx`
- `scripts/sync-team-whatsapp.mjs`

---

## 12. Limitações / dívidas conhecidas

- Coluna `clients.phone` **não existe**; telefone da empresa vai para `notes`.
- Campo `pixel` guarda **ID da conta de ads** no onboarding novo (legado era Pixel ID).
- DDL remoto às vezes falha do ambiente do agente → preferir SQL no Dashboard Supabase ou scripts com `DATABASE_URL`.
- MCP `user-supabase` pode estar linkado a **outro** projeto (já retornou “profiles does not exist”).
- Portal cliente e aprovações existem no schema/UI, mas o fluxo de task atual foi desacoplado do cliente.
- Edge Functions `notify-assignees` / WhatsApp podem estar desatualizadas vs API Vercel (fonte de verdade recente: `api/notify-assignees.js`).
- Performance: lazy routes + code-split Vite já aplicados; Meu Dia admin carrega até 500 items abertos.

---

## 13. Como rodar / deploy

```bash
npm install
npm run dev          # local
npm run build
npx vercel deploy --prod --yes
```

Scripts úteis:
- `node scripts/sync-team-whatsapp.mjs`
- `node scripts/seed-admins.mjs`
- `node scripts/run-migration.mjs`

---

## 14. Estrutura de pastas (mapa mental)

```
src/
  App.jsx, main.jsx, theme.js, styles/global.css
  features/{auth,layout,my-day,boards,clients,admin,client-portal,
            library,content,indicators,playbooks,general-panel,raiox}/
  lib/{supabase.js,phone.js,dates.js,api/*}
api/{notify-assignees,whatsapp-dispatch,ai,apply-task-notify,_lib/}
supabase/{migrations,functions,APPLY-V4.sql,APPLY-TASK-NOTIFY.sql}
scripts/*.mjs
vercel.json, vite.config.js, package.json
```

---

## 15. Prompt sugerido para colar no Claude

> Você vai continuar o Portal Vesto (React/Vite + Supabase + Vercel).  
> Leia o relatório `RELATORIO-HANDOFF-CLAUDE.md` no root.  
> Produção: https://portalvesto.vercel.app.  
> WhatsApp sai de 554599061907 via Evolution; conclusão de task sempre avisa Leo (5545999049134).  
> Fonte de verdade de notify: `api/notify-assignees.js` + `src/lib/api/taskNotify.js`.  
> Não invente schema: confira `supabase/migrations` e `APPLY-V4.sql`.  
> Preferência do produto agora: uso interno da equipe (tarefas, WhatsApp, clientes/onboarding), não priorizar portal do cliente.

---

*Fim do relatório.*
