import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { AuthProvider, useAuth } from "./features/auth/AuthProvider.jsx";
import LoginScreen from "./features/auth/LoginScreen.jsx";
import ChangePasswordScreen from "./features/auth/ChangePasswordScreen.jsx";
import PortalApp from "./features/portal/PortalApp.jsx";
import { T } from "./theme.js";

function AuthGate() {
  const { loading, session, profile } = useAuth();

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

  // PortalApp (legado JSON) continua até a Etapa 4; já autenticado via Supabase Auth.
  return <PortalApp />;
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
