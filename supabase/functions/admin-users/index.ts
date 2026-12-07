import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

function strongTempPassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => chars[b % chars.length]).join("") + "Aa1!";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Não autenticado" }, 401);

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const admin = createClient(supabaseUrl, serviceKey);

    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) return json({ error: "JWT inválido" }, 401);

    const { data: caller, error: profileErr } = await admin
      .from("profiles")
      .select("id,role,active")
      .eq("id", userData.user.id)
      .maybeSingle();
    if (profileErr || !caller || caller.role !== "admin" || !caller.active) {
      return json({ error: "Apenas administradores" }, 403);
    }

    const body = await req.json();
    const action = body.action as string;

    if (action === "create_user") {
      const email = String(body.email || "").toLowerCase().trim();
      const name = String(body.name || "").trim();
      const role = body.role as "admin" | "team" | "client";
      const whatsapp = body.whatsapp || null;
      const job_title = body.job_title || null;
      const client_id = body.client_id || null;
      if (!email || !name || !role) return json({ error: "Campos obrigatórios faltando" }, 400);

      const tempPassword = strongTempPassword();
      const { data: created, error: createErr } = await admin.auth.admin.createUser({
        email,
        password: tempPassword,
        email_confirm: true,
        app_metadata: { role },
        user_metadata: { name },
      });
      if (createErr) return json({ error: createErr.message }, 400);

      const notify_prefs = {
        task_assigned: true,
        task_due_today: true,
        task_overdue: true,
        morning_personal: true,
        receives_morning_report: role === "admin" && email.startsWith("leo@"),
        receives_closing_report: role === "admin" && email.startsWith("leo@"),
      };

      const { error: upsertErr } = await admin.from("profiles").upsert({
        id: created.user!.id,
        email,
        name,
        role,
        whatsapp,
        job_title,
        client_id: role === "client" ? client_id : null,
        must_change_password: true,
        active: true,
        notify_prefs,
      });
      if (upsertErr) return json({ error: upsertErr.message }, 400);

      return json({
        ok: true,
        user_id: created.user!.id,
        email,
        temporary_password: tempPassword,
      });
    }

    if (action === "reset_password") {
      const user_id = body.user_id as string;
      if (!user_id) return json({ error: "user_id obrigatório" }, 400);
      const tempPassword = strongTempPassword();
      const { error: updErr } = await admin.auth.admin.updateUserById(user_id, {
        password: tempPassword,
      });
      if (updErr) return json({ error: updErr.message }, 400);
      await admin.from("profiles").update({ must_change_password: true }).eq("id", user_id);
      const { data: p } = await admin.from("profiles").select("email,name").eq("id", user_id).maybeSingle();
      return json({
        ok: true,
        email: p?.email,
        name: p?.name,
        temporary_password: tempPassword,
      });
    }

    if (action === "set_active") {
      const user_id = body.user_id as string;
      const active = Boolean(body.active);
      if (!user_id) return json({ error: "user_id obrigatório" }, 400);
      await admin.from("profiles").update({ active }).eq("id", user_id);
      await admin.auth.admin.updateUserById(user_id, {
        ban_duration: active ? "none" : "876000h",
      });
      return json({ ok: true, active });
    }

    if (action === "update_profile") {
      const user_id = body.user_id as string;
      if (!user_id) return json({ error: "user_id obrigatório" }, 400);
      const patch: Record<string, unknown> = {};
      for (const k of ["name", "role", "whatsapp", "job_title", "client_id", "notify_prefs"]) {
        if (body[k] !== undefined) patch[k] = body[k];
      }
      const { error: updErr } = await admin.from("profiles").update(patch).eq("id", user_id);
      if (updErr) return json({ error: updErr.message }, 400);
      if (body.email) {
        await admin.auth.admin.updateUserById(user_id, { email: String(body.email).toLowerCase().trim() });
      }
      return json({ ok: true });
    }

    if (action === "list_legacy_credentials") {
      const { data: listData, error: listErr } = await admin.auth.admin.listUsers({ perPage: 1000 });
      if (listErr) return json({ error: listErr.message }, 400);
      const legacy = (listData.users || []).filter((u) => u.app_metadata?.credentials_legacy === true);
      const ids = legacy.map((u) => u.id);
      const { data: profs } = await admin.from("profiles").select("id, name, email, client_id, clients(company)").in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
      const byId = Object.fromEntries((profs || []).map((p) => [p.id, p]));
      return json({
        users: legacy.map((u) => ({
          id: u.id,
          email: u.email,
          name: byId[u.id]?.name || u.user_metadata?.name,
          client_id: byId[u.id]?.client_id,
          company: byId[u.id]?.clients?.company,
        })),
      });
    }

    if (action === "rotate_legacy_credentials") {
      const user_ids = (body.user_ids as string[]) || [];
      if (!user_ids.length) return json({ error: "user_ids obrigatório" }, 400);
      const settings = await admin.from("app_settings").select("portal_base_url").eq("id", 1).maybeSingle();
      const baseUrl = settings.data?.portal_base_url || "https://portalvesto.vercel.app";
      const results: { user_id: string; email?: string; temporary_password?: string; message?: string; error?: string }[] = [];

      for (const user_id of user_ids) {
        try {
          const tempPassword = strongTempPassword();
          const { data: existingUser } = await admin.auth.admin.getUserById(user_id);
          const meta = { ...(existingUser.user?.app_metadata || {}), credentials_legacy: false };
          const { error: updErr } = await admin.auth.admin.updateUserById(user_id, {
            password: tempPassword,
            app_metadata: meta,
          });
          if (updErr) throw updErr;
          await admin.from("profiles").update({ must_change_password: true }).eq("id", user_id);
          const { data: p } = await admin.from("profiles").select("email,name,clients(company)").eq("id", user_id).maybeSingle();
          const first = (p?.name || "tudo bem").split(" ")[0];
          const message =
            `Opa ${first}, tudo bom?\n\nAtualizamos o portal da Vesto — seu acesso novo:\n\n🔗 ${baseUrl}/login\n📧 ${p?.email}\n🔑 Senha: ${tempPassword}\n\nNa primeira entrada o sistema pede para você criar uma senha sua. Qualquer coisa, chama a gente no grupo.`;
          results.push({
            user_id,
            email: p?.email,
            temporary_password: tempPassword,
            message,
          });
        } catch (e) {
          results.push({ user_id, error: e?.message || String(e) });
        }
      }
      return json({ ok: true, results });
    }

    return json({ error: `Ação desconhecida: ${action}` }, 400);
  } catch (e) {
    return json({ error: e?.message || String(e) }, 500);
  }
});
