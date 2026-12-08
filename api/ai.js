import { createClient } from "@supabase/supabase-js";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const TASKS = new Set([
  "raio_x_material",
  "raio_x_plano",
  "cronograma",
  "mensagem_cliente",
  "resumo_cliente",
  "analise_criativo",
  "test",
]);

const JSON_TASKS = new Set(["raio_x_plano", "cronograma", "analise_criativo"]);

const TOM_VESTO = `Você redige mensagens para clientes da Vesto (agência de marketing e performance para moda/varejo).
Regras: português do Brasil, natural, frases curtas, direto e útil, no máximo 1–2 emojis, sem markdown, pronto para WhatsApp.`;

function estimateCostUsd(model, inputTokens, outputTokens) {
  const m = String(model || "").toLowerCase();
  let inPerM = 0.15;
  let outPerM = 0.6;
  if (m.includes("gpt-4o") && !m.includes("mini")) {
    inPerM = 2.5;
    outPerM = 10;
  }
  return (inputTokens / 1_000_000) * inPerM + (outputTokens / 1_000_000) * outPerM;
}

function buildMessages(task, payload) {
  const context =
    typeof payload.context === "string"
      ? payload.context
      : JSON.stringify(payload.context ?? payload, null, 2);
  const wantsJson = JSON_TASKS.has(task);
  const base =
    "Você é o assistente interno da agência Vesto. Responda em português do Brasil. Seja objetivo e aplicável ao dia a dia da operação.";

  switch (task) {
    case "raio_x_material":
      return {
        wantsJson: false,
        messages: [
          { role: "system", content: `${base}\n\nOrganize material bruto do Raio-X em tópicos acionáveis.` },
          { role: "user", content: `Material / notas:\n\n${context}` },
        ],
      };
    case "raio_x_plano":
      return {
        wantsJson: true,
        messages: [
          {
            role: "system",
            content: `${base}\n\nJSON com: diagnostico, prioridades[], quick_wins[], riscos[], proximos_passos[{titulo,prazo_dias}].`,
          },
          { role: "user", content: `Contexto:\n\n${context}` },
        ],
      };
    case "cronograma":
      return {
        wantsJson: true,
        messages: [
          {
            role: "system",
            content: `${base}\n\nJSON com chave entradas[{titulo, publish_date YYYY-MM-DD, hook, caption, formato?}].`,
          },
          { role: "user", content: `Briefing:\n\n${context}` },
        ],
      };
    case "mensagem_cliente":
      return {
        wantsJson: false,
        messages: [
          { role: "system", content: `${TOM_VESTO}\n\nGere apenas o texto da mensagem.` },
          {
            role: "user",
            content: `Objetivo: ${payload.objetivo || "atualização"}\nCliente: ${payload.cliente || "cliente"}\nContexto:\n${context}`,
          },
        ],
      };
    case "resumo_cliente":
      return {
        wantsJson: false,
        messages: [
          { role: "system", content: `${base}\n\nResumo de handoff interno em bullets curtos.` },
          { role: "user", content: `Dados:\n\n${context}` },
        ],
      };
    case "analise_criativo":
      return {
        wantsJson: true,
        messages: [
          {
            role: "system",
            content: `${base}\n\nJSON: gancho, proposta_valor, cta, consistencia_marca (1-10), melhorias[], hipoteses_teste[].`,
          },
          { role: "user", content: `Criativo:\n\n${context}` },
        ],
      };
    case "test":
    default:
      return {
        wantsJson: false,
        messages: [
          { role: "system", content: base },
          {
            role: "user",
            content: payload.prompt || "Diga em uma frase que a IA do Portal Vesto está funcionando.",
          },
        ],
      };
  }
}

export default async function handler(req, res) {
  Object.entries(cors).forEach(([k, v]) => res.setHeader(k, v));
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const started = Date.now();
  let runTask = "test";
  let runModel = "gpt-4o-mini";
  let userId = null;

  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;

  if (!url || !anon || !service) return res.status(500).json({ error: "Supabase env ausente" });
  if (!openaiKey) return res.status(503).json({ error: "OPENAI_API_KEY não configurada" });

  const admin = createClient(url, service, { auth: { persistSession: false } });

  try {
    const auth = req.headers.authorization || "";
    if (!auth.startsWith("Bearer ")) return res.status(401).json({ error: "Não autenticado" });

    const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } } });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) return res.status(401).json({ error: "JWT inválido" });
    userId = userData.user.id;

    const { data: profile } = await admin.from("profiles").select("id,role,active").eq("id", userId).maybeSingle();
    if (!profile?.active || (profile.role !== "admin" && profile.role !== "team")) {
      return res.status(403).json({ error: "Acesso apenas para equipe ativa" });
    }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    runTask = String(body.task || "test");
    if (!TASKS.has(runTask)) return res.status(400).json({ error: "Tarefa inválida" });

    const { data: integ } = await admin.from("integration_settings").select("ai_config").eq("id", 1).maybeSingle();
    const aiConfig = integ?.ai_config || {};
    runModel = String(body.model || aiConfig.model || "gpt-4o-mini");
    const temperature = Number(body.temperature ?? aiConfig.temperature ?? 0.4);
    const max_tokens = Number(body.max_tokens ?? aiConfig.max_tokens ?? 4096);

    const { messages, wantsJson } = buildMessages(runTask, body);
    const useJson = Boolean(body.json ?? wantsJson);

    const openaiRes = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${openaiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: runModel,
        messages,
        temperature,
        max_tokens,
        ...(useJson ? { response_format: { type: "json_object" } } : {}),
      }),
    });

    const latency_ms = Date.now() - started;
    const openaiBody = await openaiRes.json();

    if (!openaiRes.ok) {
      const errMsg = openaiBody?.error?.message || `OpenAI HTTP ${openaiRes.status}`;
      await admin.from("ai_runs").insert({
        user_id: userId,
        task: runTask,
        model: runModel,
        ok: false,
        error_message: errMsg,
        latency_ms,
        input_summary: { keys: Object.keys(body) },
      });
      return res.status(502).json({ error: errMsg });
    }

    const content = openaiBody.choices?.[0]?.message?.content ?? "";
    const usage = openaiBody.usage || {};
    const inputTokens = Number(usage.prompt_tokens || 0);
    const outputTokens = Number(usage.completion_tokens || 0);
    const totalTokens = Number(usage.total_tokens || inputTokens + outputTokens);
    const cost_usd = estimateCostUsd(runModel, inputTokens, outputTokens);

    let parsed = null;
    if (useJson) {
      try {
        parsed = JSON.parse(content);
      } catch {
        parsed = null;
      }
    }

    await admin.from("ai_runs").insert({
      user_id: userId,
      task: runTask,
      model: runModel,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      total_tokens: totalTokens,
      cost_usd,
      latency_ms,
      ok: true,
      input_summary: { task: runTask, keys: Object.keys(body) },
      output_preview: content.slice(0, 2000),
    });

    return res.status(200).json({
      ok: true,
      task: runTask,
      model: runModel,
      content,
      json: parsed,
      usage: { input_tokens: inputTokens, output_tokens: outputTokens, total_tokens: totalTokens, cost_usd },
      latency_ms,
    });
  } catch (e) {
    const latency_ms = Date.now() - started;
    const errMsg = e?.message || String(e);
    if (userId) {
      await admin
        .from("ai_runs")
        .insert({
          user_id: userId,
          task: runTask,
          model: runModel,
          ok: false,
          error_message: errMsg,
          latency_ms,
          input_summary: {},
        })
        .catch(() => {});
    }
    return res.status(500).json({ error: errMsg });
  }
}
