import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { T, FONT } from "../../theme.js";
import { Btn, Input, Select, Modal, panelStyle, sectionLabel, PageHeader, Page } from "../../components/ui/index.jsx";
import { listClients, createClient, updateClient, getClient, addTouchpoint, listTouchpoints } from "../../lib/api/clients.js";
import { getClientProfile, upsertClientProfile, getClientContract, upsertClientContract } from "../../lib/api/clientProfile.js";
import { listStaff } from "../../lib/api/profiles.js";
import { listItemsByClient } from "../../lib/api/items.js";
import { listReports } from "../../lib/api/reports.js";
import { createUser } from "../../lib/api/adminUsers.js";
import { createBoard, seedDefaultBoardStructure } from "../../lib/api/boards.js";
import { useAuth } from "../auth/AuthProvider.jsx";
import { BoardDetailPage } from "../boards/BoardsPage.jsx";
import { listBoards } from "../../lib/api/boards.js";
import RaioxTab from "../raiox/RaioxTab.jsx";
import ContentPage from "../content/ContentPage.jsx";
import AccountSnapshotChart from "../../components/AccountSnapshotChart.jsx";
import { listAccountSnapshots } from "../../lib/api/accountsScan.js";

export function ClientsListPage() {
  const [clients, setClients] = useState([]);
  const [staff, setStaff] = useState([]);
  const [filters, setFilters] = useState({ owner: "", executor: "", phase: "", health: "" });
  const emptyClientForm = () => ({
    name: "",
    company: "",
    phone: "",
    email: "",
    bm: "",
    ad_account_id: "",
    drive_criativos: "",
    drive_catalogo: "",
    orcamento_mensal: "",
    vendedores: [{ name: "", phone: "" }],
    createOnboarding: true,
    executor_id: "",
  });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(emptyClientForm);
  const [tempPass, setTempPass] = useState(null);
  const [saving, setSaving] = useState(false);
  const [createError, setCreateError] = useState("");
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

  const updateVendedor = (index, field, value) => {
    setForm((f) => {
      const vs = [...(f.vendedores || [])];
      vs[index] = { ...vs[index], [field]: value };
      return { ...f, vendedores: vs };
    });
  };

  const create = async () => {
    if (saving) return;
    const company = form.company.trim();
    const contactName = form.name.trim();
    if (!contactName) {
      setCreateError("Informe o nome do contato.");
      return;
    }
    if (!company) {
      setCreateError("Informe o nome da empresa.");
      return;
    }
    const already = clients.find((c) => (c.company || "").trim().toLowerCase() === company.toLowerCase());
    if (already) {
      setCreateError("Já existe um cliente com esse nome.");
      return;
    }

    const orcamentoRaw = String(form.orcamento_mensal || "").replace(/[^\d,.]/g, "").replace(",", ".");
    const orcamento = orcamentoRaw ? Number(orcamentoRaw) : null;
    const vendedores = (form.vendedores || [])
      .map((v) => ({ name: (v.name || "").trim(), phone: (v.phone || "").trim() }))
      .filter((v) => v.name || v.phone);

    setSaving(true);
    setCreateError("");
    try {
      const noteParts = [];
      if (form.phone.trim()) noteParts.push(`Telefone empresa: ${form.phone.trim()}`);
      const client = await createClient({
        name: contactName,
        company,
        login_email: form.email.trim() || null,
        bm: form.bm.trim() || null,
        pixel: form.ad_account_id.trim() || null,
        drive_link: form.drive_criativos.trim() || null,
        catalogo: {
          type: "drive",
          value: form.drive_catalogo.trim() || "",
          fileName: "",
        },
        vendedores,
        orcamento_mensal: Number.isFinite(orcamento) ? orcamento : null,
        notes: noteParts.length ? noteParts.join("\n") : null,
        owner_id: profile.id,
        executor_id: form.executor_id || null,
        phase: form.createOnboarding ? "onboarding" : "rotina",
      });
      let passwordInfo = null;
      if (form.email.trim()) {
        try {
          passwordInfo = await createUser({
            email: form.email.trim(),
            name: contactName || company,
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
      setForm(emptyClientForm());
      await load();
      if (!passwordInfo) navigate(`/clientes/${client.id}`);
    } catch (e) {
      setCreateError(e?.message || "Falha ao criar cliente.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Page>
      <PageHeader
        eyebrow="Carteira"
        title="Clientes"
        subtitle="Saúde, fase e dono — a cara da conta para o cliente."
        actions={<Btn onClick={() => setOpen(true)}>Novo cliente</Btn>}
      />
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

      <Modal
        open={open}
        onClose={() => !saving && setOpen(false)}
        title="Onboarding — Novo Cliente"
        wide
        footer={
          <>
            <Btn variant="secondary" disabled={saving} onClick={() => setOpen(false)}>Cancelar</Btn>
            <Btn disabled={saving} onClick={create}>{saving ? "Criando…" : "Criar Cliente"}</Btn>
          </>
        }
      >
        <div style={{ display: "grid", gap: 12 }}>
          <Input label="Nome" value={form.name} onChange={(v) => setForm((f) => ({ ...f, name: v }))} placeholder="Nome do contato principal" />
          <Input label="Empresa" value={form.company} onChange={(v) => setForm((f) => ({ ...f, company: v }))} />
          <Input label="Número da empresa" value={form.phone} onChange={(v) => setForm((f) => ({ ...f, phone: v }))} placeholder="WhatsApp / telefone comercial" />
          <Input label="E-mail de acesso" value={form.email} onChange={(v) => setForm((f) => ({ ...f, email: v }))} />
          <Input label="Nome do BM" value={form.bm} onChange={(v) => setForm((f) => ({ ...f, bm: v }))} placeholder="Business Manager" />
          <Input label="ID da conta de anúncios" value={form.ad_account_id} onChange={(v) => setForm((f) => ({ ...f, ad_account_id: v }))} placeholder="act_…" />
          <Input label="Link do Drive de criativos" value={form.drive_criativos} onChange={(v) => setForm((f) => ({ ...f, drive_criativos: v }))} placeholder="https://drive.google.com/…" />
          <Input label="Link do Drive de catálogo" value={form.drive_catalogo} onChange={(v) => setForm((f) => ({ ...f, drive_catalogo: v }))} placeholder="https://drive.google.com/…" />
          <Input label="Orçamento mensal em tráfego" value={form.orcamento_mensal} onChange={(v) => setForm((f) => ({ ...f, orcamento_mensal: v }))} placeholder="Ex: 5000" />

          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
              <p style={{ margin: 0, fontSize: 12, color: T.goldMuted, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".08em" }}>
                Vendedores (leads)
              </p>
              <Btn
                size="sm"
                variant="ghost"
                onClick={() => setForm((f) => ({ ...f, vendedores: [...(f.vendedores || []), { name: "", phone: "" }] }))}
              >
                + Adicionar
              </Btn>
            </div>
            <p style={{ margin: "0 0 8px", fontSize: 12, color: T.textMuted }}>
              Nome e número de cada vendedor que vai receber os leads.
            </p>
            <div style={{ display: "grid", gap: 8 }}>
              {(form.vendedores || []).map((v, i) => (
                <div key={i} style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 8, alignItems: "end" }}>
                  <Input label={i === 0 ? "Nome" : ""} value={v.name} onChange={(val) => updateVendedor(i, "name", val)} placeholder="Nome" />
                  <Input label={i === 0 ? "Número" : ""} value={v.phone} onChange={(val) => updateVendedor(i, "phone", val)} placeholder="(00) 00000-0000" />
                  {(form.vendedores || []).length > 1 ? (
                    <Btn
                      size="sm"
                      variant="ghost"
                      onClick={() => setForm((f) => ({ ...f, vendedores: f.vendedores.filter((_, idx) => idx !== i) }))}
                    >
                      Remover
                    </Btn>
                  ) : <span />}
                </div>
              ))}
            </div>
          </div>

          <Select label="Executor" value={form.executor_id} onChange={(v) => setForm((f) => ({ ...f, executor_id: v }))} options={[{ value: "", label: "—" }, ...staff.map((s) => ({ value: s.id, label: s.name }))]} />
          <label style={{ display: "flex", gap: 8, alignItems: "center", color: T.textSec, fontSize: 13 }}>
            <input type="checkbox" checked={form.createOnboarding} onChange={(e) => setForm((f) => ({ ...f, createOnboarding: e.target.checked }))} />
            Criar quadro de onboarding
          </label>
          {createError && <p style={{ margin: 0, fontSize: 12, color: T.danger }}>{createError}</p>}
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
    </Page>
  );
}

export function ClientWorkspacePage() {
  const { clientId, tab = "dados" } = useParams();
  const navigate = useNavigate();
  const { profile, isAdmin } = useAuth();
  const [client, setClient] = useState(null);
  const [clientProfile, setClientProfile] = useState(null);
  const [clientContract, setClientContract] = useState(null);
  const [profileForm, setProfileForm] = useState(null);
  const [contractForm, setContractForm] = useState(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingContract, setSavingContract] = useState(false);
  const [staff, setStaff] = useState([]);
  const [touchpoints, setTouchpoints] = useState([]);
  const [items, setItems] = useState([]);
  const [reports, setReports] = useState([]);
  const [boards, setBoards] = useState([]);
  const [touchKind, setTouchKind] = useState("mensagem");
  const [touchNote, setTouchNote] = useState("");
  const [accountSnapshots, setAccountSnapshots] = useState([]);

  const profileToForm = (p) => ({
    faixa_faturamento: p?.faixa_faturamento || "",
    ticket_medio: p?.ticket_medio != null ? String(p.ticket_medio) : "",
    pedido_minimo: p?.pedido_minimo != null ? String(p.pedido_minimo) : "",
    canais: (p?.canais || []).join(", "),
    dor_principal: p?.dor_principal || "",
    meta_90_dias: p?.meta_90_dias || "",
    ja_tentou: p?.ja_tentou || "",
    usa_crm_vesto: Boolean(p?.usa_crm_vesto),
    usa_catalogo_vesto: Boolean(p?.usa_catalogo_vesto),
    ad_account_ids: (p?.ad_account_ids || []).join(", "),
  });

  const contractToForm = (c) => ({
    fee_mensal: c?.fee_mensal != null ? String(c.fee_mensal) : "",
    modelo: c?.modelo || "",
    percentual: c?.percentual != null ? String(c.percentual) : "",
    inicio: c?.inicio || "",
    renovacao_em: c?.renovacao_em || "",
    status_contrato: c?.status_contrato || "ativo",
    notes: c?.notes || "",
  });

  const parseList = (s) => s.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean);

  const load = async () => {
    const reqs = [
      getClient(clientId),
      listStaff(),
      listTouchpoints(clientId),
      listItemsByClient(clientId),
      listReports(clientId),
      listBoards(),
    ];
    if (isAdmin) {
      reqs.push(getClientProfile(clientId).catch(() => null));
      reqs.push(getClientContract(clientId).catch(() => null));
    }

    const res = await Promise.all(reqs);
    const c = res[0];
    const s = res[1];
    const t = res[2];
    const its = res[3];
    const reps = res[4];
    const bs = res[5];
    let idx = 6;
    if (isAdmin) {
      const prof = res[idx++];
      const contr = res[idx++];
      setClientProfile(prof);
      setProfileForm(profileToForm(prof));
      setClientContract(contr);
      setContractForm(contractToForm(contr));
    }

    setClient(c);
    setStaff(s);
    setTouchpoints(t);
    setItems(its);
    setReports(reps);
    setBoards(bs.filter((b) => b.client_id === clientId));
    listAccountSnapshots(clientId, 14).then(setAccountSnapshots).catch(() => setAccountSnapshots([]));
  };
  useEffect(() => { load(); }, [clientId, isAdmin]);

  if (!client) return <div style={{ padding: 40, color: T.textMuted }}>Carregando...</div>;

  const tabs = [
    ["dados", "Dados"],
    ["raiox", "Raio-X"],
    ["conteudo", "Conteúdo"],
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
              <p style={sectionLabel}>Meta Ads — últimos 14 dias</p>
              <AccountSnapshotChart snapshots={accountSnapshots} />
            </div>
            {isAdmin && profileForm && (
              <div style={panelStyle}>
                <p style={sectionLabel}>Ficha do cliente</p>
                <Select label="Faixa de faturamento" value={profileForm.faixa_faturamento} onChange={(v) => setProfileForm((f) => ({ ...f, faixa_faturamento: v }))} options={[
                  { value: "", label: "—" },
                  { value: "ate_30k", label: "Até R$ 30k/mês" },
                  { value: "30k_100k", label: "R$ 30k – 100k" },
                  { value: "100k_300k", label: "R$ 100k – 300k" },
                  { value: "300k_1m", label: "R$ 300k – 1M" },
                  { value: "acima_1m", label: "Acima de R$ 1M" },
                ]} />
                <div style={{ height: 10 }} />
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <Input label="Ticket médio (R$)" value={profileForm.ticket_medio} onChange={(v) => setProfileForm((f) => ({ ...f, ticket_medio: v }))} />
                  <Input label="Pedido mínimo (R$)" value={profileForm.pedido_minimo} onChange={(v) => setProfileForm((f) => ({ ...f, pedido_minimo: v }))} />
                </div>
                <div style={{ height: 10 }} />
                <Input label="Canais (vírgula)" value={profileForm.canais} onChange={(v) => setProfileForm((f) => ({ ...f, canais: v }))} placeholder="Instagram, WhatsApp, loja física" />
                <div style={{ height: 10 }} />
                <Input label="Dor principal" textarea value={profileForm.dor_principal} onChange={(v) => setProfileForm((f) => ({ ...f, dor_principal: v }))} />
                <div style={{ height: 10 }} />
                <Input label="Meta 90 dias" textarea value={profileForm.meta_90_dias} onChange={(v) => setProfileForm((f) => ({ ...f, meta_90_dias: v }))} />
                <div style={{ height: 10 }} />
                <Input label="O que já tentou" textarea value={profileForm.ja_tentou} onChange={(v) => setProfileForm((f) => ({ ...f, ja_tentou: v }))} />
                <div style={{ height: 10 }} />
                <Input label="IDs contas de anúncio (vírgula)" value={profileForm.ad_account_ids} onChange={(v) => setProfileForm((f) => ({ ...f, ad_account_ids: v }))} />
                <div style={{ height: 10 }} />
                <label style={{ display: "flex", gap: 8, alignItems: "center", color: T.textSec, fontSize: 13, marginBottom: 6 }}>
                  <input type="checkbox" checked={profileForm.usa_crm_vesto} onChange={(e) => setProfileForm((f) => ({ ...f, usa_crm_vesto: e.target.checked }))} />
                  Usa CRM Vesto
                </label>
                <label style={{ display: "flex", gap: 8, alignItems: "center", color: T.textSec, fontSize: 13 }}>
                  <input type="checkbox" checked={profileForm.usa_catalogo_vesto} onChange={(e) => setProfileForm((f) => ({ ...f, usa_catalogo_vesto: e.target.checked }))} />
                  Usa catálogo Vesto
                </label>
                <Btn size="sm" style={{ marginTop: 12 }} disabled={savingProfile} onClick={async () => {
                  setSavingProfile(true);
                  try {
                    const saved = await upsertClientProfile(clientId, {
                      faixa_faturamento: profileForm.faixa_faturamento || null,
                      ticket_medio: profileForm.ticket_medio ? Number(profileForm.ticket_medio) : null,
                      pedido_minimo: profileForm.pedido_minimo ? Number(profileForm.pedido_minimo) : null,
                      canais: parseList(profileForm.canais),
                      dor_principal: profileForm.dor_principal || null,
                      meta_90_dias: profileForm.meta_90_dias || null,
                      ja_tentou: profileForm.ja_tentou || null,
                      usa_crm_vesto: profileForm.usa_crm_vesto,
                      usa_catalogo_vesto: profileForm.usa_catalogo_vesto,
                      ad_account_ids: parseList(profileForm.ad_account_ids),
                    });
                    setClientProfile(saved);
                    setProfileForm(profileToForm(saved));
                  } finally {
                    setSavingProfile(false);
                  }
                }}>Salvar ficha</Btn>
              </div>
            )}

            {isAdmin && contractForm && (
              <div style={panelStyle}>
                <p style={sectionLabel}>Contrato</p>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <Input label="Fee mensal (R$)" value={contractForm.fee_mensal} onChange={(v) => setContractForm((f) => ({ ...f, fee_mensal: v }))} />
                  <Select label="Modelo" value={contractForm.modelo} onChange={(v) => setContractForm((f) => ({ ...f, modelo: v }))} options={[
                    { value: "", label: "—" },
                    { value: "fixo", label: "Fixo" },
                    { value: "percentual", label: "Percentual" },
                    { value: "hibrido", label: "Híbrido" },
                    { value: "outro", label: "Outro" },
                  ]} />
                  <Input label="Percentual (%)" value={contractForm.percentual} onChange={(v) => setContractForm((f) => ({ ...f, percentual: v }))} />
                  <Select label="Status" value={contractForm.status_contrato} onChange={(v) => setContractForm((f) => ({ ...f, status_contrato: v }))} options={[
                    { value: "ativo", label: "Ativo" },
                    { value: "renovacao", label: "Em renovação" },
                    { value: "pausado", label: "Pausado" },
                    { value: "encerrado", label: "Encerrado" },
                    { value: "churn", label: "Churn" },
                  ]} />
                  <Input label="Início" type="date" value={contractForm.inicio} onChange={(v) => setContractForm((f) => ({ ...f, inicio: v }))} />
                  <Input label="Renovação em" type="date" value={contractForm.renovacao_em} onChange={(v) => setContractForm((f) => ({ ...f, renovacao_em: v }))} />
                </div>
                <div style={{ height: 10 }} />
                <Input label="Notas internas" textarea value={contractForm.notes} onChange={(v) => setContractForm((f) => ({ ...f, notes: v }))} />
                <Btn size="sm" style={{ marginTop: 12 }} disabled={savingContract} onClick={async () => {
                  setSavingContract(true);
                  try {
                    const saved = await upsertClientContract(clientId, {
                      fee_mensal: contractForm.fee_mensal ? Number(contractForm.fee_mensal) : null,
                      modelo: contractForm.modelo || null,
                      percentual: contractForm.percentual ? Number(contractForm.percentual) : null,
                      inicio: contractForm.inicio || null,
                      renovacao_em: contractForm.renovacao_em || null,
                      status_contrato: contractForm.status_contrato,
                      notes: contractForm.notes || null,
                    });
                    setClientContract(saved);
                    setContractForm(contractToForm(saved));
                  } finally {
                    setSavingContract(false);
                  }
                }}>Salvar contrato</Btn>
              </div>
            )}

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
        {tab === "raiox" && (
          <RaioxTab client={client} profile={profile} />
        )}
        {tab === "conteudo" && (
          <ContentPage clientId={clientId} client={client} />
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
