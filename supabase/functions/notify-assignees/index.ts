import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function prioLabel(p: string | null) {
  if (p === "urgente") return "Urgente";
  if (p === "alta") return "Alta";
  if (p === "baixa") return "Baixa";
  return "Média";
}

function statusLabel(s: string | null) {
  if (s === "doing") return "Em Andamento";
  if (s === "waiting") return "Aguardando Cliente";
  if (s === "review") return "Em Revisão";
  if (s === "done") return "Concluído";
  return "A Fazer";
}

function formatDue(d: string | null) {
  if (!d) return "sem prazo";
  const [y, m, day] = String(d).slice(0, 10).split("-");
  return `${day}/${m}/${y}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: cors });
    }

    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: { user }, error: userErr } = await userClient.auth.getUser();
    if (userErr || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: cors });
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } },
    );

    const { data: me } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (!me || (me.role !== "admin" && me.role !== "team")) {
      return new Response(JSON.stringify({ error: "Sem permissão" }), { status: 403, headers: cors });
    }

    const body = await req.json();
    const itemId = body?.item_id as string;
    const reason = (body?.reason as string) || "assign";
    let assigneeIds = (body?.assignee_ids as string[] | null) || null;

    if (!itemId) {
      return new Response(JSON.stringify({ error: "item_id obrigatório" }), { status: 400, headers: cors });
    }

    const { data: item, error: itemErr } = await admin.from("items").select("*").eq("id", itemId).maybeSingle();
    if (itemErr || !item) {
      return new Response(JSON.stringify({ error: "Item não encontrado" }), { status: 404, headers: cors });
    }

    if (!assigneeIds?.length) assigneeIds = item.assignee_ids || [];
    if (!assigneeIds.length) {
      return new Response(JSON.stringify({ notified: 0 }), { headers: { ...cors, "Content-Type": "application/json" } });
    }

    const { data: settings } = await admin.from("app_settings").select("portal_base_url").eq("id", 1).maybeSingle();
    const base = settings?.portal_base_url || "https://portalvesto.vercel.app";
    const due = formatDue(item.due_date);
    const prio = prioLabel(item.priority);
    const status = statusLabel(item.status);

    const title = reason === "due_change" ? "Prazo atualizado" : "Nova tarefa atribuída";
    const notifBody = `${item.title} · prazo ${due}`;
    const waMsg = reason === "due_change"
      ? `📅 *Prazo atualizado — Portal Vesto*\n\n*Tarefa:* ${item.title}\n*Prazo:* ${due}\n*Prioridade:* ${prio}\n*Status:* ${status}\n\n🔗 ${base}/meu-dia`
      : `📋 *Nova tarefa — Portal Vesto*\n\n*Tarefa:* ${item.title}\n*Prazo:* ${due}\n*Prioridade:* ${prio}\n*Status:* ${status}\n\n🔗 ${base}/meu-dia`;

    const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 12);
    let notified = 0;

    for (const recipientId of assigneeIds) {
      if (!recipientId) continue;

      await admin.from("notifications").insert({
        recipient_id: recipientId,
        type: "task_assigned",
        title,
        body: notifBody,
        item_id: item.id,
        client_id: item.client_id,
      });

      const { data: profile } = await admin
        .from("profiles")
        .select("whatsapp, role")
        .eq("id", recipientId)
        .maybeSingle();

      if (profile?.whatsapp && profile.role !== "client") {
        await admin.from("whatsapp_outbox").upsert({
          recipient_id: recipientId,
          to_number: profile.whatsapp,
          message: waMsg,
          kind: reason === "due_change" ? "task_due" : "task_assigned",
          dedupe_key: `task:${reason}:${itemId}:${recipientId}:${stamp}`,
          scheduled_for: new Date().toISOString(),
          status: "pending",
        }, { onConflict: "dedupe_key", ignoreDuplicates: true });
      }
      notified += 1;
    }

    return new Response(JSON.stringify({ notified, reason, from: "554599061907" }), {
      headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: e?.message || String(e) }), {
      status: 500,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }
});
