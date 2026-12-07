-- Portal Vesto v4 — Etapa 6: Biblioteca de campeões

create table if not exists public.library_items (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  source text not null check (source in ('cliente','vesto','mineracao')),
  client_id uuid references public.clients(id) on delete set null,
  platform text check (platform in ('instagram','tiktok','meta_ads','youtube','outro')),
  format text check (format in ('reels','estatico','carrossel','stories','criativo_anuncio','ugc')),
  url text,
  media_paths text[] not null default '{}',
  thumb_path text,
  nicho text,
  objetivo text check (objetivo in ('conexao','autoridade','prova','venda','trend','bastidores')),
  hook text,
  structure text,
  why_it_works text,
  transcription text,
  metrics jsonb not null default '{}'::jsonb,
  is_champion boolean not null default false,
  tags text[] not null default '{}',
  added_by uuid references public.profiles(id),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

drop trigger if exists library_items_updated_at on public.library_items;
create trigger library_items_updated_at
  before update on public.library_items
  for each row execute function public.set_updated_at();

create index if not exists library_items_nicho_idx on public.library_items (nicho);
create index if not exists library_items_format_idx on public.library_items (format);
create index if not exists library_items_champion_idx on public.library_items (is_champion) where is_champion = true;

alter table public.library_items enable row level security;

drop policy if exists library_items_staff_all on public.library_items;
create policy library_items_staff_all on public.library_items for all to authenticated
  using (public.is_staff()) with check (public.is_staff());