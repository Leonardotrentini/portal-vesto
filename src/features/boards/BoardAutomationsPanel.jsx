import { useEffect, useState } from "react";
import { Zap } from "lucide-react";
import { T, FONT } from "../../theme.js";
import { Drawer, Btn, panelStyle, sectionLabel } from "../../components/ui/index.jsx";
import { useAuth } from "../auth/AuthProvider.jsx";
import {
  listBoardAutomations,
  listBoardAutomationRuns,
  createAutomation,
  toggleAutomation,
  deleteAutomation,
  describeAutomation,
  TRIGGER_OPTS,
  ACTION_OPTS,
  RECIPIENT_OPTS,
} from "../../lib/api/automations.js";

const phraseSelect = {
  background: T.bgInput,
  border: `1px solid ${T.border}`,
  borderRadius: 8,
  padding: "8px 10px",
  fontSize: 13,
  color: T.text,
  fontFamily: FONT.sans,
  maxWidth: 220,
};

export default function BoardAutomationsPanel({ open, onClose, boardId, bundle, staff }) {
  const { profile } = useAuth();
  const [list, setList] = useState([]);
  const [runs, setRuns] = useState([]);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [triggerType, setTriggerType] = useState("status_changed");
  const [triggerStatus, setTriggerStatus] = useState("review");
  const [triggerColumnId, setTriggerColumnId] = useState("");
  const [triggerValue, setTriggerValue] = useState("");
  const [actionType, setActionType] = useState("notify");
  const [actionStatus, setActionStatus] = useState("doing");
  const [recipientMode, setRecipientMode] = useState("client_owner");
  const [recipientId, setRecipientId] = useState("");
  const [groupId, setGroupId] = useState("");
  const [commentBody, setCommentBody] = useState("");
  const [saving, setSaving] = useState(false);

  const statusOptions = bundle?.columns?.find((c) => c.system_key === "status")?.settings?.options || [];
  const customColumns = (bundle?.columns || []).filter((c) => !c.system_key);
  const groups = bundle?.groups || [];

  const reload = async () => {
    if (!boardId) return;
    const [autos, history] = await Promise.all([
      listBoardAutomations(boardId),
      listBoardAutomationRuns(boardId),
    ]);
    setList(autos);
    setRuns(history);
  };

  useEffect(() => {
    if (open) reload().catch(() => {});
  }, [open, boardId]);

  useEffect(() => {
    if (customColumns[0] && !triggerColumnId) setTriggerColumnId(customColumns[0].id);
    if (groups[0] && !groupId) setGroupId(groups[0].id);
    if (staff[0] && !recipientId) setRecipientId(staff[0].id);
  }, [customColumns, groups, staff, triggerColumnId, groupId, recipientId]);

  const buildPayload = () => {
    const trigger_config = {};
    if (triggerType === "status_changed") trigger_config.status = triggerStatus;
    if (triggerType === "column_changed") {
      trigger_config.column_id = triggerColumnId;
      trigger_config.value = triggerValue;
    }

    const action_config = {};
    if (actionType === "notify") {
      action_config.mode = recipientMode;
      if (recipientMode === "fixed") action_config.profile_id = recipientId;
      action_config.title = "Automação do quadro";
      action_config.body = "Uma tarefa atingiu a condição configurada.";
      action_config.whatsapp = true;
    }
    if (actionType === "set_status") action_config.status = actionStatus;
    if (actionType === "assign") {
      action_config.mode = recipientMode;
      action_config.assign_mode = "replace";
      if (recipientMode === "fixed") action_config.profile_id = recipientId;
    }
    if (actionType === "move_group") action_config.group_id = groupId;
    if (actionType === "add_comment") action_config.body = commentBody || "Atualização automática.";
    if (actionType === "set_due") action_config.business_days = 2;
    if (actionType === "create_recurrence") {
      action_config.rule = "daily";
      action_config.weekdays = [1, 2, 3, 4, 5];
      action_config.occurrence_title = "Cobrar acessos pendentes";
    }

    const name = describeAutomation(
      { trigger_type: triggerType, action_type: actionType, trigger_config, action_config },
      { statusOptions, columns: bundle?.columns || [], staff, groups },
    ).phrase;

    return {
      board_id: boardId,
      name,
      trigger_type: triggerType,
      trigger_config,
      action_type: actionType,
      action_config,
      active: true,
      position: list.length,
      created_by: profile?.id,
    };
  };

  const save = async () => {
    setSaving(true);
    try {
      await createAutomation(buildPayload());
      setBuilderOpen(false);
      await reload();
    } finally {
      setSaving(false);
    }
  };

  const onToggle = async (id, active) => {
    await toggleAutomation(id, !active);
    await reload();
  };

  const onDelete = async (id) => {
    await deleteAutomation(id);
    await reload();
  };

  return (
    <Drawer open={open} onClose={onClose} title="Automações" width={520}>
      <p style={{ margin: "0 0 16px", fontSize: 13, color: T.textMuted, lineHeight: 1.5 }}>
        Regras estilo Monday: quando algo acontecer no quadro, o portal executa uma ação automaticamente.
      </p>

      {!builderOpen ? (
        <Btn onClick={() => setBuilderOpen(true)} style={{ marginBottom: 20 }}>
          <Zap size={14} /> Nova automação
        </Btn>
      ) : (
        <div style={{ ...panelStyle, marginBottom: 20, padding: 16 }}>
          <p style={{ ...sectionLabel, marginTop: 0 }}>Construtor</p>
          <p style={{ margin: "0 0 12px", fontSize: 15, color: T.text, lineHeight: 1.7, fontFamily: FONT.sans }}>
            Quando{" "}
            <select value={triggerType} onChange={(e) => setTriggerType(e.target.value)} style={phraseSelect}>
              {TRIGGER_OPTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            {triggerType === "status_changed" && (
              <>
                {" "}
                <select value={triggerStatus} onChange={(e) => setTriggerStatus(e.target.value)} style={phraseSelect}>
                  {statusOptions.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                </select>
              </>
            )}
            {triggerType === "column_changed" && (
              <>
                {" "}
                <select value={triggerColumnId} onChange={(e) => setTriggerColumnId(e.target.value)} style={phraseSelect}>
                  {customColumns.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                </select>{" "}
                <input
                  value={triggerValue}
                  onChange={(e) => setTriggerValue(e.target.value)}
                  placeholder="valor"
                  style={{ ...phraseSelect, maxWidth: 120 }}
                />
              </>
            )}
            ,{" "}
            <select value={actionType} onChange={(e) => setActionType(e.target.value)} style={phraseSelect}>
              {ACTION_OPTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            {(actionType === "notify" || actionType === "assign") && (
              <>
                {" "}
                <select value={recipientMode} onChange={(e) => setRecipientMode(e.target.value)} style={phraseSelect}>
                  {RECIPIENT_OPTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
                {recipientMode === "fixed" && (
                  <>
                    {" "}
                    <select value={recipientId} onChange={(e) => setRecipientId(e.target.value)} style={phraseSelect}>
                      {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </>
                )}
              </>
            )}
            {actionType === "set_status" && (
              <>
                {" "}
                <select value={actionStatus} onChange={(e) => setActionStatus(e.target.value)} style={phraseSelect}>
                  {statusOptions.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                </select>
              </>
            )}
            {actionType === "move_group" && (
              <>
                {" "}
                <select value={groupId} onChange={(e) => setGroupId(e.target.value)} style={phraseSelect}>
                  {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
              </>
            )}
            {actionType === "add_comment" && (
              <>
                {" "}
                <input value={commentBody} onChange={(e) => setCommentBody(e.target.value)} placeholder="texto" style={{ ...phraseSelect, width: "100%", maxWidth: "none", marginTop: 8 }} />
              </>
            )}
          </p>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Btn variant="secondary" onClick={() => setBuilderOpen(false)}>Cancelar</Btn>
            <Btn onClick={save} disabled={saving}>Salvar</Btn>
          </div>
        </div>
      )}

      <p style={sectionLabel}>Regras ativas</p>
      {list.length === 0 ? (
        <p style={{ fontSize: 12, color: T.textMuted }}>Nenhuma automação neste quadro.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 24 }}>
          {list.map((auto) => {
            const d = describeAutomation(auto, { statusOptions, columns: bundle?.columns || [], staff, groups });
            return (
              <div key={auto.id} style={{ ...panelStyle, padding: 12, display: "flex", gap: 10, alignItems: "flex-start" }}>
                <div style={{ flex: 1 }}>
                  <p style={{ margin: 0, fontSize: 13, color: T.text, fontWeight: 500 }}>{d.phrase}</p>
                  <p style={{ margin: "4px 0 0", fontSize: 11, color: T.textMuted }}>{auto.active ? "Ativa" : "Pausada"}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onToggle(auto.id, auto.active)}
                  style={{ background: auto.active ? T.goldDim : T.bgInput, border: `1px solid ${T.border}`, borderRadius: 99, padding: "4px 10px", fontSize: 11, color: auto.active ? T.gold : T.textMuted, cursor: "pointer" }}
                >
                  {auto.active ? "On" : "Off"}
                </button>
                <Btn variant="ghost" size="sm" onClick={() => onDelete(auto.id)}>Remover</Btn>
              </div>
            );
          })}
        </div>
      )}

      <p style={sectionLabel}>Histórico recente</p>
      {runs.length === 0 ? (
        <p style={{ fontSize: 12, color: T.textMuted }}>Nenhuma execução ainda.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {runs.map((r) => (
            <div key={r.id} style={{ fontSize: 12, color: T.textSec, borderBottom: `1px solid ${T.border}`, paddingBottom: 8 }}>
              <span style={{ color: r.status === "success" ? T.success : r.status === "failed" ? T.danger : T.textMuted }}>
                {r.status}
              </span>
              {" · "}
              {r.board_automations?.name || "Automação"}
              {" · "}
              {new Date(r.created_at).toLocaleString("pt-BR")}
              {r.error && <span style={{ display: "block", color: T.danger, marginTop: 2 }}>{r.error}</span>}
            </div>
          ))}
        </div>
      )}
    </Drawer>
  );
}