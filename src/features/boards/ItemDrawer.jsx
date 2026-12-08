import { useEffect, useMemo, useState } from "react";
import { T, FONT } from "../../theme.js";
import { Drawer, Btn, Input, Select, Modal } from "../../components/ui/index.jsx";
import { updateItem, listItemUpdates, addComment, completeItem } from "../../lib/api/items.js";
import { createRecurrenceFromItem, getRecurrence, updateRecurrence, deactivateRecurrence } from "../../lib/api/recurrences.js";
import { useAuth } from "../auth/AuthProvider.jsx";
import { supabase } from "../../lib/supabase.js";
import { createFromBoardItem } from "../../lib/api/library.js";
import { getPlaybook } from "../../lib/api/playbooks.js";
import { listStaff } from "../../lib/api/profiles.js";
import { notifyItemAssignees } from "../../lib/api/taskNotify.js";
import { useNavigate } from "react-router-dom";

const WEEKDAY_OPTS = [
  { v: 1, l: "Seg" }, { v: 2, l: "Ter" }, { v: 3, l: "Qua" }, { v: 4, l: "Qui" }, { v: 5, l: "Sex" }, { v: 6, l: "Sáb" }, { v: 0, l: "Dom" },
];

export default function ItemDrawer({ item, open, onClose, onSaved }) {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [playbookSlug, setPlaybookSlug] = useState(null);
  const [draft, setDraft] = useState(null);
  const [updates, setUpdates] = useState([]);
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);
  const [recurrence, setRecurrence] = useState(null);
  const [showRepeat, setShowRepeat] = useState(false);
  const [rule, setRule] = useState("weekdays");
  const [weekdays, setWeekdays] = useState([1, 2, 3, 4, 5]);
  const [monthDay, setMonthDay] = useState(1);
  const [dueTime, setDueTime] = useState("09:00");
  const [endDate, setEndDate] = useState("");
  const [editSeries, setEditSeries] = useState(false);
  const [championOpen, setChampionOpen] = useState(false);
  const [championMsg, setChampionMsg] = useState("");
  const [staff, setStaff] = useState([]);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [observation, setObservation] = useState("");
  const [completeError, setCompleteError] = useState("");
  const [mentionOpen, setMentionOpen] = useState(false);

  useEffect(() => {
    listStaff()
      .then((rows) => setStaff((rows || []).filter((p) => p.active !== false && p.role !== "client")))
      .catch(() => setStaff([]));
  }, []);

  useEffect(() => {
    setDraft(item ? { ...item } : null);
    setShowRepeat(false);
    setEditSeries(false);
    setRecurrence(null);
    setCompleteOpen(false);
    setObservation("");
    setCompleteError("");
    if (item?.id) {
      listItemUpdates(item.id).then(setUpdates).catch(() => setUpdates([]));
      if (item.recurrence_id) {
        getRecurrence(item.recurrence_id).then(setRecurrence).catch(() => setRecurrence(null));
      }
      if (item.playbook_id) {
        getPlaybook(item.playbook_id).then((p) => setPlaybookSlug(p?.slug || null)).catch(() => setPlaybookSlug(null));
      } else setPlaybookSlug(null);
    }
  }, [item]);

  const mentionSuggestions = useMemo(() => {
    if (!mentionOpen) return [];
    const at = comment.lastIndexOf("@");
    if (at < 0) return [];
    const q = comment.slice(at + 1).split(/\s/)[0].toLowerCase();
    return staff
      .filter((p) => p.id !== profile?.id)
      .filter((p) => !q || String(p.name || "").toLowerCase().startsWith(q) || String(p.name || "").toLowerCase().split(/\s+/)[0].startsWith(q))
      .slice(0, 6);
  }, [comment, mentionOpen, staff, profile?.id]);

  if (!draft) {
    return <Drawer open={open} onClose={onClose} title="Item" children={null} />;
  }

  const save = async (patch, { notifyReason, notifyIds } = {}) => {
    setSaving(true);
    try {
      const next = { ...draft, ...patch };
      setDraft(next);
      await updateItem(draft.id, patch);
      const targets = notifyIds === undefined ? null : notifyIds;
      if (notifyReason && (targets === null || targets.length > 0)) {
        try {
          await notifyItemAssignees(draft.id, targets, notifyReason);
        } catch (e) {
          console.warn("Falha ao notificar responsáveis:", e?.message || e);
        }
      }
      onSaved?.();
    } finally {
      setSaving(false);
    }
  };

  const saveThisOnly = async (patch, opts) => save(patch, opts);

  const toggleAssignee = async (profileId) => {
    const current = draft.assignee_ids || [];
    const exists = current.includes(profileId);
    const nextIds = exists ? current.filter((id) => id !== profileId) : [...current, profileId];
    await saveThisOnly(
      { assignee_ids: nextIds },
      exists ? undefined : { notifyReason: "assign", notifyIds: [profileId] },
    );
  };

  const openComplete = () => {
    setObservation("");
    setCompleteError("");
    setCompleteOpen(true);
  };

  const confirmComplete = async () => {
    const obs = observation.trim();
    if (!obs) {
      setCompleteError("Descreva o que foi feito na observação/relatório.");
      return;
    }
    setSaving(true);
    setCompleteError("");
    try {
      await completeItem(draft.id, profile.id, { observation: obs });
      setCompleteOpen(false);
      onSaved?.();
      onClose();
    } catch (e) {
      setCompleteError(e?.message || "Não foi possível concluir.");
    } finally {
      setSaving(false);
    }
  };

  const onStatusChange = async (v) => {
    if (v === "done") {
      openComplete();
      return;
    }
    await saveThisOnly({ status: v });
  };

  const insertMention = (person) => {
    const at = comment.lastIndexOf("@");
    const first = String(person.name || "").split(/\s+/)[0];
    const prefix = at >= 0 ? comment.slice(0, at) : comment;
    setComment(`${prefix}@${first} `);
    setMentionOpen(false);
  };

  const sendComment = async () => {
    if (!comment.trim()) return;
    setSaving(true);
    try {
      await addComment(draft.id, profile.id, comment.trim(), { staff });
      setComment("");
      setMentionOpen(false);
      setUpdates(await listItemUpdates(draft.id));
    } finally {
      setSaving(false);
    }
  };

  const saveSeries = async () => {
    if (!recurrence) return;
    await updateRecurrence(recurrence.id, {
      rule,
      weekdays: rule === "weekly" ? weekdays : [],
      month_day: rule === "monthly" ? Number(monthDay) : null,
      due_time: dueTime || null,
      end_date: endDate || null,
    });
    setRecurrence(await getRecurrence(recurrence.id));
    setEditSeries(false);
  };

  const enableRepeat = async () => {
    setSaving(true);
    try {
      const { occurrence } = await createRecurrenceFromItem(draft, {
        rule,
        weekdays: rule === "weekly" ? weekdays : [],
        month_day: rule === "monthly" ? Number(monthDay) : null,
        due_time: dueTime || null,
        end_date: endDate || null,
      }, profile.id);
      onSaved?.();
      setDraft(occurrence);
      setRecurrence(await getRecurrence(occurrence.recurrence_id));
      setShowRepeat(false);
    } finally {
      setSaving(false);
    }
  };

  const titlePrefix = draft.recurrence_id ? "🔁 " : "";

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={`${titlePrefix}${draft.title}`}
      width={520}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>Fechar</Btn>
          {draft.status !== "done" && (
            <Btn onClick={openComplete}>Marcar como feito</Btn>
          )}
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <Input label="Título" value={draft.title || ""} onChange={(v) => setDraft((d) => ({ ...d, title: v }))} />
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Btn size="sm" disabled={saving} onClick={() => saveThisOnly({ title: draft.title })}>Salvar título</Btn>
          {playbookSlug && (
            <Btn size="sm" variant="outline" onClick={() => navigate(`/playbooks/${playbookSlug}`)}>Como fazer</Btn>
          )}
        </div>
        <Select
          label="Status"
          value={draft.status || "todo"}
          onChange={onStatusChange}
          options={[
            { value: "todo", label: "A Fazer" },
            { value: "doing", label: "Em Andamento" },
            { value: "waiting", label: "Aguardando" },
            { value: "review", label: "Em Revisão" },
            { value: "done", label: "Concluído / Feito" },
          ]}
        />
        <Select
          label="Prioridade"
          value={draft.priority || "media"}
          onChange={(v) => saveThisOnly({ priority: v })}
          options={[
            { value: "urgente", label: "Urgente" },
            { value: "alta", label: "Alta" },
            { value: "media", label: "Média" },
            { value: "baixa", label: "Baixa" },
          ]}
        />
        <Input
          label="Prazo"
          type="date"
          value={draft.due_date || ""}
          onChange={(v) =>
            saveThisOnly(
              { due_date: v || null },
              { notifyReason: "due_change", notifyIds: draft.assignee_ids || [] },
            )
          }
        />
        <div>
          <p style={{ margin: "0 0 8px", fontSize: 12, color: T.goldMuted, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".08em" }}>
            Responsáveis
          </p>
          <p style={{ margin: "0 0 10px", fontSize: 12, color: T.textMuted }}>
            Quem for marcado recebe a tarefa no WhatsApp (45 9906-1907), com lembrete de alterar o status ao concluir.
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {staff.map((p) => {
              const on = (draft.assignee_ids || []).includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={saving}
                  onClick={() => toggleAssignee(p.id)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "8px 12px",
                    borderRadius: T.radius.sm,
                    border: `1px solid ${on ? T.goldBorder : T.border}`,
                    background: on ? T.goldDim : "transparent",
                    color: on ? T.goldLight : T.textSec,
                    cursor: saving ? "not-allowed" : "pointer",
                    fontFamily: FONT.sans,
                    fontSize: 13,
                  }}
                >
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 99,
                      background: on ? T.gold : T.border,
                    }}
                  />
                  {p.name}
                </button>
              );
            })}
          </div>
        </div>
        <Input label="Descrição" textarea value={draft.description || ""} onChange={(v) => setDraft((d) => ({ ...d, description: v }))} />
        <Btn size="sm" onClick={() => saveThisOnly({ description: draft.description })}>Salvar descrição</Btn>
        <Input label="Instruções" textarea value={draft.instructions || ""} onChange={(v) => setDraft((d) => ({ ...d, instructions: v }))} />
        <Btn size="sm" onClick={() => saveThisOnly({ instructions: draft.instructions })}>Salvar instruções</Btn>

        {(draft.client_id || (draft.labels || []).includes("criativos")) && (
          <Btn size="sm" variant="outline" onClick={() => { setChampionMsg(""); setChampionOpen(true); }}>Marcar como campeão</Btn>
        )}

        <div style={{ borderTop: `1px solid ${T.border}`, paddingTop: 14 }}>
          <p style={{ fontSize: 12, color: T.goldMuted, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".08em", margin: "0 0 10px" }}>Repetir</p>
          {recurrence ? (
            <div>
              <p style={{ margin: "0 0 8px", fontSize: 13, color: T.textSec }}>
                🔁 Série ativa: {recurrence.rule}
                {recurrence.due_time ? ` às ${String(recurrence.due_time).slice(0, 5)}` : ""}
                {recurrence.active ? "" : " (pausada)"}
              </p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Btn size="sm" variant="outline" onClick={() => {
                  setRule(recurrence.rule);
                  setWeekdays(recurrence.weekdays || []);
                  setMonthDay(recurrence.month_day || 1);
                  setDueTime(recurrence.due_time ? String(recurrence.due_time).slice(0, 5) : "09:00");
                  setEndDate(recurrence.end_date || "");
                  setEditSeries(true);
                }}>Editar série</Btn>
                <Btn size="sm" variant="ghost" onClick={async () => {
                  await deactivateRecurrence(recurrence.id);
                  setRecurrence({ ...recurrence, active: false });
                }}>Pausar série</Btn>
              </div>
              {editSeries && (
                <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
                  <Select label="Regra" value={rule} onChange={setRule} options={[
                    { value: "daily", label: "Diariamente" },
                    { value: "weekdays", label: "Dias úteis" },
                    { value: "weekly", label: "Semanalmente" },
                    { value: "monthly", label: "Mensalmente" },
                  ]} />
                  {rule === "weekly" && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {WEEKDAY_OPTS.map((d) => (
                        <button key={d.v} type="button" onClick={() => setWeekdays((w) => w.includes(d.v) ? w.filter((x) => x !== d.v) : [...w, d.v])} style={{ padding: "4px 8px", borderRadius: 99, border: `1px solid ${weekdays.includes(d.v) ? T.goldBorder : T.border}`, background: weekdays.includes(d.v) ? T.goldDim : "transparent", color: weekdays.includes(d.v) ? T.gold : T.textMuted, cursor: "pointer", fontSize: 11 }}>{d.l}</button>
                      ))}
                    </div>
                  )}
                  {rule === "monthly" && <Input label="Dia do mês" type="number" value={String(monthDay)} onChange={(v) => setMonthDay(v)} />}
                  <Input label="Horário" type="time" value={dueTime} onChange={setDueTime} />
                  <Input label="Até (opcional)" type="date" value={endDate} onChange={setEndDate} />
                  <Btn size="sm" onClick={saveSeries}>Salvar série</Btn>
                </div>
              )}
            </div>
          ) : showRepeat ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <Select label="Frequência" value={rule} onChange={setRule} options={[
                { value: "daily", label: "Diariamente" },
                { value: "weekdays", label: "Dias úteis" },
                { value: "weekly", label: "Semanalmente" },
                { value: "monthly", label: "Mensalmente" },
              ]} />
              {rule === "weekly" && (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {WEEKDAY_OPTS.map((d) => (
                    <button key={d.v} type="button" onClick={() => setWeekdays((w) => w.includes(d.v) ? w.filter((x) => x !== d.v) : [...w, d.v])} style={{ padding: "4px 8px", borderRadius: 99, border: `1px solid ${weekdays.includes(d.v) ? T.goldBorder : T.border}`, background: weekdays.includes(d.v) ? T.goldDim : "transparent", color: weekdays.includes(d.v) ? T.gold : T.textMuted, cursor: "pointer", fontSize: 11 }}>{d.l}</button>
                  ))}
                </div>
              )}
              {rule === "monthly" && <Input label="Dia do mês" type="number" value={String(monthDay)} onChange={(v) => setMonthDay(v)} />}
              <Input label="Horário" type="time" value={dueTime} onChange={setDueTime} />
              <Input label="Até (opcional)" type="date" value={endDate} onChange={setEndDate} />
              <div style={{ display: "flex", gap: 8 }}>
                <Btn size="sm" variant="secondary" onClick={() => setShowRepeat(false)}>Cancelar</Btn>
                <Btn size="sm" disabled={saving} onClick={enableRepeat}>Ativar repetição</Btn>
              </div>
            </div>
          ) : (
            <Btn size="sm" variant="outline" onClick={() => setShowRepeat(true)}>🔁 Repetir…</Btn>
          )}
        </div>

        <div>
          <p style={{ fontSize: 12, color: T.goldMuted, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".08em" }}>Updates / @menções</p>
          <p style={{ margin: "0 0 8px", fontSize: 12, color: T.textMuted }}>
            Use @Leo @Thiago @Gustavo @Raul — a pessoa recebe notificação no portal e no WhatsApp.
          </p>
          <div style={{ position: "relative", marginBottom: 10 }}>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                value={comment}
                onChange={(e) => {
                  const v = e.target.value;
                  setComment(v);
                  setMentionOpen(v.includes("@"));
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    sendComment();
                  }
                }}
                placeholder="Comentar… use @Nome para mencionar"
                style={{ flex: 1, background: T.bgInput, border: `1px solid ${T.border}`, borderRadius: 8, padding: "8px 10px", color: T.text, fontFamily: FONT.sans, fontSize: 13 }}
              />
              <Btn size="sm" disabled={saving} onClick={sendComment}>Enviar</Btn>
            </div>
            {mentionSuggestions.length > 0 && (
              <div style={{
                position: "absolute",
                left: 0,
                right: 72,
                top: "100%",
                marginTop: 4,
                background: T.bgElevated,
                border: `1px solid ${T.goldBorder}`,
                borderRadius: 8,
                zIndex: 5,
                overflow: "hidden",
              }}>
                {mentionSuggestions.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => insertMention(p)}
                    style={{
                      display: "block",
                      width: "100%",
                      textAlign: "left",
                      padding: "8px 12px",
                      border: "none",
                      background: "transparent",
                      color: T.text,
                      cursor: "pointer",
                      fontSize: 13,
                      fontFamily: FONT.sans,
                    }}
                  >
                    @{String(p.name || "").split(/\s+/)[0]}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
            {staff.filter((p) => p.id !== profile?.id).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  const first = String(p.name || "").split(/\s+/)[0];
                  setComment((c) => `${c}${c && !c.endsWith(" ") ? " " : ""}@${first} `);
                  setMentionOpen(false);
                }}
                style={{
                  padding: "4px 8px",
                  borderRadius: 6,
                  border: `1px solid ${T.border}`,
                  background: "transparent",
                  color: T.goldLight,
                  cursor: "pointer",
                  fontSize: 11,
                  fontFamily: FONT.sans,
                }}
              >
                @{String(p.name || "").split(/\s+/)[0]}
              </button>
            ))}
          </div>
          {updates.map((u) => (
            <div key={u.id} style={{ padding: "8px 0", borderBottom: `1px solid ${T.border}` }}>
              <p style={{ margin: 0, fontSize: 11, color: T.textMuted }}>{u.author?.name || "Sistema"} · {u.kind}</p>
              <p style={{ margin: "4px 0 0", fontSize: 13, color: T.text, whiteSpace: "pre-wrap" }}>{u.body}</p>
            </div>
          ))}
        </div>
      </div>

      <Modal
        open={completeOpen}
        onClose={() => !saving && setCompleteOpen(false)}
        title="Finalizar tarefa"
        footer={
          <>
            <Btn variant="secondary" disabled={saving} onClick={() => setCompleteOpen(false)}>Cancelar</Btn>
            <Btn disabled={saving} onClick={confirmComplete}>{saving ? "Salvando…" : "Concluir e avisar"}</Btn>
          </>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <p style={{ margin: 0, fontSize: 13, color: T.textSec }}>
            Descreva o que foi feito. O Leo recebe no WhatsApp quem finalizou + este relatório.
          </p>
          <Input
            label="Observação / relatório da tarefa finalizada"
            textarea
            value={observation}
            onChange={setObservation}
            placeholder="Ex.: revisei os ads, pausei criativo X, subi 3 novos…"
          />
          {completeError && <p style={{ margin: 0, fontSize: 12, color: T.danger }}>{completeError}</p>}
        </div>
      </Modal>

      <Modal open={championOpen} onClose={() => setChampionOpen(false)} title="Biblioteca — campeão" footer={
        <>
          <Btn variant="secondary" onClick={() => setChampionOpen(false)}>Cancelar</Btn>
          <Btn disabled={saving} onClick={async () => {
            setSaving(true);
            try {
              const { data: files } = await supabase.from("item_files").select("*").eq("item_id", draft.id);
              await createFromBoardItem(draft, files || [], profile.id);
              setChampionMsg("Item copiado para a biblioteca como campeão.");
            } catch (e) {
              setChampionMsg(e.message || "Não foi possível criar o item.");
            } finally {
              setSaving(false);
            }
          }}>Confirmar</Btn>
        </>
      }>
        <p style={{ color: T.textSec, fontSize: 13 }}>Cria um card na biblioteca com título, link, anexos do item e cliente vinculado.</p>
        {championMsg && <p style={{ color: T.gold, fontSize: 13 }}>{championMsg}</p>}
      </Modal>
    </Drawer>
  );
}
