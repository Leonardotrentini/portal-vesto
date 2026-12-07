import { useState } from "react";
import { Lock, Eye, EyeOff } from "lucide-react";
import { T, FONT, LOGO_URL } from "../../theme.js";
import { Btn, GoldLine, Input } from "../../components/ui/index.jsx";
import { useAuth } from "./AuthProvider.jsx";

export default function ChangePasswordScreen() {
  const { updatePassword, profile, signOut } = useAuth();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    setError("");
    if (password.length < 8) {
      setError("A senha deve ter pelo menos 8 caracteres");
      return;
    }
    if (password !== confirm) {
      setError("As senhas não coincidem");
      return;
    }
    setSaving(true);
    try {
      await updatePassword(password);
    } catch (e) {
      setError(e.message || "Não foi possível atualizar a senha");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ minHeight: "100vh", background: `radial-gradient(ellipse at 50% 30%, #143d2a 0%, ${T.bg} 60%, #061a10 100%)`, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ width: "100%", maxWidth: 400 }}>
        <div style={{ textAlign: "center", marginBottom: 32 }}>
          <img src={LOGO_URL} alt="Vesto Co." style={{ width: 180, height: "auto", margin: "0 auto 20px", display: "block" }} />
          <GoldLine w={80} />
          <p style={{ color: T.goldMuted, fontSize: 10, letterSpacing: ".18em", fontWeight: 500, margin: "14px 0 0" }}>DEFINA SUA NOVA SENHA</p>
        </div>
        <div style={{ background: `${T.bgElevated}cc`, border: `1px solid ${T.goldBorder}`, borderRadius: 14, padding: "28px 24px" }}>
          <p style={{ margin: "0 0 16px", fontSize: 13, color: T.textSec, lineHeight: 1.5 }}>
            Olá{profile?.name ? `, ${profile.name}` : ""}. Por segurança, troque a senha temporária antes de continuar.
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <label style={{ fontSize: 11, color: T.textMuted, fontWeight: 500, textTransform: "uppercase", letterSpacing: ".06em" }}>Nova senha</label>
              <div style={{ position: "relative" }}>
                <Lock size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: T.textMuted }} />
                <input
                  type={show ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 8 caracteres"
                  style={{ width: "100%", background: T.bgInput, border: `1px solid ${T.border}`, borderRadius: 8, padding: "8px 12px", paddingLeft: 34, paddingRight: 36, fontSize: 13, color: T.text, outline: "none", fontFamily: FONT.sans }}
                />
                <button type="button" onClick={() => setShow((v) => !v)} style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", color: T.textMuted, cursor: "pointer" }}>
                  {show ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>
            <Input label="Confirmar senha" value={confirm} onChange={setConfirm} type={show ? "text" : "password"} placeholder="Repita a senha" />
            {error && <p style={{ margin: 0, fontSize: 12, color: T.danger }}>{error}</p>}
            <Btn onClick={submit} disabled={saving} style={{ width: "100%" }}>{saving ? "Salvando..." : "Salvar nova senha"}</Btn>
            <Btn variant="ghost" size="sm" onClick={signOut} style={{ width: "100%" }}>Sair</Btn>
          </div>
        </div>
      </div>
    </div>
  );
}
