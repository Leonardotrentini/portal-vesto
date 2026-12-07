import pg from "pg";
import { readFileSync } from "fs";
import { resolve } from "path";
import { loadEnv } from "./load-env.mjs";

loadEnv();
const file = process.argv[2];
if (!file) {
  console.error("Uso: node scripts/apply-sql.mjs supabase/migrations/005_recurrences.sql");
  process.exit(1);
}
const cs = process.env.DATABASE_POOLER_URL || process.env.DATABASE_URL;
if (!cs) {
  console.error("DATABASE_POOLER_URL ausente");
  process.exit(1);
}
const sql = readFileSync(resolve(file), "utf8");
const client = new pg.Client({ connectionString: cs, ssl: { rejectUnauthorized: false } });
await client.connect();
try {
  await client.query(sql);
  console.log("✅", file);
} catch (e) {
  console.error("❌", e.message);
  process.exit(1);
} finally {
  await client.end();
}
