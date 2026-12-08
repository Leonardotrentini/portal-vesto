import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Plus, LayoutDashboard, Zap } from "lucide-react";
import { T, FONT } from "../../theme.js";
import { Btn, Modal, Input, Select, EmptyState, panelStyle, panelInteractive, sectionLabel, PageHeader, Page } from "../../components/ui/index.jsx";
import { useAuth } from "../auth/AuthProvider.jsx";
import { listBoards, createBoard, seedDefaultBoardStructure, getBoardBundle, updateBoard } from "../../lib/api/boards.js";
import { createItem, updateItem, subscribeItems } from "../../lib/api/items.js";
import { listStaff } from "../../lib/api/profiles.js";
import { listClients } from "../../lib/api/clients.js";
import ItemDrawer from "./ItemDrawer.jsx";
import BoardAutomationsPanel from "./BoardAutomationsPanel.jsx";

export function BoardsListPage() {
  const { profile, isAdmin } = useAuth();
  const navigate = useNavigate();
  const [boards, setBoards] = useState([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", description: "", visibility: "team" });

  const load = () => listBoards().then(setBoards).catch(() => setBoards([]));
  useEffect(() => { load(); }, []);

  const sections = useMemo(() => ({
    meus: boards.filter((b) => b.owner_id === profile?.id && b.kind !== "template" && b.kind !== "personal"),
    equipe: boards.filter((b) => b.visibility === "team" && b.kind === "custom"),
    clientes: boards.filter((b) => b.kind === "client"),
    pessoais: boards.filter((b) => b.kind === "personal"),
    templates: boards.filter((b) => b.kind === "template"),
  }), [boards, profile?.id]);

  const create = async () => {
    if (!form.name.trim()) return;
    const board = await createBoard({
      name: form.name.trim(),
      description: form.description || null,
      visibility: form.visibility,
      kind: "custom",
      owner_id: profile.id,
    });
    await seedDefaultBoardStructure(board.id);
    setOpen(false);
    setForm({ name: "", description: "", visibility: "team" });
    navigate(`/quadros/${board.id}`);
  };

  const CardGrid = ({ title, list }) => (
    <div className="vesto-enter" style={{ marginBottom: 32 }}>
      <p style={sectionLabel}>{title}</p>
      {list.length === 0 ? (
        <p style={{ fontSize: 12, color: T.textMuted, margin: 0 }}>Nenhum quadro</p>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))", gap: 14 }}>
          {list.map((b) => (
            <Link
              key={b.id}
              to={`/quadros/${b.id}`}
              style={{
                ...panelInteractive,
                textDecoration: "none",
                display: "block",
                borderTop: `2px solid ${b.color || T.gold}`,
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = T.goldBorder;
                e.currentTarget.style.transform = "translateY(-2px)";
                e.currentTarget.style.boxShadow = T.shadow.gold;
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = T.border;
                e.currentTarget.style.borderTopColor = b.color || T.gold;
                e.currentTarget.style.transform = "none";
                e.currentTarget.style.boxShadow = panelInteractive.boxShadow;
              }}
            >
              <p style={{ margin: 0, fontSize: 17, fontFamily: FONT.serif, color: T.text, fontWeight: 600 }}>{b.name}</p>
              <p style={{ margin: "8px 0 0", fontSize: 12, color: T.textMuted }}>{b.kind} · {b.visibility}</p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <Page>
      <PageHeader
        eyebrow="Operação"
        title="Quadros"
        subtitle="Visão Monday da equipe — clientes, rotina e produção."
        actions={<Btn onClick={() => setOpen(true)}><Plus size={14} /> Novo quadro</Btn>}
      />
      <CardGrid title="Meus quadros" list={sections.meus} />
      <CardGrid title="Equipe" list={sections.equipe} />
      <CardGrid title="Clientes" list={sections.clientes} />
      <CardGrid title="Pessoais" list={sections.pessoais} />
      {isAdmin && <CardGrid title="Templates" list={sections.templates} />}

      <Modal open={open} onClose={() => setOpen(false)} title="Novo quadro" footer={<><Btn variant="secondary" onClick={() => setOpen(false)}>Cancelar</Btn><Btn onClick={create}>Criar</Btn></>}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <Input label="Nome" value={form.name} onChange={(v) => setForm((f) => ({ ...f, name: v }))} />
          <Input label="Descrição" value={form.description} onChange={(v) => setForm((f) => ({ ...f, description: v }))} />
          <Select label="Visibilidade" value={form.visibility} onChange={(v) => setForm((f) => ({ ...f, visibility: v }))} options={[
            { value: "private", label: "Privado" },
            { value: "team", label: "Equipe toda" },
            { value: "custom", label: "Pessoas específicas" },
          ]} />
        </div>
      </Modal>
    </Page>
  );
}

export function BoardDetailPage() {
  const { boardId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const [bundle, setBundle] = useState(null);
  const [view, setView] = useState("table");
  const [newTitle, setNewTitle] = useState({});
  const [staff, setStaff] = useState([]);
  const [clients, setClients] = useState([]);
  const [selected, setSelected] = useState(null);
  const [automationsOpen, setAutomationsOpen] = useState(false);
  const [error, setError] = useState("");

  const reload = async () => {
    try {
      setBundle(await getBoardBundle(boardId));
      setError("");
    } catch (e) {
      setError(e.message || "Falha ao carregar quadro");
    }
  };

  useEffect(() => {
    reload();
    listStaff().then(setStaff).catch(() => {});
    listClients().then(setClients).catch(() => {});
    const ch = subscribeItems(boardId, () => reload());
    return () => { try { ch.unsubscribe(); } catch {} };
  }, [boardId]);

  useEffect(() => {
    const id = searchParams.get("item");
    if (!id || !bundle) return;
    const it = bundle.items.find((i) => i.id === id);
    setSelected(it || null);
  }, [searchParams, bundle]);

  if (error) return <EmptyState icon={LayoutDashboard} title="Quadro" desc={error} />;
  if (!bundle) return <div style={{ padding: 40, color: T.textMuted }}>Carregando quadro...</div>;

  const { board, groups, items } = bundle;
  const statusCol = bundle.columns.find((c) => c.system_key === "status");
  const statusOptions = statusCol?.settings?.options || [];

  const addItem = async (groupId) => {
    const title = (newTitle[groupId] || "").trim();
    if (!title) return;
    await createItem({
      board_id: boardId,
      group_id: groupId,
      title,
      status: "todo",
      priority: "media",
      client_id: board.client_id || null,
      visible_to_client: board.kind === "client",
    });
    setNewTitle((t) => ({ ...t, [groupId]: "" }));
    reload();
  };

  const kanbanColumns = view === "kanban"
    ? (statusOptions.length ? statusOptions : [{ key: "todo", label: "A Fazer" }, { key: "doing", label: "Em Andamento" }, { key: "done", label: "Concluído" }])
    : [];

  return (
    <div style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column" }}>
      <div style={{ padding: "16px 24px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ flex: 1 }}>
          <h1 style={{ margin: 0, fontFamily: FONT.serif, fontSize: 24, color: T.text }}>{board.name}</h1>
          {board.description && <p style={{ margin: "4px 0 0", fontSize: 12, color: T.textMuted }}>{board.description}</p>}
        </div>
        <Btn variant="outline" size="sm" onClick={() => setAutomationsOpen(true)}><Zap size={14} /> Automações</Btn>
        {["table", "kanban", "calendar"].map((v) => (
          <button key={v} type="button" onClick={() => setView(v)} style={{ padding: "6px 12px", borderRadius: 99, border: `1px solid ${view === v ? T.goldBorder : T.border}`, background: view === v ? T.goldDim : "transparent", color: view === v ? T.gold : T.textMuted, cursor: "pointer", fontSize: 12 }}>
            {v === "table" ? "Tabela" : v === "kanban" ? "Kanban" : "Calendário"}
          </button>
        ))}
      </div>

      <div style={{ flex: 1, overflow: "auto", padding: 20 }}>
        {view === "table" && groups.map((g) => {
          const groupItems = items.filter((i) => i.group_id === g.id && !i.parent_item_id);
          return (
            <div key={g.id} style={{ marginBottom: 24 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
                <span style={{ width: 10, height: 10, borderRadius: 99, background: g.color || T.gold }} />
                <p style={{ margin: 0, fontWeight: 600, color: T.text, fontSize: 14 }}>{g.name}</p>
                <span style={{ fontSize: 11, color: T.textMuted }}>{groupItems.length}</span>
              </div>
              <div style={{ border: `1px solid ${T.border}`, borderRadius: 10, overflow: "hidden" }}>
                {groupItems.map((it) => (
                  <button key={it.id} type="button" onClick={() => setSearchParams({ item: it.id })} style={{ display: "grid", gridTemplateColumns: "1.5fr 120px 120px 110px", gap: 8, width: "100%", textAlign: "left", padding: "10px 12px", background: T.bgCard, border: "none", borderBottom: `1px solid ${T.border}`, cursor: "pointer", color: T.text, fontSize: 13 }}>
                    <span>{it.recurrence_id ? "🔁 " : ""}{it.title}</span>
                    <select value={it.status} onClick={(e) => e.stopPropagation()} onChange={(e) => updateItem(it.id, { status: e.target.value }).then(reload)} style={{ background: T.bgInput, border: `1px solid ${T.border}`, color: T.text, borderRadius: 6, fontSize: 11 }}>
                      {(statusOptions.length ? statusOptions : [{ key: it.status, label: it.status }]).map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                    </select>
                    <select value={it.priority} onClick={(e) => e.stopPropagation()} onChange={(e) => updateItem(it.id, { priority: e.target.value }).then(reload)} style={{ background: T.bgInput, border: `1px solid ${T.border}`, color: T.text, borderRadius: 6, fontSize: 11 }}>
                      {["urgente", "alta", "media", "baixa"].map((p) => <option key={p} value={p}>{p}</option>)}
                    </select>
                    <input type="date" value={it.due_date || ""} onClick={(e) => e.stopPropagation()} onChange={(e) => updateItem(it.id, { due_date: e.target.value || null }).then(reload)} style={{ background: T.bgInput, border: `1px solid ${T.border}`, color: T.text, borderRadius: 6, fontSize: 11 }} />
                  </button>
                ))}
                <div style={{ display: "flex", gap: 8, padding: 10, background: T.bgElevated }}>
                  <input
                    value={newTitle[g.id] || ""}
                    onChange={(e) => setNewTitle((t) => ({ ...t, [g.id]: e.target.value }))}
                    onKeyDown={(e) => e.key === "Enter" && addItem(g.id)}
                    placeholder="+ Adicionar item"
                    style={{ flex: 1, background: "transparent", border: "none", color: T.text, outline: "none", fontSize: 13, fontFamily: FONT.sans }}
                  />
                </div>
              </div>
            </div>
          );
        })}

        {view === "kanban" && (
          <div style={{ display: "flex", gap: 12, alignItems: "flex-start", overflowX: "auto" }}>
            {kanbanColumns.map((col) => {
              const colItems = items.filter((i) => i.status === col.key && !i.parent_item_id);
              return (
                <div key={col.key} style={{ minWidth: 260, background: T.bgCard, border: `1px solid ${T.border}`, borderRadius: 12, padding: 12 }}>
                  <p style={{ margin: "0 0 12px", fontSize: 12, fontWeight: 600, color: col.color || T.gold }}>{col.label} · {colItems.length}</p>
                  {colItems.map((it) => (
                    <button key={it.id} type="button" onClick={() => setSearchParams({ item: it.id })}
                      draggable
                      onDragStart={(e) => e.dataTransfer.setData("text/item", it.id)}
                      style={{ display: "block", width: "100%", textAlign: "left", background: T.bgInput, border: `1px solid ${T.border}`, borderRadius: 8, padding: 12, marginBottom: 8, cursor: "grab", color: T.text }}>
                      <p style={{ margin: 0, fontSize: 13, fontWeight: 500 }}>{it.title}</p>
                      <p style={{ margin: "6px 0 0", fontSize: 11, color: T.textMuted }}>{it.priority}{it.due_date ? ` · ${it.due_date}` : ""}</p>
                    </button>
                  ))}
                  <div
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      const id = e.dataTransfer.getData("text/item");
                      if (id) updateItem(id, { status: col.key }).then(reload);
                    }}
                    style={{ minHeight: 40, border: `1px dashed ${T.border}`, borderRadius: 8 }}
                  />
                </div>
              );
            })}
          </div>
        )}

        {view === "calendar" && (
          <CalendarView
            items={items}
            onOpen={(id) => setSearchParams({ item: id })}
            onMove={(id, due_date) => updateItem(id, { due_date }).then(reload)}
            onCreate={(due_date) => createItem({ board_id: boardId, title: "Novo item", due_date, status: "todo", priority: "media", group_id: groups[0]?.id }).then(reload)}
          />
        )}
      </div>

      <ItemDrawer item={selected} open={Boolean(selected)} onClose={() => { setSearchParams({}); setSelected(null); }} onSaved={reload} />
      <BoardAutomationsPanel
        open={automationsOpen}
        onClose={() => setAutomationsOpen(false)}
        boardId={boardId}
        bundle={bundle}
        staff={staff}
      />
    </div>
  );
}

function CalendarView({ items, onOpen, onMove, onCreate }) {
  const start = new Date();
  start.setDate(1);
  const days = [];
  const firstDow = start.getDay();
  for (let i = 0; i < firstDow; i++) days.push(null);
  const dim = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
  for (let d = 1; d <= dim; d++) {
    const key = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    days.push(key);
  }
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 6 }}>
      {days.map((key, idx) => (
        <div
          key={idx}
          onDragOver={(e) => key && e.preventDefault()}
          onDrop={(e) => {
            if (!key) return;
            const id = e.dataTransfer.getData("text/item");
            if (id) onMove(id, key);
          }}
          onDoubleClick={() => key && onCreate(key)}
          style={{ minHeight: 90, background: key ? T.bgCard : "transparent", border: key ? `1px solid ${T.border}` : "none", borderRadius: 8, padding: 6 }}
        >
          {key && <p style={{ margin: 0, fontSize: 11, color: T.textMuted }}>{key.slice(-2)}</p>}
          {key && items.filter((i) => i.due_date === key).map((it) => (
            <button key={it.id} type="button" draggable onDragStart={(e) => e.dataTransfer.setData("text/item", it.id)} onClick={() => onOpen(it.id)} style={{ display: "block", width: "100%", textAlign: "left", background: T.goldDim, border: "none", borderRadius: 4, padding: "2px 4px", marginTop: 4, fontSize: 10, color: T.gold, cursor: "pointer", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {it.title}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

export default BoardsListPage;
