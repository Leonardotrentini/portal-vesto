/**
 * Atualiza VITE_SUPABASE_* na Vercel (production + preview) com os valores do .env.local.
 * Uso: node scripts/sync-vercel-supabase-env.mjs
 */
import { spawnSync } from "child_process";
import { loadEnv } from "./load-env.mjs";

loadEnv();
const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").trim();
const anon = (process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "").trim();
if (!url || !anon) {
  console.error("VITE_SUPABASE_URL / ANON ausentes no .env.local");
  process.exit(1);
}

function setEnv(name, value, environment) {
  // Remove first (ignore failure), then add
  spawnSync("npx", ["vercel", "env", "rm", name, environment, "--yes"], {
    encoding: "utf8",
    shell: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const r = spawnSync("npx", ["vercel", "env", "add", name, environment, "--force"], {
    encoding: "utf8",
    shell: true,
    input: value + "\n",
    stdio: ["pipe", "pipe", "pipe"],
  });
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  if ((r.status ?? 1) !== 0) {
    console.error(`Falha ao setar ${name} (${environment})`);
    process.exit(r.status ?? 1);
  }
  console.log(`OK ${name} → ${environment}`);
}

for (const env of ["production", "preview", "development"]) {
  setEnv("VITE_SUPABASE_URL", url, env);
  setEnv("VITE_SUPABASE_ANON_KEY", anon, env);
}

console.log("Env sincronizado. Faça redeploy.");
