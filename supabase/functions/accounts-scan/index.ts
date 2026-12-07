/**
 * Portal Vesto — varredura Meta Ads (Marketing/Graph API v27.0 por padrão; configurável em meta_config).
 * Token em integration_settings.meta_config (service_role apenas na função).
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

type AnomalyRule = { key: string; label: string; severity: string; params: Record<string, unknown>; active: boolean };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

function todaySP(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function yesterdaySP(): string {
  const d = new Date();
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
  d.setDate(d.getDate() - 1);
  return fmt.format(d);
}

function weekdaySP(dateStr: string): number {
  const wd = new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", weekday: "short" }).format(
    new Date(dateStr + "T12:00:00-03:00"),
  );
  const map: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return map[wd] ?? 0;
}

async function sleep(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function graphGet(url: string, retries = 5): Promise<Response> {
  for (let i = 0; i < retries; i++) {
    const res = await fetch(url);
    if (res.status === 429 || res.status >= 500) {
      const wait = Math.min(60_000, 1000 * 2 ** i);
      await sleep(wait);
      continue;
    }
    return res;
  }
  return fetch(url);
}

function normalizeActId(id: string): string {
  const t = id.trim();
  return t.startsWith("act_") ? t : `act_${t.replace(/^act_/, "")}`;
}

async function fetchAccountStatus(token: string, apiVersion: string, actId: string) {
  const fields = "account_status,disable_reason,spend_cap,amount_spent,balance,currency";
  const url = `https://graph.facebook.com/${apiVersion}/${actId}?fields=${fields}&access_token=${encodeURIComponent(token)}`;
  const res = await graphGet(url);
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || JSON.stringify(data.error));
  return data;
}

async function fetchInsights(token: string, apiVersion: string, actId: string, since: string, until: string) {
  const fields = "spend,impressions,reach,frequency,actions,cost_per_action_type";
  const url = `https://graph.facebook.com/${apiVersion}/${actId}/insights?` +
    new URLSearchParams({
      fields,
      time_range: JSON.stringify({ since, until }),
      level: "account",
      access_token: token,
    });
  const res = await graphGet(url);
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || JSON.stringify(data.error));
  return data.data || [];
}

async function fetchDisapprovedAds(token: string, apiVersion: string, actId: string) {
  const url = `https://graph.facebook.com/${apiVersion}/${actId}/ads?` +
    new URLSearchParams({
      fields: "id,name,effective_status",
      filtering: JSON.stringify([{ field: "effective_status", operator: "IN", value: ["DISAPPROVED"] }]),
      limit: "25",
      access_token: token,
    });
  const res = await graphGet(url);
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || JSON.stringify(data.error));
  return data.data || [];
}

function parseResults(actions: unknown): number {
  if (!Array.isArray(actions)) return 0;
  let n = 0;
  for (const a of actions) {
    const t = String((a as { action_type?: string }).action_type || "");
    if (t.includes("purchase") || t.includes("lead") || t.includes("complete_registration") || t === "link_click") {
      n += Number((a as { value?: string }).value || 0);
    }
  }
  return n;
}

function parseCostPerResult(row: Record<string, unknown>, results: number): number | null {
  const spend = Number(row.spend || 0);
  if (results > 0 && spend > 0) return spend / results;
  const cpat = row.cost_per_action_type;
  if (Array.isArray(cpat) && cpat[0]?.value) return Number(cpat[0].value);
  return null;
}

function detectAnomalies(
  rules: AnomalyRule[],
  ctx: {
    account: Record<string, unknown>;
    yesterday: Record<string, unknown> | null;
    avg7: { spend: number; cpr: number | null; results: number };
    history2d: number[];
    disapproved: unknown[];
  },
): { key: string; label: string; severity: string; detail: string }[] {
  const out: { key: string; label: string; severity: string; detail: string }[] = [];
  const active = rules.filter((r) => r.active);

  for (const rule of active) {
    const p = rule.params || {};
    if (rule.key === "conta_bloqueada") {
      const want = Number(p.account_status_active ?? 1);
      const st = Number(ctx.account.account_status);
      if (st !== want) {
        out.push({ key: rule.key, label: rule.label, severity: rule.severity, detail: `account_status=${st}` });
      }
    }
    if (rule.key === "problema_pagamento") {
      const st = Number(ctx.account.account_status);
      const paymentSts = (p.payment_statuses as number[]) || [3];
      if (paymentSts.includes(st)) {
        out.push({ key: rule.key, label: rule.label, severity: rule.severity, detail: `status pagamento/conta ${st}` });
      }
    }
    if (rule.key === "gasto_zerado" && ctx.yesterday) {
      const spend = Number(ctx.yesterday.spend || 0);
      if (spend === 0) {
        out.push({ key: rule.key, label: rule.label, severity: rule.severity, detail: "spend ontem = 0" });
      }
    }
    if (rule.key === "anuncio_reprovado" && ctx.disapproved.length > 0) {
      out.push({
        key: rule.key,
        label: rule.label,
        severity: rule.severity,
        detail: `${ctx.disapproved.length} anúncio(s) reprovado(s)`,
      });
    }
    if (ctx.yesterday && ctx.avg7.cpr && ctx.avg7.cpr > 0) {
      const yResults = parseResults(ctx.yesterday.actions);
      const yCpr = parseCostPerResult(ctx.yesterday, yResults);
      if (yCpr != null) {
        const pctStrong = Number(p.pct_above_avg ?? 50);
        const pct = rule.key === "custo_resultado_alto_forte" ? pctStrong : Number(p.pct_above_avg ?? 30);
        if (rule.key === "custo_resultado_alto_forte" || rule.key === "custo_resultado_alto") {
          const threshold = ctx.avg7.cpr * (1 + pct / 100);
          if (yCpr >= threshold) {
            out.push({
              key: rule.key,
              label: rule.label,
              severity: rule.severity,
              detail: `CPR ontem R$ ${yCpr.toFixed(2)} vs média 7d R$ ${ctx.avg7.cpr.toFixed(2)}`,
            });
          }
        }
      }
    }
    if (rule.key === "queda_volume" && ctx.history2d.length >= 2 && ctx.avg7.results > 0) {
      const dropPct = Number(p.pct_drop ?? 30);
      const bothLow = ctx.history2d.every((r) => r <= ctx.avg7.results * (1 - dropPct / 100));
      if (bothLow) {
        out.push({ key: rule.key, label: rule.label, severity: rule.severity, detail: `Resultados abaixo da média há 2 dias` });
      }
    }
    if (rule.key === "frequencia_alta" && ctx.yesterday) {
      const minF = Number(p.min_frequency ?? 3.5);
      const freq = Number(ctx.yesterday.frequency || 0);
      if (freq >= minF) {
        out.push({ key: rule.key, label: rule.label, severity: rule.severity, detail: `Frequência ${freq.toFixed(2)}` });
      }
    }
    if (rule.key === "saldo_baixo") {
      const bal = Number(ctx.account.balance || 0);
      const days = Number(p.days_of_spend ?? 2);
      const avgSpend = ctx.avg7.spend > 0 ? ctx.avg7.spend / 7 : 0;
      if (bal > 0 && avgSpend > 0 && bal < avgSpend * days) {
        out.push({ key: rule.key, label: rule.label, severity: rule.severity, detail: `Saldo ${bal} < ${days}d de gasto médio` });
      }
    }
  }
  return out;
}

function suggestedHealth(anomalies: { severity: string }[]): "verde" | "amarelo" | "vermelho" {
  if (!anomalies.length) return "verde";
  if (anomalies.some((a) => a.severity === "vermelho")) return "vermelho";
  return "amarelo";
}

async function callAiMensagem(
  supabaseUrl: string,
  serviceKey: string,
  context: string,
): Promise<string> {
  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/ai`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ task: "mensagem_cliente", context }),
    });
    const data = await res.json();
    return data.content || data.output_preview || "";
  } catch {
    return "";
  }
}

async function runScan(sb: ReturnType<typeof createClient>, opts: { testOnly?: boolean; actId?: string }) {
  const dateStr = todaySP();
  const yStr = yesterdaySP();

  const { data: integ } = await sb.from("integration_settings").select("meta_config").eq("id", 1).maybeSingle();
  const meta = (integ?.meta_config || {}) as { system_user_token?: string; api_version?: string };
  const token = String(meta.system_user_token || "").trim();
  const apiVersion = meta.api_version || "v27.0";

  if (!token) {
    return { ok: false, error: "meta_config.system_user_token não configurado (Dashboard / secrets)", scanned: 0 };
  }

  if (opts.testOnly && opts.actId) {
    const actId = normalizeActId(opts.actId);
    await fetchAccountStatus(token, apiVersion, actId);
    return { ok: true, test: true, actId };
  }

  const wd = weekdaySP(dateStr);
  if (wd === 0 || wd === 6) {
    return { ok: true, skipped: "weekend", scanned: 0 };
  }

  const { data: rules } = await sb.from("anomaly_rules").select("*");
  const { data: rotinaBoard } = await sb.from("boards").select("id").eq("name", "Rotina diária de contas").maybeSingle();

  const { data: profiles } = await sb.from("client_profiles").select("client_id, ad_account_ids");
  const { data: clients } = await sb
    .from("clients")
    .select("id, company, executor_id, owner_id, active")
    .eq("active", true);

  const accountMap = new Map<string, string[]>();
  for (const p of profiles || []) {
    if ((p.ad_account_ids || []).length) accountMap.set(p.client_id, p.ad_account_ids);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const results: Record<string, unknown>[] = [];

  for (const client of clients || []) {
    const actIds = accountMap.get(client.id) || [];
    if (!actIds.length) continue;
    const executorId = client.executor_id;
    try {
      const allMetrics: Record<string, unknown> = { accounts: {} as Record<string, unknown>, scan_date: dateStr };
      const allAnomalies: { key: string; label: string; severity: string; detail: string }[] = [];

      for (const rawId of actIds) {
        const actId = normalizeActId(rawId);
        const account = await fetchAccountStatus(token, apiVersion, actId);
        const yInsights = await fetchInsights(token, apiVersion, actId, yStr, yStr);
        const wInsights = await fetchInsights(token, apiVersion, actId, dateOffset(yStr, -6), yStr);
        const disapproved = await fetchDisapprovedAds(token, apiVersion, actId);

        const yesterday = yInsights[0] || null;
        let spendSum = 0;
        let resultsSum = 0;
        let cprSum = 0;
        let cprN = 0;
        const histResults: number[] = [];
        for (const row of wInsights) {
          const r = parseResults(row.actions);
          spendSum += Number(row.spend || 0);
          resultsSum += r;
          histResults.push(r);
          const cpr = parseCostPerResult(row, r);
          if (cpr) { cprSum += cpr; cprN++; }
        }
        const avg7 = {
          spend: spendSum,
          results: wInsights.length ? resultsSum / wInsights.length : 0,
          cpr: cprN ? cprSum / cprN : null,
        };
        const last2 = histResults.slice(-2);

        const anomalies = detectAnomalies(rules as AnomalyRule[], {
          account,
          yesterday,
          avg7,
          history2d: last2,
          disapproved,
        });
        allAnomalies.push(...anomalies);
        (allMetrics.accounts as Record<string, unknown>)[actId] = {
          account,
          yesterday,
          avg7,
          disapproved_count: disapproved.length,
        };
        await sleep(300);
      }

      const health = suggestedHealth(allAnomalies);
      await sb.from("account_snapshots").upsert({
        client_id: client.id,
        date: dateStr,
        metrics: allMetrics,
        anomalies: allAnomalies,
        suggested_health: health,
      }, { onConflict: "client_id,date" });

      if (rotinaBoard && executorId && allAnomalies.length > 0) {
        const top = allAnomalies[0];
        const aiCtx = `Cliente: ${client.company}. Anomalia: ${top.label}. Detalhe: ${top.detail}. Severidade: ${top.severity}.`;
        const draft = await callAiMensagem(supabaseUrl, serviceKey, aiCtx);
        const desc = [
          `Anomalia: ${top.label}`,
          top.detail,
          allAnomalies.length > 1 ? `+${allAnomalies.length - 1} outra(s)` : "",
          draft ? `\n--- Rascunho mensagem ---\n${draft}` : "",
        ].filter(Boolean).join("\n");

        await sb.from("items").insert({
          board_id: rotinaBoard.id,
          title: `${client.company}: ${top.label}`,
          description: desc,
          client_id: client.id,
          assignee_ids: [executorId],
          due_date: dateStr,
          priority: top.severity === "vermelho" ? "urgente" : "alta",
          status: "todo",
          scan_meta: { anomalies: allAnomalies, suggested_health: health, snapshot_date: dateStr },
          labels: ["meta_scan"],
        });
      }

      results.push({ client_id: client.id, anomalies: allAnomalies.length, suggested_health: health });
    } catch (e) {
      const msg = e?.message || String(e);
      results.push({ client_id: client.id, error: msg });
      if (rotinaBoard && executorId) {
        await sb.from("items").insert({
          board_id: rotinaBoard.id,
          title: `Verificar manualmente: ${client.company}`,
          description: `Falha no scan Meta Ads: ${msg}`,
          client_id: client.id,
          assignee_ids: [executorId],
          due_date: dateStr,
          priority: "alta",
          status: "todo",
          labels: ["meta_scan", "manual"],
        });
      }
    }
  }

  return { ok: true, date: dateStr, scanned: results.length, results };
}

function dateOffset(base: string, days: number): string {
  const d = new Date(base + "T12:00:00");
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const cronSecret = Deno.env.get("CRON_SECRET");
  const headerSecret = req.headers.get("x-cron-secret");
  let authorized = cronSecret && headerSecret === cronSecret;

  const sb = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  if (!authorized) {
    const auth = req.headers.get("Authorization");
    if (auth) {
      const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
      const userClient = createClient(Deno.env.get("SUPABASE_URL")!, anon, {
        global: { headers: { Authorization: auth } },
      });
      const { data: u } = await userClient.auth.getUser();
      if (u?.user) {
        const { data: prof } = await sb.from("profiles").select("role,active").eq("id", u.user.id).maybeSingle();
        if (prof?.role === "admin" && prof.active) authorized = true;
      }
    }
  }

  if (!authorized) return json({ error: "Unauthorized" }, 401);

  let body: { action?: string; act_id?: string } = {};
  try {
    if (req.method === "POST") body = await req.json();
  } catch { /* empty */ }

  if (body.action === "test_token") {
    try {
      const out = await runScan(sb, { testOnly: true, actId: body.act_id || "act_0" });
      return json(out);
    } catch (e) {
      return json({ ok: false, error: e?.message || String(e) }, 400);
    }
  }

  const out = await runScan(sb, {});
  return json(out);
});