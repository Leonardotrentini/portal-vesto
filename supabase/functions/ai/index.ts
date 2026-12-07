import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { whatsappSystemExtra } from "../_shared/tom-vesto.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const TIMEOUT_MS = 60_000;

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

type AiConfig = {
  model?: string;
  temperature?: number;
  max_tokens?: number;
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

function estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  const m = model.toLowerCase();
  let inPerM = 0.15;
  let outPerM = 0.6;
  if (m.includes("gpt-4o") && !m.includes("mini")) {
    inPerM = 2.5;
    outPerM = 10;
  }
  return (inputTokens / 1_000_000) * inPerM + (outputTokens / 1_000_000) * outPerM;
}

function buildMessages(
  task: string,
  payload: Record<string, unknown>,
): { messages: { role: string; content: string }[]; wantsJson: boolean } {
  const context = typeof payload.context === "string"
    ? payload.context
  : JSON.stringify(payload.context ?? payload, null, 2);

  const wantsJson = JSON_TASKS.has(task);

  const baseSystem =
    "Você é o assistente interno da agência Vesto. Responda em português do Brasil. Seja objetivo e aplicável ao dia a dia da operação.";

  switch (task) {
    case "raio_x_material": {
      return {
        wantsJson: false,
        messages: [
          { role: "system", content: `${baseSystem}\n\nTarefa: organizar material bruto do Raio-X do cliente em tópicos acionáveis (dores, oportunidades, riscos, perguntas em aberto).` },
          { role: "user", content: `Material / notas do cliente:\n\n${context}` },
        ],
      };
    }
    case "raio_x_plano": {
      return {
        wantsJson: true,
        messages: [
          {
            role: "system",
            content: `${baseSystem}\n\nGere um plano de Raio-X em JSON com as chaves: diagnostico (string), prioridades (array de strings), quick_wins (array de strings), riscos (array de strings), proximos_passos (array de objetos com titulo e prazo_dias).`,
          },
          { role: "user", content: `Contexto do cliente:\n\n${context}` },
        ],
      };
    }
    case "cronograma": {
      return {
        wantsJson: true,
        messages: [
          {
            role: "system",
            content: `${baseSystem}\n\nMonte um cronograma de conteúdo em JSON com a chave entradas (array de objetos com titulo, publish_date em YYYY-MM-DD dentro do período informado, hook, caption/legenda, formato opcional). Opcional: notas (string). Foque no canal e no período do briefing.`,
          },
          { role: "user", content: `Briefing:\n\n${context}` },
        ],
      };
    }
    case "mensagem_cliente": {
      return {
        wantsJson: false,
        messages: [
          { role: "system", content: `${whatsappSystemExtra()}\n\nGere apenas o texto da mensagem, sem aspas ou explicações.` },
          {
            role: "user",
            content: `Objetivo: ${payload.objetivo || "atualização amigável"}\nCliente: ${payload.cliente || "cliente"}\nContexto:\n${context}`,
          },
        ],
      };
    }
    case "resumo_cliente": {
      return {
        wantsJson: false,
        messages: [
          {
            role: "system",
            content: `${baseSystem}\n\nResuma a conta para handoff interno (bullet points curtos: negócio, momento, saúde, contrato, últimos toques, alertas).`,
          },
          { role: "user", content: `Dados:\n\n${context}` },
        ],
      };
    }
    case "analise_criativo": {
      return {
        wantsJson: true,
        messages: [
          {
            role: "system",
            content: `${baseSystem}\n\nAnalise criativo/anúncio. JSON: gancho, proposta_valor, cta, consistencia_marca (nota 1-10), melhorias (array), hipoteses_teste (array).`,
          },
          { role: "user", content: `Criativo / copy / link:\n\n${context}` },
        ],
      };
    }
    case "test": {
      return {
        wantsJson: false,
        messages: [
          { role: "system", content: baseSystem },
          { role: "user", content: payload.prompt as string || "Diga em uma frase que a IA do Portal Vesto está funcionando." },
        ],
      };
    }
    default:
      return { wantsJson: false, messages: [{ role: "user", content: context }] };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const started = Date.now();
  let runTask = "test";
  let runModel = "gpt-4o-mini";
  let userId: string | null = null;

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const openaiKey = Deno.env.get("OPENAI_API_KEY");

  const admin = createClient(supabaseUrl, serviceKey);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Não autenticado" }, 401);

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) return json({ error: "JWT inválido" }, 401);
    userId = userData.user.id;

    const { data: profile, error: profErr } = await admin
      .from("profiles")
      .select("id,role,active")
      .eq("id", userId)
      .maybeSingle();
    if (profErr || !profile?.active || (profile.role !== "admin" && profile.role !== "team")) {
      return json({ error: "Acesso apenas para equipe ativa" }, 403);
    }

    if (!openaiKey) return json({ error: "OPENAI_API_KEY não configurada" }, 503);

    const body = await req.json();
    runTask = String(body.task || "test");
    if (!TASKS.has(runTask)) return json({ error: "Tarefa inválida" }, 400);

    const { data: integ } = await admin.from("integration_settings").select("ai_config").eq("id", 1).maybeSingle();
    const aiConfig = (integ?.ai_config || {}) as AiConfig;
    runModel = String(body.model || aiConfig.model || "gpt-4o-mini");
    const temperature = Number(body.temperature ?? aiConfig.temperature ?? 0.4);
    const max_tokens = Number(body.max_tokens ?? aiConfig.max_tokens ?? 4096);

    const { messages, wantsJson } = buildMessages(runTask, body);
    const useJson = Boolean(body.json ?? wantsJson);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    let openaiRes: Response;
    try {
      openaiRes = await fetch("https://api.openai.com/v1/chat/completions", {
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
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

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
      return json({ error: errMsg }, 502);
    }

    const content = openaiBody.choices?.[0]?.message?.content ?? "";
    const usage = openaiBody.usage || {};
    const inputTokens = Number(usage.prompt_tokens || 0);
    const outputTokens = Number(usage.completion_tokens || 0);
    const totalTokens = Number(usage.total_tokens || inputTokens + outputTokens);
    const cost_usd = estimateCostUsd(runModel, inputTokens, outputTokens);

    let parsed: unknown = null;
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

    return json({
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
    const errMsg = e instanceof Error ? e.message : String(e);
    await admin.from("ai_runs").insert({
      user_id: userId,
      task: runTask,
      model: runModel,
      ok: false,
      error_message: errMsg,
      latency_ms,
      input_summary: {},
    }).catch(() => {});
    const status = errMsg.includes("abort") ? 504 : 500;
    return json({ error: errMsg }, status);
  }
});