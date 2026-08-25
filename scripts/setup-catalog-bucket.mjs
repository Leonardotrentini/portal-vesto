/**
 * Cria bucket de catálogos no Supabase Storage (até 50MB) + policies.
 * Uso: npm run supabase:catalog-bucket
 */
import { createClient } from "@supabase/supabase-js";
import { loadEnv } from "./load-env.mjs";

loadEnv();

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.error("❌ SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY necessários no .env.local");
  process.exit(1);
}

const admin = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const BUCKET = "catalogos";
const LIMIT = 50 * 1024 * 1024;

console.log("🪣 Configurando bucket:", BUCKET);

const { data: buckets, error: listErr } = await admin.storage.listBuckets();
if (listErr) {
  console.error("❌ listBuckets:", listErr.message);
  process.exit(1);
}

const exists = (buckets || []).some(b => b.id === BUCKET || b.name === BUCKET);

if (exists) {
  const { error: updErr } = await admin.storage.updateBucket(BUCKET, {
    public: true,
    fileSizeLimit: LIMIT,
    allowedMimeTypes: ["application/pdf"],
  });
  if (updErr) console.warn("⚠️  updateBucket:", updErr.message);
  else console.log("✅ Bucket atualizado (público, 50MB, PDF)");
} else {
  const { error: createErr } = await admin.storage.createBucket(BUCKET, {
    public: true,
    fileSizeLimit: LIMIT,
    allowedMimeTypes: ["application/pdf"],
  });
  if (createErr) {
    console.error("❌ createBucket:", createErr.message);
    process.exit(1);
  }
  console.log("✅ Bucket criado (público, 50MB, PDF)");
}

// Policies via Management API não estão no client JS — tentamos SQL com pg se DATABASE_URL existir
const dbUrl = process.env.DATABASE_POOLER_URL || process.env.DATABASE_URL;
if (dbUrl) {
  try {
    const pg = await import("pg");
    const client = new pg.default.Client({
      connectionString: dbUrl,
      ssl: { rejectUnauthorized: false },
      connectionTimeoutMillis: 8000,
    });
    await client.connect();
    await client.query(`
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
    `);
    await client.end();
    console.log("✅ Policies RLS do Storage aplicadas");
  } catch (e) {
    console.warn("⚠️  Não foi possível aplicar policies via Postgres:", e.message);
    console.warn("   → Rode supabase/migrations/002_catalogos_storage.sql no SQL Editor.");
  }
} else {
  console.warn("ℹ️  Sem DATABASE_URL — rode supabase/migrations/002_catalogos_storage.sql no SQL Editor.");
}

const testPath = `_health/${Date.now()}.pdf`;
const tinyPdf = Buffer.from("%PDF-1.1\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const { error: upErr } = await admin.storage.from(BUCKET).upload(testPath, tinyPdf, {
  contentType: "application/pdf",
  upsert: true,
});
if (upErr) {
  console.error("❌ Teste de upload (service role) falhou:", upErr.message);
  process.exit(1);
}
await admin.storage.from(BUCKET).remove([testPath]);
console.log("✅ Upload de teste OK");
console.log("🎉 Bucket catalogos pronto");
