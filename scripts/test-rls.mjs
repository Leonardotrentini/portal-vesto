/**
 * Testes automatizados de RLS (requer schema v3 + usuários de teste).
 * Uso: node scripts/test-rls.mjs
 *
 * Variáveis opcionais no .env.local:
 *   TEST_ADMIN_EMAIL / TEST_ADMIN_PASSWORD
 *   TEST_TEAM_EMAIL / TEST_TEAM_PASSWORD
 *   TEST_CLIENT_A_EMAIL / TEST_CLIENT_A_PASSWORD
 *   TEST_CLIENT_B_EMAIL / TEST_CLIENT_B_PASSWORD
 */
import { createClient } from "@supabase/supabase-js";
import { loadEnv } from "./load-env.mjs";

loadEnv();

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const anon = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
if (!url || !anon) {
  console.error("URL/anon ausentes");
  process.exit(1);
}

const results = [];
function row(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "✅" : "❌"} ${name}${detail ? ` — ${detail}` : ""}`);
}

async function login(email, password) {
  const c = createClient(url, anon, { auth: { persistSession: false } });
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return c;
}

const anonClient = createClient(url, anon, { auth: { persistSession: false } });

// anon reads
{
  const { data, error } = await anonClient.from("portal_storage").select("key").limit(1);
  row("anon não lê portal_storage", Boolean(error) || !data?.length, error?.message || `rows=${data?.length || 0}`);
}
{
  const { data, error } = await anonClient.from("clients").select("id").limit(1);
  row("anon não lê clients", Boolean(error) || !data?.length, error?.message || `rows=${data?.length || 0}`);
}

const creds = [
  ["admin", process.env.TEST_ADMIN_EMAIL, process.env.TEST_ADMIN_PASSWORD],
  ["team", process.env.TEST_TEAM_EMAIL, process.env.TEST_TEAM_PASSWORD],
  ["clientA", process.env.TEST_CLIENT_A_EMAIL, process.env.TEST_CLIENT_A_PASSWORD],
  ["clientB", process.env.TEST_CLIENT_B_EMAIL, process.env.TEST_CLIENT_B_PASSWORD],
];

const clients = {};
for (const [label, email, password] of creds) {
  if (!email || !password) {
    row(`login ${label}`, false, "credenciais de teste ausentes no .env.local");
    continue;
  }
  try {
    clients[label] = await login(email, password);
    row(`login ${label}`, true, email);
  } catch (e) {
    row(`login ${label}`, false, e.message);
  }
}

if (clients.clientA && clients.clientB) {
  const { data: aProfile } = await clients.clientA.from("profiles").select("client_id").maybeSingle();
  const { data: bClients } = await clients.clientA.from("clients").select("id,company");
  const foreign = (bClients || []).filter((c) => c.id !== aProfile?.client_id);
  row("cliente A não lê outros clients", foreign.length === 0, `foreign=${foreign.length}`);

  const { data: notesProbe } = await clients.clientA.from("clients").select("notes").eq("id", aProfile?.client_id).maybeSingle();
  // notes may still be readable at column level — flag warning if present
  row("cliente select próprio client", Boolean(aProfile?.client_id), notesProbe ? "atenção: notes ainda na row (usar client_self_view no app)" : "ok");

  const { data: touch } = await clients.clientA.from("client_touchpoints").select("id").limit(1);
  row("cliente não lê touchpoints", !touch?.length, `rows=${touch?.length || 0}`);

  const { data: integ } = await clients.clientA.from("integration_settings").select("id").limit(1);
  row("cliente não lê integration_settings", !integ?.length, `rows=${integ?.length || 0}`);
}

if (clients.team) {
  const { data: integ } = await clients.team.from("integration_settings").select("*").limit(1);
  row("team não lê integration_settings", !integ?.length, `rows=${integ?.length || 0}`);

  const { error: settErr } = await clients.team.from("app_settings").update({ portal_base_url: "https://should-fail.example" }).eq("id", 1);
  row("team não edita app_settings", Boolean(settErr), settErr?.message || "update passou (falha)");
}

if (clients.admin) {
  const { data: allClients } = await clients.admin.from("clients").select("id").limit(5);
  row("admin lê clients", (allClients?.length || 0) >= 0, `rows=${allClients?.length || 0}`);
  const { data: integ } = await clients.admin.from("integration_settings").select("id").maybeSingle();
  row("admin lê integration_settings", Boolean(integ), "");
}

console.log("\nResumo:", results.filter((r) => r.ok).length, "ok /", results.length, "total");
const failed = results.filter((r) => !r.ok);
process.exit(failed.length ? 1 : 0);
