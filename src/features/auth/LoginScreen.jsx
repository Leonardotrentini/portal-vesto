import { useState } from "react";
import { Mail, Lock, Eye, EyeOff } from "lucide-react";
import { T, FONT, LOGO_URL } from "../../theme.js";
import { Btn, GoldLine, Input } from "../../components/ui/index.jsx";
import { useAuth } from "./AuthProvider.jsx";

export default function LoginScreen() {
  const { signIn, resetPasswordForEmail, configured } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);

  const onSubmit = async () => {
    setError("");
    setInfo("");
    if (!email || !password) {
      setError("Preencha todos os campos");
      return;
    }
    if (!configured) {
      setError("Supabase não configurado neste ambiente");
      return;
    }
    setBusy(true);
    try {
      await signIn(email, password);
    } catch (e) {
      setError(e.message === "Invalid login credentials" ? "E-mail ou senha incorretos" : (e.message || "Falha no login"));
    } finally {
      setBusy(false);
    }
  };

  const onForgot = async () => {
    setError("");
    setInfo("");
    if (!email) {
      setError("Informe o e-mail para recuperar a senha");
      return;
    }
    setBusy(true);
    try {
      await resetPasswordForEmail(email);
      setInfo("Se o e-mail existir, enviamos o link de recuperação.");
    } catch (e) {
      setError(e.message || "Não foi possível enviar o e-mail");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ minHeight: "100vh", background: `radial-gradient(ellipse at 50% 30%, #143d2a 0%, ${T.bg} 60%, #061a10 100%)`, display: "flex", alignItems: "center", justifyContent: "center", padding: 16, position: "relative", overflow: "hidden" }}>
      <div style={{ position: "absolute", top: 0, left: "50%", transform: "translateX(-50%)", width: 1, height: "25vh", background: `linear-gradient(to bottom, transparent, ${T.gold}22, transparent)` }} />
      <div style={{ width: "100%", maxWidth: 380, position: "relative" }}>
        <div style={{ textAlign: "center", marginBottom: 40 }}>
          <img src={LOGO_URL} alt="Vesto Co." style={{ width: 220, height: "auto", margin: "0 auto 24px", display: "block", filter: "drop-shadow(0 4px 16px rgba(196,169,98,.12))" }} />
          <GoldLine w={80} />
          <p style={{ color: T.goldMuted, fontSize: 10, letterSpacing: ".18em", fontWeight: 500, margin: "14px 0 0" }}>PORTAL DE ACOMPANHAMENTO</p>
        </div>
        <div style={{ background: `${T.bgElevated}cc`, backdropFilter: "blur(16px)", border: `1px solid ${T.goldBorder}`, borderRadius: 14, padding: "32px 28px", boxShadow: "0 16px 48px rgba(0,0,0,.35)" }}>
          <div
            style={{ display: "flex", flexDirection: "column", gap: 16 }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onSubmit(); } }}
          >
            <Input label="E-mail" value={email} onChange={(v) => { setEmail(v); setError(""); }} placeholder="seu@email.com" type="email" icon={Mail} />
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <label style={{ fontSize: 11, color: T.textMuted, fontWeight: 500, textTransform: "uppercase", letterSpacing: ".06em" }}>Senha</label>
              <div style={{ position: "relative" }}>
                <Lock size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: T.textMuted }} />
                <input
                  type={showPass ? "text" : "password"}
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); setError(""); }}
                  placeholder="Sua senha"
                  style={{ width: "100%", background: T.bgInput, border: `1px solid ${T.border}`, borderRadius: 8, padding: "8px 12px", paddingLeft: 34, paddingRight: 36, fontSize: 13, color: T.text, outline: "none", fontFamily: FONT.sans }}
                />
                <button type="button" onClick={() => setShowPass(!showPass)} style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", color: T.textMuted, cursor: "pointer" }}>
                  {showPass ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>
            {error && <p style={{ margin: 0, fontSize: 12, color: T.danger }}>{error}</p>}
            {info && <p style={{ margin: 0, fontSize: 12, color: T.success }}>{info}</p>}
            <Btn onClick={onSubmit} disabled={busy} style={{ width: "100%" }}>{busy ? "Entrando..." : "Entrar"}</Btn>
            <button type="button" onClick={onForgot} disabled={busy} style={{ background: "none", border: "none", color: T.goldMuted, fontSize: 12, cursor: "pointer", textAlign: "center" }}>
              Esqueci minha senha
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
