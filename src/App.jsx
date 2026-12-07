import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { AuthProvider, useAuth } from "./features/auth/AuthProvider.jsx";
import LoginScreen from "./features/auth/LoginScreen.jsx";
import ChangePasswordScreen from "./features/auth/ChangePasswordScreen.jsx";
import AppShell from "./features/layout/AppShell.jsx";
import MyDayPage from "./features/my-day/MyDayPage.jsx";
import GeneralPanelPage from "./features/general-panel/GeneralPanelPage.jsx";
import BoardsListPage, { BoardDetailPage } from "./features/boards/BoardsPage.jsx";
import { ClientsListPage, ClientWorkspacePage } from "./features/clients/ClientsPage.jsx";
import AdminPage from "./features/admin/AdminPage.jsx";
import ClientPortalPage from "./features/client-portal/ClientPortalPage.jsx";
import LibraryPage from "./features/library/LibraryPage.jsx";
import IndicadoresPage from "./features/indicators/IndicadoresPage.jsx";
import PlaybooksPage from "./features/playbooks/PlaybooksPage.jsx";
import ContentPage from "./features/content/ContentPage.jsx";
import { T } from "./theme.js";

function RootRedirect() {
  const { isClient } = useAuth();
  return <Navigate to={isClient ? "/portal" : "/meu-dia"} replace />;
}

function AuthGate() {
  const { loading, session, profile, isClient, isStaff } = useAuth();

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", background: T.bg, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <Loader2 size={24} style={{ color: T.gold, animation: "spin 1s linear infinite" }} />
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
          <Route path="/portal" element={<ClientPortalPage />} />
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
        <Route path="/meu-dia" element={<MyDayPage />} />
        <Route path="/painel-geral" element={<GeneralPanelPage />} />
        <Route path="/quadros" element={<BoardsListPage />} />
        <Route path="/quadros/:boardId" element={<BoardDetailPage />} />
        <Route path="/clientes" element={<ClientsListPage />} />
        <Route path="/clientes/:clientId/:tab?" element={<ClientWorkspacePage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="/biblioteca" element={<LibraryPage />} />
        <Route path="/indicadores" element={<IndicadoresPage />} />
        <Route path="/playbooks" element={<PlaybooksPage />} />
        <Route path="/playbooks/:slug" element={<PlaybooksPage />} />
        <Route path="/conteudo-vesto" element={<ContentPage clientId={null} title="Conteúdo Vesto" />} />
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
