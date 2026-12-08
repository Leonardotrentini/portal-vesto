import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import {
  LayoutDashboard, BarChart3, ClipboardList, Users, Settings, LogOut,
  ChevronLeft, ChevronRight, Search, BookOpen, CalendarDays, LineChart, BookMarked,
} from "lucide-react";
import { T, FONT, LOGO_URL, ambientBg } from "../../theme.js";
import { Btn, Avatar } from "../../components/ui/index.jsx";
import { useAuth } from "../auth/AuthProvider.jsx";
import { listClientsLite } from "../../lib/api/clients.js";
import { listMyNotifications, markAllRead } from "../../lib/api/notifications.js";
import GlobalSearch from "./GlobalSearch.jsx";

const SIDEBAR_KEY = "vesto:sidebar-collapsed";

export default function AppShell() {
  const { profile, signOut, isAdmin, isStaff, isClient } = useAuth();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(SIDEBAR_KEY) === "1");
  const [clients, setClients] = useState([]);
  const [searchQ, setSearchQ] = useState("");
  const [notifs, setNotifs] = useState([]);

  useEffect(() => {
    if (!isStaff) return;
    let cancelled = false;
    // Deferir dados secundários para não competir com a página inicial
    const t = window.setTimeout(() => {
      listClientsLite()
        .then((rows) => { if (!cancelled) setClients(rows); })
        .catch(() => { if (!cancelled) setClients([]); });
      listMyNotifications()
        .then((rows) => { if (!cancelled) setNotifs(rows.filter((n) => !n.read_at)); })
        .catch(() => {});
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [isStaff]);

  const toggle = () => setCollapsed((v) => {
    const next = !v;
    localStorage.setItem(SIDEBAR_KEY, next ? "1" : "0");
    return next;
  });

  const filtered = searchQ
    ? clients.filter((c) => (c.company || "").toLowerCase().includes(searchQ.toLowerCase()) || (c.name || "").toLowerCase().includes(searchQ.toLowerCase()))
    : clients;

  const linkStyle = ({ isActive }) => ({
    width: "100%",
    textAlign: "left",
    padding: collapsed ? "10px 0" : "9px 12px",
    borderRadius: 8,
    marginBottom: 2,
    background: isActive ? T.goldDim : "transparent",
    border: "none",
    cursor: "pointer",
    borderLeft: collapsed ? "none" : (isActive ? `2px solid ${T.gold}` : "2px solid transparent"),
    display: "flex",
    alignItems: "center",
    justifyContent: collapsed ? "center" : "flex-start",
    gap: 10,
    color: isActive ? T.goldLight : T.textSec,
    textDecoration: "none",
    fontSize: 13,
    fontWeight: isActive ? 600 : 500,
    fontFamily: FONT.sans,
    transition: `background ${T.motion.fast}, color ${T.motion.fast}, border-color ${T.motion.fast}`,
  });

  if (isClient) {
    return (
      <div style={{ minHeight: "100vh", ...ambientBg, display: "flex", flexDirection: "column", position: "relative" }}>
        <header
          style={{
            borderBottom: `1px solid ${T.border}`,
            padding: "0 22px",
            height: 58,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            background: T.bgCard,
            position: "relative",
            zIndex: 2,
          }}
        >
          <img src={LOGO_URL} alt="Vesto" style={{ height: 42, objectFit: "contain" }} />
          <Btn variant="ghost" size="sm" onClick={async () => { await signOut(); navigate("/login"); }}>
            <LogOut size={13} /> Sair
          </Btn>
        </header>
        <div style={{ position: "relative", zIndex: 1, flex: 1, display: "flex", flexDirection: "column" }}>
          <Outlet />
        </div>
      </div>
    );
  }

  return (
    <div style={{ height: "100vh", maxHeight: "100dvh", ...ambientBg, display: "flex", flexDirection: "column", position: "relative", overflow: "hidden" }}>
      <header
        style={{
          borderBottom: `1px solid ${T.border}`,
          padding: "0 18px",
          height: 58,
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          background: T.bgCard,
          position: "relative",
          zIndex: 5,
          boxShadow: "0 1px 0 rgba(196,169,98,0.06)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <button
            type="button"
            onClick={toggle}
            style={{
              background: T.bgInput,
              border: `1px solid ${T.border}`,
              borderRadius: 8,
              padding: "6px 8px",
              cursor: "pointer",
              color: T.textMuted,
              display: "flex",
              transition: `border-color ${T.motion.fast}, color ${T.motion.fast}`,
            }}
          >
            {collapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
          </button>
          <img src={LOGO_URL} alt="Vesto" style={{ height: 40, objectFit: "contain", filter: "drop-shadow(0 2px 10px rgba(196,169,98,.12))" }} />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button
            type="button"
            title="Busca (Ctrl+K)"
            onClick={() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true }))}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              fontSize: 12,
              color: T.textMuted,
              background: T.bgInput,
              border: `1px solid ${T.border}`,
              borderRadius: 8,
              padding: "7px 12px",
              cursor: "pointer",
              boxShadow: T.shadow.inset,
            }}
          >
            <Search size={13} />
            Buscar
            <span style={{ fontSize: 10, opacity: 0.55, border: `1px solid ${T.border}`, borderRadius: 4, padding: "1px 5px" }}>⌘K</span>
          </button>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Avatar name={profile?.name} size={28} />
            <span style={{ fontSize: 13, color: T.textSec, fontWeight: 500 }}>{profile?.name}</span>
          </div>
          {notifs.length > 0 && (
            <button
              type="button"
              onClick={() => { markAllRead(notifs.map((n) => n.id)); setNotifs([]); }}
              style={{
                fontSize: 11,
                background: T.goldDim,
                color: T.goldLight,
                border: `1px solid ${T.goldBorder}`,
                borderRadius: 8,
                padding: "5px 10px",
                cursor: "pointer",
                fontWeight: 600,
              }}
            >
              {notifs.length} avisos
            </button>
          )}
          <Btn variant="ghost" size="sm" onClick={async () => { await signOut(); navigate("/login"); }}>
            <LogOut size={13} /> Sair
          </Btn>
        </div>
      </header>

      <div style={{ display: "flex", flex: 1, overflow: "hidden", position: "relative", zIndex: 1 }}>
        <aside
          style={{
            width: collapsed ? 60 : 268,
            borderRight: `1px solid ${T.border}`,
            display: "flex",
            flexDirection: "column",
            flexShrink: 0,
            background: T.bgDeep,
            transition: `width ${T.motion.base}`,
            overflow: "hidden",
          }}
        >
          <nav style={{ padding: collapsed ? 8 : "14px 10px 8px", display: "flex", flexDirection: "column", gap: 1 }}>
            <NavLink to="/meu-dia" style={linkStyle}><LayoutDashboard size={15} strokeWidth={1.75} />{!collapsed && "Meu dia"}</NavLink>
            <NavLink to="/painel-geral" style={linkStyle}><BarChart3 size={15} strokeWidth={1.75} />{!collapsed && "Painel geral"}</NavLink>
            <NavLink to="/quadros" style={linkStyle}><ClipboardList size={15} strokeWidth={1.75} />{!collapsed && "Quadros"}</NavLink>
            <NavLink to="/clientes" style={linkStyle}><Users size={15} strokeWidth={1.75} />{!collapsed && "Clientes"}</NavLink>
            <NavLink to="/biblioteca" style={linkStyle}><BookOpen size={15} strokeWidth={1.75} />{!collapsed && "Biblioteca"}</NavLink>
            <NavLink to="/conteudo-vesto" style={linkStyle}><CalendarDays size={15} strokeWidth={1.75} />{!collapsed && "Conteúdo Vesto"}</NavLink>
            <NavLink to="/indicadores" style={linkStyle}><LineChart size={15} strokeWidth={1.75} />{!collapsed && "Indicadores"}</NavLink>
            <NavLink to="/playbooks" style={linkStyle}><BookMarked size={15} strokeWidth={1.75} />{!collapsed && "Playbooks"}</NavLink>
            {isAdmin && <NavLink to="/admin" style={linkStyle}><Settings size={15} strokeWidth={1.75} />{!collapsed && "Administração"}</NavLink>}
          </nav>

          {!collapsed && (
            <div style={{ padding: "10px 10px 0" }}>
              <div className="vesto-hairline" style={{ margin: "4px 8px 14px" }} />
              <p style={{ fontSize: 10, fontWeight: 600, color: T.goldMuted, textTransform: "uppercase", letterSpacing: ".14em", padding: "0 10px", margin: "0 0 10px" }}>
                Clientes
              </p>
              <div style={{ position: "relative", marginBottom: 8, padding: "0 2px" }}>
                <Search size={13} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: T.textMuted }} />
                <input
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="Buscar…"
                  style={{
                    width: "100%",
                    background: T.bgInput,
                    border: `1px solid ${T.border}`,
                    borderRadius: 8,
                    padding: "8px 10px 8px 32px",
                    fontSize: 12,
                    color: T.text,
                    outline: "none",
                    fontFamily: FONT.sans,
                    boxShadow: T.shadow.inset,
                  }}
                />
              </div>
            </div>
          )}

          <div style={{ flex: 1, overflowY: "auto", padding: "0 8px 16px" }}>
            {filtered.map((c) => (
              <NavLink key={c.id} to={`/clientes/${c.id}`} style={linkStyle}>
                {!collapsed && (
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.company}</span>
                )}
                {collapsed && (c.company || "?")[0].toUpperCase()}
              </NavLink>
            ))}
          </div>
        </aside>

        <main style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column" }}>
          <Outlet />
        </main>
      </div>
      <GlobalSearch />
    </div>
  );
}
