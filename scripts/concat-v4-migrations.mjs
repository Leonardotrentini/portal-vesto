/**
 * Concatena migrations 005–015 em um único SQL para colar no Supabase SQL Editor.
 * Uso: node scripts/concat-v4-migrations.mjs
 * Saída: supabase/APPLY-V4.sql
 */
import { readFileSync, writeFileSync, readdirSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dir = resolve(root, "supabase/migrations");
const files = readdirSync(dir)
  .filter((f) => /^0(0[5-9]|1[0-5])_.*\.sql$/.test(f))
  .sort();

const parts = [
  "-- Portal Vesto v4 — aplicar no SQL Editor (005→015)",
  "-- Gerado por scripts/concat-v4-migrations.mjs",
  "",
];
for (const f of files) {
  parts.push(`\n-- ========== ${f} ==========\n`);
  parts.push(readFileSync(resolve(dir, f), "utf8").trim());
  parts.push("\n");
}
const out = resolve(root, "supabase/APPLY-V4.sql");
writeFileSync(out, parts.join("\n"), "utf8");
console.log("OK", out, `(${files.length} arquivos)`);
files.forEach((f) => console.log(" -", f));
