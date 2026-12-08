import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Plus, Check } from "lucide-react";
import { T, FONT } from "../../theme.js";
import { Btn, panelStyle, sectionLabel, EmptyState, PageHeader } from "../../components/ui/index.jsx";
import { useAuth } from "../auth/AuthProvider.jsx";
import { getGreeting, todayKey, daysUntilDeadline, formatDayLabel, nowSP, dateKey } from "../../lib/dates.js";
import { listMyDayItems, createItem, completeItem, getItem } from "../../lib/api/items.js";
import { listClients } from "../../lib/api/clients.js";
import { listBoards } from "../../lib/api/boards.js";
import { supabase } from "../../lib/supabase.js";
import ItemDrawer from "../boards/ItemDrawer.jsx";
import CheckinCards from "./CheckinCards.jsx";

export default function MyDayPage() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [items, setItems] = useState([]);
  const [clients, setClients] = useState([]);
  const [personalBoardId, setPersonalBoardId] = useState(null);
  const [quickTitle, setQuickTitle] = useState("");
  const [loading, setLoading] = useState(true);
  const [selectedItem, setSelectedItem] = useState(null);
  const [notes, setNotes] = useState([]);
  const [noteText, setNoteText] = useState("");

  const load = async () => {
    if (!profile?.id) return;
    setLoading(true);
    try {
      const [its, cls, boards] = await Promise.all([
        listMyDayItems(profile.id),
        listClients().catch(() => []),
        listBoards().catch(() => []),
      ]);
      setItems(its);
      setClients(cls);
      const personal = boards.find((b) => b.kind === "personal" && b.owner_id === profile.id) || boards.find((b) => b.name === "Meu checklist");
      setPersonalBoardId(personal?.id || null);

      const { data: n } = await supabase.from("personal_notes").select("*").eq("owner_id", profile.id).order("created_at", { ascending: false });
      setNotes(n || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [profile?.id]);

  useEffect(() => {
    const id = searchParams.get("item");
    if (!id) { setSelectedItem(null); return; }
    getItem(id).then(setSelectedItem).catch(() => {});
  }, [searchParams]);

  const today = todayKey();
  const grouped = useMemo(() => {
    const overdue = [];
    const todayItems = [];
    const tomorrow = [];
    const week = [];
    const noDue = [];
    const tomorrowKey = (() => { const d = nowSP(); d.setDate(d.getDate() + 1); return dateKey(d); })();
    for (const it of items) {
      if (!it.due_date) { noDue.push(it); continue; }
      const days = daysUntilDeadline(it.due_date);
      if (days < 0) overdue.push(it);
      else if (it.due_date === today) todayItems.push(it);
      else if (it.due_date === tomorrowKey) tomorrow.push(it);
      else if (days <= 7) week.push(it);
      else noDue.push(it);
    }
    const byPrio = (a, b) => {
      const order = { urgente: 0, alta: 1, media: 2, baixa: 3 };
      return (order[a.priority] ?? 2) - (order[b.priority] ?? 2) || String(a.due_time || "").localeCompare(String(b.due_time || ""));
    };
    todayItems.sort(byPrio);
    return { overdue, todayItems, tomorrow, week, noDue };
  }, [items, today]);

  const counters = {
    atrasadas: grouped.overdue.length,
    hoje: grouped.todayItems.length,
    amanha: grouped.tomorrow.length,
    semana: grouped.week.length,
  };

  const addQuick = async () => {
    const title = quickTitle.trim();
    if (!title || !personalBoardId) return;
    await createItem({
      board_id: personalBoardId,
      title,
      due_date: today,
      assignee_ids: [profile.id],
      priority: "media",
      status: "todo",
      created_by: profile.id,
    });
    setQuickTitle("");
    load();
  };

  const toggleDone = async (item) => {
    await completeItem(item.id, profile.id);
    load();
  };

  const openItem = (item) => {
    setSearchParams({ item: item.id });
  };

  const myClients = clients.filter((c) => c.owner_id === profile.id || c.executor_id === profile.id);

  const Section = ({ title, color, list }) => (
    <div style={{ marginBottom: 20 }}>
      <p style={{ ...sectionLabel, color: color || T.goldMuted }}>{title} ({list.length})</p>
      {list.length === 0 ? (
        <p style={{ fontSize: 12, color: T.textMuted, fontStyle: "italic", margin: 0 }}>—</p>
      ) : list.map((it) => (
        <div key={it.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", background: T.bgInput, border: `1px solid ${T.border}`, borderRadius: 8, marginBottom: 6 }}>
          <button type="button" onClick={() => toggleDone(it)} style={{ width: 20, height: 20, borderRadius: 5, border: `2px solid ${T.goldMuted}`, background: "transparent", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Check size={11} style={{ opacity: 0 }} />
          </button>
          <button type="button" onClick={() => openItem(it)} style={{ flex: 1, textAlign: "left", background: "none", border: "none", cursor: "pointer", padding: 0 }}>
            <p style={{ margin: 0, fontSize: 13, color: T.text, fontWeight: 500 }}>{it.title}</p>
            <p style={{ margin: "3px 0 0", fontSize: 11, color: T.textMuted }}>
              {it.boards?.name || "Quadro"} · {it.clients?.company || "Interna"} · {it.priority}
              {it.due_time ? ` · ${String(it.due_time).slice(0, 5)}` : ""}
            </p>
          </button>
        </div>
      ))}
    </div>
  );

  if (loading) {
    return <div style={{ padding: 40, color: T.textMuted }}>Carregando seu dia...</div>;
  }

  return (
    <div style={{ flex: 1, overflowY: "auto", padding: "28px clamp(18px, 3vw, 36px) 48px", maxWidth: 1200, margin: "0 auto", width: "100%" }}>
      <PageHeader
        eyebrow={formatDayLabel(nowSP())}
        title={`${getGreeting()}, ${profile?.name?.split(" ")[0] || ""}.`}
        subtitle="Foque no que move a operação hoje — check-in, tarefas e notas."
      />

      <div className="vesto-enter vesto-enter-delay-1" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 12, marginBottom: 28 }}>
        {[
          ["Atrasadas", counters.atrasadas, T.danger],
          ["Hoje", counters.hoje, T.warning],
          ["Amanhã", counters.amanha, T.gold],
          ["Esta semana", counters.semana, T.textSec],
        ].map(([label, value, color]) => (
          <div key={label} style={{ ...panelStyle, padding: "16px 16px", textAlign: "center" }}>
            <p style={{ margin: 0, fontSize: 30, fontFamily: FONT.serif, color, fontWeight: 600, letterSpacing: "-0.02em" }}>{value}</p>
            <p style={{ margin: "6px 0 0", fontSize: 10, color: T.textMuted, textTransform: "uppercase", letterSpacing: ".1em", fontWeight: 600 }}>{label}</p>
          </div>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.4fr) minmax(280px, 0.9fr)", gap: 16 }}>
        <div>
          <div style={{ ...panelStyle, marginBottom: 16 }}>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addQuick()}
                placeholder="Nova tarefa…"
                style={{ flex: 1, background: T.bgInput, border: `1px solid ${T.border}`, borderRadius: 8, padding: "10px 12px", fontSize: 13, color: T.text, outline: "none", fontFamily: FONT.sans }}
              />
              <Btn size="sm" onClick={addQuick} disabled={!personalBoardId}><Plus size={14} /></Btn>
            </div>
            {!personalBoardId && <p style={{ margin: "8px 0 0", fontSize: 11, color: T.textMuted }}>Quadro pessoal ainda não existe — rode a migração/seed.</p>}
          </div>

          <Section title="Atrasadas" color={T.danger} list={grouped.overdue} />
          <Section title="Hoje" list={grouped.todayItems} />
          <Section title="Amanhã" list={grouped.tomorrow} />
          <Section title="Esta semana" list={grouped.week} />
          <Section title="Sem prazo" list={grouped.noDue} />
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <CheckinCards profileId={profile?.id} todayItems={items} onRefresh={load} />
          <div style={panelStyle}>
            <p style={sectionLabel}>Meus clientes</p>
            {myClients.length === 0 ? (
              <p style={{ fontSize: 12, color: T.textMuted, margin: 0 }}>Nenhum cliente vinculado.</p>
            ) : myClients.map((c) => (
              <button key={c.id} type="button" onClick={() => navigate(`/clientes/${c.id}`)} style={{ display: "flex", width: "100%", alignItems: "center", gap: 10, background: "none", border: "none", padding: "8px 0", cursor: "pointer", textAlign: "left" }}>
                <span style={{ width: 8, height: 8, borderRadius: "50%", background: c.health === "vermelho" ? T.danger : c.health === "amarelo" ? T.warning : T.success }} />
                <span style={{ flex: 1, fontSize: 13, color: T.text }}>{c.company}</span>
                <span style={{ fontSize: 10, color: T.textMuted }}>{c.phase}</span>
              </button>
            ))}
          </div>

          <div style={panelStyle}>
            <p style={sectionLabel}>Notas rápidas</p>
            <textarea value={noteText} onChange={(e) => setNoteText(e.target.value)} rows={3} placeholder="Escreva uma nota..." style={{ width: "100%", background: T.bgInput, border: `1px solid ${T.border}`, borderRadius: 8, padding: 12, color: T.text, fontFamily: FONT.sans, fontSize: 13, marginBottom: 8 }} />
            <Btn size="sm" onClick={async () => {
              if (!noteText.trim()) return;
              await supabase.from("personal_notes").insert({ owner_id: profile.id, text: noteText.trim() });
              setNoteText("");
              load();
            }}>Salvar</Btn>
            <div style={{ marginTop: 12 }}>
              {notes.map((n) => (
                <div key={n.id} style={{ background: T.bgInput, border: `1px solid ${T.border}`, borderRadius: 8, padding: 10, marginBottom: 6, fontSize: 12, color: T.text }}>{n.text}</div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <ItemDrawer
        item={selectedItem}
        open={Boolean(selectedItem)}
        onClose={() => { setSearchParams({}); setSelectedItem(null); }}
        onSaved={load}
      />
    </div>
  );
}
