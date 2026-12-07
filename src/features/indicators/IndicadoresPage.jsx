import { useEffect, useMemo, useState } from "react";
import { T, FONT } from "../../theme.js";
import { Btn, Input, panelStyle, sectionLabel } from "../../components/ui/index.jsx";
import { useAuth } from "../auth/AuthProvider.jsx";
import { computeIndicators, listIndicatorGoals, upsertIndicatorGoal, upsertSalesWeekly } from "../../lib/api/indicators.js";
import { todayKey } from "../../lib/dates.js";

function toKeyLocal(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function weekStartKey(d = new Date()) {
  const x = new Date(d);
  const day = x.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  x.setDate(x.getDate() + diff);
  return toKeyLocal(x);
}

function periodRange(mode) {
  const end = todayKey();
  const d = new Date(end + "T12:00:00");
  if (mode === "week") {
    d.setDate(d.getDate() - 6);
    return { from: toKeyLocal(d), to: end };
  }
  if (mode === "month") {
    d.setDate(d.getDate() - 29);
    return { from: toKeyLocal(d), to: end };
  }
  return { from: weekStartKey(), to: end };
}

function MetricCard({ label, value, target, suffix = "" }) {
  const hit = target != null && value != null && (label.includes("cobrou") ? value <= target : value >= target);
  return (
    <div style={{ ...panelStyle, minWidth: 160 }}>
      <p style={{ margin: 0, fontSize: 11, color: T.textMuted, textTransform: "uppercase", letterSpacing: ".06em" }}>{label}</p>
      <p style={{ margin: "8px 0 4px", fontSize: 28, fontFamily: FONT.serif, color: hit ? T.success : T.text }}>{value ?? "—"}{suffix}</p>
      {target != null && <p style={{ margin: 0, fontSize: 11, color: T.textSec }}>Meta: {target}{suffix}</p>}
    </div>
  );
}

export default function IndicadoresPage() {
  const { profile, isAdmin } = useAuth();
  const [mode, setMode] = useState("week");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [metrics, setMetrics] = useState(null);
  const [goals, setGoals] = useState([]);
  const [adminGoals, setAdminGoals] = useState(false);
  const [salesForm, setSalesForm] = useState({
    week_start: weekStartKey(),
    leads: "",
    ligacoes: "",
    calls_agendadas: "",
    show_up: "",
    fechamentos: "",
    valor_fechado: "",
  });
  const [loadError, setLoadError] = useState("");

  const range = useMemo(() => {
    if (mode === "custom" && customFrom && customTo) return { from: customFrom, to: customTo };
    return periodRange(mode);
  }, [mode, customFrom, customTo]);

  const load = async () => {
    setLoadError("");
    try {
      const m = await computeIndicators({
        from: range.from,
        to: range.to,
        profileId: profile?.id,
        isAdmin,
      });
      setMetrics(m);
      if (isAdmin) setGoals(await listIndicatorGoals().catch(() => []));
    } catch (e) {
      setMetrics({
        goals: {},
        period: range,
        all: { tasks_on_time_pct: null, overdue_avg: 0, checkin_morning_pct: null, checkin_evening_pct: null },
        accounts: { green_pct: 0, client_charged: 0, no_contact_2d: 0 },
        gustavo: { creative_on_time_pct: null, first_try_pct: null, library_added: 0 },
        commercial: { sales_rows: [], totals: { leads: 0, ligacoes: 0, calls_agendadas: 0, show_up: 0, fechamentos: 0, valor_fechado: 0 } },
      });
      setLoadError(e.message || "Falha ao carregar indicadores");
    }
  };

  useEffect(() => { if (profile?.id) load(); }, [profile?.id, range.from, range.to, isAdmin]);

  const g = (key) => metrics?.goals?.[key]?.target;

  return (
    <div style={{ flex: 1, overflowY: "auto", padding: 28 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20, flexWrap: "wrap" }}>
        <h1 style={{ margin: 0, fontFamily: FONT.serif, fontSize: 28, color: T.text, flex: 1 }}>Indicadores</h1>
        <Btn size="sm" variant={mode === "week" ? "primary" : "outline"} onClick={() => setMode("week")}>Semana</Btn>
        <Btn size="sm" variant={mode === "month" ? "primary" : "outline"} onClick={() => setMode("month")}>Mês</Btn>
        <Btn size="sm" variant={mode === "custom" ? "primary" : "outline"} onClick={() => setMode("custom")}>Personalizado</Btn>
        {isAdmin && <Btn size="sm" variant="outline" onClick={() => setAdminGoals((v) => !v)}>Metas</Btn>}
      </div>

      {mode === "custom" && (
        <div style={{ display: "flex", gap: 10, marginBottom: 16 }}>
          <Input label="De" type="date" value={customFrom} onChange={setCustomFrom} />
          <Input label="Até" type="date" value={customTo} onChange={setCustomTo} />
        </div>
      )}

      <p style={{ fontSize: 12, color: T.textMuted, marginBottom: 16 }}>{range.from} → {range.to}</p>
      {loadError && (
        <p style={{ fontSize: 13, color: T.warning, marginBottom: 16 }}>
          {/schema cache|does not exist|Could not find/i.test(loadError)
            ? "Schema v4 incompleto no banco — aplique supabase/APPLY-V4.sql no SQL Editor. Enquanto isso, métricas parciais abaixo."
            : loadError}
        </p>
      )}

      {!metrics ? (
        <p style={{ color: T.textMuted }}>Carregando…</p>
      ) : (
        <>
          <p style={sectionLabel}>Geral</p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 24 }}>
            <MetricCard label="% tarefas no prazo" value={metrics.all.tasks_on_time_pct} target={g("tasks_on_time_pct")} suffix="%" />
            <MetricCard label="Check-ins manhã" value={metrics.all.checkin_morning_pct} target={g("checkin_pct")} suffix="%" />
            <MetricCard label="Check-ins fechamento" value={metrics.all.checkin_evening_pct} target={g("checkin_pct")} suffix="%" />
            <MetricCard label="Média atrasadas/dia" value={Math.round(metrics.all.overdue_avg * 10) / 10} suffix="" />
          </div>

          <p style={sectionLabel}>Contas</p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 24 }}>
            <MetricCard label="% contas verdes" value={metrics.accounts.green_pct} target={g("accounts_green_pct")} suffix="%" />
            <MetricCard label="Cliente cobrou antes" value={metrics.accounts.client_charged} target={g("client_charged_count")} />
            <MetricCard label="Sem contato &gt;2 dias" value={metrics.accounts.no_contact_2d} />
          </div>

          <p style={sectionLabel}>Conteúdo / Gustavo</p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 24 }}>
            <MetricCard label="Criativos no prazo" value={metrics.gustavo.creative_on_time_pct} suffix="%" />
            <MetricCard label="Aprovados de primeira" value={metrics.gustavo.first_try_pct} target={g("gustavo_first_try_pct")} suffix="%" />
            <MetricCard label="Itens na biblioteca" value={metrics.gustavo.library_added} target={g("library_items_month")} />
          </div>

          <p style={sectionLabel}>Comercial</p>
          <div style={{ ...panelStyle, marginBottom: 16 }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(100px, 1fr))", gap: 8, fontSize: 13, color: T.text }}>
              {[
                ["Leads", metrics.commercial.totals.leads],
                ["Ligações", metrics.commercial.totals.ligacoes],
                ["Calls agend.", metrics.commercial.totals.calls_agendadas],
                ["Show-up", metrics.commercial.totals.show_up],
                ["Fechamentos", metrics.commercial.totals.fechamentos],
                ["Valor R$", metrics.commercial.totals.valor_fechado.toLocaleString("pt-BR")],
              ].map(([l, v]) => (
                <div key={l}><p style={{ margin: 0, color: T.textMuted, fontSize: 11 }}>{l}</p><p style={{ margin: "4px 0 0", fontWeight: 600 }}>{v}</p></div>
              ))}
            </div>
            {metrics.commercial.totals.calls_agendadas > 0 && (
              <p style={{ marginTop: 12, fontSize: 12, color: T.textSec }}>
                Conversão show-up: {Math.round((metrics.commercial.totals.show_up / metrics.commercial.totals.calls_agendadas) * 100)}%
                {metrics.commercial.totals.show_up > 0 && (
                  <> · Fechamento: {Math.round((metrics.commercial.totals.fechamentos / metrics.commercial.totals.show_up) * 100)}%</>
                )}
              </p>
            )}
          </div>

          {(isAdmin || profile?.job_title?.toLowerCase?.().includes("comercial")) && (
            <div style={panelStyle}>
              <p style={sectionLabel}>Lançar números da semana</p>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 10 }}>
                <Input label="Semana (início)" type="date" value={salesForm.week_start} onChange={(v) => setSalesForm((f) => ({ ...f, week_start: v }))} />
                <Input label="Leads" value={salesForm.leads} onChange={(v) => setSalesForm((f) => ({ ...f, leads: v }))} />
                <Input label="Ligações" value={salesForm.ligacoes} onChange={(v) => setSalesForm((f) => ({ ...f, ligacoes: v }))} />
                <Input label="Calls agend." value={salesForm.calls_agendadas} onChange={(v) => setSalesForm((f) => ({ ...f, calls_agendadas: v }))} />
                <Input label="Show-up" value={salesForm.show_up} onChange={(v) => setSalesForm((f) => ({ ...f, show_up: v }))} />
                <Input label="Fechamentos" value={salesForm.fechamentos} onChange={(v) => setSalesForm((f) => ({ ...f, fechamentos: v }))} />
                <Input label="Valor fechado" value={salesForm.valor_fechado} onChange={(v) => setSalesForm((f) => ({ ...f, valor_fechado: v }))} />
              </div>
              <Btn style={{ marginTop: 12 }} onClick={async () => {
                await upsertSalesWeekly({
                  week_start: salesForm.week_start,
                  profile_id: profile.id,
                  leads: Number(salesForm.leads) || 0,
                  ligacoes: Number(salesForm.ligacoes) || 0,
                  calls_agendadas: Number(salesForm.calls_agendadas) || 0,
                  show_up: Number(salesForm.show_up) || 0,
                  fechamentos: Number(salesForm.fechamentos) || 0,
                  valor_fechado: Number(salesForm.valor_fechado) || 0,
                });
                load();
              }}>Salvar semana</Btn>
            </div>
          )}
        </>
      )}

      {adminGoals && isAdmin && (
        <motionGoals goals={goals} onSave={async (key, target) => {
          await upsertIndicatorGoal(key, { target: Number(target), label: goals.find((x) => x.key === key)?.label || key });
          load();
        }} />
      )}
    </div>
  );
}

function motionGoals({ goals, onSave }) {
  const [drafts, setDrafts] = useState({});
  return (
    <div style={{ ...panelStyle, marginTop: 24 }}>
      <p style={sectionLabel}>Admin — metas</p>
      {goals.map((g) => (
        <div key={g.key} style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 8 }}>
          <span style={{ flex: 1, fontSize: 13, color: T.text }}>{g.label}</span>
          <input
            type="number"
            value={drafts[g.key] ?? g.target}
            onChange={(e) => setDrafts((d) => ({ ...d, [g.key]: e.target.value }))}
            style={{ width: 80, background: T.bgInput, border: `1px solid ${T.border}`, borderRadius: 6, padding: "6px 8px", color: T.text }}
          />
          <Btn size="sm" onClick={() => onSave(g.key, drafts[g.key] ?? g.target)}>Salvar</Btn>
        </div>
      ))}
    </div>
  );
}