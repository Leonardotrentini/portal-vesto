import { Component, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { AuthProvider, useAuth } from "./features/auth/AuthProvider.jsx";
import LoginScreen from "./features/auth/LoginScreen.jsx";
import ChangePasswordScreen from "./features/auth/ChangePasswordScreen.jsx";
import AppShell from "./features/layout/AppShell.jsx";
import { T, FONT } from "./theme.js";
import { lazyPage, isChunkLoadError, reloadOnce } from "./lib/lazyPage.js";

const MyDayPage = lazyPage(() => import("./features/my-day/MyDayPage.jsx"));
const GeneralPanelPage = lazyPage(() => import("./features/general-panel/GeneralPanelPage.jsx"));
const BoardsListPage = lazyPage(() =>
  import("./features/boards/BoardsPage.jsx").then((m) => ({ default: m.BoardsListPage })),
);
const BoardDetailPage = lazyPage(() =>
  import("./features/boards/BoardsPage.jsx").then((m) => ({ default: m.BoardDetailPage })),
);
const ClientsListPage = lazyPage(() =>
  import("./features/clients/ClientsPage.jsx").then((m) => ({ default: m.ClientsListPage })),
);
const ClientWorkspacePage = lazyPage(() =>
  import("./features/clients/ClientsPage.jsx").then((m) => ({ default: m.ClientWorkspacePage })),
);
const AdminPage = lazyPage(() => import("./features/admin/AdminPage.jsx"));
const ClientPortalPage = lazyPage(() => import("./features/client-portal/ClientPortalPage.jsx"));
const LibraryPage = lazyPage(() => import("./features/library/LibraryPage.jsx"));
const IndicadoresPage = lazyPage(() => import("./features/indicators/IndicadoresPage.jsx"));
const PlaybooksPage = lazyPage(() => import("./features/playbooks/PlaybooksPage.jsx"));
const ContentPage = lazyPage(() => import("./features/content/ContentPage.jsx"));

function PageLoader() {
  return (
    <div style={{ flex: 1, minHeight: 240, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <Loader2 size={22} style={{ color: T.gold, animation: "spin 0.8s linear infinite" }} />
    </div>
  );
}

/** Evita tela em branco: qualquer erro ao abrir uma página vira um aviso com botão de recarregar. */
class PageErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    console.error("Erro ao abrir a página:", error);
    // Versão antiga em aba aberta depois de uma atualização do portal
    if (isChunkLoadError(error)) reloadOnce();
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const outdated = isChunkLoadError(error);
    return (
      <div style={{ flex: 1, minHeight: 320, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, padding: 32, textAlign: "center", fontFamily: FONT.sans }}>
        <p style={{ margin: 0, fontSize: 20, fontFamily: FONT.serif, color: T.text }}>
          {outdated ? "O portal foi atualizado" : "Não foi possível abrir esta página"}
        </p>
        <p style={{ margin: 0, fontSize: 13, color: T.textSec, maxWidth: 420, lineHeight: 1.5 }}>
          {outdated
            ? "Recarregue para usar a versão mais recente."
            : "Tente recarregar. Se o erro continuar, avise o administrador."}
        </p>
        {!outdated && <p style={{ margin: 0, fontSize: 11, color: T.textMuted, maxWidth: 520, overflowWrap: "anywhere" }}>{String(error?.message || error)}</p>}
        <button
          type="button"
          onClick={() => window.location.reload()}
          style={{ marginTop: 4, padding: "10px 18px", borderRadius: 8, border: `1px solid ${T.goldBorder}`, background: T.goldDim, color: T.goldLight, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: FONT.sans }}
        >
          Recarregar
        </button>
      </div>
    );
  }
}

function Lazy({ children }) {
  const { pathname } = useLocation();
  return (
    <PageErrorBoundary key={pathname}>
      <Suspense fallback={<PageLoader />}>{children}</Suspense>
    </PageErrorBoundary>
  );
}

function RootRedirect() {
  const { isClient } = useAuth();
  return <Navigate to={isClient ? "/portal" : "/meu-dia"} replace />;
}

function AuthGate() {
  const { loading, session, profile, isClient, isStaff } = useAuth();

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", background: T.bg, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <Loader2 size={24} style={{ color: T.gold, animation: "spin 0.8s linear infinite" }} />
      </div>
    );
  }

  if (!session) {
    return (
      <Routes>
        <Route path="/login" element={<LoginScreen />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  if (profile?.must_change_password) {
    return <ChangePasswordScreen />;
  }

  if (isClient) {
    return (
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/portal" element={<Lazy><ClientPortalPage /></Lazy>} />
          <Route path="/" element={<Navigate to="/portal" replace />} />
          <Route path="*" element={<Navigate to="/portal" replace />} />
        </Route>
      </Routes>
    );
  }

  if (!isStaff) {
    return <div style={{ padding: 40, color: T.text }}>Perfil sem permissão. Contate o admin.</div>;
  }

  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/" element={<RootRedirect />} />
        <Route path="/meu-dia" element={<Lazy><MyDayPage /></Lazy>} />
        <Route path="/painel-geral" element={<Lazy><GeneralPanelPage /></Lazy>} />
        <Route path="/quadros" element={<Lazy><BoardsListPage /></Lazy>} />
        <Route path="/quadros/:boardId" element={<Lazy><BoardDetailPage /></Lazy>} />
        <Route path="/clientes" element={<Lazy><ClientsListPage /></Lazy>} />
        <Route path="/clientes/:clientId/:tab?" element={<Lazy><ClientWorkspacePage /></Lazy>} />
        <Route path="/admin" element={<Lazy><AdminPage /></Lazy>} />
        <Route path="/biblioteca" element={<Lazy><LibraryPage /></Lazy>} />
        <Route path="/indicadores" element={<Lazy><IndicadoresPage /></Lazy>} />
        <Route path="/playbooks" element={<Lazy><PlaybooksPage /></Lazy>} />
        <Route path="/playbooks/:slug" element={<Lazy><PlaybooksPage /></Lazy>} />
        <Route path="/conteudo-vesto" element={<Lazy><ContentPage clientId={null} title="Conteúdo Vesto" /></Lazy>} />
        <Route path="/login" element={<Navigate to="/meu-dia" replace />} />
        <Route path="*" element={<Navigate to="/meu-dia" replace />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AuthGate />
      </AuthProvider>
    </BrowserRouter>
  );
}
