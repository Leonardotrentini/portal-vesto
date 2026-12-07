import { useEffect, useMemo, useState } from "react";
import { Navigate } from "react-router-dom";
import { T, FONT } from "../../theme.js";
import { Btn, Input, Select, Modal, panelStyle, sectionLabel } from "../../components/ui/index.jsx";
import { useAuth } from "../auth/AuthProvider.jsx";
import { listAllProfiles } from "../../lib/api/profiles.js";
import { createUser, resetPassword, setActive, updateProfile } from "../../lib/api/adminUsers.js";
import { getAppSettings, updateAppSettings, getIntegrationSettings, updateIntegrationSettings } from "../../lib/api/settings.js";
import { listBoards } from "../../lib/api/boards.js";
import { toE164BR, formatPhoneBR } from "../../lib/phone.js";
import { supabase } from "../../lib/supabase.js";
import { listClients } from "../../lib/api/clients.js";

export default function AdminPage() {
  const { isAdmin, profile } = useAuth();
  const [tab, setTab] = useState("equipe");
  const [profiles, setProfiles] = useState([]);
  const [clients, setClients] = useState([]);
  const [settings, setSettings] = useState(null);
  const [integration, setIntegration] = useState(null);
  const [outbox, setOutbox] = useState([]);
  const [boards, setBoards] = useState([]);
  const [roleFilter, setRoleFilter] = useState("");
  const [newUser, setNewUser] = useState({ name: "", email: "", role: "team", job_title: "", whatsapp: "", client_id: "" });
  const [tempPass, setTempPass] = useState(null);
  const [preview, setPreview] = useState("");
  const [waEdit, setWaEdit] = useState(null);
  const [waValue, setWaValue] = useState("");

  const load = async () => {
    const [p, c, s, i, b] = await Promise.all([
      listAllProfiles(),
      listClients(),
      getAppSettings(),
      getIntegrationSettings(),
      listBoards(),
    ]);
    setProfiles(p);
    setClients(c);
    setSettings(s);
    setIntegration(i);
    setBoards(b);
    const { data } = await supabase.from("whatsapp_outbox").select("*, recipient:profiles!recipient_id(name)").order("created_at", { ascending: false }).limit(100);
    setOutbox(data || []);
  };

  useEffect(() => { if (isAdmin) load(); }, [isAdmin]);

  if (!isAdmin) return <Navigate to="/meu-dia" replace />;

  const filtered = profiles.filter((p) => !roleFilter || p.role === roleFilter);

  const tabs = [
    ["equipe", "Equipe e acessos"],
    ["horarios", "Relatórios e horários"],
    ["whatsapp", "Integração WhatsApp"],
    ["log", "Log de mensagens"],
    ["quadros", "Quadros e templates"],
  ];

  return (
    <div style={{ flex: 1, overflow: "auto", padding: 28 }}>
      <h1 style={{ margin: "0 0 16px", fontFamily: FONT.serif, fontSize: 28, color: T.text }}>Administração</h1>
      <div style={{ display: "flex", gap: 8, marginBottom: 20, flexWrap: "wrap" }}>
        {tabs.map(([id, label]) => (
          <button key={id} type="button" onClick={() => setTab(id)} style={{ padding: "7px 12px", borderRadius: 99, border: `1px solid ${tab === id ? T.goldBorder : T.border}`, background: tab === id ? T.goldDim : "transparent", color: tab === id ? T.gold : T.textMuted, cursor: "pointer", fontSize: 12 }}>{label}</button>
        ))}
      </div>

      {tab === "equipe" && (
        <div>
          <div style={{ ...panelStyle, marginBottom: 16 }}>
            <p style={sectionLabel}>Novo acesso</p>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <Input label="Nome" value={newUser.name} onChange={(v) => setNewUser((u) => ({ ...u, name: v }))} />
              <Input label="E-mail" value={newUser.email} onChange={(v) => setNewUser((u) => ({ ...u, email: v }))} />
              <Select label="Papel" value={newUser.role} onChange={(v) => setNewUser((u) => ({ ...u, role: v }))} options={[{ value: "admin", label: "Admin" }, { value: "team", label: "Equipe" }, { value: "client", label: "Cliente" }]} />
              <Input label="Cargo" value={newUser.job_title} onChange={(v) => setNewUser((u) => ({ ...u, job_title: v }))} />
              <Input label="WhatsApp" value={newUser.whatsapp} onChange={(v) => setNewUser((u) => ({ ...u, whatsapp: v }))} placeholder="(47) 99999-9999" />
              {newUser.role === "client" && (
                <Select label="Cliente" value={newUser.client_id} onChange={(v) => setNewUser((u) => ({ ...u, client_id: v }))} options={[{ value: "", label: "—" }, ...clients.map((c) => ({ value: c.id, label: c.company }))]} />
              )}
            </div>
            <Btn style={{ marginTop: 12 }} onClick={async () => {
              const res = await createUser({
                ...newUser,
                whatsapp: toE164BR(newUser.whatsapp),
                client_id: newUser.role === "client" ? newUser.client_id : null,
              });
              setTempPass(res);
              setNewUser({ name: "", email: "", role: "team", job_title: "", whatsapp: "", client_id: "" });
              load();
            }}>Criar acesso</Btn>
          </div>

          <Select label="Filtrar papel" value={roleFilter} onChange={setRoleFilter} options={[{ value: "", label: "Todos" }, { value: "admin", label: "Admin" }, { value: "team", label: "Equipe" }, { value: "client", label: "Cliente" }]} />
          <div style={{ ...panelStyle, marginTop: 12, padding: 0 }}>
            {filtered.map((p) => (
              <div key={p.id} style={{ display: "grid", gridTemplateColumns: "1.2fr 1.4fr 80px 1fr 1fr auto", gap: 8, padding: "12px 14px", borderBottom: `1px solid ${T.border}`, fontSize: 12, color: T.text, alignItems: "center" }}>
                <span>{p.name}</span>
                <span style={{ color: T.textMuted }}>{p.email}</span>
                <span>{p.role}</span>
                <span>{p.job_title || "—"}</span>
                <span>{p.whatsapp ? formatPhoneBR(p.whatsapp) : "—"}</span>
                <div style={{ display: "flex", gap: 6 }}>
                  <Btn size="sm" variant="outline" onClick={() => { setWaEdit(p); setWaValue(p.whatsapp ? formatPhoneBR(p.whatsapp) : ""); }}>WhatsApp</Btn>
                  <Btn size="sm" variant="outline" onClick={async () => {
                    const res = await resetPassword({ user_id: p.id });
                    setTempPass(res);
                  }}>Senha</Btn>
                  <Btn size="sm" variant="outline" onClick={async () => {
                    await setActive({ user_id: p.id, active: !p.active });
                    load();
                  }}>{p.active ? "Desativar" : "Ativar"}</Btn>
                  <Btn size="sm" variant="ghost" onClick={async () => {
                    if (!p.whatsapp) return;
                    await supabase.from("whatsapp_outbox").insert({
                      recipient_id: p.id,
                      to_number: p.whatsapp,
                      message: `Teste Portal Vesto — ${new Date().toLocaleString("pt-BR")}`,
                      kind: "test",
                      dedupe_key: `test:${p.id}:${Date.now()}`,
                    });
                    load();
                  }}>Teste WA</Btn>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "horarios" && settings && (
        <div style={panelStyle}>
          <Input label="Relatório manhã" type="time" value={String(settings.morning_report_time).slice(0, 5)} onChange={(v) => setSettings((s) => ({ ...s, morning_report_time: v }))} />
          <div style={{ height: 10 }} />
          <Input label="Fechamento" type="time" value={String(settings.closing_report_time).slice(0, 5)} onChange={(v) => setSettings((s) => ({ ...s, closing_report_time: v }))} />
          <div style={{ height: 10 }} />
          <Input label="URL base do portal" value={settings.portal_base_url || ""} onChange={(v) => setSettings((s) => ({ ...s, portal_base_url: v }))} />
          <div style={{ height: 10 }} />
          <label style={{ display: "flex", gap: 8, color: T.textSec, fontSize: 13 }}>
            <input type="checkbox" checked={Boolean(settings.team_can_see_general_panel)} onChange={(e) => setSettings((s) => ({ ...s, team_can_see_general_panel: e.target.checked }))} />
            Equipe pode ver o painel geral
          </label>
          <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
            <Btn onClick={() => updateAppSettings(settings).then(load)}>Salvar</Btn>
            <Btn variant="outline" onClick={() => setPreview(`☀️ Prévia manhã — ${new Date().toLocaleDateString("pt-BR")}\n\nEquipe hoje: (gere via Edge Function daily-reports)\n🔗 ${settings.portal_base_url}/painel-geral`)}>Pré-visualizar manhã</Btn>
            <Btn variant="outline" onClick={() => setPreview(`🌙 Prévia fechamento — ${new Date().toLocaleDateString("pt-BR")}\n\nConcluídas/previstas (via daily-reports)\n🔗 ${settings.portal_base_url}/painel-geral`)}>Pré-visualizar fechamento</Btn>
            <Btn variant="secondary" onClick={async () => {
              if (!profile?.whatsapp && !profile) return;
              const { data: me } = await supabase.from("profiles").select("whatsapp").eq("id", profile.id).maybeSingle();
              if (!me?.whatsapp) {
                setPreview("Cadastre seu WhatsApp antes de enviar.");
                return;
              }
              await supabase.from("whatsapp_outbox").insert({
                recipient_id: profile.id,
                to_number: me.whatsapp,
                message: preview || `Teste relatório Portal Vesto — ${new Date().toLocaleString("pt-BR")}`,
                kind: "morning_report",
                dedupe_key: `manual:${profile.id}:${Date.now()}`,
              });
              setPreview("Enfileirado para você.");
            }}>Enviar agora para mim</Btn>
          </div>
          {preview && <pre style={{ marginTop: 16, whiteSpace: "pre-wrap", color: T.textSec, fontSize: 12, background: T.bgInput, padding: 12, borderRadius: 8 }}>{preview}</pre>}
        </div>
      )}

      {tab === "whatsapp" && integration && (
        <div style={panelStyle}>
          <Select label="Provedor" value={integration.whatsapp_provider} onChange={(v) => setIntegration((i) => ({ ...i, whatsapp_provider: v }))} options={[
            { value: "evolution", label: "Evolution API" },
            { value: "zapi", label: "Z-API" },
            { value: "webhook", label: "Webhook" },
            { value: "disabled", label: "Desativado" },
          ]} />
          <div style={{ height: 10 }} />
          <label style={{ display: "flex", gap: 8, color: T.textSec, fontSize: 13 }}>
            <input type="checkbox" checked={Boolean(integration.whatsapp_enabled)} onChange={(e) => setIntegration((i) => ({ ...i, whatsapp_enabled: e.target.checked }))} />
            WhatsApp ativo
          </label>
          <div style={{ height: 10 }} />
          <Input label="Config JSON (substitua segredos ao editar)" textarea value={JSON.stringify(integration.whatsapp_config || {}, null, 2)} onChange={(v) => {
            try { setIntegration((i) => ({ ...i, whatsapp_config: JSON.parse(v) })); } catch {}
          }} />
          <Btn style={{ marginTop: 12 }} onClick={() => updateIntegrationSettings(integration).then(load)}>Salvar integração</Btn>
        </div>
      )}

      {tab === "log" && (
        <div style={panelStyle}>
          {outbox.map((row) => (
            <div key={row.id} style={{ display: "grid", gridTemplateColumns: "140px 1fr 100px 80px 1fr auto", gap: 8, fontSize: 11, color: T.textSec, padding: "8px 0", borderBottom: `1px solid ${T.border}` }}>
              <span>{new Date(row.created_at).toLocaleString("pt-BR")}</span>
              <span>{row.recipient?.name || row.to_number}</span>
              <span>{row.kind}</span>
              <span style={{ color: row.status === "failed" ? T.danger : T.text }}>{row.status}</span>
              <span>{row.last_error || "—"}</span>
              {row.status === "failed" && (
                <Btn size="sm" variant="outline" onClick={async () => {
                  await supabase.from("whatsapp_outbox").update({ status: "pending", attempts: 0, scheduled_for: new Date().toISOString() }).eq("id", row.id);
                  load();
                }}>Reenviar</Btn>
              )}
            </div>
          ))}
        </div>
      )}

      {tab === "quadros" && (
        <div style={panelStyle}>
          {boards.map((b) => (
            <div key={b.id} style={{ padding: "8px 0", borderBottom: `1px solid ${T.border}`, color: T.text, fontSize: 13 }}>
              {b.name} · <span style={{ color: T.textMuted }}>{b.kind} · {b.visibility} · {b.archived ? "arquivado" : "ativo"}</span>
            </div>
          ))}
        </div>
      )}

      <Modal open={Boolean(tempPass)} onClose={() => setTempPass(null)} title="Senha temporária" footer={<Btn onClick={() => navigator.clipboard.writeText(`Seu acesso ao Portal Vesto:\n${tempPass.email}\nSenha: ${tempPass.temporary_password}\n${settings?.portal_base_url || ""}/login`)}>Copiar mensagem</Btn>}>
        {tempPass && (
          <div>
            <p style={{ color: T.textSec }}>Mostre apenas uma vez:</p>
            <p style={{ color: T.gold }}>{tempPass.email}</p>
            <p style={{ fontSize: 18, color: T.text }}>{tempPass.temporary_password}</p>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(waEdit)}
        onClose={() => setWaEdit(null)}
        title={`WhatsApp — ${waEdit?.name || ""}`}
        footer={
          <>
            <Btn variant="secondary" onClick={() => setWaEdit(null)}>Cancelar</Btn>
            <Btn onClick={async () => {
              await updateProfile({ user_id: waEdit.id, whatsapp: toE164BR(waValue) });
              setWaEdit(null);
              load();
            }}>Salvar</Btn>
          </>
        }
      >
        <Input label="Número" value={waValue} onChange={setWaValue} placeholder="(47) 99999-9999" />
      </Modal>
    </div>
  );
}
