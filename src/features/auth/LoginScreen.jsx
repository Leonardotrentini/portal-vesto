import { useState } from "react";
import { Mail, Lock, Eye, EyeOff } from "lucide-react";
import { T, FONT, LOGO_URL, ambientBg } from "../../theme.js";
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
    <div
      style={{
        minHeight: "100vh",
        ...ambientBg,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
        position: "relative",
        overflow: "hidden",
      }}
    >
      <div className="vesto-noise" />
      <div
        style={{
          position: "absolute",
          top: 0,
          left: "50%",
          transform: "translateX(-50%)",
          width: 1,
          height: "28vh",
          background: `linear-gradient(to bottom, transparent, ${T.gold}28, transparent)`,
        }}
      />

      <div className="vesto-enter" style={{ width: "100%", maxWidth: 400, position: "relative", zIndex: 1 }}>
        <div style={{ textAlign: "center", marginBottom: 36 }}>
          <img
            src={LOGO_URL}
            alt="Vesto Co."
            style={{
              width: "min(240px, 70vw)",
              height: "auto",
              margin: "0 auto 22px",
              display: "block",
              filter: "drop-shadow(0 8px 28px rgba(196,169,98,.16))",
            }}
          />
          <GoldLine w={88} />
          <p
            style={{
              color: T.goldMuted,
              fontSize: 10,
              letterSpacing: ".22em",
              fontWeight: 600,
              margin: "16px 0 0",
              fontFamily: FONT.sans,
            }}
          >
            PORTAL DE ACOMPANHAMENTO
          </p>
        </div>

        <div
          style={{
            background: `linear-gradient(165deg, rgba(18,46,32,0.88) 0%, rgba(12,36,24,0.92) 100%)`,
            backdropFilter: "blur(20px)",
            WebkitBackdropFilter: "blur(20px)",
            border: `1px solid ${T.goldBorder}`,
            borderRadius: T.radius.lg,
            padding: "30px 26px",
            boxShadow: `${T.shadow.lift}, ${T.shadow.gold}`,
          }}
        >
          <div
            style={{ display: "flex", flexDirection: "column", gap: 16 }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onSubmit();
              }
            }}
          >
            <Input
              label="E-mail"
              value={email}
              onChange={(v) => {
                setEmail(v);
                setError("");
              }}
              placeholder="seu@email.com"
              type="email"
              icon={Mail}
            />
            <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
              <label
                style={{
                  fontSize: 10,
                  color: T.goldMuted,
                  fontWeight: 600,
                  textTransform: "uppercase",
                  letterSpacing: ".12em",
                }}
              >
                Senha
              </label>
              <div style={{ position: "relative" }}>
                <Lock
                  size={14}
                  style={{
                    position: "absolute",
                    left: 12,
                    top: "50%",
                    transform: "translateY(-50%)",
                    color: T.textMuted,
                  }}
                />
                <input
                  type={showPass ? "text" : "password"}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError("");
                  }}
                  placeholder="Sua senha"
                  style={{
                    width: "100%",
                    background: T.bgInput,
                    border: `1px solid ${T.border}`,
                    borderRadius: T.radius.sm,
                    padding: "10px 40px 10px 38px",
                    fontSize: 13,
                    color: T.text,
                    outline: "none",
                    fontFamily: FONT.sans,
                    boxShadow: T.shadow.inset,
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPass(!showPass)}
                  style={{
                    position: "absolute",
                    right: 10,
                    top: "50%",
                    transform: "translateY(-50%)",
                    background: "none",
                    border: "none",
                    color: T.textMuted,
                    cursor: "pointer",
                    display: "flex",
                  }}
                >
                  {showPass ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>
            {error && <p style={{ margin: 0, fontSize: 12, color: T.danger }}>{error}</p>}
            {info && <p style={{ margin: 0, fontSize: 12, color: T.success }}>{info}</p>}
            <Btn onClick={onSubmit} disabled={busy} style={{ width: "100%", marginTop: 4 }}>
              {busy ? "Entrando…" : "Entrar"}
            </Btn>
            <button
              type="button"
              onClick={onForgot}
              disabled={busy}
              style={{
                background: "none",
                border: "none",
                color: T.goldMuted,
                fontSize: 12,
                cursor: "pointer",
                textAlign: "center",
                padding: 4,
              }}
            >
              Esqueci minha senha
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
