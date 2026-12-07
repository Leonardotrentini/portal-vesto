import { useEffect, useState } from "react";
import { T } from "../../theme.js";
import { Btn, Input, panelStyle, sectionLabel } from "../../components/ui/index.jsx";
import { getIntegrationSettings, updateIntegrationSettings } from "../../lib/api/settings.js";
import { listAnomalyRules, updateAnomalyRule, maskMetaToken, invokeAccountsScan, testMetaToken } from "../../lib/api/accountsScan.js";

export default function RotinaContasAdminPanel() {
  const [rules, setRules] = useState([]);
  const [integration, setIntegration] = useState(null);
  const [tokenInput, setTokenInput] = useState("");
  const [testActId, setTestActId] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const [r, i] = await Promise.all([listAnomalyRules(), getIntegrationSettings()]);
    setRules(r);
    setIntegration(i);
  };

  useEffect(() => { load(); }, []);

  const meta = integration?.meta_config || {};
  const masked = maskMetaToken(meta.system_user_token);

  return (
    <div>
      <div style={{ ...panelStyle, marginBottom: 16 }}>
        <p style={sectionLabel}>Meta Ads (Graph API {meta.api_version || "v21.0"})</p>
        <p style={{ fontSize: 12, color: T.textMuted, margin: "0 0 10px" }}>
          Token armazenado no servidor; aqui só exibimos mascarado. Cole um novo token para substituir.
        </p>
        <Input label="Token atual" value={masked || "—"} onChange={() => {}} disabled />
        <div style={{ height: 8 }} />
        <Input label="Novo system user token" value={tokenInput} onChange={setTokenInput} placeholder="EAA…" />
        <div style={{ height: 8 }} />
        <Input label="ID conta para teste (act_…)" value={testActId} onChange={setTestActId} placeholder="act_123456789" />
        <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
          <Btn onClick={async () => {
            const next = { ...(integration || {}), meta_config: { ...meta, api_version: meta.api_version || "v21.0" } };
            if (tokenInput.trim()) next.meta_config.system_user_token = tokenInput.trim();
            await updateIntegrationSettings(next);
            setTokenInput("");
            setMsg("Configuração salva.");
            load();
          }}>Salvar Meta</Btn>
          <Btn variant="outline" disabled={busy || !testActId.trim()} onClick={async () => {
            setBusy(true);
            setMsg("");
            try {
              await testMetaToken(testActId.trim());
              setMsg("Token OK — conta acessível.");
            } catch (e) {
              setMsg(e.message || String(e));
            } finally {
              setBusy(false);
            }
          }}>Testar token</Btn>
          <Btn variant="secondary" disabled={busy} onClick={async () => {
            setBusy(true);
            setMsg("");
            try {
              const res = await invokeAccountsScan({});
              setMsg(`Scan: ${res.scanned ?? 0} clientes · ${JSON.stringify(res.results?.slice?.(0, 3) || res)}`);
            } catch (e) {
              setMsg(e.message || String(e));
            } finally {
              setBusy(false);
            }
          }}>Rodar scan agora</Btn>
        </div>
        {msg && <p style={{ marginTop: 12, fontSize: 13, color: T.textSec }}>{msg}</p>}
      </div>

      <div style={panelStyle}>
        <p style={sectionLabel}>Regras de anomalia</p>
        {rules.map((rule) => (
          <div key={rule.id} style={{ borderBottom: `1px solid ${T.border}`, padding: "12px 0" }}>
            <motionRow rule={rule} onSave={async (patch) => {
              await updateAnomalyRule(rule.id, patch);
              load();
            }} />
          </div>
        ))}
      </div>
    </div>
  );
}

function motionRow({ rule, onSave }) {
  const [params, setParams] = useState(JSON.stringify(rule.params || {}, null, 2));
  const [active, setActive] = useState(rule.active);
  return (
    <div>
      <p style={{ margin: 0, fontSize: 14, color: T.text, fontWeight: 600 }}>{rule.label}</p>
      <p style={{ margin: "4px 0 8px", fontSize: 11, color: T.textMuted }}>{rule.key} · {rule.severity}</p>
      <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, color: T.textSec, marginBottom: 8 }}>
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
        Ativa
      </label>
      <Input label="params (JSON)" textarea value={params} onChange={setParams} />
      <Btn size="sm" style={{ marginTop: 8 }} onClick={async () => {
        let parsed = rule.params;
        try { parsed = JSON.parse(params); } catch { alert("JSON inválido"); return; }
        await onSave({ active, params: parsed });
      }}>Salvar regra</Btn>
    </div>
  );
}