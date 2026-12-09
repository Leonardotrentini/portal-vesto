import { useEffect, useMemo, useState } from "react";
import { Zap, Play, Trash2 } from "lucide-react";
import { T, FONT } from "../../theme.js";
import { Drawer, Btn, Select, Input, panelStyle, sectionLabel } from "../../components/ui/index.jsx";
import { useAuth } from "../auth/AuthProvider.jsx";
import { listBoards } from "../../lib/api/boards.js";
import {
  listBoardAutomations,
  listBoardAutomationRuns,
  createAutomation,
  toggleAutomation,
  deleteAutomation,
  describeAutomation,
  runAutomationsNow,
  TRIGGER_OPTS,
  ACTION_OPTS,
  RECIPIENT_OPTS,
  ASSIGN_OPTS,
  RUN_STATUS_LABEL,
} from "../../lib/api/automations.js";

const ANY = "__any__";

const emptyDraft = {
  triggerType: "status_changed",
  triggerStatus: ANY,
  triggerColumnId: "",
  triggerValue: "",
  actionType: "notify",
  recipientMode: "assignees",
  recipientId: "",
  whatsapp: true,
  message: "",
  actionStatus: "",
  assignMode: "add",
  groupId: "",
  targetBoardId: "",
  businessDays: "2",
  commentBody: "",
  itemTitle: "",
};

const blockStyle = {
  background: T.bgInput,
  border: `1px solid ${T.border}`,
  borderRadius: 10,
  padding: 14,
  display: "flex",
  flexDirection: "column",
  gap: 12,
};

const blockTitle = {
  margin: 0,
  fontSize: 15,
  fontFamily: FONT.serif,
  color: T.goldLight,
  fontWeight: 600,
};

const hint = { margin: 0, fontSize: 11, color: T.textMuted, lineHeight: 1.5 };

export default function BoardAutomationsPanel({ open, onClose, boardId, bundle, staff = [] }) {
  const { profile } = useAuth();
  const [list, setList] = useState([]);
  const [runs, setRuns] = useState([]);
  const [boards, setBoards] = useState([]);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [draft, setDraft] = useState(emptyDraft);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));

  const columns = bundle?.columns || [];
  const statusOptions = columns.find((c) => c.system_key === "status")?.settings?.options || [];
  const customColumns = columns.filter((c) => !c.system_key);
  const groups = bundle?.groups || [];
  const otherBoards = boards.filter((b) => b.id !== boardId && !b.archived);
  const describeCtx = { statusOptions, columns, staff, groups, boards };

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
    if (!open) return;
    setError("");
    setNotice("");
    reload().catch((e) => setError(e?.message || "Não foi possível carregar as automações."));
    listBoards().then(setBoards).catch(() => setBoards([]));
  }, [open, boardId]);

  const openBuilder = () => {
    setDraft({
      ...emptyDraft,
      triggerColumnId: customColumns[0]?.id || "",
      actionStatus: statusOptions[0]?.key || "",
      groupId: groups[0]?.id || "",
      recipientId: staff[0]?.id || "",
      targetBoardId: "",
    });
    setError("");
    setBuilderOpen(true);
  };

  const triggerColumn = customColumns.find((c) => c.id === draft.triggerColumnId);
  const columnOptions = triggerColumn?.type === "checkbox"
    ? [{ key: "true", label: "Marcado" }, { key: "false", label: "Desmarcado" }]
    : triggerColumn?.settings?.options || null;

  /** Monta a regra; devolve { error } quando falta algo obrigatório. */
  const buildRule = () => {
    const d = draft;
    const trigger_config = {};
    if (d.triggerType === "status_changed" && d.triggerStatus !== ANY) trigger_config.status = d.triggerStatus;
    if (d.triggerType === "column_changed") {
      if (!d.triggerColumnId) return { error: "Este quadro não tem colunas personalizadas para usar como gatilho." };
      trigger_config.column_id = d.triggerColumnId;
      if (String(d.triggerValue).trim()) trigger_config.value = String(d.triggerValue).trim();
    }

    const action_config = {};
    if (d.actionType === "notify") {
      action_config.mode = d.recipientMode;
      if (d.recipientMode === "fixed") {
        if (!d.recipientId) return { error: "Escolha a pessoa que será notificada." };
        action_config.profile_id = d.recipientId;
      }
      action_config.title = "Automação do quadro";
      if (d.message.trim()) action_config.body = d.message.trim();
      action_config.whatsapp = Boolean(d.whatsapp);
    }
    if (d.actionType === "set_status") {
      if (!d.actionStatus) return { error: "Escolha o status de destino." };
      if (d.triggerType === "status_changed" && d.triggerStatus === d.actionStatus) {
        return { error: "O status de destino é o mesmo do gatilho — a regra não faria nada." };
      }
      action_config.status = d.actionStatus;
    }
    if (d.actionType === "assign") {
      action_config.mode = d.recipientMode === "assignees" ? "client_owner" : d.recipientMode;
      action_config.assign_mode = d.assignMode;
      if (action_config.mode === "fixed") {
        if (!d.recipientId) return { error: "Escolha quem será o responsável." };
        action_config.profile_id = d.recipientId;
      }
    }
    if (d.actionType === "move_group") {
      if (!d.groupId) return { error: "Este quadro não tem grupos." };
      action_config.group_id = d.groupId;
    }
    if (d.actionType === "move_board") {
      if (!d.targetBoardId) return { error: "Escolha o quadro de destino." };
      action_config.board_id = d.targetBoardId;
    }
    if (d.actionType === "set_due") {
      const n = Number(d.businessDays);
      if (!Number.isInteger(n) || n < 0 || n > 60) return { error: "Informe os dias úteis (0 a 60)." };
      action_config.business_days = n;
    }
    if (d.actionType === "add_comment") {
      if (!d.commentBody.trim()) return { error: "Escreva o texto do comentário." };
      action_config.body = d.commentBody.trim();
    }
    if (d.actionType === "create_item") {
      if (!d.itemTitle.trim()) return { error: "Informe o título do item que será criado." };
      action_config.title = d.itemTitle.trim();
      if (d.targetBoardId) action_config.board_id = d.targetBoardId;
      if (d.triggerType === "item_created" && !d.targetBoardId) {
        return { error: "Criar item neste mesmo quadro a cada item criado geraria um ciclo. Escolha outro quadro." };
      }
    }
    if (d.actionType === "create_recurrence") {
      if (!d.itemTitle.trim()) return { error: "Informe o título da cobrança diária." };
      action_config.rule = "weekdays";
      action_config.weekdays = [1, 2, 3, 4, 5];
      action_config.due_time = "09:00";
      action_config.occurrence_title = d.itemTitle.trim();
    }

    return { rule: { trigger_type: d.triggerType, trigger_config, action_type: d.actionType, action_config } };
  };

  const built = useMemo(buildRule, [draft, customColumns.length, groups.length]);
  const preview = built.rule ? describeAutomation(built.rule, describeCtx).phrase : null;

  const save = async () => {
    if (built.error) { setError(built.error); return; }
    setSaving(true);
    setError("");
    try {
      await createAutomation({
        board_id: boardId,
        name: describeAutomation(built.rule, describeCtx).phrase,
        ...built.rule,
        active: true,
        position: list.length,
        created_by: profile?.id,
      });
      setBuilderOpen(false);
      setNotice("Regra criada. Ela passa a valer para as próximas alterações do quadro.");
      await reload();
    } catch (e) {
      setError(e?.message || "Não foi possível salvar a regra.");
    } finally {
      setSaving(false);
    }
  };

  const guard = async (fn) => {
    setError("");
    try { await fn(); await reload(); } catch (e) { setError(e?.message || "Não foi possível concluir a ação."); }
  };

  const onDelete = (auto) => {
    if (!window.confirm("Remover esta regra? O histórico dela também é apagado.")) return;
    guard(() => deleteAutomation(auto.id));
  };

  const runNow = async () => {
    setRunning(true);
    setError("");
    setNotice("");
    try {
      const r = await runAutomationsNow();
      setNotice(
        r.actions_run
          ? `${r.actions_run} ação(ões) executada(s)${r.failures ? `, ${r.failures} com falha` : ""}.`
          : "Fila processada: nenhuma regra tinha algo a fazer.",
      );
      await reload();
    } catch (e) {
      setError(e?.message || "Não foi possível processar.");
    } finally {
      setRunning(false);
    }
  };

  const lastRunOf = (id) => runs.find((r) => r.automation_id === id);
  const fmt = (iso) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  const d = draft;
  const recipientOpts = d.actionType === "assign" ? ASSIGN_OPTS : RECIPIENT_OPTS;
  const recipientMode = d.actionType === "assign" && d.recipientMode === "assignees" ? "client_owner" : d.recipientMode;

  return (
    <Drawer open={open} onClose={onClose} title="Automações" width={560}>
      <p style={{ margin: "0 0 16px", fontSize: 13, color: T.textMuted, lineHeight: 1.5 }}>
        Quando algo acontecer neste quadro, o portal executa uma ação sozinho. As regras são verificadas a cada minuto.
      </p>

      {error && <p style={{ margin: "0 0 12px", fontSize: 12, color: T.danger }}>{error}</p>}
      {notice && <p style={{ margin: "0 0 12px", fontSize: 12, color: T.success }}>{notice}</p>}

      {!builderOpen ? (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 22 }}>
          <Btn onClick={openBuilder}><Zap size={14} /> Nova automação</Btn>
          <Btn variant="secondary" onClick={runNow} disabled={running} title="Processa a fila agora, sem esperar o próximo minuto">
            <Play size={14} /> {running ? "Processando…" : "Processar agora"}
          </Btn>
        </div>
      ) : (
        <div style={{ ...panelStyle, marginBottom: 22, padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <p style={{ ...sectionLabel, margin: 0 }}>Nova regra</p>

          <div style={blockStyle}>
            <p style={blockTitle}>Quando…</p>
            <Select
              label="Gatilho"
              value={d.triggerType}
              onChange={(v) => set({ triggerType: v })}
              options={TRIGGER_OPTS}
            />
            {d.triggerType === "status_changed" && (
              <Select
                label="Para qual status"
                value={d.triggerStatus}
                onChange={(v) => set({ triggerStatus: v })}
                options={[{ value: ANY, label: "Qualquer status" }, ...statusOptions.map((o) => ({ value: o.key, label: o.label }))]}
              />
            )}
            {d.triggerType === "column_changed" && (
              customColumns.length === 0 ? (
                <p style={hint}>Este quadro não tem colunas personalizadas. Crie uma coluna no quadro para usar este gatilho.</p>
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <Select
                    label="Coluna"
                    value={d.triggerColumnId}
                    onChange={(v) => set({ triggerColumnId: v, triggerValue: "" })}
                    options={customColumns.map((c) => ({ value: c.id, label: c.title }))}
                  />
                  {columnOptions ? (
                    <Select
                      label="Novo valor"
                      value={d.triggerValue}
                      onChange={(v) => set({ triggerValue: v })}
                      options={[{ value: "", label: "Qualquer valor" }, ...columnOptions.map((o) => ({ value: o.key, label: o.label }))]}
                    />
                  ) : (
                    <Input label="Novo valor" value={d.triggerValue} onChange={(v) => set({ triggerValue: v })} placeholder="Vazio = qualquer valor" />
                  )}
                </div>
              )
            )}
            {d.triggerType === "due_arrives" && <p style={hint}>Dispara uma vez no dia do prazo, para itens ainda não concluídos.</p>}
            {d.triggerType === "overdue" && <p style={hint}>Dispara uma vez quando o prazo passa e o item não foi concluído.</p>}
          </div>

          <div style={blockStyle}>
            <p style={blockTitle}>Então…</p>
            <Select
              label="Ação"
              value={d.actionType}
              onChange={(v) => set({ actionType: v })}
              options={ACTION_OPTS}
            />

            {(d.actionType === "notify" || d.actionType === "assign") && (
              <div style={{ display: "grid", gridTemplateColumns: recipientMode === "fixed" ? "1fr 1fr" : "1fr", gap: 10 }}>
                <Select
                  label={d.actionType === "notify" ? "Quem recebe" : "Quem assume"}
                  value={recipientMode}
                  onChange={(v) => set({ recipientMode: v })}
                  options={recipientOpts}
                />
                {recipientMode === "fixed" && (
                  <Select
                    label="Pessoa"
                    value={d.recipientId}
                    onChange={(v) => set({ recipientId: v })}
                    options={staff.map((s) => ({ value: s.id, label: s.name }))}
                  />
                )}
              </div>
            )}
            {(d.actionType === "notify" || d.actionType === "assign") && (recipientMode === "client_owner" || recipientMode === "client_executor") && (
              <p style={hint}>Só funciona em itens com cliente vinculado e com {recipientMode === "client_owner" ? "dono" : "executor"} definido no cadastro do cliente.</p>
            )}
            {d.actionType === "notify" && (
              <>
                <Input label="Mensagem (opcional)" value={d.message} onChange={(v) => set({ message: v })} placeholder="Ex.: Criativo pronto para revisar" />
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: T.textSec, cursor: "pointer" }}>
                  <input type="checkbox" checked={d.whatsapp} onChange={(e) => set({ whatsapp: e.target.checked })} style={{ accentColor: T.gold }} />
                  Enviar também por WhatsApp
                </label>
                <p style={hint}>O nome da tarefa, o cliente e o link entram na mensagem automaticamente.</p>
              </>
            )}
            {d.actionType === "assign" && (
              <Select
                label="Como atribuir"
                value={d.assignMode}
                onChange={(v) => set({ assignMode: v })}
                options={[
                  { value: "add", label: "Adicionar aos responsáveis atuais" },
                  { value: "replace", label: "Substituir os responsáveis atuais" },
                ]}
              />
            )}
            {d.actionType === "set_status" && (
              <Select
                label="Novo status"
                value={d.actionStatus}
                onChange={(v) => set({ actionStatus: v })}
                options={statusOptions.map((o) => ({ value: o.key, label: o.label }))}
              />
            )}
            {d.actionType === "move_group" && (
              <Select
                label="Grupo de destino"
                value={d.groupId}
                onChange={(v) => set({ groupId: v })}
                options={groups.map((g) => ({ value: g.id, label: g.name }))}
              />
            )}
            {d.actionType === "move_board" && (
              <>
                <Select
                  label="Quadro de destino"
                  value={d.targetBoardId}
                  onChange={(v) => set({ targetBoardId: v })}
                  options={[{ value: "", label: "Escolha um quadro…" }, ...otherBoards.map((b) => ({ value: b.id, label: b.name }))]}
                />
                <p style={hint}>O item sai deste quadro e entra no primeiro grupo do quadro de destino.</p>
              </>
            )}
            {d.actionType === "set_due" && (
              <>
                <Input label="Dias úteis a partir de hoje" type="number" value={d.businessDays} onChange={(v) => set({ businessDays: v })} placeholder="2" />
                <p style={hint}>0 = hoje. Sábado e domingo não contam.</p>
              </>
            )}
            {d.actionType === "add_comment" && (
              <Input label="Comentário" value={d.commentBody} onChange={(v) => set({ commentBody: v })} placeholder="Texto que será registrado no item" />
            )}
            {d.actionType === "create_item" && (
              <>
                <Input label="Título do novo item" value={d.itemTitle} onChange={(v) => set({ itemTitle: v })} placeholder="Ex.: Publicar criativo aprovado" />
                <Select
                  label="Onde criar"
                  value={d.targetBoardId}
                  onChange={(v) => set({ targetBoardId: v })}
                  options={[{ value: "", label: "Neste quadro" }, ...otherBoards.map((b) => ({ value: b.id, label: b.name }))]}
                />
                <p style={hint}>O novo item herda cliente, responsáveis e prioridade do item original.</p>
              </>
            )}
            {d.actionType === "create_recurrence" && (
              <>
                <Input label="Título da cobrança diária" value={d.itemTitle} onChange={(v) => set({ itemTitle: v })} placeholder="Ex.: Cobrar acessos pendentes" />
                <p style={hint}>Cria uma tarefa com esse título todo dia útil (seg a sex), com os mesmos responsáveis e cliente. O item que disparou a regra é arquivado e vira o modelo.</p>
              </>
            )}
          </div>

          <div style={{ background: T.goldDim, border: `1px solid ${T.goldBorder}`, borderRadius: 10, padding: "10px 14px" }}>
            <p style={{ margin: 0, fontSize: 10, fontWeight: 600, letterSpacing: ".12em", textTransform: "uppercase", color: T.goldMuted }}>Resumo</p>
            <p style={{ margin: "6px 0 0", fontSize: 13, color: built.error ? T.textMuted : T.text, lineHeight: 1.5 }}>
              {preview || built.error}
            </p>
          </div>

          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Btn variant="secondary" onClick={() => { setBuilderOpen(false); setError(""); }}>Cancelar</Btn>
            <Btn onClick={save} disabled={saving || Boolean(built.error)}>{saving ? "Salvando…" : "Salvar regra"}</Btn>
          </div>
        </div>
      )}

      <p style={sectionLabel}>Regras deste quadro ({list.length})</p>
      {list.length === 0 ? (
        <p style={{ fontSize: 12, color: T.textMuted, marginBottom: 24 }}>Nenhuma automação neste quadro.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 24 }}>
          {list.map((auto) => {
            const desc = describeAutomation(auto, describeCtx);
            const last = lastRunOf(auto.id);
            return (
              <div key={auto.id} style={{ ...panelStyle, padding: 12, display: "flex", gap: 10, alignItems: "center", opacity: auto.active ? 1 : 0.6 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ margin: 0, fontSize: 13, color: T.text, fontWeight: 500, lineHeight: 1.45 }}>{desc.phrase}</p>
                  <p style={{ margin: "4px 0 0", fontSize: 11, color: T.textMuted }}>
                    {auto.active ? "Ativa" : "Pausada"}
                    {last ? (
                      <span style={{ color: last.status === "failed" ? T.danger : T.textMuted }}>
                        {" · última execução "}{fmt(last.created_at)}{last.status === "failed" ? " (falhou)" : ""}
                      </span>
                    ) : " · ainda não executou"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => guard(() => toggleAutomation(auto.id, !auto.active))}
                  title={auto.active ? "Pausar regra" : "Ativar regra"}
                  style={{ background: auto.active ? T.goldDim : T.bgInput, border: `1px solid ${auto.active ? T.goldBorder : T.border}`, borderRadius: 99, padding: "5px 12px", fontSize: 11, fontWeight: 600, color: auto.active ? T.goldLight : T.textMuted, cursor: "pointer", fontFamily: FONT.sans, whiteSpace: "nowrap" }}
                >
                  {auto.active ? "Ligada" : "Pausada"}
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(auto)}
                  title="Remover regra"
                  aria-label="Remover regra"
                  style={{ background: "none", border: "none", padding: 6, cursor: "pointer", color: T.textMuted, display: "flex" }}
                >
                  <Trash2 size={15} />
                </button>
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
            <div key={r.id} style={{ fontSize: 12, color: T.textSec, borderBottom: `1px solid ${T.border}`, paddingBottom: 8, lineHeight: 1.5 }}>
              <span style={{ fontWeight: 600, color: r.status === "success" ? T.success : r.status === "failed" ? T.danger : T.textMuted }}>
                {RUN_STATUS_LABEL[r.status] || r.status}
              </span>
              {" · "}{fmt(r.created_at)}
              {r.detail?.item_title ? <> · <span style={{ color: T.text }}>{r.detail.item_title}</span></> : null}
              <span style={{ display: "block", color: T.textMuted }}>{r.board_automations?.name || "Automação"}</span>
              {r.error && <span style={{ display: "block", color: T.danger }}>{r.error}</span>}
            </div>
          ))}
        </div>
      )}
    </Drawer>
  );
}
