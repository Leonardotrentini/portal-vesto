# Auditoria runtime — Portal Vesto (2026-12-07)

## Veredito

O front **v4 está no ar**, mas o **banco ainda está só na v3**.  
Por isso Playbooks, Biblioteca, Conteúdo, Indicadores (parciais), Raio-X, Automações e recorrências aparecem vazios ou quebrados.

**Ação #1 (obrigatória):** no Supabase SQL Editor do projeto `ovgjuyjdczbrbmgupbok`, cole e rode o arquivo:

`supabase/APPLY-V4.sql`

(igual você fez com o `003_schema_v3.sql`)

---

## O que está ok

| Área | Status |
|---|---|
| Deploy Vercel + login Auth | ✅ |
| Clientes migrados (23) | ✅ |
| Quadros por cliente + Rotina diária | ✅ (estrutura; poucos itens) |
| Painel geral / Meu dia shell | ✅ |
| Identidade visual | ✅ |

## O que precisa arrumar

| Problema | Causa | Fix |
|---|---|---|
| **Playbooks vazio** (“nada pra adicionar”) | Tabela `playbooks` + seed **não existem** no banco | Rodar `APPLY-V4.sql` (migration 014 inclui as 6 páginas) |
| **Indicadores** em “Carregando…” | Queries em tabelas v4 inexistentes + erro não tratado | UI endurecida; some após APPLY-V4 |
| **Biblioteca** sem cards | Sem `library_items` | APPLY-V4 (010) |
| **Conteúdo Vesto** “Nenhum plano” | Sem `content_plans` (esperado até criar) + tabela ausente | APPLY-V4 (011) + criar plano |
| **Quadros de cliente vazios** | Migração trouxe só ~4–12 itens do JSON antigo | Normal; criar tarefas / templates onboarding |
| **Painel 0 tarefas** | Poucos itens com prazo hoje | Normal até rotina/recorrências |
| **Saúde 23 verdes** | Default da migração | Varredura Meta (accounts-scan) após token + `ad_account_ids` |
| **Automações / Repetir** | Sem `board_automations` / `item_recurrences` | APPLY-V4 (005–006) + deploy Edge Functions |
| **Edge Functions** | Não deployadas (CLI sem acesso ao projeto) | Deploy manual no dashboard: `ai`, `generate-recurrences`, `run-automations`, `accounts-scan`, `daily-reports`, `admin-users` |
| **Secrets** | OPENAI / Meta / CRON | Configurar no Supabase |

## Depois do APPLY-V4

```bash
node scripts/seed-recurrences.mjs
node scripts/seed-automations.mjs
```

Recarregar o portal: Playbooks deve listar as 6 páginas seed.

## Login (resetado nesta auditoria)

- `leo@vesto.com` / `Vesto2026Leo`  
  (troque a senha se o app pedir)
