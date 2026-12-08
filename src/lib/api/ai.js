import { supabase } from "../supabase.js";

async function invokeAiViaVercel(body) {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData?.session?.access_token;
  if (!token) throw new Error("Sessão inválida");
  const res = await fetch("/api/ai", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `IA HTTP ${res.status}`);
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function invokeAi(body) {
  try {
    const { data, error } = await supabase.functions.invoke("ai", { body });
    if (!error && data && !data.error) return data;
  } catch {
    /* fallback Vercel */
  }
  return invokeAiViaVercel(body);
}

export async function getAiMonthlyUsage() {
  const start = new Date();
  start.setDate(1);
  start.setHours(0, 0, 0, 0);
  const { data, error } = await supabase
    .from("ai_runs")
    .select("total_tokens, cost_usd")
    .gte("created_at", start.toISOString())
    .eq("ok", true);
  if (error) throw error;
  const rows = data || [];
  return {
    runs: rows.length,
    total_tokens: rows.reduce((s, r) => s + (r.total_tokens || 0), 0),
    cost_usd: rows.reduce((s, r) => s + Number(r.cost_usd || 0), 0),
  };
}

/** Tarefas Raio-X / biblioteca com fallback local se a Edge Function falhar. */
export async function runAiTask(task, input = {}) {
  try {
    const data = await invokeAi({
      task,
      context: input,
      json: task === "raio_x_plano" || task === "analise_criativo" || task === "cronograma",
    });
    return normalizeAiTask(task, input, data);
  } catch (err) {
    console.warn("[ai]", task, err?.message || err);
    return fallbackAi(task, input);
  }
}

function normalizeAiTask(task, input, data) {
  if (task === "raio_x_material") {
    const text = data.content || "";
    const prioridades = data.json?.prioridades || data.json?.top3_prioridades || [];
    return {
      resumo_executivo: data.json?.resumo_executivo || text.slice(0, 2000),
      top3_prioridades: Array.isArray(prioridades) ? prioridades : [],
      findings_text: data.json?.findings_text || {},
    };
  }
  if (task === "raio_x_plano") {
    const findings = (input.findings || []).filter((f) => f.score === "amarelo" || f.score === "vermelho");
    const steps = data.json?.proximos_passos || [];
    if (steps.length) {
      return {
        items: findings.map((f, i) => {
          const step = steps[i] || steps[0];
          return {
            finding_id: f.id,
            title: step?.titulo ? `Raio-X: ${step.titulo}` : `Raio-X: ${f.item}`,
            instructions: f.recommendation || data.json?.diagnostico || f.failure || "",
            priority: f.impact === "alto" ? "urgente" : f.impact === "medio" ? "alta" : "media",
          };
        }),
      };
    }
    if (data.json?.items) return data.json;
  }
  if (task === "analise_criativo" && data.json) {
    return {
      hook: data.json.gancho || data.json.hook,
      structure: data.json.estrutura || data.json.structure,
      why_it_works: data.json.por_que_funciona || data.json.why_it_works,
      objetivo: data.json.objetivo || "conexao",
    };
  }
  if (task === "cronograma" && data.json) {
    const entradas = data.json.entradas || data.json.entries || [];
    return { entradas: Array.isArray(entradas) ? entradas : [], notas: data.json.notas || data.json.notes };
  }
  return data.json || { content: data.content };
}

function fallbackAi(task, input) {
  const findings = input.findings || [];
  const client = input.client || {};
  if (task === "raio_x_material") {
    const prioridades = findings
      .filter((f) => f.score !== "verde")
      .slice(0, 3)
      .map((f) => `${f.item}: ${f.failure || f.recommendation || "ajustar"}`);
    return {
      resumo_executivo: `Raio-X de ${client.company || "cliente"}: priorizamos o que mais impacta conversão e recompra. Ajustes claros, sem enrolação.`,
      top3_prioridades: prioridades.length
        ? prioridades
        : ["Manter o que já está verde", "Reforçar atendimento", "Conteúdo com prova social"],
      findings_text: Object.fromEntries(
        findings.map((f) => [
          f.id,
          {
            explicacao: f.failure || `Item ${f.item} avaliado como ${f.score}.`,
            recomendacao_curta: f.recommendation || "Definir próximo passo com prazo.",
          },
        ]),
      ),
    };
  }
  if (task === "raio_x_plano") {
    return {
      items: findings
        .filter((f) => f.score === "amarelo" || f.score === "vermelho")
        .map((f) => ({
          finding_id: f.id,
          title: `Raio-X: ${f.item}`,
          instructions: f.recommendation || f.failure || "",
          priority: f.impact === "alto" ? "urgente" : f.impact === "medio" ? "alta" : "media",
        })),
    };
  }
  if (task === "analise_criativo") {
    const text = input.transcription || input.caption || "";
    const preview = text.slice(0, 120);
    return {
      hook: preview ? preview.split(/[.!?]/)[0].slice(0, 80) : "Gancho nos primeiros 3 segundos",
      structure: "Problema → prova → oferta/CTA",
      why_it_works: "Conexão rápida com o público e chamada clara para ação.",
      objetivo: "conexao",
    };
  }
  if (task === "cronograma") {
    const start = input.period_start || todayKeyFallback();
    const channel = input.channel || "feed";
    const d0 = new Date(start + "T12:00:00");
    const entradas = [0, 2, 4, 7, 9].map((offset, i) => {
      const d = new Date(d0);
      d.setDate(d.getDate() + offset);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return {
        titulo: `${channel} — peça ${i + 1}`,
        publish_date: `${y}-${m}-${day}`,
        hook: "Gancho direto na dor do público",
        caption: "Legenda com CTA claro para o próximo passo.",
      };
    });
    return { entradas, notas: "Cronograma sugerido (fallback local)." };
  }
  return {};
}

function todayKeyFallback() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
