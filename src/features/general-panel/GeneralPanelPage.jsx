import { useEffect, useMemo, useState } from "react";
import { T, FONT } from "../../theme.js";
import { panelStyle, sectionLabel, Btn, EmptyState, Modal, Input, PageHeader, Page } from "../../components/ui/index.jsx";
import { LayoutDashboard } from "lucide-react";
import { listStaff } from "../../lib/api/profiles.js";
import { listClients } from "../../lib/api/clients.js";
import { getAppSettings } from "../../lib/api/settings.js";
import { useAuth } from "../auth/AuthProvider.jsx";
import { supabase } from "../../lib/supabase.js";
import { todayKey, daysUntilDeadline, nowSP, dateKey } from "../../lib/dates.js";
import { updateItem, createItem } from "../../lib/api/items.js";
import { listBoards } from "../../lib/api/boards.js";
import { listContractRenewalsNext30Days } from "../../lib/api/clientProfile.js";
import { listTodaySnapshots } from "../../lib/api/accountsScan.js";
import { notifyItemAssignees } from "../../lib/api/taskNotify.js";

export default function GeneralPanelPage() {
  const { profile, isAdmin, isStaff } = useAuth();
  const [allowed, setAllowed] = useState(true);
  const [staff, setStaff] = useState([]);
  const [clients, setClients] = useState([]);
  const [items, setItems] = useState([]);
  const [boards, setBoards] = useState([]);
  const [day, setDay] = useState(todayKey());
  const [mode, setMode] = useState("pessoa");
  const [loading, setLoading] = useState(true);
  const [newTaskFor, setNewTaskFor] = useState(null);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [renewals, setRenewals] = useState([]);
  const [snapshots, setSnapshots] = useState([]);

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
      if (isAdmin) {
        const ren = await listContractRenewalsNext30Days().catch(() => []);
        setRenewals(ren);
      } else {
        setRenewals([]);
      }
      const { data } = await supabase
        .from("items")
        .select("*, clients(company), boards(name)")
        .eq("archived", false)
        .or(`due_date.eq.${day},and(due_date.lt.${day},status.neq.done)`);
      setItems(data || []);
      const snaps = await listTodaySnapshots(day).catch(() => []);
      setSnapshots(snaps);
      setLoading(false);
    })();
  }, [day, isAdmin]);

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

  const shiftDay = (delta) => {
    const d = new Date(day + "T12:00:00");
    d.setDate(d.getDate() + delta);
    setDay(dateKey(d));
  };

  return (
    <Page>
      <PageHeader
        eyebrow="Equipe"
        title="Painel geral"
        subtitle="Ritmo do dia por pessoa, saúde das contas e renovações."
        actions={
          <>
            <Btn variant="secondary" size="sm" onClick={() => shiftDay(-1)}>←</Btn>
            <span style={{ color: T.textSec, fontSize: 13, minWidth: 88, textAlign: "center" }}>{day}</span>
            <Btn variant="secondary" size="sm" onClick={() => shiftDay(1)}>→</Btn>
            <Btn size="sm" variant={mode === "pessoa" ? "primary" : "outline"} onClick={() => setMode("pessoa")}>Por pessoa</Btn>
            <Btn size="sm" variant={mode === "tabela" ? "primary" : "outline"} onClick={() => setMode("tabela")}>Tabela</Btn>
          </>
        }
      />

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

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10, marginBottom: 20 }}>
        {byPerson.map(({ profile: p, items: its }) => {
          const done = its.filter((i) => i.status === "done" || i.completed_at?.startsWith?.(day)).length;
          const overdue = its.filter((i) => i.due_date && daysUntilDeadline(i.due_date) < 0 && i.status !== "done").length;
          const total = its.length || 1;
          const pct = Math.round((done / total) * 100);
          return (
            <div key={p.id} style={panelStyle}>
              <p style={{ margin: 0, fontWeight: 600, color: T.text }}>{p.name}</p>
              <p style={{ margin: "4px 0 10px", fontSize: 11, color: T.textMuted }}>{p.job_title || p.role}</p>
              <p style={{ margin: 0, fontSize: 12, color: T.textSec }}>{its.length} · {done} ok · {overdue} atrasadas</p>
              <div style={{ height: 6, background: T.bgInput, borderRadius: 99, marginTop: 8, overflow: "hidden" }}>
                <div style={{ width: `${pct}%`, height: "100%", background: T.gold }} />
              </div>
            </div>
          );
        })}
      </div>

      {mode === "pessoa" ? (
        <div style={{ display: "flex", gap: 12, overflowX: "auto", paddingBottom: 12 }}>
          {byPerson.map(({ profile: p, items: its }) => (
            <div
              key={p.id}
              style={{ minWidth: 260, ...panelStyle }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={async (e) => {
                const id = e.dataTransfer.getData("text/item");
                if (!id) return;
                const it = items.find((x) => x.id === id);
                const current = it?.assignee_ids || [];
                // Soltou na própria coluna: nada muda, não reatribui nem reenvia WhatsApp
                if (current.length === 1 && current[0] === p.id) return;
                await updateItem(id, { assignee_ids: [p.id] });
                // Só avisa quem realmente recebeu a tarefa agora
                if (!current.includes(p.id)) {
                  try { await notifyItemAssignees(id, [p.id], "assign"); } catch { /* silent */ }
                }
                setDay((d) => d);
                const { data } = await supabase.from("items").select("*, clients(company), boards(name)").eq("archived", false).or(`due_date.eq.${day},and(due_date.lt.${day},status.neq.done)`);
                setItems(data || []);
              }}
            >
              <p style={{ ...sectionLabel, marginBottom: 10 }}>{p.name}</p>
              {its.filter((i) => i.status !== "done").slice(0, 12).map((it) => (
                <div key={it.id} draggable onDragStart={(e) => e.dataTransfer.setData("text/item", it.id)} style={{ background: T.bgInput, border: `1px solid ${T.border}`, borderRadius: 8, padding: 10, marginBottom: 6, cursor: "grab" }}>
                  <p style={{ margin: 0, fontSize: 13, color: T.text }}>{it.title}</p>
                  <p style={{ margin: "4px 0 0", fontSize: 11, color: daysUntilDeadline(it.due_date || day) < 0 ? T.danger : T.textMuted }}>{it.clients?.company || "Interna"}</p>
                </div>
              ))}
              <Btn size="sm" variant="outline" style={{ width: "100%", marginTop: 8 }} onClick={() => { setNewTaskFor(p); setNewTaskTitle(""); }}>+ Tarefa</Btn>
            </div>
          ))}
        </div>
      ) : (
        <div style={panelStyle}>
          {items.map((it) => (
            <div key={it.id} style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr 1fr", gap: 8, padding: "8px 0", borderBottom: `1px solid ${T.border}`, fontSize: 13, color: T.text }}>
              <span>{it.title}</span>
              <span>{it.boards?.name}</span>
              <span>{it.priority}</span>
              <span>{it.due_date}</span>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(newTaskFor)}
        onClose={() => setNewTaskFor(null)}
        title={newTaskFor ? `Nova tarefa — ${newTaskFor.name}` : "Nova tarefa"}
        footer={
          <>
            <Btn variant="secondary" onClick={() => setNewTaskFor(null)}>Cancelar</Btn>
            <Btn onClick={async () => {
              if (!newTaskTitle.trim() || !teamBoard || !newTaskFor) return;
              await createItem({ board_id: teamBoard.id, title: newTaskTitle.trim(), assignee_ids: [newTaskFor.id], due_date: day, status: "todo", priority: "media", created_by: profile.id });
              setNewTaskFor(null);
              const { data } = await supabase.from("items").select("*, clients(company), boards(name)").eq("archived", false).or(`due_date.eq.${day},and(due_date.lt.${day},status.neq.done)`);
              setItems(data || []);
            }}>Criar</Btn>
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
            <p style={{ ...sectionLabel, marginBottom: 8 }}>Sugestões do scan ({day})</p>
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
    </Page>
  );
}
