-- Bucket público para PDFs de catálogo (até 50MB)
-- Execute no SQL Editor do Supabase se o script setup não criar automaticamente.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'catalogos',
  'catalogos',
  true,
  52428800,
  array['application/pdf']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "catalogos_public_read" on storage.objects;
create policy "catalogos_public_read"
  on storage.objects for select
  to public
  using (bucket_id = 'catalogos');

drop policy if exists "catalogos_anon_insert" on storage.objects;
create policy "catalogos_anon_insert"
  on storage.objects for insert
  to anon, authenticated
  with check (bucket_id = 'catalogos');

drop policy if exists "catalogos_anon_update" on storage.objects;
create policy "catalogos_anon_update"
  on storage.objects for update
  to anon, authenticated
  using (bucket_id = 'catalogos')
  with check (bucket_id = 'catalogos');

drop policy if exists "catalogos_anon_delete" on storage.objects;
create policy "catalogos_anon_delete"
  on storage.objects for delete
  to anon, authenticated
  using (bucket_id = 'catalogos');
