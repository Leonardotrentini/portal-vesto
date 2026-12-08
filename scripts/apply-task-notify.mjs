/**
 * Aplica APPLY-TASK-NOTIFY.sql via Postgres (IPv6 / pooler).
 * node scripts/apply-task-notify.mjs
 */
import pg from "pg";
import dns from "dns/promises";
import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { loadEnv } from "./load-env.mjs";

loadEnv();

const __dir = dirname(fileURLToPath(import.meta.url));
const sqlPath = resolve(__dir, "../supabase/APPLY-TASK-NOTIFY.sql");
const sql = readFileSync(sqlPath, "utf8");

const raw = process.env.DATABASE_POOLER_URL || process.env.DATABASE_URL;
if (!raw) {
  console.error("DATABASE_URL ausente");
  process.exit(1);
}

const u = new URL(raw.replace(/^postgres(ql)?:\/\//, "postgresql://"));
const password = decodeURIComponent(u.password);
const ref = "ovgjuyjdczbrbmgupbok";

const candidates = [];

// IPv6 direto do host db.*
try {
  const aaaa = await dns.resolve6(`db.${ref}.supabase.co`);
  for (const ip of aaaa) {
    candidates.push(`postgresql://postgres:${encodeURIComponent(password)}@[${ip}]:5432/postgres`);
  }
} catch {
  /* ignore */
}

const regions = ["us-east-1", "us-east-2", "sa-east-1", "us-west-1", "eu-west-1", "eu-central-1"];
for (const region of regions) {
  for (const aws of ["aws-0", "aws-1", "aws-2"]) {
    candidates.push(
      `postgresql://postgres.${ref}:${encodeURIComponent(password)}@${aws}-${region}.pooler.supabase.com:6543/postgres`,
    );
    candidates.push(
      `postgresql://postgres.${ref}:${encodeURIComponent(password)}@${aws}-${region}.pooler.supabase.com:5432/postgres`,
    );
  }
}
candidates.push(raw);

let client = null;
for (const cs of candidates) {
  const host = cs.replace(/:[^:@]+@/, ":***@").match(/@([^/?]+)/)?.[1];
  process.stdout.write(`Trying ${host} ... `);
  const c = new pg.Client({
    connectionString: cs,
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 8000,
  });
  try {
    await c.connect();
    console.log("OK");
    client = c;
    break;
  } catch (e) {
    console.log("FAIL", e.code || "", String(e.message).slice(0, 100));
    try { await c.end(); } catch { /* */ }
  }
}

if (!client) {
  console.error("Sem conexão Postgres");
  process.exit(1);
}

try {
  await client.query(sql);
  console.log("✅ APPLY-TASK-NOTIFY aplicado");

  const { rows: phones } = await client.query(
    `select name, email, whatsapp from public.profiles where role in ('admin','team') order by name`,
  );
  console.log("phones", phones);

  const { rows: cfg } = await client.query(
    `select whatsapp_enabled, whatsapp_provider, whatsapp_config from public.integration_settings where id = 1`,
  );
  console.log("integration", cfg[0]);
} catch (e) {
  console.error("❌", e.message);
  process.exit(1);
} finally {
  await client.end();
}
