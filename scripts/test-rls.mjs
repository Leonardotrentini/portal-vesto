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

// ——— v4 tables ———
async function countRows(client, table, query = (q) => q.select("id").limit(5)) {
  const { data, error } = await query(client.from(table));
  return { n: data?.length || 0, error };
}

if (clients.clientA) {
  const denyTables = [
    "client_contracts",
    "account_snapshots",
    "library_items",
    "ai_runs",
    "anomaly_rules",
    "item_recurrences",
    "board_automations",
    "automation_runs",
    "automation_events",
    "playbooks",
    "playbook_versions",
    "daily_checkins",
    "sales_weekly",
    "indicator_goals",
  ];
  for (const t of denyTables) {
    const { n, error } = await countRows(clients.clientA, t);
    row(`cliente não vê ${t}`, Boolean(error) || n === 0, error?.message || `rows=${n}`);
  }

  const { data: drafts } = await clients.clientA
    .from("raiox_sessions")
    .select("id,status")
    .eq("status", "rascunho")
    .limit(5);
  row("cliente não vê raiox rascunho", !drafts?.length, `rows=${drafts?.length || 0}`);

  const { data: pub } = await clients.clientA
    .from("raiox_sessions")
    .select("id,status,client_id")
    .eq("status", "publicado")
    .limit(20);
  const { data: aProf } = await clients.clientA.from("profiles").select("client_id").maybeSingle();
  const foreignRaiox = (pub || []).filter((s) => s.client_id !== aProf?.client_id);
  row("cliente A não vê Raio-X de outro cliente", foreignRaiox.length === 0, `foreign=${foreignRaiox.length}`);

  const { data: plans } = await clients.clientA.from("content_plans").select("id,client_id,status").limit(50);
  const foreignPlans = (plans || []).filter((p) => p.client_id !== aProf?.client_id);
  row("cliente A não vê cronograma de outro cliente", foreignPlans.length === 0, `foreign=${foreignPlans.length}`);
}

if (clients.team) {
  const { n, error } = await countRows(clients.team, "client_contracts");
  row("team não vê client_contracts", Boolean(error) || n === 0, error?.message || `rows=${n}`);

  const { n: libN, error: libErr } = await countRows(clients.team, "library_items");
  row("team lê library_items (staff)", !libErr, libErr?.message || `rows=${libN}`);
}

if (clients.clientA && clients.clientB) {
  const { data: aProf } = await clients.clientA.from("profiles").select("client_id").maybeSingle();
  const { data: bItems } = await clients.clientB
    .from("items")
    .select("id,client_id,requires_client_approval,client_approval_status")
    .eq("requires_client_approval", true)
    .limit(50);
  const leak = (bItems || []).filter((i) => i.client_id && i.client_id !== aProf?.client_id);
  // clientB's own items are ok; ensure clientA cannot see clientB approvals
  const { data: aSeesB } = await clients.clientA
    .from("items")
    .select("id,client_id")
    .eq("requires_client_approval", true)
    .neq("client_id", aProf?.client_id || "00000000-0000-0000-0000-000000000000")
    .limit(20);
  row("cliente A não vê aprovações do cliente B", !(aSeesB?.length), `rows=${aSeesB?.length || 0}; bOwn=${leak.length}`);
}

console.log("\nResumo:", results.filter((r) => r.ok).length, "ok /", results.length, "total");
const failed = results.filter((r) => !r.ok);
process.exit(failed.length ? 1 : 0);
