import { lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { AuthProvider, useAuth } from "./features/auth/AuthProvider.jsx";
import LoginScreen from "./features/auth/LoginScreen.jsx";
import ChangePasswordScreen from "./features/auth/ChangePasswordScreen.jsx";
import AppShell from "./features/layout/AppShell.jsx";
import { T } from "./theme.js";

const MyDayPage = lazy(() => import("./features/my-day/MyDayPage.jsx"));
const GeneralPanelPage = lazy(() => import("./features/general-panel/GeneralPanelPage.jsx"));
const BoardsListPage = lazy(() =>
  import("./features/boards/BoardsPage.jsx").then((m) => ({ default: m.BoardsListPage })),
);
const BoardDetailPage = lazy(() =>
  import("./features/boards/BoardsPage.jsx").then((m) => ({ default: m.BoardDetailPage })),
);
const ClientsListPage = lazy(() =>
  import("./features/clients/ClientsPage.jsx").then((m) => ({ default: m.ClientsListPage })),
);
const ClientWorkspacePage = lazy(() =>
  import("./features/clients/ClientsPage.jsx").then((m) => ({ default: m.ClientWorkspacePage })),
);
const AdminPage = lazy(() => import("./features/admin/AdminPage.jsx"));
const ClientPortalPage = lazy(() => import("./features/client-portal/ClientPortalPage.jsx"));
const LibraryPage = lazy(() => import("./features/library/LibraryPage.jsx"));
const IndicadoresPage = lazy(() => import("./features/indicators/IndicadoresPage.jsx"));
const PlaybooksPage = lazy(() => import("./features/playbooks/PlaybooksPage.jsx"));
const ContentPage = lazy(() => import("./features/content/ContentPage.jsx"));

function PageLoader() {
  return (
    <div style={{ flex: 1, minHeight: 240, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <Loader2 size={22} style={{ color: T.gold, animation: "spin 0.8s linear infinite" }} />
    </div>
  );
}

function Lazy({ children }) {
  return <Suspense fallback={<PageLoader />}>{children}</Suspense>;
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
