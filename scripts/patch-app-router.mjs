import fs from "fs";

let s = fs.readFileSync("src/features/portal/PortalApp.jsx", "utf8");

// Ensure useLocation is imported
if (!s.includes("useLocation")) {
  s = s.replace(
    'import { useNavigate, useParams, useSearchParams } from "react-router-dom";',
    'import { useNavigate, useParams, useSearchParams, useLocation, Navigate, Routes, Route, Outlet } from "react-router-dom";'
  );
}

const newApp = `export default function PortalApp() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const itemId = searchParams.get("item");

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(emptyData());
  const [auth, setAuth] = useState(null);
  const [showNewClient, setShowNewClient] = useState(false);
  const [newClientValid, setNewClientValid] = useState(false);
  const [savingClient, setSavingClient] = useState(false);
  const [searchQ, setSearchQ] = useState("");
  const [readNotifs, setReadNotifs] = useState(() => loadReadNotifs());
  const [clientTab, setClientTab] = useState("tarefas");
  const [adminTab, setAdminTab] = useState("tarefas");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem(SIDEBAR_KEY) === "1");

  const toggleSidebar = () => setSidebarCollapsed(v => { const next = !v; localStorage.setItem(SIDEBAR_KEY, next ? "1" : "0"); return next; });

  const markNotifRead = (id) => setReadNotifs(prev => { const next = [...new Set([...prev, id])]; saveReadNotifs(next); return next; });
  const markAllNotifsRead = (items) => setReadNotifs(prev => { const next = [...new Set([...prev, ...items.map(n => n.id)])]; saveReadNotifs(next); return next; });
  const unreadNotifs = (items) => items.filter(n => !readNotifs.includes(n.id));

  useEffect(() => { loadData().then(d => { setData(d); setLoading(false); }); }, []);
  const persist = useCallback(async (nd) => {
    setData(nd);
    try {
      await saveData(nd);
    } catch (e) {
      console.warn("[Vesto] persist: cloud falhou, estado local mantido", e?.message || e);
    }
  }, []);

  const handleLogin = (email, password) => {
    const admin = findAdmin(data, email, password);
    if (admin) {
      setAuth({ role: "admin", adminId: admin.id, adminName: admin.name, adminEmail: admin.email });
      navigate("/meu-dia", { replace: true });
      return;
    }
    const client = Object.values(data.clients).find(c => c.email?.toLowerCase().trim() === email.toLowerCase().trim() && c.password === password);
    if (client) {
      setAuth({ role: "client", clientId: client.id });
      navigate("/portal", { replace: true });
      return;
    }
    return false;
  };

  const handleSaveAdminName = (name) => {
    if (!auth?.adminId) return;
    const admins = (data.admins || DEFAULT_ADMINS).map(a => a.id === auth.adminId ? { ...a, name } : a);
    persist({ ...data, admins, adminName: name });
    setAuth(prev => ({ ...prev, adminName: name }));
  };

  const handleLogout = () => {
    setAuth(null);
    navigate("/login", { replace: true });
  };

  const goClient = (id, tab) => {
    if (tab) setAdminTab(tab);
    navigate(\`/clientes/\${id}\${tab ? \`/\${tab}\` : ""}\`);
  };

  const handleSaveClient = async (client) => {
    const withAdmin = { ...client, adminId: client.adminId || auth?.adminId || "" };
    const nd = { ...data, clients: { ...data.clients, [withAdmin.id]: withAdmin } };
    if (!data.tasks[withAdmin.id]) nd.tasks = { ...data.tasks, [withAdmin.id]: [] };
    if (!data.reports[withAdmin.id]) nd.reports = { ...data.reports, [withAdmin.id]: [] };
    setSavingClient(true);
    try {
      await persist(nd);
      setShowNewClient(false);
      setNewClientValid(false);
      goClient(withAdmin.id);
    } catch (e) {
      console.error("Save client failed:", e);
      alert(e?.message || "Não foi possível salvar o cliente. Tente novamente.");
    } finally {
      setSavingClient(false);
    }
  };
  const handleDeleteClient = (id) => {
    const { [id]: _, ...rc } = data.clients;
    const { [id]: _t, ...rt } = data.tasks;
    const { [id]: _r, ...rr } = data.reports;
    persist({ ...data, clients: rc, tasks: rt, reports: rr });
    navigate("/meu-dia");
  };
  const handleUpdateTasks = (cid, tasks, actorRole = "admin") => {
    const oldTasks = data.tasks[cid] || [];
    const company = data.clients[cid]?.company || "Cliente";
    const { events: newEvents, normalizedTasks } = buildTaskEvents(oldTasks, tasks, cid, company, actorRole);
    const events = [...newEvents, ...(data.events || [])].slice(0, 200);
    persist({ ...data, tasks: { ...data.tasks, [cid]: normalizedTasks }, events });
  };
  const handleUpdateReports = (cid, reports) => persist({ ...data, reports: { ...data.reports, [cid]: reports } });
  const handleAddLabel = (l) => { const ex = data.labels || DEFAULT_LABELS; if (!ex.find(x => x.id === l.id)) persist({ ...data, labels: [...ex, l] }); };
  const handleAddStatus = (st) => { const ex = data.statuses || DEFAULT_STATUSES; if (!ex.find(x => x.id === st.id)) persist({ ...data, statuses: [...ex, st] }); };
  const appLabels = data.labels || DEFAULT_LABELS;
  const appStatuses = data.statuses || DEFAULT_STATUSES;

  // sync tab from URL
  useEffect(() => {
    const m = location.pathname.match(/^\\/clientes\\/[^/]+\\/([^/]+)/);
    if (m) setAdminTab(m[1]);
  }, [location.pathname]);

  if (loading) {
    return <div style={{ minHeight: "100vh", background: T.bg, display: "flex", alignItems: "center", justifyContent: "center" }}><Loader2 size={24} style={{ color: T.gold, animation: "spin 1s linear infinite" }} /></div>;
  }

  if (!auth) {
    if (location.pathname !== "/login") return <Navigate to="/login" replace />;
    return <LoginScreen onLogin={handleLogin} />;
  }

  if (auth.role === "client") {
    if (location.pathname === "/login") return <Navigate to="/portal" replace />;
    if (location.pathname === "/") return <Navigate to="/portal" replace />;
    if (!location.pathname.startsWith("/portal")) return <Navigate to="/portal" replace />;
    const client = data.clients[auth.clientId];
    if (!client) return <LoginScreen onLogin={handleLogin} />;
    const clientNotifs = unreadNotifs(getClientNotifications(data, client.id));
    return (
      <div style={{ minHeight: "100vh", background: T.bg, display: "flex", flexDirection: "column" }}>
        <Topbar showSidebarToggle={false} sidebarCollapsed={false} onToggleSidebar={() => {}} notifications={clientNotifs} onNotifSelect={(n) => { markNotifRead(n.id); if (n.tab) setClientTab(n.tab); }} onMarkAllRead={() => markAllNotifsRead(clientNotifs)} onLogout={handleLogout} />
        <ClientWorkspace client={client} tasks={data.tasks[client.id] || []} reports={data.reports[client.id] || []} isAdmin={false} labels={appLabels} statuses={appStatuses} onUpdateClient={handleSaveClient} onUpdateTasks={t => handleUpdateTasks(client.id, t, "client")} onUpdateReports={r => handleUpdateReports(client.id, r)} onAddLabel={handleAddLabel} onAddStatus={handleAddStatus} activeTab={clientTab} onTabChange={setClientTab} allClients={data.clients} />
      </div>
    );
  }

  // staff / admin
  if (location.pathname === "/login") return <Navigate to="/meu-dia" replace />;
  if (location.pathname === "/") return <Navigate to="/meu-dia" replace />;
  if (location.pathname === "/portal") return <Navigate to="/meu-dia" replace />;

  const adminClients = getClientsForAdmin(data.clients, auth?.adminId);
  const clientList = adminClients;
  const filtered = searchQ ? clientList.filter(c => c.company.toLowerCase().includes(searchQ.toLowerCase()) || c.name.toLowerCase().includes(searchQ.toLowerCase())) : clientList;
  const pathParts = location.pathname.split("/").filter(Boolean);
  const selectedClient = pathParts[0] === "clientes" && pathParts[1] ? pathParts[1] : null;
  const active = selectedClient ? data.clients[selectedClient] : null;
  const adminNotifs = unreadNotifs(getAdminNotifications(data));
  const onMeuDia = location.pathname === "/meu-dia" || location.pathname === "/";
  const onPainelGeral = location.pathname === "/painel-geral";
  const onQuadros = location.pathname.startsWith("/quadros");
  const onAdmin = location.pathname === "/admin";
  const onClientes = location.pathname.startsWith("/clientes");

  const navBtn = (activeNav, onClick, icon, label, title) => {
    if (sidebarCollapsed) {
      return (
        <button type="button" onClick={onClick} title={title || label} style={{ width: 40, height: 40, borderRadius: 8, margin: "0 auto 6px", display: "flex", alignItems: "center", justifyContent: "center", background: activeNav ? T.goldDim : T.bgInput, border: activeNav ? \`2px solid \${T.gold}\` : \`1px solid \${T.border}\`, cursor: "pointer", color: activeNav ? T.gold : T.textSec }}>
          {icon}
        </button>
      );
    }
    return (
      <button type="button" onClick={onClick} style={{ width: "100%", textAlign: "left", padding: "10px 12px", borderRadius: 8, marginBottom: 2, background: activeNav ? T.goldDim : "transparent", border: "none", cursor: "pointer", borderLeft: activeNav ? \`3px solid \${T.gold}\` : "3px solid transparent", display: "flex", alignItems: "center", gap: 10, transition: "all .15s" }}>
        <span style={{ color: activeNav ? T.gold : T.textMuted, display: "flex" }}>{icon}</span>
        <span style={{ fontSize: 13, fontWeight: 500, color: activeNav ? T.gold : T.text }}>{label}</span>
      </button>
    );
  };

  let main = null;
  if (onPainelGeral) {
    main = <PlaceholderPage title="Painel geral" desc="Em breve — visão consolidada das tarefas da equipe." />;
  } else if (onQuadros) {
    main = <PlaceholderPage title="Quadros" desc="Em breve — quadros personalizáveis estilo Monday." />;
  } else if (onAdmin) {
    main = <PlaceholderPage title="Administração" desc="Em breve — equipe, WhatsApp e configurações." />;
  } else if (active) {
    main = <ClientWorkspace client={active} tasks={data.tasks[active.id] || []} reports={data.reports[active.id] || []} isAdmin={true} labels={appLabels} statuses={appStatuses} onUpdateClient={handleSaveClient} onUpdateTasks={t => handleUpdateTasks(active.id, t)} onUpdateReports={r => handleUpdateReports(active.id, r)} onAddLabel={handleAddLabel} onAddStatus={handleAddStatus} onDeleteClient={handleDeleteClient} activeTab={adminTab} onTabChange={(tab) => { setAdminTab(tab); navigate(\`/clientes/\${active.id}/\${tab}\`); }} onGoHome={() => navigate("/meu-dia")} adminClients={adminClients} allClients={data.clients} />;
  } else if (onClientes && !active) {
    main = <PlaceholderPage title="Clientes" desc="Selecione um cliente na barra lateral." />;
  } else {
    main = <AdminDashboard data={data} onSelectClient={(id, tab) => goClient(id, tab)} onNewClient={() => setShowNewClient(true)} onUpdateData={persist} statuses={appStatuses} adminId={auth.adminId} displayName={auth.adminName} onSaveDisplayName={handleSaveAdminName} />;
  }

  return (
    <div style={{ minHeight: "100vh", background: T.bg, display: "flex", flexDirection: "column" }}>
      <Topbar sidebarCollapsed={sidebarCollapsed} onToggleSidebar={toggleSidebar} notifications={adminNotifs} onNotifSelect={(n) => { markNotifRead(n.id); if (n.clientId) goClient(n.clientId, n.tab); else if (n.tab) setAdminTab(n.tab); }} onMarkAllRead={() => markAllNotifsRead(adminNotifs)} onLogout={handleLogout} onLogoClick={() => navigate("/meu-dia")} largeLogo={onMeuDia && !active} />
      {storageStatus.warning && (
        <div style={{ background: "#3d2a12", borderBottom: \`1px solid \${T.warning}55\`, padding: "10px 18px", color: T.goldLight, fontSize: 12, lineHeight: 1.45 }}>
          {storageStatus.warning}
        </div>
      )}
      <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>
        <aside style={{ width: sidebarCollapsed ? 56 : 260, borderRight: \`1px solid \${T.border}\`, display: "flex", flexDirection: "column", flexShrink: 0, background: T.bgCard, transition: "width .25s ease", overflow: "hidden" }}>
          <div style={{ padding: sidebarCollapsed ? 8 : "12px 8px 10px", display: "flex", flexDirection: "column", gap: 4 }}>
            {navBtn(onMeuDia && !active, () => navigate("/meu-dia"), <LayoutDashboard size={15} strokeWidth={1.5} />, "Meu dia")}
            {navBtn(onPainelGeral, () => navigate("/painel-geral"), <BarChart3 size={15} strokeWidth={1.5} />, "Painel geral")}
            {navBtn(onQuadros, () => navigate("/quadros"), <ClipboardList size={15} strokeWidth={1.5} />, "Quadros")}
            {navBtn(onAdmin, () => navigate("/admin"), <Settings size={15} strokeWidth={1.5} />, "Administração")}
            {!sidebarCollapsed && <span style={{ fontSize: 10, fontWeight: 600, color: T.goldMuted, textTransform: "uppercase", letterSpacing: ".08em", padding: "8px 12px 4px", marginTop: 4 }}>Clientes</span>}
            {sidebarCollapsed ? (
              <button onClick={() => setShowNewClient(true)} title="Novo Cliente" style={{ width: 40, height: 40, borderRadius: 8, background: \`linear-gradient(135deg, \${T.goldLight}, \${T.gold})\`, border: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto", boxShadow: \`0 2px 8px \${T.gold}22\` }}>
                <Plus size={16} style={{ color: T.bg }} strokeWidth={2} />
              </button>
            ) : (
              <>
                <Btn variant="outline" style={{ width: "100%" }} size="sm" onClick={() => setShowNewClient(true)}><Plus size={13} /> Novo Cliente</Btn>
                <div style={{ position: "relative" }}>
                  <Search size={13} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: T.textMuted }} strokeWidth={1.5} />
                  <input value={searchQ} onChange={e => setSearchQ(e.target.value)} placeholder="Buscar cliente..." style={{ width: "100%", background: T.bgInput, border: \`1px solid \${T.border}\`, borderRadius: 8, padding: "8px 10px 8px 32px", fontSize: 12, color: T.text, outline: "none", fontFamily: FONT.sans }} />
                </div>
              </>
            )}
          </div>
          <div style={{ flex: 1, overflowY: "auto", overflowX: "hidden", padding: "0 8px 14px" }}>
            {filtered.length === 0 ? !sidebarCollapsed && <p style={{ textAlign: "center", color: T.textMuted, fontSize: 12, padding: 24 }}>Nenhum cliente</p>
            : filtered.sort((a, b) => a.company.localeCompare(b.company)).map(c => {
              const tc = (data.tasks[c.id] || []).filter(t => t.status !== "done").length;
              const sel = selectedClient === c.id;
              if (sidebarCollapsed) {
                return (
                  <button key={c.id} onClick={() => goClient(c.id)} title={\`\${c.company}\${c.nicho ? \` · \${c.nicho}\` : ""}\`} style={{ width: 40, height: 40, borderRadius: 8, margin: "0 auto 6px", display: "flex", alignItems: "center", justifyContent: "center", background: sel ? T.goldDim : T.bgInput, border: sel ? \`2px solid \${T.gold}\` : \`1px solid \${T.border}\`, cursor: "pointer", position: "relative" }}>
                    <span style={{ color: sel ? T.gold : T.textSec, fontWeight: 700, fontSize: 14 }}>{(c.company || "?")[0].toUpperCase()}</span>
                    {tc > 0 && <span style={{ position: "absolute", top: -4, right: -4, minWidth: 14, height: 14, borderRadius: 99, background: T.danger, color: "#fff", fontSize: 9, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>{tc > 9 ? "9+" : tc}</span>}
                  </button>
                );
              }
              return <button key={c.id} onClick={() => goClient(c.id)} style={{ width: "100%", textAlign: "left", padding: "10px 12px", borderRadius: 8, marginBottom: 2, background: sel ? T.goldDim : "transparent", border: "none", cursor: "pointer", borderLeft: sel ? \`3px solid \${T.gold}\` : "3px solid transparent", transition: "all .15s" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ minWidth: 0 }}>
                    <p style={{ fontSize: 13, fontWeight: 500, color: sel ? T.gold : T.text, margin: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.company}</p>
                    <p style={{ fontSize: 11, color: T.textMuted, margin: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.nicho ? \`\${c.nicho} · \` : ""}{c.name}</p>
                  </div>
                  {tc > 0 && <span style={{ fontSize: 10, background: T.bgInput, color: T.textMuted, padding: "1px 6px", borderRadius: 99, flexShrink: 0 }}>{tc}</span>}
                </div>
              </button>;
            })}
          </div>
        </aside>
        <main style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column" }}>
          {main}
        </main>
      </div>
      <Modal
        open={showNewClient}
        onClose={() => { if (!savingClient) { setShowNewClient(false); setNewClientValid(false); } }}
        title="Onboarding — Novo Cliente"
        wide
        footer={
          <>
            <Btn variant="secondary" onClick={() => { setShowNewClient(false); setNewClientValid(false); }} disabled={savingClient}>Cancelar</Btn>
            <Btn type="submit" form="new-client-form" disabled={!newClientValid || savingClient}>
              {savingClient ? "Salvando..." : "Criar Cliente"}
            </Btn>
          </>
        }
      >
        <ClientForm
          key={showNewClient ? "new-client-open" : "new-client-closed"}
          formId="new-client-form"
          hideActions
          onValidityChange={setNewClientValid}
          onSave={handleSaveClient}
          onCancel={() => { setShowNewClient(false); setNewClientValid(false); }}
        />
      </Modal>
      {itemId && (
        <div style={{ display: "none" }} data-item-deep-link={itemId} />
      )}
    </div>
  );
}

function PlaceholderPage({ title, desc }) {
  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <EmptyState icon={LayoutDashboard} title={title} desc={desc} />
    </div>
  );
}
`;

const start = s.indexOf("export default function App() {");
if (start < 0) throw new Error("App not found");
// find end of file after App
s = s.slice(0, start) + newApp + "\n";
fs.writeFileSync("src/features/portal/PortalApp.jsx", s);
console.log("App replaced with router-aware PortalApp");
