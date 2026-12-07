O adapter `src/lib/storage.js` (JSON único em `portal_storage`) foi removido do fluxo do app na v3.

A tabela `public.portal_storage` permanece no banco **bloqueada por RLS** (sem policies para anon/authenticated) até o Leo validar a migração e apagar manualmente.
