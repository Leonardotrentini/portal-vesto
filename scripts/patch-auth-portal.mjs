import fs from "fs";

const path = "src/features/portal/PortalApp.jsx";
let s = fs.readFileSync(path, "utf8");

if (!s.includes("useAuth")) {
  s = s.replace(
    'import { useNavigate, useParams, useSearchParams, useLocation, Navigate, Routes, Route, Outlet } from "react-router-dom";',
    `import { useNavigate, useParams, useSearchParams, useLocation, Navigate } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider.jsx";`
  );
}

// Replace PortalApp function beginning to use Auth profile
s = s.replace(
  /export default function PortalApp\(\) \{\n  const navigate = useNavigate\(\);\n  const location = useLocation\(\);\n  const \[searchParams, setSearchParams\] = useSearchParams\(\);\n  const itemId = searchParams.get\("item"\);\n\n  const \[loading, setLoading\] = useState\(true\);\n  const \[data, setData\] = useState\(emptyData\(\)\);\n  const \[auth, setAuth\] = useState\(null\);/,
  `export default function PortalApp() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const itemId = searchParams.get("item");
  const { profile, signOut, isClient, isStaff, isAdmin } = useAuth();

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(emptyData());
  const auth = profile ? {
    role: profile.role === "client" ? "client" : "admin",
    adminId: profile.role === "client" ? null : (profile.email?.startsWith("raul") ? "admin-raul" : "admin-leo"),
    adminName: profile.name,
    adminEmail: profile.email,
    clientId: profile.client_id,
    profileId: profile.id,
    staffRole: profile.role,
  } : null;`
);

// Remove handleLogin block usage for setting auth — keep function but unused or remove login screen branch
s = s.replace(
  /const handleLogin = \(email, password\) => \{[\s\S]*?return false;\n  \};/,
  `const handleLogin = () => false;`
);

s = s.replace(
  /const handleLogout = \(\) => \{\n    setAuth\(null\);\n    navigate\("\/login", \{ replace: true \}\);\n  \};/,
  `const handleLogout = async () => { await signOut(); navigate("/login", { replace: true }); };`
);

s = s.replace(
  /const handleSaveAdminName = \(name\) => \{\n    if \(!auth\?\.adminId\) return;\n    const admins = \(data\.admins \|\| DEFAULT_ADMINS\)\.map\(a => a\.id === auth\.adminId \? \{ \.\.\.a, name \} : a\);\n    persist\(\{ \.\.\.data, admins, adminName: name \}\);\n    setAuth\(prev => \(\{ \.\.\.prev, adminName: name \}\)\);\n  \};/,
  `const handleSaveAdminName = (name) => {
    if (!auth?.adminId) return;
    const admins = (data.admins || DEFAULT_ADMINS).map(a => a.id === auth.adminId ? { ...a, name } : a);
    persist({ ...data, admins, adminName: name });
  };`
);

// Replace unauthenticated branch — parent AuthGate already handles login
s = s.replace(
  /if \(!auth\) \{\n    if \(location\.pathname !== "\/login"\) return <Navigate to="\/login" replace \/>;\n    return <LoginScreen onLogin=\{handleLogin\} \/>;\n  \}/,
  `if (!auth) return <Navigate to="/login" replace />;`
);

// Client role from profile
s = s.replace(
  /if \(auth\.role === "client"\) \{/,
  `if (auth.role === "client" || isClient) {`
);

// Fix client id source
s = s.replace(
  /const client = data\.clients\[auth\.clientId\];\n    if \(!client\) return <LoginScreen onLogin=\{handleLogin\} \/>;/,
  `const client = data.clients[auth.clientId] || Object.values(data.clients || {}).find(c => c.email?.toLowerCase() === profile?.email?.toLowerCase());
    if (!client) return <div style={{ padding: 40, color: T.text }}>Cliente não encontrado nos dados locais. Rode a migração v3.</div>;`
);

fs.writeFileSync(path, s);
console.log("PortalApp auth patched");
