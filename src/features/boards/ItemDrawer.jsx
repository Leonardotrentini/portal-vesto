import { useEffect, useState } from "react";
import { T, FONT } from "../../theme.js";
import { Drawer, Btn, Input, Select, Modal } from "../../components/ui/index.jsx";
import { updateItem, listItemUpdates, addComment, completeItem } from "../../lib/api/items.js";
import { submitItemForClientApproval } from "../../lib/api/approvals.js";
import { createRecurrenceFromItem, getRecurrence, updateRecurrence, deactivateRecurrence } from "../../lib/api/recurrences.js";
import { useAuth } from "../auth/AuthProvider.jsx";
import { supabase } from "../../lib/supabase.js";
import { createFromBoardItem } from "../../lib/api/library.js";
import { getPlaybook } from "../../lib/api/playbooks.js";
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

  useEffect(() => {
    setDraft(item ? { ...item } : null);
    setShowRepeat(false);
    setEditSeries(false);
    setRecurrence(null);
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

  if (!draft) {
    return <Drawer open={open} onClose={onClose} title="Item" children={null} />;
  }

  const save = async (patch) => {
    setSaving(true);
    try {
      const next = { ...draft, ...patch };
      setDraft(next);
      await updateItem(draft.id, patch);
      onSaved?.();
    } finally {
      setSaving(false);
    }
  };

  const saveThisOnly = async (patch) => {
    // Só esta ocorrência: atualiza o item sem mexer na série
    await save(patch);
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
          <Btn onClick={() => completeItem(draft.id, profile.id).then(() => { onSaved?.(); onClose(); })}>Concluir</Btn>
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
          onChange={(v) => saveThisOnly({ status: v })}
          options={[
            { value: "todo", label: "A Fazer" },
            { value: "doing", label: "Em Andamento" },
            { value: "waiting", label: "Aguardando Cliente" },
            { value: "review", label: "Em Revisão" },
            { value: "done", label: "Concluído" },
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
        <Input label="Prazo" type="date" value={draft.due_date || ""} onChange={(v) => saveThisOnly({ due_date: v || null })} />
        <Input label="Descrição" textarea value={draft.description || ""} onChange={(v) => setDraft((d) => ({ ...d, description: v }))} />
        <Btn size="sm" onClick={() => saveThisOnly({ description: draft.description })}>Salvar descrição</Btn>
        <Input label="Instruções" textarea value={draft.instructions || ""} onChange={(v) => setDraft((d) => ({ ...d, instructions: v }))} />
        <Btn size="sm" onClick={() => saveThisOnly({ instructions: draft.instructions })}>Salvar instruções</Btn>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: T.textSec }}>
          <input type="checkbox" checked={Boolean(draft.visible_to_client)} onChange={(e) => saveThisOnly({ visible_to_client: e.target.checked })} />
          Visível para o cliente
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: T.textSec }}>
          <input
            type="checkbox"
            checked={Boolean(draft.requires_client_approval)}
            onChange={(e) => saveThisOnly({ requires_client_approval: e.target.checked })}
          />
          Requer aprovação do cliente
        </label>
        {draft.client_id && draft.requires_client_approval && (!draft.client_approval_status || draft.client_approval_status === "ajuste_solicitado") && (
          <Btn
            size="sm"
            variant="outline"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              try {
                await submitItemForClientApproval(draft.id);
                setDraft((d) => ({ ...d, client_approval_status: "pendente" }));
              } finally {
                setSaving(false);
              }
            }}
          >
            Enviar para aprovação do cliente
          </Btn>
        )}
        {draft.client_approval_status && (
          <p style={{ margin: 0, fontSize: 12, color: T.textMuted }}>
            Aprovação: {draft.client_approval_status}
            {draft.approved_first_try === true && " · primeira tentativa"}
          </p>
        )}

        {(draft.client_id || (draft.labels || []).includes("criativos")) && (
          <Btn size="sm" variant="outline" onClick={() => { setChampionMsg(""); setChampionOpen(true); }}>Marcar como campeão</Btn>
        )}

        {/* Recorrência */}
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
              <p style={{ margin: 0, fontSize: 11, color: T.textMuted }}>O item atual vira o modelo (oculto) e as ocorrências passam a ser geradas automaticamente.</p>
            </div>
          ) : (
            <Btn size="sm" variant="outline" onClick={() => setShowRepeat(true)}>🔁 Repetir…</Btn>
          )}
        </div>

        <div>
          <p style={{ fontSize: 12, color: T.goldMuted, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".08em" }}>Updates</p>
          <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
            <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Comentar..." style={{ flex: 1, background: T.bgInput, border: `1px solid ${T.border}`, borderRadius: 8, padding: "8px 10px", color: T.text, fontFamily: FONT.sans, fontSize: 13 }} />
            <Btn size="sm" onClick={async () => {
              if (!comment.trim()) return;
              await addComment(draft.id, profile.id, comment.trim());
              setComment("");
              setUpdates(await listItemUpdates(draft.id));
            }}>Enviar</Btn>
          </div>
          {updates.map((u) => (
            <div key={u.id} style={{ padding: "8px 0", borderBottom: `1px solid ${T.border}` }}>
              <p style={{ margin: 0, fontSize: 11, color: T.textMuted }}>{u.author?.name || "Sistema"} · {u.kind}</p>
              <p style={{ margin: "4px 0 0", fontSize: 13, color: T.text, whiteSpace: "pre-wrap" }}>{u.body}</p>
            </div>
          ))}
        </div>
      </div>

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
