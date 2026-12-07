-- Portal Vesto v4 — Etapa 11: playbooks

alter table public.items
  add column if not exists playbook_id uuid;

create table if not exists public.playbooks (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  title text not null,
  category text not null check (category in ('funcoes','onboarding','raiox','rotina','conteudo','comercial')),
  body_md text not null default '',
  position int not null default 0,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

drop trigger if exists playbooks_updated_at on public.playbooks;
create trigger playbooks_updated_at
  before update on public.playbooks
  for each row execute function public.set_updated_at();

create table if not exists public.playbook_versions (
  id uuid primary key default gen_random_uuid(),
  playbook_id uuid not null references public.playbooks(id) on delete cascade,
  body_md text not null,
  edited_by uuid references public.profiles(id),
  created_at timestamptz default now()
);

create index if not exists playbook_versions_playbook_idx on public.playbook_versions (playbook_id, created_at desc);

do $$ begin
  alter table public.items
    add constraint items_playbook_id_fkey
    foreign key (playbook_id) references public.playbooks(id) on delete set null;
exception when duplicate_object then null;
end $$;

alter table public.playbooks enable row level security;
alter table public.playbook_versions enable row level security;

drop policy if exists playbooks_staff_read on public.playbooks;
create policy playbooks_staff_read on public.playbooks for select to authenticated
  using (public.is_staff());

drop policy if exists playbooks_admin_write on public.playbooks;
create policy playbooks_admin_write on public.playbooks for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists playbook_versions_staff_read on public.playbook_versions;
create policy playbook_versions_staff_read on public.playbook_versions for select to authenticated
  using (public.is_staff());

drop policy if exists playbook_versions_admin_insert on public.playbook_versions;
create policy playbook_versions_admin_insert on public.playbook_versions for insert to authenticated
  with check (public.is_admin());

grant select on public.playbooks to authenticated;
grant select on public.playbook_versions to authenticated;

insert into public.playbooks (slug, title, category, position, body_md) values
(
  'funcoes-responsabilidades',
  'Funções e responsabilidades',
  'funcoes',
  1,
  $pb$# Funções e responsabilidades

## Leo (admin)
- Produto: CRM Vesto, catálogo, downsell.
- Processos, playbooks e padronização da operação.
- Closer e dono das contas **antigas dele** e das **grandes** (investimento acima de R$ 3k).

## Raul (admin)
- Pré-venda: monitora o SDR de IA, intervém, liga para leads quentes e agenda calls.
- Fecha clientes mais simples.
- Dono das contas antigas dele.

## Thiago (equipe)
- Executor nas contas do Leo e do Raul.
- Dono das contas **novas** (até ~20 clientes).

## Gustavo (equipe)
- Criativos dos clientes, creator da Vesto, curador da biblioteca de campeões.

## Dono da conta × Executor
- **Dono** fala com o cliente, decide estratégia e faz o report oficial.
- **Executor** varre contas, ajusta campanhas, sobe anúncios, rascunha mensagens e levanta alertas.
- O cliente **nunca** pode sentir que foi “repassado” para outra pessoa — uma só voz, um só relacionamento.
$pb$
),
(
  'onboarding-d0-d21',
  'Onboarding (D0 → D21)',
  'onboarding',
  2,
  $pb$# Onboarding — D0 a D21

## D0 — Fechamento
- O closer cria o grupo de WhatsApp, preenche a ficha no portal e marca o onboarding para o **dia seguinte**.

## D1 — Kickoff
- Call de onboarding: explicar o trabalho e cada etapa do método.
- Checklist de acessos (BM, pixel, catálogo, CRM). Acesso pendente vira **cobrança diária** até liberar.

## D3–D7 — Estrutura
- Análise da conta existente ou criação da estrutura do zero.
- 1º feedback ao cliente, script comercial e referências de criativos.
- Pedido formal para o Gustavo (prazos claros no quadro).

## D7–D14 — Raio-X
- Raio-X completo (critérios no playbook de Raio-X).

## D14 — Plano
- Material de falhas + plano de ação + cronogramas de conteúdo.

## Até D21 — Go live
- Criativos entregues, eventos/CAPI testados, campanha no ar.
- Números de referência registrados na ficha do cliente.
$pb$
),
(
  'raio-x-operacao',
  'Raio-X — como operar',
  'raiox',
  3,
  $pb$# Raio-X na operação

Use os critérios configurados no Admin (aba Raio-X). Para cada item:

1. **Pontue com honestidade** (verde / amarelo / vermelho).
2. Registre **evidência** — print, link, número.
3. Priorize impacto em **conversão e recompra**.

## Regra de ouro
> **Primeiro arruma a casa, depois traz gente.**

Não escale tráfego com atendimento quebrado, catálogo confuso ou CRM sem follow-up.

## Onde olhar
- **Anúncios:** criativo, oferta, público, frequência.
- **Site/landing:** velocidade, prova social, CTA.
- **WhatsApp:** tempo de resposta, script, etiquetas.
- **CRM:** etapas, taxa por etapa, vendedores.

Publique no portal só o que o cliente precisa ver; o resto fica interno.
$pb$
),
(
  'rotina-diaria-contas',
  'Rotina diária de contas',
  'rotina',
  4,
  $pb$# Rotina diária de contas

## 09:00 — Varredura (executor)
- Varre todas as contas (scan automático + olho humano).
- Marca 🟢🟡🔴 pela tabela de anomalias.
- Para cada 🟡/🔴: o que aconteceu, causa provável, o que vai fazer, **rascunho da mensagem** (tom do dono da conta).

## 10:00 — Revisão (dono)
- Revisa itens da “Rotina diária de contas”.
- Ajusta texto e **envia no grupo** do cliente.
- Ao enviar: registra touchpoint `alerta_anomalia` e confirma o semáforo no portal.

## Relacionamento
- Pedido de feedback **2–3x/semana** em dias fixos (grupo A seg/qui, grupo B ter/sex).
- Clientes no CRM: report semanal.
- **REGRA ABSOLUTA:** antecipar. Se o cliente cobrar antes, registrar **“cliente cobrou”** (meta zero).
- Nenhuma conta passa de **2 dias úteis** sem contato.

> Relacionamento é o sucesso.
$pb$
),
(
  'fila-gustavo',
  'Fila e rotina do Gustavo',
  'conteudo',
  5,
  $pb$# Fila e rotina — Gustavo

## Ordem fixa de prioridade
1. **Criativos de clientes com prazo** (quadro / Meu dia).
2. **Conteúdo Vesto** (banco de pautas + meta semanal).
3. **Ferramentas e biblioteca** (minerar, catalogar campeões).

## Banco de pautas
- Alimentar ideias durante a semana (notas rápidas, links, referências).
- Nunca começar gravação sem pauta aprovada.

## Janelas de gravação
- 2× 20 min/semana com o Leo.
- 1× com o Raul.

## Regra
Se a fila 1 estiver vazia, **desce para a fila 2**. Nunca ficar parado sem entrega na semana.
$pb$
),
(
  'tom-whatsapp',
  'Tom de voz no WhatsApp',
  'comercial',
  6,
  $pb$# Tom de voz no WhatsApp (Vesto)

## Como o Leo fala
- Direto, humano, parceiro — não “robô de agência”.
- Frases curtas. Explica o **porquê** antes do pedido.
- Assume responsabilidade: “a gente ajusta”, “já estou vendo”.

## O que denuncia automação
- Textões genéricos, emojis em excesso, “Prezado cliente”.
- Copiar/colar igual para todo mundo sem contexto.

## Estrutura sugerida
1. Contexto (o que vimos nos números).
2. O que isso significa para o negócio deles.
3. Próximo passo claro (e prazo se houver).
4. Pergunta aberta ou confirmação.

## Assinatura
Mensagens ao cliente saem **em nome do dono da conta**, mesmo quando o executor rascunhou. Revise sempre antes de enviar.
$pb$
)
on conflict (slug) do update set
  title = excluded.title,
  category = excluded.category,
  body_md = excluded.body_md,
  position = excluded.position;