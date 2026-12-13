import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Plus, Check } from "lucide-react";
import { T, FONT } from "../../theme.js";
import { Btn, panelStyle, sectionLabel, PageHeader, Modal, Input, Select } from "../../components/ui/index.jsx";
import { useAuth } from "../auth/AuthProvider.jsx";
import { getGreeting, todayKey, daysUntilDeadline, formatDayLabel, nowSP, dateKey } from "../../lib/dates.js";
import { listMyDayItems, listTeamDayItems, listDoneItems, archiveItems, createItem, completeItem, getItem } from "../../lib/api/items.js";
import { listClientsLite } from "../../lib/api/clients.js";
import { listStaff } from "../../lib/api/profiles.js";
import { listBoards, ensurePersonalBoard } from "../../lib/api/boards.js";
import { supabase } from "../../lib/supabase.js";
import CheckinCards from "./CheckinCards.jsx";

const ItemDrawer = lazy(() => import("../boards/ItemDrawer.jsx"));

const emptyForm = {
  title: "",
  client_id: "",
  assignee_ids: [],
  description: "",
  priority: "media",
  due_date: "",
};

export default function MyDayPage() {
  const { profile, isAdmin } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [items, setItems] = useState([]);
  const [doneItems, setDoneItems] = useState([]);
  const [archiving, setArchiving] = useState(false);
  const [clients, setClients] = useState([]);
  const [staff, setStaff] = useState([]);
  const [personalBoardId, setPersonalBoardId] = useState(null);
  const [quickTitle, setQuickTitle] = useState("");
  const [loading, setLoading] = useState(true);
  const [selectedItem, setSelectedItem] = useState(null);
  const [notes, setNotes] = useState([]);
  const [noteText, setNoteText] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [personFilter, setPersonFilter] = useState("all"); // all | profileId
  const [waFeedback, setWaFeedback] = useState("");
  const [completeTarget, setCompleteTarget] = useState(null);
  const [completeObs, setCompleteObs] = useState("");
  const [completeError, setCompleteError] = useState("");
  const [completing, setCompleting] = useState(false);

  const load = async ({ soft = false } = {}) => {
    if (!profile?.id) return;
    if (!soft) setLoading(true);
    try {
      const teamPromise = isAdmin
        ? listStaff().then((team) => (team || []).filter((p) => p.active !== false)).catch(() => [])
        : Promise.resolve([]);

      const [its, team, done] = await Promise.all([
        isAdmin ? listTeamDayItems().catch(() => listMyDayItems(profile.id)) : listMyDayItems(profile.id),
        teamPromise,
        listDoneItems(isAdmin ? null : profile.id).catch(() => []),
      ]);
      setItems(its);
      setDoneItems(done);
      if (team.length) setStaff(team);
      if (!soft) setLoading(false);

      const [cls, boards] = await Promise.all([
        listClientsLite().catch(() => []),
        listBoards().catch(() => null),
      ]);
      setClients(cls);
      // Cada pessoa usa o próprio "Meu checklist"; cria na primeira vez se não existir
      // Se a lista de quadros falhou, não cria nada (evita quadro duplicado)
      const personal = !boards ? null : await ensurePersonalBoard(profile.id, boards).catch((e) => {
        console.warn("Quadro pessoal:", e?.message || e);
        return null;
      });
      setPersonalBoardId(personal?.id || null);

      const { data: n } = await supabase
        .from("personal_notes")
        .select("id,text,created_at")
        .eq("owner_id", profile.id)
        .order("created_at", { ascending: false })
        .limit(20);
      setNotes(n || []);
    } catch {
      if (!soft) setLoading(false);
    }
  };

  useEffect(() => { load(); }, [profile?.id, isAdmin]);

  useEffect(() => {
    const id = searchParams.get("item");
    if (!id) { setSelectedItem(null); return; }
    getItem(id).then(setSelectedItem).catch(() => {});
  }, [searchParams]);

  const staffById = useMemo(() => Object.fromEntries(staff.map((p) => [p.id, p])), [staff]);

  const visibleItems = useMemo(() => {
    if (!isAdmin || personFilter === "all") return items;
    return items.filter((it) => (it.assignee_ids || []).includes(personFilter));
  }, [items, isAdmin, personFilter]);

  const visibleDone = useMemo(() => {
    if (!isAdmin || personFilter === "all") return doneItems;
    return doneItems.filter((it) => (it.assignee_ids || []).includes(personFilter));
  }, [doneItems, isAdmin, personFilter]);

  const today = todayKey();
  const grouped = useMemo(() => {
    const overdue = [];
    const todayItems = [];
    const tomorrow = [];
    const week = [];
    const noDue = [];
    const tomorrowKey = (() => { const d = nowSP(); d.setDate(d.getDate() + 1); return dateKey(d); })();
    for (const it of visibleItems) {
      if (!it.due_date) { noDue.push(it); continue; }
      const days = daysUntilDeadline(it.due_date);
      if (days < 0) overdue.push(it);
      else if (it.due_date === today) todayItems.push(it);
      else if (it.due_date === tomorrowKey) tomorrow.push(it);
      else if (days <= 7) week.push(it);
      else noDue.push(it);
    }
    const byPrio = (a, b) => {
      const order = { urgente: 0, alta: 1, media: 2, baixa: 3 };
      return (order[a.priority] ?? 2) - (order[b.priority] ?? 2) || String(a.due_time || "").localeCompare(String(b.due_time || ""));
    };
    todayItems.sort(byPrio);
    return { overdue, todayItems, tomorrow, week, noDue };
  }, [visibleItems, today]);

  const counters = {
    atrasadas: grouped.overdue.length,
    hoje: grouped.todayItems.length,
    amanha: grouped.tomorrow.length,
    semana: grouped.week.length,
  };

  const openCreateModal = (presetTitle = "") => {
    setForm({
      ...emptyForm,
      title: presetTitle || quickTitle.trim(),
      assignee_ids: profile?.id ? [profile.id] : [],
      due_date: today,
      priority: "media",
    });
    setFormError("");
    setModalOpen(true);
    if (!staff.length) {
      listStaff()
        .then((team) => setStaff((team || []).filter((p) => p.active !== false)))
        .catch(() => setStaff([]));
    }
  };

  const toggleFormAssignee = (id) => {
    setForm((f) => {
      const cur = f.assignee_ids || [];
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
      return { ...f, assignee_ids: next };
    });
  };

  const submitTask = async () => {
    const title = form.title.trim();
    if (!title) {
      setFormError("Informe o título da tarefa.");
      return;
    }
    if (!form.assignee_ids?.length) {
      setFormError("Selecione pelo menos um responsável.");
      return;
    }
    if (!personalBoardId) {
      setFormError("Quadro pessoal ainda não existe.");
      return;
    }

    setSaving(true);
    setFormError("");
    try {
      const created = await createItem({
        board_id: personalBoardId,
        title,
        description: form.description.trim() || null,
        client_id: form.client_id || null,
        assignee_ids: form.assignee_ids,
        priority: form.priority || "media",
        due_date: form.due_date || today,
        status: "todo",
        created_by: profile.id,
      });

      const n = created?._notify;
      if (n?.whatsapp_sent > 0) {
        setWaFeedback(`WhatsApp enviado para ${n.whatsapp_sent} pessoa(s).`);
      } else if (n?.whatsapp_skipped > 0) {
        setWaFeedback("Tarefa criada, mas algum responsável está sem WhatsApp cadastrado.");
      } else if (n?.error) {
        setWaFeedback(`Tarefa criada. WhatsApp: ${n.error}`);
      } else {
        setWaFeedback("Tarefa criada e notificação disparada.");
      }
      window.setTimeout(() => setWaFeedback(""), 5000);

      setModalOpen(false);
      setQuickTitle("");
      setForm(emptyForm);
      await load();
    } catch (e) {
      setFormError(e?.message || "Não foi possível criar a tarefa.");
    } finally {
      setSaving(false);
    }
  };

  const toggleDone = (item, e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    setCompleteTarget(item);
    setCompleteObs("");
    setCompleteError("");
  };

  const confirmQuickComplete = async () => {
    if (!completeTarget) return;
    const obs = completeObs.trim();
    if (!obs) {
      setCompleteError("Descreva o que foi feito no relatório.");
      return;
    }
    setCompleting(true);
    setCompleteError("");
    try {
      await completeItem(completeTarget.id, profile.id, { observation: obs });
      setCompleteTarget(null);
      setWaFeedback("Tarefa concluída. Leo avisado no WhatsApp.");
      window.setTimeout(() => setWaFeedback(""), 4000);
      await load({ soft: true });
    } catch (err) {
      setCompleteError(err?.message || "Não foi possível concluir a tarefa.");
    } finally {
      setCompleting(false);
    }
  };

  const giveBaixa = async (ids, e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    if (!ids.length || archiving) return;
    if (ids.length > 1 && !window.confirm(`Dar baixa em ${ids.length} tarefas finalizadas? Elas saem desta lista.`)) return;
    setArchiving(true);
    try {
      await archiveItems(ids);
      setDoneItems((cur) => cur.filter((it) => !ids.includes(it.id)));
    } catch (err) {
      setWaFeedback(err?.message || "Não foi possível dar baixa.");
      window.setTimeout(() => setWaFeedback(""), 5000);
    } finally {
      setArchiving(false);
    }
  };

  const formatDoneAt = (iso) => {
    if (!iso) return "";
    return new Date(iso).toLocaleString("pt-BR", {
      timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
    });
  };

  const openItem = (item) => {
    setSearchParams({ item: item.id });
  };

  const myClients = clients.filter((c) => c.owner_id === profile?.id || c.executor_id === profile?.id);
  const clientOptions = [
    { value: "", label: "Interna / sem cliente" },
    ...clients.map((c) => ({ value: c.id, label: c.company })),
  ];
  const formStaff = staff.length
    ? staff
    : profile?.id
      ? [{ id: profile.id, name: profile.name || "Eu" }]
      : [];

  const assigneeLabel = (it) => {
    const ids = it.assignee_ids || [];
    if (!ids.length) return "Sem responsável";
    return ids.map((id) => staffById[id]?.name || "—").join(", ");
  };

  const Section = ({ title, color, list }) => (
    <div style={{ marginBottom: 20, position: "relative", zIndex: 2 }}>
      <p style={{ ...sectionLabel, color: color || T.goldMuted }}>{title} ({list.length})</p>
      {list.length === 0 ? (
        <p style={{ fontSize: 12, color: T.textMuted, fontStyle: "italic", margin: 0 }}>—</p>
      ) : list.map((it) => (
        <div
          key={it.id}
          onClick={() => openItem(it)}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "12px 14px",
            background: T.bgInput,
            border: `1px solid ${T.border}`,
            borderRadius: 8,
            marginBottom: 6,
            cursor: "pointer",
            position: "relative",
            zIndex: 2,
          }}
        >
          <button
            type="button"
            aria-label="Concluir tarefa"
            onClick={(e) => toggleDone(it, e)}
            style={{
              width: 28,
              height: 28,
              flexShrink: 0,
              borderRadius: 6,
              border: `2px solid ${T.goldMuted}`,
              background: "transparent",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: T.gold,
            }}
          />

          <div style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
            <p style={{ margin: 0, fontSize: 13, color: T.text, fontWeight: 500 }}>{it.title}</p>
            <p style={{ margin: "3px 0 0", fontSize: 11, color: T.textMuted }}>
              {isAdmin ? `${assigneeLabel(it)} · ` : ""}
              {it.boards?.name || "Quadro"} · {it.clients?.company || "Interna"} · {it.priority}
              {it.due_time ? ` · ${String(it.due_time).slice(0, 5)}` : ""}
            </p>
          </div>
        </div>
      ))}
    </div>
  );

  if (loading) {
    return <div style={{ padding: 40, color: T.textMuted }}>Carregando seu dia...</div>;
  }

  return (
    <div style={{ flex: 1, overflowY: "auto", padding: "28px clamp(18px, 3vw, 36px) 48px", maxWidth: 1200, margin: "0 auto", width: "100%" }}>
      <PageHeader
        eyebrow={formatDayLabel(nowSP())}
        title={`${getGreeting()}, ${profile?.name?.split(" ")[0] || ""}.`}
        subtitle={isAdmin
          ? "Visão admin — tarefas de toda a equipe, com filtro por pessoa."
          : "Foque no que move a operação hoje — check-in, tarefas e notas."}
      />

      <div className="vesto-enter vesto-enter-delay-1" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 12, marginBottom: 20 }}>
        {[
          ["Atrasadas", counters.atrasadas, T.danger],
          ["Hoje", counters.hoje, T.warning],
          ["Amanhã", counters.amanha, T.gold],
          ["Esta semana", counters.semana, T.textSec],
        ].map(([label, value, color]) => (
          <div key={label} style={{ ...panelStyle, padding: "16px 16px", textAlign: "center" }}>
            <p style={{ margin: 0, fontSize: 30, fontFamily: FONT.serif, color, fontWeight: 600, letterSpacing: "-0.02em" }}>{value}</p>
            <p style={{ margin: "6px 0 0", fontSize: 10, color: T.textMuted, textTransform: "uppercase", letterSpacing: ".1em", fontWeight: 600 }}>{label}</p>
          </div>
        ))}
      </div>

      {isAdmin && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 20 }}>
          {[
            { id: "all", label: "Todos" },
            ...staff.map((p) => ({ id: p.id, label: p.name })),
          ].map((opt) => {
            const on = personFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPersonFilter(opt.id)}
                style={{
                  padding: "7px 12px",
                  borderRadius: 8,
                  border: `1px solid ${on ? T.goldBorder : T.border}`,
                  background: on ? T.goldDim : "transparent",
                  color: on ? T.goldLight : T.textSec,
                  cursor: "pointer",
                  fontSize: 12,
                  fontFamily: FONT.sans,
                  fontWeight: on ? 600 : 500,
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 1.4fr) minmax(260px, 0.9fr)",
          gap: 16,
          alignItems: "start",
          position: "relative",
        }}
        className="myday-grid"
      >
        <div style={{ position: "relative", zIndex: 2, minWidth: 0 }}>
          <div style={{ ...panelStyle, marginBottom: 16 }}>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    openCreateModal(quickTitle);
                  }
                }}
                placeholder="Nova tarefa…"
                style={{ flex: 1, background: T.bgInput, border: `1px solid ${T.border}`, borderRadius: 8, padding: "10px 12px", fontSize: 13, color: T.text, outline: "none", fontFamily: FONT.sans }}
              />
              <Btn size="sm" onClick={() => openCreateModal(quickTitle)} disabled={!personalBoardId} title="Criar tarefa">
                <Plus size={14} />
              </Btn>
            </div>
            {!personalBoardId && <p style={{ margin: "8px 0 0", fontSize: 11, color: T.textMuted }}>Não foi possível preparar seu quadro pessoal. Recarregue a página; se continuar, avise o administrador.</p>}
            {waFeedback && <p style={{ margin: "8px 0 0", fontSize: 12, color: T.goldLight }}>{waFeedback}</p>}
          </div>

          <Section title="Atrasadas" color={T.danger} list={grouped.overdue} />
          <Section title="Hoje" list={grouped.todayItems} />
          <Section title="Amanhã" list={grouped.tomorrow} />
          <Section title="Esta semana" list={grouped.week} />
          <Section title="Sem prazo" list={grouped.noDue} />

          <div style={{ marginBottom: 20, position: "relative", zIndex: 2 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <p style={{ ...sectionLabel, color: T.success }}>Finalizadas ({visibleDone.length})</p>
              {isAdmin && visibleDone.length > 1 && (
                <button
                  type="button"
                  disabled={archiving}
                  onClick={(e) => giveBaixa(visibleDone.map((it) => it.id), e)}
                  style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontSize: 11, color: T.textSec, fontFamily: FONT.sans, textDecoration: "underline" }}
                >
                  Dar baixa em todas
                </button>
              )}
            </div>
            {visibleDone.length === 0 ? (
              <p style={{ fontSize: 12, color: T.textMuted, fontStyle: "italic", margin: 0 }}>—</p>
            ) : visibleDone.map((it) => (
              <div
                key={it.id}
                onClick={() => openItem(it)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: "12px 14px",
                  background: T.bgInput,
                  border: `1px solid ${T.border}`,
                  borderRadius: 8,
                  marginBottom: 6,
                  cursor: "pointer",
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 28,
                    height: 28,
                    flexShrink: 0,
                    borderRadius: 6,
                    border: `2px solid ${T.success}`,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: T.success,
                  }}
                >
                  <Check size={15} />
                </span>
                <div style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
                  <p style={{ margin: 0, fontSize: 13, color: T.textSec, fontWeight: 500, textDecoration: "line-through" }}>{it.title}</p>
                  <p style={{ margin: "3px 0 0", fontSize: 11, color: T.textMuted }}>
                    {isAdmin ? `${assigneeLabel(it)} · ` : ""}
                    {it.clients?.company || "Interna"}
                    {it.completed_at ? ` · finalizada ${formatDoneAt(it.completed_at)}` : ""}
                    {isAdmin && staffById[it.completed_by]?.name ? ` por ${staffById[it.completed_by].name}` : ""}
                  </p>
                </div>
                {isAdmin && (
                  <Btn size="sm" variant="secondary" disabled={archiving} onClick={(e) => giveBaixa([it.id], e)}>
                    Dar baixa
                  </Btn>
                )}
              </div>
            ))}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16, position: "relative", zIndex: 1, minWidth: 0 }}>
          <CheckinCards profileId={profile?.id} todayItems={visibleItems} onRefresh={() => load({ soft: true })} />
          <div style={panelStyle}>
            <p style={sectionLabel}>Meus clientes</p>
            {myClients.length === 0 ? (
              <p style={{ fontSize: 12, color: T.textMuted, margin: 0 }}>Nenhum cliente vinculado.</p>
            ) : myClients.map((c) => (
              <button key={c.id} type="button" onClick={() => navigate(`/clientes/${c.id}`)} style={{ display: "flex", width: "100%", alignItems: "center", gap: 10, background: "none", border: "none", padding: "8px 0", cursor: "pointer", textAlign: "left" }}>
                <span style={{ width: 8, height: 8, borderRadius: "50%", background: c.health === "vermelho" ? T.danger : c.health === "amarelo" ? T.warning : T.success }} />
                <span style={{ flex: 1, fontSize: 13, color: T.text }}>{c.company}</span>
                <span style={{ fontSize: 10, color: T.textMuted }}>{c.phase}</span>
              </button>
            ))}
          </div>

          <div style={panelStyle}>
            <p style={sectionLabel}>Notas rápidas</p>
            <textarea value={noteText} onChange={(e) => setNoteText(e.target.value)} rows={3} placeholder="Escreva uma nota..." style={{ width: "100%", background: T.bgInput, border: `1px solid ${T.border}`, borderRadius: 8, padding: 12, color: T.text, fontFamily: FONT.sans, fontSize: 13, marginBottom: 8 }} />
            <Btn size="sm" onClick={async () => {
              if (!noteText.trim()) return;
              await supabase.from("personal_notes").insert({ owner_id: profile.id, text: noteText.trim() });
              setNoteText("");
              load();
            }}>Salvar</Btn>
            <div style={{ marginTop: 12 }}>
              {notes.map((n) => (
                <div key={n.id} style={{ background: T.bgInput, border: `1px solid ${T.border}`, borderRadius: 8, padding: 10, marginBottom: 6, fontSize: 12, color: T.text }}>{n.text}</div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <Modal
        open={Boolean(completeTarget)}
        onClose={() => !completing && setCompleteTarget(null)}
        title="Finalizar tarefa"
        footer={
          <>
            <Btn variant="secondary" disabled={completing} onClick={() => setCompleteTarget(null)}>Cancelar</Btn>
            <Btn disabled={completing} onClick={confirmQuickComplete}>{completing ? "Salvando…" : "Concluir e avisar"}</Btn>
          </>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <p style={{ margin: 0, fontSize: 13, color: T.textSec }}>
            <strong style={{ color: T.text }}>{completeTarget?.title}</strong>
            <br />
            Descreva o que foi feito. O Leo recebe no WhatsApp quem finalizou + o relatório.
          </p>
          <Input
            label="Observação / relatório"
            textarea
            value={completeObs}
            onChange={setCompleteObs}
            placeholder="O que foi feito nesta tarefa?"
          />
          {completeError && <p style={{ margin: 0, fontSize: 12, color: T.danger }}>{completeError}</p>}
        </div>
      </Modal>

      <Modal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title="Nova tarefa"
        footer={
          <>
            <Btn variant="secondary" disabled={saving} onClick={() => setModalOpen(false)}>Cancelar</Btn>
            <Btn disabled={saving} onClick={submitTask}>{saving ? "Criando…" : "Criar e notificar"}</Btn>
          </>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <Input
            label="Título"
            value={form.title}
            onChange={(v) => setForm((f) => ({ ...f, title: v }))}
            placeholder="O que precisa ser feito?"
          />
          <Select
            label="Cliente"
            value={form.client_id}
            onChange={(v) => setForm((f) => ({ ...f, client_id: v }))}
            options={clientOptions}
          />
          <div>
            <p style={{ margin: "0 0 8px", fontSize: 12, color: T.goldMuted, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".08em" }}>
              Responsáveis
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {formStaff.map((p) => {
                const on = (form.assignee_ids || []).includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={saving}
                    onClick={() => toggleFormAssignee(p.id)}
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
                    {p.id === profile?.id ? `${p.name} (eu)` : p.name}
                  </button>
                );
              })}
            </div>
          </div>
          <Input
            label="O que fazer (bloco de notas)"
            textarea
            value={form.description}
            onChange={(v) => setForm((f) => ({ ...f, description: v }))}
            placeholder="Detalhes, contexto, links…"
          />
          <Select
            label="Prioridade"
            value={form.priority}
            onChange={(v) => setForm((f) => ({ ...f, priority: v }))}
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
            value={form.due_date}
            onChange={(v) => setForm((f) => ({ ...f, due_date: v }))}
          />
          {formError && <p style={{ margin: 0, fontSize: 12, color: T.danger }}>{formError}</p>}
          <p style={{ margin: 0, fontSize: 12, color: T.textMuted }}>
            Cada responsável marcado recebe no WhatsApp e vê a tarefa no Meu dia. Quando alguém concluir, você é avisado.
          </p>
        </div>
      </Modal>

      {selectedItem && (
        <Suspense fallback={null}>
          <ItemDrawer
            item={selectedItem}
            open={Boolean(selectedItem)}
            onClose={() => { setSearchParams({}); setSelectedItem(null); }}
            onSaved={() => load({ soft: true })}
          />
        </Suspense>
      )}
    </div>
  );
}
