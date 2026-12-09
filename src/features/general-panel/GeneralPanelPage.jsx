import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { T, FONT } from "../../theme.js";
import { panelStyle, sectionLabel, Btn, EmptyState, Modal, Input, PageHeader, Page } from "../../components/ui/index.jsx";
import { LayoutDashboard, CalendarDays, ChevronLeft, ChevronRight, ChevronDown, Check } from "lucide-react";
import { listStaff } from "../../lib/api/profiles.js";
import { listClients } from "../../lib/api/clients.js";
import { getAppSettings } from "../../lib/api/settings.js";
import { useAuth } from "../auth/AuthProvider.jsx";
import { supabase } from "../../lib/supabase.js";
import { todayKey, dateKey, WEEKDAYS } from "../../lib/dates.js";
import { updateItem, createItem } from "../../lib/api/items.js";
import { listBoards } from "../../lib/api/boards.js";
import { listContractRenewalsNext30Days } from "../../lib/api/clientProfile.js";
import { listTodaySnapshots } from "../../lib/api/accountsScan.js";
import { notifyItemAssignees } from "../../lib/api/taskNotify.js";

const ItemDrawer = lazy(() => import("../boards/ItemDrawer.jsx"));

const MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const PERIODS = [
  { id: "dia", label: "Dia" },
  { id: "semana", label: "Semana" },
  { id: "mes", label: "Mês" },
];
const STATUS_LABEL = {
  todo: "A fazer",
  doing: "Em andamento",
  waiting: "Aguardando cliente",
  review: "Em revisão",
  done: "Concluído",
};
const PRIORITY_LABEL = { urgente: "Urgente", alta: "Alta", media: "Média", baixa: "Baixa" };
const PRIORITY_ORDER = { urgente: 0, alta: 1, media: 2, baixa: 3 };

const toDate = (key) => new Date(`${key}T12:00:00`);
const fmtShort = (key) => (key ? `${key.slice(8, 10)}/${key.slice(5, 7)}` : "");

/** Intervalo [start, end] do período que contém o dia âncora. */
function periodRange(period, day) {
  const d = toDate(day);
  if (period === "semana") {
    const offset = (d.getDay() + 6) % 7; // segunda = 0
    const start = new Date(d);
    start.setDate(d.getDate() - offset);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    return { start: dateKey(start), end: dateKey(end) };
  }
  if (period === "mes") {
    return {
      start: dateKey(new Date(d.getFullYear(), d.getMonth(), 1, 12)),
      end: dateKey(new Date(d.getFullYear(), d.getMonth() + 1, 0, 12)),
    };
  }
  return { start: day, end: day };
}

function periodLabel(period, day, range) {
  const d = toDate(day);
  if (period === "semana") return `${fmtShort(range.start)} – ${fmtShort(range.end)}`;
  if (period === "mes") return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  return `${WEEKDAYS[d.getDay()]}, ${fmtShort(day)}`;
}

async function fetchItems({ start, end }, includeNoDue) {
  const filters = [
    `and(due_date.gte.${start},due_date.lte.${end})`,
    `and(due_date.lt.${start},status.neq.done)`,
    `and(completed_at.gte.${start}T00:00:00-03:00,completed_at.lte.${end}T23:59:59-03:00)`,
  ];
  if (includeNoDue) filters.push("and(due_date.is.null,status.neq.done)");
  const { data, error } = await supabase
    .from("items")
    .select("*, clients(company), boards(name)")
    .eq("archived", false)
    .or(filters.join(","))
    .limit(1000);
  if (error) throw error;
  return data || [];
}

export default function GeneralPanelPage() {
  const { profile, isAdmin } = useAuth();
  const [allowed, setAllowed] = useState(true);
  const [staff, setStaff] = useState([]);
  const [clients, setClients] = useState([]);
  const [items, setItems] = useState([]);
  const [boards, setBoards] = useState([]);
  const [day, setDay] = useState(todayKey());
  const [period, setPeriod] = useState("dia");
  const [includeNoDue, setIncludeNoDue] = useState(false);
  const [mode, setMode] = useState("pessoa");
  const [personFilter, setPersonFilter] = useState(null);
  const [loading, setLoading] = useState(true);
  const [newTaskFor, setNewTaskFor] = useState(null);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [renewals, setRenewals] = useState([]);
  const [snapshots, setSnapshots] = useState([]);
  const [selectedItem, setSelectedItem] = useState(null);
  const [drag, setDrag] = useState(null); // { id, from }
  const [overCol, setOverCol] = useState(null);
  const [openDone, setOpenDone] = useState({});
  const [sort, setSort] = useState({ key: "due_date", dir: 1 });
  const [feedback, setFeedback] = useState("");
  const dateInputRef = useRef(null);

  const today = todayKey();
  const range = useMemo(() => periodRange(period, day), [period, day]);

  const flash = (msg) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(""), 5000);
  };

  const reload = useCallback(async () => {
    try {
      setItems(await fetchItems(range, includeNoDue));
    } catch (e) {
      flash(e?.message || "Não foi possível carregar as tarefas.");
    }
  }, [range, includeNoDue]);

  // Dados fixos da tela (equipe, clientes, quadros, renovações)
  useEffect(() => {
    (async () => {
      const settings = await getAppSettings().catch(() => null);
      if (!isAdmin && settings && settings.team_can_see_general_panel === false) {
        setAllowed(false);
        setLoading(false);
        return;
      }
      const [s, c, b] = await Promise.all([listStaff(), listClients(), listBoards()]);
      setStaff(s.filter((p) => p.active !== false));
      setClients(c);
      setBoards(b);
      setRenewals(isAdmin ? await listContractRenewalsNext30Days().catch(() => []) : []);
      setLoading(false);
    })();
  }, [isAdmin]);

  // Tarefas do período
  useEffect(() => { reload(); }, [reload]);

  useEffect(() => {
    listTodaySnapshots(day).then(setSnapshots).catch(() => setSnapshots([]));
  }, [day]);

  const staffById = useMemo(() => Object.fromEntries(staff.map((p) => [p.id, p])), [staff]);
  const isOverdue = useCallback((it) => Boolean(it.due_date) && it.status !== "done" && it.due_date < today, [today]);

  const byPerson = useMemo(() => {
    const map = {};
    for (const p of staff) map[p.id] = { profile: p, items: [] };
    for (const it of items) {
      for (const aid of it.assignee_ids || []) {
        if (map[aid]) map[aid].items.push(it);
      }
    }
    return Object.values(map);
  }, [staff, items]);

  const visiblePeople = personFilter ? byPerson.filter((x) => x.profile.id === personFilter) : byPerson;

  const tableRows = useMemo(() => {
    const rows = personFilter ? items.filter((it) => (it.assignee_ids || []).includes(personFilter)) : items;
    const val = (it) => {
      if (sort.key === "assignee") return (it.assignee_ids || []).map((id) => staffById[id]?.name || "").join(", ");
      if (sort.key === "client") return it.clients?.company || "";
      if (sort.key === "priority") return PRIORITY_ORDER[it.priority] ?? 2;
      if (sort.key === "status") return STATUS_LABEL[it.status] || "";
      if (sort.key === "due_date") return it.due_date || "9999-99-99";
      return it.title || "";
    };
    return [...rows].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      const cmp = typeof x === "number" ? x - y : String(x).localeCompare(String(y), "pt-BR");
      return cmp * sort.dir;
    });
  }, [items, personFilter, sort, staffById]);

  const healthCounts = useMemo(() => ({
    verde: clients.filter((c) => c.health === "verde").length,
    amarelo: clients.filter((c) => c.health === "amarelo").length,
    vermelho: clients.filter((c) => c.health === "vermelho").length,
  }), [clients]);

  if (!allowed) {
    return <EmptyState icon={LayoutDashboard} title="Painel geral" desc="Acesso restrito. Peça a um admin para liberar em configurações." />;
  }
  if (loading) return <div style={{ padding: 40, color: T.textMuted }}>Carregando painel...</div>;

  const teamBoard = boards.find((b) => b.name === "Tarefas da equipe");

  const shift = (delta) => {
    const d = toDate(day);
    if (period === "mes") d.setMonth(d.getMonth() + delta, 1);
    else d.setDate(d.getDate() + delta * (period === "semana" ? 7 : 1));
    setDay(dateKey(d));
  };

  const openCalendar = () => {
    const el = dateInputRef.current;
    if (!el) return;
    if (typeof el.showPicker === "function") {
      try { el.showPicker(); return; } catch { /* cai no fallback */ }
    }
    el.focus();
    el.click();
  };

  const moveItem = async (targetId) => {
    const moving = drag;
    setDrag(null);
    setOverCol(null);
    if (!moving) return;
    const it = items.find((x) => x.id === moving.id);
    if (!it) return;
    const current = it.assignee_ids || [];
    // Soltou na própria coluna: nada muda, não reatribui nem reenvia WhatsApp
    if (moving.from === targetId) return;
    // Sai só quem estava na coluna de origem; os demais responsáveis ficam
    const next = Array.from(new Set([...current.filter((id) => id !== moving.from), targetId]));
    const isNewAssignee = !current.includes(targetId);

    setItems((cur) => cur.map((x) => (x.id === it.id ? { ...x, assignee_ids: next } : x)));
    try {
      await updateItem(it.id, { assignee_ids: next });
    } catch (e) {
      setItems((cur) => cur.map((x) => (x.id === it.id ? { ...x, assignee_ids: current } : x)));
      flash(e?.message || "Não foi possível mover a tarefa.");
      return;
    }
    // Só avisa quem realmente recebeu a tarefa agora
    if (isNewAssignee) {
      try { await notifyItemAssignees(it.id, [targetId], "assign"); } catch { /* silencioso */ }
    }
    reload();
  };

  const createTask = async () => {
    if (!newTaskTitle.trim() || !teamBoard || !newTaskFor) return;
    const due = period === "dia" ? day : (today >= range.start && today <= range.end ? today : range.start);
    try {
      await createItem({
        board_id: teamBoard.id,
        title: newTaskTitle.trim(),
        assignee_ids: [newTaskFor.id],
        due_date: due,
        status: "todo",
        priority: "media",
        created_by: profile.id,
      });
      setNewTaskFor(null);
      reload();
    } catch (e) {
      flash(e?.message || "Não foi possível criar a tarefa.");
    }
  };

  const chip = (on) => ({
    padding: "7px 12px",
    borderRadius: 8,
    border: `1px solid ${on ? T.goldBorder : T.border}`,
    background: on ? T.goldDim : "transparent",
    color: on ? T.goldLight : T.textSec,
    cursor: "pointer",
    fontSize: 12,
    fontFamily: FONT.sans,
    fontWeight: on ? 600 : 500,
    whiteSpace: "nowrap",
  });

  const renderCard = (it, personId) => {
    const done = it.status === "done";
    const late = isOverdue(it);
    const others = (it.assignee_ids || []).filter((id) => id !== personId).map((id) => staffById[id]?.name).filter(Boolean);
    return (
      <div
        key={it.id}
        draggable={!done}
        onDragStart={(e) => {
          e.dataTransfer.setData("text/plain", it.id);
          e.dataTransfer.effectAllowed = "move";
          setDrag({ id: it.id, from: personId });
        }}
        onDragEnd={() => { setDrag(null); setOverCol(null); }}
        onClick={() => setSelectedItem(it)}
        title="Clique para abrir · arraste para outra pessoa"
        style={{
          background: T.bgInput,
          border: `1px solid ${late ? `${T.danger}55` : T.border}`,
          borderRadius: 8,
          padding: 10,
          marginBottom: 6,
          cursor: "pointer",
          opacity: drag?.id === it.id ? 0.4 : done ? 0.75 : 1,
        }}
      >
        <p style={{ margin: 0, fontSize: 13, color: done ? T.textSec : T.text, textDecoration: done ? "line-through" : "none", overflowWrap: "anywhere" }}>
          {done && <Check size={12} style={{ marginRight: 5, color: T.success, verticalAlign: "-1px" }} />}
          {it.title}
        </p>
        <p style={{ margin: "4px 0 0", fontSize: 11, color: T.textMuted }}>
          {it.clients?.company || "Interna"}
          {it.due_date ? <span style={{ color: late ? T.danger : T.textMuted }}> · {late ? "atrasada " : ""}{fmtShort(it.due_date)}</span> : " · sem prazo"}
          {it.priority && it.priority !== "media" ? ` · ${PRIORITY_LABEL[it.priority] || it.priority}` : ""}
          {others.length ? ` · com ${others.join(", ")}` : ""}
        </p>
      </div>
    );
  };

  const groupLabel = (children, color) => (
    <p style={{ margin: "10px 0 6px", fontSize: 10, fontWeight: 600, letterSpacing: ".1em", textTransform: "uppercase", color: color || T.textMuted }}>{children}</p>
  );

  const th = (key, label) => (
    <button
      type="button"
      onClick={() => setSort((s) => ({ key, dir: s.key === key ? -s.dir : 1 }))}
      style={{ background: "none", border: "none", padding: 0, textAlign: "left", cursor: "pointer", fontSize: 10, fontWeight: 600, letterSpacing: ".1em", textTransform: "uppercase", color: sort.key === key ? T.goldLight : T.textMuted, fontFamily: FONT.sans }}
    >
      {label}{sort.key === key ? (sort.dir === 1 ? " ↑" : " ↓") : ""}
    </button>
  );
  const tableCols = "minmax(180px, 2.2fr) 1.2fr 1.2fr 1fr .8fr .7fr";

  return (
    <Page>
      <PageHeader
        eyebrow="Equipe"
        title="Painel geral"
        subtitle="Visão da equipe por período: quem tem o quê, o que foi feito e o que atrasou."
        actions={
          <>
            <Btn size="sm" variant={mode === "pessoa" ? "primary" : "outline"} onClick={() => setMode("pessoa")}>Por pessoa</Btn>
            <Btn size="sm" variant={mode === "tabela" ? "primary" : "outline"} onClick={() => setMode("tabela")}>Tabela</Btn>
          </>
        }
      />

      {/* Período e data */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginBottom: 20 }}>
        <div style={{ display: "flex", gap: 6 }}>
          {PERIODS.map((p) => (
            <button key={p.id} type="button" onClick={() => setPeriod(p.id)} style={chip(period === p.id)}>{p.label}</button>
          ))}
        </div>
        <span style={{ width: 1, height: 22, background: T.border, margin: "0 4px" }} />
        <Btn variant="secondary" size="sm" onClick={() => shift(-1)} title="Anterior"><ChevronLeft size={14} /></Btn>
        <div style={{ position: "relative" }}>
          <Btn variant="secondary" size="sm" onClick={openCalendar} title="Escolher data" style={{ minWidth: 150 }}>
            <CalendarDays size={14} />
            {periodLabel(period, day, range)}
          </Btn>
          <input
            ref={dateInputRef}
            type="date"
            value={day}
            onChange={(e) => e.target.value && setDay(e.target.value)}
            aria-label="Escolher data"
            tabIndex={-1}
            style={{ position: "absolute", left: 0, bottom: 0, width: 1, height: 1, opacity: 0, pointerEvents: "none", colorScheme: "dark" }}
          />
        </div>
        <Btn variant="secondary" size="sm" onClick={() => shift(1)} title="Próximo"><ChevronRight size={14} /></Btn>
        <Btn variant="secondary" size="sm" onClick={() => setDay(today)} disabled={today >= range.start && today <= range.end}>Hoje</Btn>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: T.textSec, cursor: "pointer", marginLeft: 4 }}>
          <input type="checkbox" checked={includeNoDue} onChange={(e) => setIncludeNoDue(e.target.checked)} style={{ accentColor: T.gold }} />
          Incluir sem prazo
        </label>
        {feedback && <span style={{ fontSize: 12, color: T.danger }}>{feedback}</span>}
      </div>

      {isAdmin && renewals.length > 0 && (
        <div style={{ ...panelStyle, marginBottom: 20, border: `1px solid ${T.goldBorder}`, background: T.goldDim }}>
          <p style={{ ...sectionLabel, marginBottom: 8 }}>Renovações nos próximos 30 dias</p>
          {renewals.map((r) => (
            <p key={r.client_id} style={{ margin: "6px 0 0", fontSize: 13, color: T.text }}>
              {r.company} — renovação em {r.renovacao_em}{r.status_contrato ? ` · ${r.status_contrato}` : ""}
            </p>
          ))}
        </div>
      )}

      {/* Resumo por pessoa (clique filtra) */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10, marginBottom: 20 }}>
        {byPerson.map(({ profile: p, items: its }) => {
          const done = its.filter((i) => i.status === "done").length;
          const overdue = its.filter(isOverdue).length;
          const pct = its.length ? Math.round((done / its.length) * 100) : 0;
          const on = personFilter === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => setPersonFilter(on ? null : p.id)}
              title={on ? "Mostrar todos" : `Ver só ${p.name}`}
              style={{ ...panelStyle, textAlign: "left", cursor: "pointer", fontFamily: FONT.sans, border: `1px solid ${on ? T.goldBorder : T.border}`, opacity: personFilter && !on ? 0.55 : 1 }}
            >
              <p style={{ margin: 0, fontWeight: 600, fontSize: 15, color: T.text }}>{p.name}</p>
              <p style={{ margin: "4px 0 10px", fontSize: 11, color: T.textMuted }}>{p.job_title || p.role}</p>
              <p style={{ margin: 0, fontSize: 12, color: T.textSec }}>
                {its.length} tarefa{its.length === 1 ? "" : "s"} · {done} feita{done === 1 ? "" : "s"}
                {overdue > 0 && <span style={{ color: T.danger }}> · {overdue} atrasada{overdue === 1 ? "" : "s"}</span>}
              </p>
              <div style={{ height: 6, background: T.bgInput, borderRadius: 99, marginTop: 8, overflow: "hidden" }}>
                <div style={{ width: `${pct}%`, height: "100%", background: T.gold }} />
              </div>
            </button>
          );
        })}
      </div>

      {mode === "pessoa" ? (
        <div style={{ display: "flex", gap: 12, overflowX: "auto", paddingBottom: 12, alignItems: "flex-start" }}>
          {visiblePeople.map(({ profile: p, items: its }) => {
            const late = its.filter(isOverdue);
            const open = its.filter((i) => i.status !== "done" && !isOverdue(i));
            const done = its.filter((i) => i.status === "done");
            const isTarget = drag && overCol === p.id && drag.from !== p.id;
            return (
              <div
                key={p.id}
                onDragOver={(e) => { if (drag) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (overCol !== p.id) setOverCol(p.id); } }}
                onDrop={(e) => { e.preventDefault(); moveItem(p.id); }}
                style={{
                  ...panelStyle,
                  flex: "1 0 260px",
                  minWidth: 260,
                  maxWidth: personFilter ? 520 : undefined,
                  border: `1px ${isTarget ? "dashed" : "solid"} ${isTarget ? T.gold : T.border}`,
                  background: isTarget ? T.goldDim : panelStyle.background,
                }}
              >
                <p style={{ ...sectionLabel, marginBottom: 4 }}>{p.name}</p>
                {its.length === 0 && <p style={{ margin: "8px 0", fontSize: 12, color: T.textMuted, fontStyle: "italic" }}>Nada neste período.</p>}

                {late.length > 0 && groupLabel(`Atrasadas (${late.length})`, T.danger)}
                {late.map((it) => renderCard(it, p.id))}

                {open.length > 0 && groupLabel(`A fazer (${open.length})`)}
                {open.map((it) => renderCard(it, p.id))}

                {done.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setOpenDone((o) => ({ ...o, [p.id]: !o[p.id] }))}
                      style={{ display: "flex", alignItems: "center", gap: 4, background: "none", border: "none", padding: 0, margin: "10px 0 6px", cursor: "pointer", fontSize: 10, fontWeight: 600, letterSpacing: ".1em", textTransform: "uppercase", color: T.success, fontFamily: FONT.sans }}
                    >
                      {openDone[p.id] ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                      Finalizadas ({done.length})
                    </button>
                    {openDone[p.id] && done.map((it) => renderCard(it, p.id))}
                  </>
                )}

                <Btn
                  size="sm"
                  variant="outline"
                  style={{ width: "100%", marginTop: 8 }}
                  disabled={!teamBoard}
                  title={teamBoard ? "Criar tarefa" : "Quadro \"Tarefas da equipe\" não encontrado"}
                  onClick={() => { setNewTaskFor(p); setNewTaskTitle(""); }}
                >
                  + Tarefa
                </Btn>
              </div>
            );
          })}
        </div>
      ) : (
        <div style={{ ...panelStyle, overflowX: "auto" }}>
          <div style={{ minWidth: 720 }}>
            <div style={{ display: "grid", gridTemplateColumns: tableCols, gap: 10, paddingBottom: 10, borderBottom: `1px solid ${T.border}` }}>
              {th("title", "Tarefa")}
              {th("assignee", "Responsável")}
              {th("client", "Cliente")}
              {th("status", "Status")}
              {th("priority", "Prioridade")}
              {th("due_date", "Prazo")}
            </div>
            {tableRows.length === 0 && <p style={{ margin: "14px 0 4px", fontSize: 12, color: T.textMuted, fontStyle: "italic" }}>Nenhuma tarefa neste período.</p>}
            {tableRows.map((it) => {
              const late = isOverdue(it);
              return (
                <div
                  key={it.id}
                  onClick={() => setSelectedItem(it)}
                  style={{ display: "grid", gridTemplateColumns: tableCols, gap: 10, padding: "10px 0", borderBottom: `1px solid ${T.border}`, fontSize: 13, color: T.text, cursor: "pointer", alignItems: "center" }}
                >
                  <span style={{ overflowWrap: "anywhere", textDecoration: it.status === "done" ? "line-through" : "none", color: it.status === "done" ? T.textSec : T.text }}>{it.title}</span>
                  <span style={{ color: T.textSec }}>{(it.assignee_ids || []).map((id) => staffById[id]?.name || "—").join(", ") || "Sem responsável"}</span>
                  <span style={{ color: T.textSec }}>{it.clients?.company || "Interna"}</span>
                  <span style={{ color: it.status === "done" ? T.success : T.textSec }}>{STATUS_LABEL[it.status] || it.status}</span>
                  <span style={{ color: T.textSec }}>{PRIORITY_LABEL[it.priority] || it.priority || "—"}</span>
                  <span style={{ color: late ? T.danger : T.textSec }}>{it.due_date ? fmtShort(it.due_date) : "—"}{late ? " · atrasada" : ""}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <Modal
        open={Boolean(newTaskFor)}
        onClose={() => setNewTaskFor(null)}
        title={newTaskFor ? `Nova tarefa — ${newTaskFor.name}` : "Nova tarefa"}
        footer={
          <>
            <Btn variant="secondary" onClick={() => setNewTaskFor(null)}>Cancelar</Btn>
            <Btn onClick={createTask}>Criar</Btn>
          </>
        }
      >
        <Input label="Título" value={newTaskTitle} onChange={setNewTaskTitle} placeholder="O que precisa ser feito?" />
      </Modal>

      <div style={{ ...panelStyle, marginTop: 20 }}>
        <p style={sectionLabel}>Saúde das contas</p>
        <p style={{ color: T.textSec, fontSize: 13 }}>🟢 {healthCounts.verde} · 🟡 {healthCounts.amarelo} · 🔴 {healthCounts.vermelho}</p>
        {clients.filter((c) => c.health !== "verde").map((c) => (
          <p key={c.id} style={{ margin: "8px 0 0", fontSize: 13, color: T.text }}>{c.company} — {c.health} {c.health_note ? `· ${c.health_note}` : ""}</p>
        ))}
        {snapshots.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <p style={{ ...sectionLabel, marginBottom: 8 }}>Sugestões do scan ({fmtShort(day)})</p>
            {snapshots.map((s) => {
              const sug = s.suggested_health || "verde";
              const icon = sug === "vermelho" ? "🔴" : sug === "amarelo" ? "🟡" : "🟢";
              const top = (s.anomalies || [])[0];
              return (
                <p key={s.id} style={{ margin: "6px 0 0", fontSize: 13, color: T.text }}>
                  {icon} {s.clients?.company} — sugestão {sug}
                  {top ? ` · ${top.label}` : ""}
                  {s.clients?.health !== sug ? ` (atual: ${s.clients?.health})` : ""}
                </p>
              );
            })}
          </div>
        )}
      </div>

      {selectedItem && (
        <Suspense fallback={null}>
          <ItemDrawer
            item={selectedItem}
            open={Boolean(selectedItem)}
            onClose={() => { setSelectedItem(null); reload(); }}
            onSaved={reload}
          />
        </Suspense>
      )}
    </Page>
  );
}
