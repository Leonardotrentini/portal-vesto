import { createClient } from "@supabase/supabase-js";
import { sendWhatsApp } from "./_lib/sendWhatsApp.js";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const LEO_EMAIL = "leo@vesto.com";
const STATUS_REMINDER =
  "\n\n⚠️ *Lembrete:* ao concluir, altere o status da tarefa para *Concluído* no Portal e descreva o que foi feito.";

function prioLabel(p) {
  if (p === "urgente") return "Urgente";
  if (p === "alta") return "Alta";
  if (p === "baixa") return "Baixa";
  return "Média";
}

function statusLabel(s) {
  if (s === "doing") return "Em Andamento";
  if (s === "waiting") return "Aguardando";
  if (s === "review") return "Em Revisão";
  if (s === "done") return "Concluído";
  return "A Fazer";
}

function formatDue(d) {
  if (!d) return "sem prazo";
  const [y, m, day] = String(d).slice(0, 10).split("-");
  return `${day}/${m}/${y}`;
}

async function sendToRecipients({
  admin,
  recipientIds,
  item,
  title,
  notifBody,
  waMsg,
  notifType,
  kind,
  reason,
  itemId,
  stamp,
}) {
  let notified = 0;
  let whatsappSent = 0;
  let whatsappSkipped = 0;
  const results = [];

  for (const recipientId of recipientIds) {
    if (!recipientId) continue;

    await admin.from("notifications").insert({
      recipient_id: recipientId,
      type: notifType,
      title,
      body: notifBody,
      item_id: item.id,
      client_id: item.client_id,
    });

    const { data: profile } = await admin
      .from("profiles")
      .select("name, whatsapp, role")
      .eq("id", recipientId)
      .maybeSingle();

    if (!profile?.whatsapp || profile.role === "client") {
      whatsappSkipped += 1;
      results.push({ recipient_id: recipientId, name: profile?.name, whatsapp: "sem_numero" });
      notified += 1;
      continue;
    }

    const { data: row } = await admin.from("whatsapp_outbox").upsert(
      {
        recipient_id: recipientId,
        to_number: profile.whatsapp,
        message: waMsg,
        kind,
        dedupe_key: `task:${reason}:${itemId}:${recipientId}:${stamp}`,
        scheduled_for: new Date().toISOString(),
        status: "pending",
      },
      { onConflict: "dedupe_key", ignoreDuplicates: true },
    ).select("id").maybeSingle();

    const sent = await sendWhatsApp(admin, profile.whatsapp, waMsg);
    if (row?.id) {
      if (sent.ok) {
        await admin.from("whatsapp_outbox").update({
          status: "sent",
          sent_at: new Date().toISOString(),
          last_error: null,
        }).eq("id", row.id);
        whatsappSent += 1;
        results.push({ recipient_id: recipientId, name: profile.name, whatsapp: "sent", to: profile.whatsapp });
      } else {
        await admin.from("whatsapp_outbox").update({
          status: sent.error === "WhatsApp desativado" ? "skipped" : "pending",
          last_error: sent.error || "erro",
        }).eq("id", row.id);
        results.push({ recipient_id: recipientId, name: profile.name, whatsapp: "erro", error: sent.error });
      }
    } else {
      whatsappSent += 1;
      results.push({ recipient_id: recipientId, name: profile.name, whatsapp: "dedupe" });
    }
    notified += 1;
  }

  return { notified, whatsappSent, whatsappSkipped, results };
}

export default async function handler(req, res) {
  Object.entries(cors).forEach(([k, v]) => res.setHeader(k, v));
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
    const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !anon || !service) {
      return res.status(500).json({ error: "Supabase env ausente no servidor" });
    }

    const auth = req.headers.authorization || "";
    if (!auth.startsWith("Bearer ")) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const userClient = createClient(url, anon, {
      global: { headers: { Authorization: auth } },
    });
    const { data: { user }, error: userErr } = await userClient.auth.getUser();
    if (userErr || !user) return res.status(401).json({ error: "Unauthorized" });

    const admin = createClient(url, service, { auth: { persistSession: false } });
    const { data: me } = await admin.from("profiles").select("id,name,role").eq("id", user.id).maybeSingle();
    if (!me || (me.role !== "admin" && me.role !== "team")) {
      return res.status(403).json({ error: "Sem permissão" });
    }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const itemId = body.item_id;
    const reason = body.reason || "assign";
    const observation = String(body.observation || "").trim();
    const mentionText = String(body.message || "").trim();
    let assigneeIds = body.assignee_ids || null;
    if (!itemId) return res.status(400).json({ error: "item_id obrigatório" });

    const { data: item, error: itemErr } = await admin.from("items").select("*").eq("id", itemId).maybeSingle();
    if (itemErr || !item) return res.status(404).json({ error: "Item não encontrado" });

    const { data: leo } = await admin.from("profiles").select("id,whatsapp,name").eq("email", LEO_EMAIL).maybeSingle();

    if (reason === "completed") {
      // Sempre avisa o Leo (número dele) quem finalizou
      assigneeIds = leo?.id ? [leo.id] : [];
      if (!assigneeIds.length) {
        return res.status(200).json({ notified: 0, reason, warning: "Leo não encontrado" });
      }
    } else if (reason === "mention") {
      if (!assigneeIds?.length) return res.status(200).json({ notified: 0, reason });
    } else if (!assigneeIds?.length) {
      assigneeIds = item.assignee_ids || [];
    }
    if (!assigneeIds.length) return res.status(200).json({ notified: 0 });

    let clientName = "Interna Vesto";
    if (item.client_id) {
      const { data: client } = await admin.from("clients").select("company").eq("id", item.client_id).maybeSingle();
      if (client?.company) clientName = client.company;
    }

    const { data: settings } = await admin.from("app_settings").select("portal_base_url").eq("id", 1).maybeSingle();
    const base = settings?.portal_base_url || "https://portalvesto.vercel.app";
    const due = formatDue(item.due_date);
    const prio = prioLabel(item.priority);
    const status = statusLabel(item.status);
    const desc = (item.description || item.instructions || "").trim();
    const descBlock = desc ? `\n*O que fazer:* ${desc.slice(0, 500)}` : "";
    const obsBlock = observation ? `\n*Relatório:* ${observation.slice(0, 800)}` : "";

    let title;
    let notifBody;
    let waMsg;
    let notifType;
    let kind;

    if (reason === "completed") {
      title = "Tarefa finalizada";
      notifBody = `${me.name || "Alguém"} concluiu: ${item.title}`;
      waMsg = `✅ *Tarefa finalizada — Portal Vesto*\n\n*Quem finalizou:* ${me.name || "Alguém"}\n*Tarefa:* ${item.title}\n*Cliente:* ${clientName}${obsBlock}${descBlock}\n\n🔗 ${base}/meu-dia?item=${item.id}`;
      notifType = "task_completed";
      kind = "task_completed";
    } else if (reason === "mention") {
      title = "Você foi mencionado";
      notifBody = `${me.name || "Alguém"}: ${mentionText.slice(0, 180)}`;
      waMsg = `💬 *Menção — Portal Vesto*\n\n*${me.name || "Alguém"}* mencionou você na tarefa:\n*${item.title}*\n*Cliente:* ${clientName}\n\n*Mensagem:*\n${mentionText.slice(0, 600)}\n\n🔗 ${base}/meu-dia?item=${item.id}`;
      notifType = "mention";
      kind = "mention";
    } else if (reason === "due_change") {
      title = "Prazo atualizado";
      notifBody = `${item.title} · prazo ${due}`;
      waMsg = `📅 *Prazo atualizado — Portal Vesto*\n\n*Tarefa:* ${item.title}\n*Cliente:* ${clientName}\n*Prazo:* ${due}\n*Prioridade:* ${prio}\n*Status:* ${status}${descBlock}${STATUS_REMINDER}\n\n🔗 ${base}/meu-dia`;
      notifType = "task_assigned";
      kind = "task_due";
    } else {
      title = "Nova tarefa atribuída";
      notifBody = `${item.title} · prazo ${due}`;
      waMsg = `📋 *Nova tarefa — Portal Vesto*\n\n*Tarefa:* ${item.title}\n*Cliente:* ${clientName}\n*Prazo:* ${due}\n*Prioridade:* ${prio}${descBlock}${STATUS_REMINDER}\n\n🔗 ${base}/meu-dia`;
      notifType = "task_assigned";
      kind = "task_assigned";
    }

    const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
    const out = await sendToRecipients({
      admin,
      recipientIds: assigneeIds,
      item,
      title,
      notifBody,
      waMsg,
      notifType,
      kind,
      reason,
      itemId,
      stamp,
    });

    return res.status(200).json({
      notified: out.notified,
      reason,
      from: "554599061907",
      whatsapp_sent: out.whatsappSent,
      whatsapp_skipped: out.whatsappSkipped,
      preview: waMsg,
      results: out.results,
      leo: leo?.whatsapp || null,
    });
  } catch (e) {
    return res.status(500).json({ error: e?.message || String(e) });
  }
}
