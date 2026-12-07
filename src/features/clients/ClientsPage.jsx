import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { T, FONT } from "../../theme.js";
import { Btn, Input, Select, Modal, panelStyle, sectionLabel } from "../../components/ui/index.jsx";
import { listClients, createClient, updateClient, getClient, addTouchpoint, listTouchpoints } from "../../lib/api/clients.js";
import { listStaff } from "../../lib/api/profiles.js";
import { listItemsByClient } from "../../lib/api/items.js";
import { listReports } from "../../lib/api/reports.js";
import { createUser } from "../../lib/api/adminUsers.js";
import { createBoard, seedDefaultBoardStructure } from "../../lib/api/boards.js";
import { useAuth } from "../auth/AuthProvider.jsx";
import { BoardDetailPage } from "../boards/BoardsPage.jsx";
import { listBoards } from "../../lib/api/boards.js";

export function ClientsListPage() {
  const [clients, setClients] = useState([]);
  const [staff, setStaff] = useState([]);
  const [filters, setFilters] = useState({ owner: "", executor: "", phase: "", health: "" });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", company: "", email: "", nicho: "", createOnboarding: true, executor_id: "" });
  const [tempPass, setTempPass] = useState(null);
  const { profile } = useAuth();
  const navigate = useNavigate();

  const load = () => Promise.all([listClients(), listStaff()]).then(([c, s]) => { setClients(c); setStaff(s); });
  useEffect(() => { load(); }, []);

  const filtered = useMemo(() => clients.filter((c) => {
    if (filters.owner && c.owner_id !== filters.owner) return false;
    if (filters.executor && c.executor_id !== filters.executor) return false;
    if (filters.phase && c.phase !== filters.phase) return false;
    if (filters.health && c.health !== filters.health) return false;
    return true;
  }), [clients, filters]);

  const create = async () => {
    const client = await createClient({
      name: form.name,
      company: form.company,
      login_email: form.email,
      nicho: form.nicho || null,
      owner_id: profile.id,
      executor_id: form.executor_id || null,
      phase: form.createOnboarding ? "onboarding" : "rotina",
    });
    let passwordInfo = null;
    if (form.email) {
      try {
        passwordInfo = await createUser({
          email: form.email,
          name: form.name || form.company,
          role: "client",
          client_id: client.id,
        });
        setTempPass(passwordInfo);
      } catch (e) {
        console.warn(e);
      }
    }
    if (form.createOnboarding) {
      const board = await createBoard({
        name: client.company,
        kind: "client",
        visibility: "team",
        owner_id: profile.id,
        client_id: client.id,
      });
      await seedDefaultBoardStructure(board.id);
    }
    setOpen(false);
    await load();
    if (!passwordInfo) navigate(`/clientes/${client.id}`);
  };

  return (
    <div style={{ flex: 1, overflow: "auto", padding: 28 }}>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 16 }}>
        <h1 style={{ margin: 0, fontFamily: FONT.serif, fontSize: 28, color: T.text }}>Clientes</h1>
        <Btn onClick={() => setOpen(true)}>Novo cliente</Btn>
      </div>
      <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
        <Select label="" value={filters.health} onChange={(v) => setFilters((f) => ({ ...f, health: v }))} options={[{ value: "", label: "Semáforo" }, { value: "verde", label: "Verde" }, { value: "amarelo", label: "Amarelo" }, { value: "vermelho", label: "Vermelho" }]} />
        <Select label="" value={filters.phase} onChange={(v) => setFilters((f) => ({ ...f, phase: v }))} options={[{ value: "", label: "Fase" }, ...["onboarding", "raio_x", "implementacao", "rotina", "pausado", "encerrado"].map((x) => ({ value: x, label: x }))]} />
      </div>
      <div style={{ ...panelStyle, padding: 0, overflow: "hidden" }}>
        <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr 1fr 1fr 100px 100px", gap: 8, padding: "10px 14px", borderBottom: `1px solid ${T.border}`, fontSize: 11, color: T.textMuted }}>
          <span>Empresa</span><span>Nicho</span><span>Dono</span><span>Fase</span><span>Saúde</span><span></span>
        </div>
        {filtered.map((c) => (
          <Link key={c.id} to={`/clientes/${c.id}`} style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr 1fr 1fr 100px 100px", gap: 8, padding: "12px 14px", borderBottom: `1px solid ${T.border}`, textDecoration: "none", color: T.text, fontSize: 13 }}>
            <span>{c.company}</span>
            <span style={{ color: T.textMuted }}>{c.nicho || "—"}</span>
            <span style={{ color: T.textMuted }}>{staff.find((s) => s.id === c.owner_id)?.name || "—"}</span>
            <span>{c.phase}</span>
            <span style={{ color: c.health === "vermelho" ? T.danger : c.health === "amarelo" ? T.warning : T.success }}>{c.health}</span>
            <span style={{ color: T.gold }}>Abrir</span>
          </Link>
        ))}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Onboarding — Novo Cliente" wide footer={<><Btn variant="secondary" onClick={() => setOpen(false)}>Cancelar</Btn><Btn onClick={create}>Criar Cliente</Btn></>}>
        <div style={{ display: "grid", gap: 12 }}>
          <Input label="Empresa" value={form.company} onChange={(v) => setForm((f) => ({ ...f, company: v }))} />
          <Input label="Contato" value={form.name} onChange={(v) => setForm((f) => ({ ...f, name: v }))} />
          <Input label="E-mail de acesso" value={form.email} onChange={(v) => setForm((f) => ({ ...f, email: v }))} />
          <Select label="Executor" value={form.executor_id} onChange={(v) => setForm((f) => ({ ...f, executor_id: v }))} options={[{ value: "", label: "—" }, ...staff.map((s) => ({ value: s.id, label: s.name }))]} />
          <label style={{ display: "flex", gap: 8, alignItems: "center", color: T.textSec, fontSize: 13 }}>
            <input type="checkbox" checked={form.createOnboarding} onChange={(e) => setForm((f) => ({ ...f, createOnboarding: e.target.checked }))} />
            Criar quadro de onboarding
          </label>
        </div>
      </Modal>

      <Modal open={Boolean(tempPass)} onClose={() => { setTempPass(null); if (tempPass?.user_id) navigate(`/clientes`); }} title="Acesso criado" footer={<Btn onClick={() => { navigator.clipboard.writeText(`Portal Vesto\nE-mail: ${tempPass.email}\nSenha temporária: ${tempPass.temporary_password}`); }}>Copiar</Btn>}>
        {tempPass && (
          <div>
            <p style={{ color: T.textSec, fontSize: 13 }}>Senha temporária (mostrada uma vez):</p>
            <p style={{ color: T.gold, fontFamily: FONT.sans }}>{tempPass.email}</p>
            <p style={{ color: T.text, fontWeight: 600 }}>{tempPass.temporary_password}</p>
          </div>
        )}
      </Modal>
    </div>
  );
}

export function ClientWorkspacePage() {
  const { clientId, tab = "dados" } = useParams();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const [client, setClient] = useState(null);
  const [staff, setStaff] = useState([]);
  const [touchpoints, setTouchpoints] = useState([]);
  const [items, setItems] = useState([]);
  const [reports, setReports] = useState([]);
  const [boards, setBoards] = useState([]);
  const [touchKind, setTouchKind] = useState("mensagem");
  const [touchNote, setTouchNote] = useState("");

  const load = async () => {
    const [c, s, t, its, reps, bs] = await Promise.all([
      getClient(clientId),
      listStaff(),
      listTouchpoints(clientId),
      listItemsByClient(clientId),
      listReports(clientId),
      listBoards(),
    ]);
    setClient(c);
    setStaff(s);
    setTouchpoints(t);
    setItems(its);
    setReports(reps);
    setBoards(bs.filter((b) => b.client_id === clientId));
  };
  useEffect(() => { load(); }, [clientId]);

  if (!client) return <div style={{ padding: 40, color: T.textMuted }}>Carregando...</div>;

  const tabs = [
    ["dados", "Dados"],
    ["tarefas", "Tarefas"],
    ["relatorios", "Relatórios"],
  ];

  return (
    <div style={{ flex: 1, overflow: "auto", display: "flex", flexDirection: "column" }}>
      <div style={{ padding: "16px 24px", borderBottom: `1px solid ${T.border}` }}>
        <h1 style={{ margin: 0, fontFamily: FONT.serif, fontSize: 26, color: T.text }}>{client.company}</h1>
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          {tabs.map(([id, label]) => (
            <button key={id} type="button" onClick={() => navigate(`/clientes/${clientId}/${id}`)} style={{ padding: "6px 12px", borderRadius: 99, border: `1px solid ${tab === id ? T.goldBorder : T.border}`, background: tab === id ? T.goldDim : "transparent", color: tab === id ? T.gold : T.textMuted, cursor: "pointer", fontSize: 12 }}>{label}</button>
          ))}
        </div>
      </div>
      <div style={{ padding: 24 }}>
        {tab === "dados" && (
          <div style={{ display: "grid", gap: 16, maxWidth: 720 }}>
            <div style={panelStyle}>
              <p style={sectionLabel}>Conta</p>
              <Select label="Dono" value={client.owner_id || ""} onChange={(v) => updateClient(client.id, { owner_id: v || null }).then(load)} options={[{ value: "", label: "—" }, ...staff.map((s) => ({ value: s.id, label: s.name }))]} />
              <div style={{ height: 10 }} />
              <Select label="Executor" value={client.executor_id || ""} onChange={(v) => updateClient(client.id, { executor_id: v || null }).then(load)} options={[{ value: "", label: "—" }, ...staff.map((s) => ({ value: s.id, label: s.name }))]} />
              <div style={{ height: 10 }} />
              <Select label="Fase" value={client.phase} onChange={(v) => updateClient(client.id, { phase: v }).then(load)} options={["onboarding", "raio_x", "implementacao", "rotina", "pausado", "encerrado"].map((p) => ({ value: p, label: p }))} />
              <div style={{ height: 10 }} />
              <Select label="Semáforo" value={client.health} onChange={(v) => updateClient(client.id, { health: v, health_updated_at: new Date().toISOString() }).then(load)} options={[{ value: "verde", label: "Verde" }, { value: "amarelo", label: "Amarelo" }, { value: "vermelho", label: "Vermelho" }]} />
              <div style={{ height: 10 }} />
              <Input label="Nota de saúde" value={client.health_note || ""} onChange={(v) => setClient((c) => ({ ...c, health_note: v }))} />
              <Btn size="sm" style={{ marginTop: 8 }} onClick={() => updateClient(client.id, { health_note: client.health_note }).then(load)}>Salvar nota</Btn>
            </div>
            <div style={panelStyle}>
              <p style={sectionLabel}>Relacionamento</p>
              <p style={{ fontSize: 12, color: T.textMuted }}>Cobranças do cliente este ciclo: {client.client_charged_count}</p>
              <Select label="Tipo" value={touchKind} onChange={setTouchKind} options={[
                { value: "alerta_anomalia", label: "Alerta de anomalia" },
                { value: "pedido_feedback", label: "Pedido de feedback" },
                { value: "report", label: "Report" },
                { value: "reuniao", label: "Reunião" },
                { value: "mensagem", label: "Mensagem" },
                { value: "cliente_cobrou", label: "Cliente cobrou" },
              ]} />
              <div style={{ height: 8 }} />
              <Input label="Nota" value={touchNote} onChange={setTouchNote} />
              <Btn size="sm" style={{ marginTop: 8 }} onClick={async () => {
                await addTouchpoint(client.id, { kind: touchKind, note: touchNote, author_id: profile.id });
                setTouchNote("");
                load();
              }}>Registrar toque</Btn>
              <div style={{ marginTop: 16 }}>
                {touchpoints.map((t) => (
                  <div key={t.id} style={{ padding: "8px 0", borderBottom: `1px solid ${T.border}`, fontSize: 12, color: T.textSec }}>
                    <strong style={{ color: T.text }}>{t.kind}</strong> · {t.author?.name || "—"} · {new Date(t.created_at).toLocaleString("pt-BR")}
                    {t.note && <div style={{ color: T.textMuted }}>{t.note}</div>}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
        {tab === "tarefas" && (
          <div>
            {boards[0] ? (
              <p style={{ color: T.textSec, fontSize: 13, marginBottom: 12 }}>
                Quadro do cliente: <Link to={`/quadros/${boards[0].id}`} style={{ color: T.gold }}>{boards[0].name}</Link>
              </p>
            ) : <p style={{ color: T.textMuted }}>Sem quadro de cliente.</p>}
            {items.map((it) => (
              <div key={it.id} style={{ ...panelStyle, marginBottom: 8, padding: 12 }}>
                <p style={{ margin: 0, color: T.text }}>{it.title}</p>
                <p style={{ margin: "4px 0 0", fontSize: 11, color: T.textMuted }}>{it.status} · {it.due_date || "sem prazo"} · visível: {it.visible_to_client ? "sim" : "não"}</p>
              </div>
            ))}
          </div>
        )}
        {tab === "relatorios" && (
          <div>
            {reports.length === 0 ? <p style={{ color: T.textMuted }}>Nenhum relatório.</p> : reports.map((r) => (
              <div key={r.id} style={{ ...panelStyle, marginBottom: 8 }}>
                <p style={{ margin: 0, color: T.text }}>{r.title || `${r.month}/${r.year}`}</p>
                <p style={{ margin: "4px 0 0", fontSize: 12, color: T.textMuted }}>{r.file_name || r.link || "—"}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
