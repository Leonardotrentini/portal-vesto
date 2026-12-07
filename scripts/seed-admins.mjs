/**
 * Cria/atualiza os 4 usuários iniciais da equipe no Auth + profiles.
 * Imprime senhas temporárias UMA VEZ.
 * Uso: node scripts/seed-admins.mjs
 */
import { createClient } from "@supabase/supabase-js";
import { loadEnv } from "./load-env.mjs";

loadEnv();

const TEAM = [
  { email: "leo@vesto.com", name: "Leo", role: "admin", job_title: "Produto, processos e closer", morning: true, closing: true },
  { email: "raul@vesto.com", name: "Raul", role: "admin", job_title: "Pré-venda e contas", morning: false, closing: false },
  { email: "thiago@vesto.com", name: "Thiago", role: "team", job_title: "Gestor de tráfego", morning: false, closing: false },
  { email: "gutinho@vesto.com", name: "Gustavo", role: "team", job_title: "Creator / Editor", morning: false, closing: false },
];

function strongTempPassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";
  let out = "";
  for (let i = 0; i < 14; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out + "Aa1!";
}

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("❌ SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY são obrigatórios");
  process.exit(1);
}

const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

console.log("Criando usuários da equipe...\n");
const printed = [];

for (const member of TEAM) {
  const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
  const existing = list?.users?.find((u) => u.email?.toLowerCase() === member.email);

  let userId = existing?.id;
  let tempPassword = null;

  if (!userId) {
    tempPassword = strongTempPassword();
    const { data, error } = await admin.auth.admin.createUser({
      email: member.email,
      password: tempPassword,
      email_confirm: true,
      user_metadata: { name: member.name },
      app_metadata: { role: member.role },
    });
    if (error) {
      console.error(`❌ ${member.email}:`, error.message);
      continue;
    }
    userId = data.user.id;
  }

  const { error: pErr } = await admin.from("profiles").upsert({
    id: userId,
    email: member.email,
    name: member.name,
    role: member.role,
    job_title: member.job_title,
    active: true,
    must_change_password: Boolean(tempPassword),
    notify_prefs: {
      task_assigned: true,
      task_due_today: true,
      task_overdue: true,
      morning_personal: true,
      receives_morning_report: member.morning,
      receives_closing_report: member.closing,
    },
  });
  if (pErr) {
    console.error(`❌ profile ${member.email}:`, pErr.message);
    continue;
  }

  if (tempPassword) {
    printed.push({ email: member.email, name: member.name, temporary_password: tempPassword });
    console.log(`✅ ${member.name} <${member.email}> criado`);
  } else {
    console.log(`↷ ${member.name} <${member.email}> já existia — profile atualizado`);
  }
}

if (printed.length) {
  console.log("\n════════════════════════════════════════");
  console.log("SENHAS TEMPORÁRIAS (copie agora — não serão mostradas de novo)");
  console.log("════════════════════════════════════════");
  for (const row of printed) {
    console.log(`${row.name} | ${row.email} | ${row.temporary_password}`);
  }
  console.log("════════════════════════════════════════\n");
} else {
  console.log("\nNenhum usuário novo. Senhas não foram rotacionadas.");
}
