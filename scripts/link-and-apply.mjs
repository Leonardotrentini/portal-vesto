import { spawnSync } from "child_process";
import { loadEnv } from "./load-env.mjs";

loadEnv();
const raw = process.env.DATABASE_URL;
if (!raw) {
  console.error("DATABASE_URL ausente");
  process.exit(1);
}

const u = new URL(raw.replace(/^postgres(ql)?:\/\//, "postgresql://"));
const password = decodeURIComponent(u.password);
const ref = "ovgjuyjdczbrbmgupbok";

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: "utf8", shell: true });
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  return r.status ?? 1;
}

let code = run("supabase", ["link", "--project-ref", ref, "--password", password]);
if (code !== 0) {
  console.error("Falha no link");
  process.exit(code);
}

code = run("supabase", [
  "db",
  "query",
  "--linked",
  "-f",
  "supabase/migrations/005_recurrences.sql",
]);
process.exit(code);
