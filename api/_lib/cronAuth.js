import { createClient } from "@supabase/supabase-js";

export const cronCors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

/**
 * Autoriza chamadas de rotina: pg_cron (x-cron-secret guardado em
 * automation_runner_config) ou admin/equipe autenticado (Bearer).
 * Devolve { admin } (cliente service_role) ou { status, error }.
 */
export async function authorizeCronOrStaff(req) {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !service) return { status: 500, error: "Supabase env ausente" };

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const header = req.headers["x-cron-secret"];
  if (header) {
    const { data } = await admin.from("automation_runner_config").select("secret").eq("id", 1).maybeSingle();
    const envSecret = process.env.CRON_SECRET;
    if ((data?.secret && header === data.secret) || (envSecret && header === envSecret)) return { admin };
    return { status: 401, error: "Unauthorized" };
  }

  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ") || !anon) return { status: 401, error: "Unauthorized" };
  const userClient = createClient(url, anon, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } });
  const { data: { user } = {} } = await userClient.auth.getUser();
  if (!user) return { status: 401, error: "Unauthorized" };
  const { data: me } = await admin.from("profiles").select("role,active").eq("id", user.id).maybeSingle();
  if (!me || me.active === false || (me.role !== "admin" && me.role !== "team")) return { status: 403, error: "Sem permissão" };
  return { admin };
}
