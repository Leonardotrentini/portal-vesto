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
import RaioxAdminPanel from "../raiox/RaioxAdminPanel.jsx";
import RotinaContasAdminPanel from "./RotinaContasAdminPanel.jsx";
import { getAiMonthlyUsage, invokeAi } from "../../lib/api/ai.js";
import { listLegacyCredentials, rotateLegacyCredentials } from "../../lib/api/adminUsers.js";
import { listIndicatorGoals, upsertIndicatorGoal } from "../../lib/api/indicators.js";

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
  const [aiUsage, setAiUsage] = useState(null);
  const [aiTestOut, setAiTestOut] = useState("");
  const [aiTesting, setAiTesting] = useState(false);
  const [aiModel, setAiModel] = useState("gpt-4o-mini");
  const [legacyOnly, setLegacyOnly] = useState(false);
  const [legacyUsers, setLegacyUsers] = useState([]);
  const [rotateResult, setRotateResult] = useState(null);
  const [goals, setGoals] = useState([]);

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
    setAiModel(i?.ai_config?.model || "gpt-4o-mini");
    setBoards(b);
    const usage = await getAiMonthlyUsage().catch(() => null);
    setAiUsage(usage);
    const { data } = await supabase.from("whatsapp_outbox").select("*, recipient:profiles!recipient_id(name)").order("created_at", { ascending: false }).limit(100);
    setOutbox(data || []);
  };

  useEffect(() => { if (isAdmin) load(); }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin || tab !== "equipe") return;
    listLegacyCredentials().then((r) => setLegacyUsers(r.users || [])).catch(() => setLegacyUsers([]));
  }, [isAdmin, tab]);

  useEffect(() => {
    if (!isAdmin || tab !== "metas") return;
    listIndicatorGoals().then(setGoals).catch(() => setGoals([]));
  }, [isAdmin, tab]);

  if (!isAdmin) return <Navigate to="/meu-dia" replace />;

  const legacyIds = new Set(legacyUsers.map((u) => u.id));
  const filtered = profiles.filter((p) => {
    if (legacyOnly && !legacyIds.has(p.id)) return false;
    return !roleFilter || p.role === roleFilter;
  });

  const tabs = [
    ["equipe", "Equipe e acessos"],
    ["horarios", "Relatórios e horários"],
    ["whatsapp", "Integração WhatsApp"],
    ["log", "Log de mensagens"],
    ["quadros", "Quadros e templates"],
    ["ia", "Inteligência artificial"],
    ["raiox", "Raio-X"],
    ["contas", "Rotina de contas"],
    ["metas", "Metas"],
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

          <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 8 }}>
            <Select label="Filtrar papel" value={roleFilter} onChange={setRoleFilter} options={[{ value: "", label: "Todos" }, { value: "admin", label: "Admin" }, { value: "team", label: "Equipe" }, { value: "client", label: "Cliente" }]} />
            <label style={{ display: "flex", gap: 8, alignItems: "center", color: T.textSec, fontSize: 13, marginTop: 18 }}>
              <input type="checkbox" checked={legacyOnly} onChange={(e) => setLegacyOnly(e.target.checked)} />
              Credenciais legadas ({legacyUsers.length})
            </label>
            {legacyUsers.length > 0 && (
              <Btn size="sm" variant="outline" style={{ marginTop: 18 }} onClick={async () => {
                const res = await rotateLegacyCredentials(legacyUsers.map((u) => u.id));
                setRotateResult(res.results);
                load();
                listLegacyCredentials().then((r) => setLegacyUsers(r.users || []));
              }}>Gerar novos acessos (todos legados)</Btn>
            )}
          </div>
          {rotateResult && (
            <div style={{ ...panelStyle, marginBottom: 12 }}>
              <p style={sectionLabel}>Mensagens geradas</p>
              {rotateResult.map((r) => (
                <div key={r.user_id} style={{ marginBottom: 12 }}>
                  <p style={{ margin: 0, fontSize: 12, color: T.textMuted }}>{r.email}</p>
                  <pre style={{ whiteSpace: "pre-wrap", fontSize: 12, color: T.text }}>{r.message || r.error}</pre>
                  {r.message && <Btn size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(r.message)}>Copiar</Btn>}
                </div>
              ))}
            </div>
          )}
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
          <p style={{ margin: "12px 0 0", fontSize: 12, color: T.textMuted }}>
            Remetente operacional: {integration.whatsapp_config?.from_label || "45 9906-1907"} ({integration.whatsapp_config?.from_number || "554599061907"}).
            A instância Evolution/Z-API precisa ser esse número.
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
            <Btn onClick={() => updateIntegrationSettings(integration).then(load)}>Salvar integração</Btn>
            <Btn
              variant="outline"
              onClick={async () => {
                const { data: sessionData } = await supabase.auth.getSession();
                const token = sessionData?.session?.access_token;
                const res = await fetch("/api/whatsapp-dispatch", {
                  method: "POST",
                  headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
                });
                const body = await res.json().catch(() => ({}));
                setPreview(res.ok ? `Fila: ${body.processed || 0} processados` : (body.error || "Falha no dispatch"));
                load();
              }}
            >
              Processar fila WhatsApp
            </Btn>
          </div>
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

      {tab === "ia" && integration && (
        <div style={panelStyle}>
          <p style={sectionLabel}>Configuração</p>
          <Select label="Modelo padrão" value={aiModel} onChange={setAiModel} options={[
            { value: "gpt-4o-mini", label: "gpt-4o-mini (recomendado)" },
            { value: "gpt-4o", label: "gpt-4o" },
          ]} />
          <div style={{ height: 10 }} />
          <Input label="ai_config JSON" textarea value={JSON.stringify({ ...(integration.ai_config || {}), model: aiModel }, null, 2)} onChange={(v) => {
            try {
              const parsed = JSON.parse(v);
              setAiModel(parsed.model || "gpt-4o-mini");
              setIntegration((i) => ({ ...i, ai_config: parsed }));
            } catch { /* edição parcial */ }
          }} />
          <Btn style={{ marginTop: 12 }} onClick={() => updateIntegrationSettings({ ...integration, ai_config: { ...(integration.ai_config || {}), model: aiModel } }).then(load)}>Salvar IA</Btn>

          <div style={{ marginTop: 24 }}>
            <p style={sectionLabel}>Uso no mês</p>
            {aiUsage ? (
              <p style={{ color: T.textSec, fontSize: 13 }}>
                {aiUsage.runs} execuções · {aiUsage.total_tokens.toLocaleString("pt-BR")} tokens · ~US$ {aiUsage.cost_usd.toFixed(4)}
              </p>
            ) : (
              <p style={{ color: T.textMuted, fontSize: 13 }}>Sem dados ou migração 008 pendente.</p>
            )}
          </div>

          <div style={{ marginTop: 20 }}>
            <p style={sectionLabel}>Teste rápido</p>
            <Btn variant="outline" disabled={aiTesting} onClick={async () => {
              setAiTesting(true);
              setAiTestOut("");
              try {
                const res = await invokeAi({ task: "test", prompt: "Responda em português que o teste do Portal Vesto está OK." });
                setAiTestOut(res.content || JSON.stringify(res));
                await load();
              } catch (e) {
                setAiTestOut(e.message || String(e));
              } finally {
                setAiTesting(false);
              }
            }}>{aiTesting ? "Testando…" : "Testar IA"}</Btn>
            {aiTestOut && (
              <pre style={{ marginTop: 12, whiteSpace: "pre-wrap", color: T.textSec, fontSize: 12, background: T.bgInput, padding: 12, borderRadius: 8 }}>{aiTestOut}</pre>
            )}
          </div>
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

      {tab === "raiox" && <RaioxAdminPanel />}

      {tab === "contas" && <RotinaContasAdminPanel />}

      {tab === "metas" && (
        <div style={panelStyle}>
          <p style={sectionLabel}>Metas dos indicadores</p>
          {goals.length === 0 && <p style={{ color: T.textMuted, fontSize: 13 }}>Nenhuma meta carregada (aplique a migration 013).</p>}
          {goals.map((g) => (
            <div key={g.key} style={{ display: "grid", gridTemplateColumns: "1.6fr 140px auto", gap: 10, alignItems: "end", marginBottom: 12 }}>
              <div>
                <p style={{ margin: 0, fontSize: 13, color: T.text }}>{g.label}</p>
                <p style={{ margin: "2px 0 0", fontSize: 11, color: T.textMuted }}>{g.key}{g.role_scope ? ` · ${g.role_scope}` : ""}</p>
              </div>
              <Input
                label="Meta"
                type="number"
                value={String(g.target ?? "")}
                onChange={(v) => setGoals((all) => all.map((x) => (x.key === g.key ? { ...x, target: Number(v) } : x)))}
              />
              <Btn
                size="sm"
                onClick={async () => {
                  const saved = await upsertIndicatorGoal(g.key, { label: g.label, target: Number(g.target), role_scope: g.role_scope || null });
                  setGoals((all) => all.map((x) => (x.key === g.key ? saved : x)));
                }}
              >
                Salvar
              </Btn>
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
