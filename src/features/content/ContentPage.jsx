import { useEffect, useMemo, useState } from "react";
import { Calendar, List } from "lucide-react";
import { T, FONT } from "../../theme.js";
import { Btn, Input, Select, Modal, panelStyle, sectionLabel, Badge } from "../../components/ui/index.jsx";
import { MONTHS_SHORT, WEEKDAYS, dateKey } from "../../lib/dates.js";
import {
  CHANNEL_OPTS,
  PLAN_STATUS_LABEL,
  ENTRY_STATUS_LABEL,
  listContentPlans,
  createContentPlan,
  createContentEntry,
  updateContentEntry,
  deleteContentEntry,
  generatePlanWithAi,
  createProductionTasksForPlan,
  sendPlanToClient,
  clientApprovePlan,
  clientRequestPlanAdjustment,
} from "../../lib/api/content.js";
import { useAuth } from "../auth/AuthProvider.jsx";

function channelLabel(v) {
  return CHANNEL_OPTS.find((o) => o.value === v)?.label || v;
}

function monthCells(year, month) {
  const first = new Date(year, month, 1);
  const startPad = first.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < startPad; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(dateKey(new Date(year, month, d)));
  return cells;
}

export default function ContentPage({ clientId = undefined, client = null, readOnly = false, title }) {
  const { profile, isClient } = useAuth();
  const [plans, setPlans] = useState([]);
  const [view, setView] = useState("calendar");
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [briefing, setBriefing] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [planDraft, setPlanDraft] = useState({
    channel: "feed",
    period_start: "",
    period_end: "",
    period_label: "",
    notes: "",
  });
  const [entryOpen, setEntryOpen] = useState(false);
  const [entryDraft, setEntryDraft] = useState({ title: "", publish_date: "", hook: "", caption: "" });
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustText, setAdjustText] = useState("");
  const [calMonth, setCalMonth] = useState(() => {
    const n = new Date();
    return { y: n.getFullYear(), m: n.getMonth() };
  });

  const filters = useMemo(() => {
    if (clientId === undefined && !isClient) return {};
    if (isClient && profile?.client_id) return { client_id: profile.client_id };
    return { client_id: clientId ?? null };
  }, [clientId, isClient, profile?.client_id]);

  const load = async () => {
    const rows = await listContentPlans(
      isClient ? { client_id: profile.client_id } : filters,
    );
    setPlans(rows);
    if (!selectedPlanId && rows[0]?.id) setSelectedPlanId(rows[0].id);
  };

  useEffect(() => { load().catch(() => setPlans([])); }, [JSON.stringify(filters), isClient, profile?.client_id]);

  const selectedPlan = plans.find((p) => p.id === selectedPlanId) || plans[0];
  const entries = selectedPlan?.content_entries || [];

  const entriesByDate = useMemo(() => {
    const map = {};
    for (const e of entries) {
      map[e.publish_date] = map[e.publish_date] || [];
      map[e.publish_date].push(e);
    }
    return map;
  }, [entries]);

  const onCreatePlan = async () => {
    setBusy(true);
    setMsg("");
    try {
      const row = await createContentPlan({
        client_id: filters.client_id ?? null,
        channel: planDraft.channel,
        period_start: planDraft.period_start,
        period_end: planDraft.period_end,
        period_label: planDraft.period_label || `${MONTHS_SHORT[new Date(planDraft.period_start).getMonth()]} ${planDraft.period_start?.slice(0, 4)}`,
        notes: planDraft.notes || null,
        created_by: profile.id,
        status: "rascunho",
      });
      setNewOpen(false);
      setSelectedPlanId(row.id);
      await load();
      setMsg("Plano criado.");
    } catch (e) {
      setMsg(e.message || "Erro ao criar plano");
    } finally {
      setBusy(false);
    }
  };

  const onAddEntry = async () => {
    if (!selectedPlan) return;
    setBusy(true);
    try {
      await createContentEntry({
        plan_id: selectedPlan.id,
        title: entryDraft.title,
        publish_date: entryDraft.publish_date,
        hook: entryDraft.hook || null,
        caption: entryDraft.caption || null,
        status: "planejado",
        position: entries.length,
      });
      setEntryOpen(false);
      setEntryDraft({ title: "", publish_date: "", hook: "", caption: "" });
      await load();
    } catch (e) {
      setMsg(e.message || "Erro ao adicionar entrada");
    } finally {
      setBusy(false);
    }
  };

  const portalMode = readOnly || isClient;
  const canEdit = !portalMode && selectedPlan?.status === "rascunho";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontFamily: FONT.serif, color: T.text, fontSize: 22 }}>
            {title || (clientId === null ? "Conteúdo Vesto" : client ? `Conteúdo — ${client.company}` : "Conteúdo")}
          </h2>
          <p style={{ margin: "6px 0 0", fontSize: 13, color: T.textMuted }}>Cronogramas por canal com produção e aprovação.</p>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <button type="button" onClick={() => setView("calendar")} style={{ padding: 8, borderRadius: 8, border: `1px solid ${view === "calendar" ? T.goldBorder : T.border}`, background: view === "calendar" ? T.goldDim : "transparent", color: view === "calendar" ? T.gold : T.textMuted, cursor: "pointer" }}><Calendar size={16} /></button>
          <button type="button" onClick={() => setView("list")} style={{ padding: 8, borderRadius: 8, border: `1px solid ${view === "list" ? T.goldBorder : T.border}`, background: view === "list" ? T.goldDim : "transparent", color: view === "list" ? T.gold : T.textMuted, cursor: "pointer" }}><List size={16} /></button>
          {!portalMode && (
            <Btn size="sm" onClick={() => setNewOpen(true)}>Novo plano</Btn>
          )}
        </div>
      </div>

      {msg && <p style={{ fontSize: 13, color: T.textSec, margin: 0 }}>{msg}</p>}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {plans.length === 0 && <p style={{ color: T.textMuted, fontSize: 13 }}>Nenhum plano ainda.</p>}
        {plans.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setSelectedPlanId(p.id)}
            style={{
              padding: "8px 12px",
              borderRadius: 10,
              border: `1px solid ${selectedPlan?.id === p.id ? T.goldBorder : T.border}`,
              background: selectedPlan?.id === p.id ? T.goldDim : T.bgCard,
              cursor: "pointer",
              textAlign: "left",
            }}
          >
            <div style={{ fontSize: 13, color: T.text, fontWeight: 600 }}>{p.period_label || channelLabel(p.channel)}</div>
            <div style={{ fontSize: 11, color: T.textMuted }}>
              {channelLabel(p.channel)} · {PLAN_STATUS_LABEL[p.status] || p.status}
            </div>
          </button>
        ))}
      </div>

      {selectedPlan && (
        <div style={panelStyle}>
          <PlanHeader plan={selectedPlan} />

          {canEdit && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
              <Input label="Briefing para IA" textarea value={briefing} onChange={setBriefing} />
              <Btn
                size="sm"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const { created } = await generatePlanWithAi(selectedPlan.id, { client, briefing });
                    setMsg(`${created.length} entrada(s) geradas com IA.`);
                    await load();
                  } catch (e) {
                    setMsg(e.message || "Falha na IA");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Gerar cronograma com IA
              </Btn>
              <Btn size="sm" variant="outline" onClick={() => setEntryOpen(true)}>Adicionar peça</Btn>
              <Btn
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const items = await createProductionTasksForPlan(selectedPlan.id, profile.id);
                    setMsg(`${items.length} tarefa(s) na Fila de produção criativa.`);
                    await load();
                  } catch (e) {
                    setMsg(e.message || "Erro ao criar tarefas");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Criar tarefas de produção
              </Btn>
              {selectedPlan.client_id && (
                <Btn
                  size="sm"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await sendPlanToClient(selectedPlan.id);
                      setMsg("Cronograma enviado ao cliente.");
                      await load();
                    } catch (e) {
                      setMsg(e.message || "Erro ao enviar");
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Enviar para o cliente
                </Btn>
              )}
            </div>
          )}

          {isClient && selectedPlan.status === "enviado_cliente" && selectedPlan.client_approval_status === "pendente" && (
            <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
              <Btn size="sm" onClick={async () => { await clientApprovePlan(selectedPlan.id); setMsg("Cronograma aprovado. Obrigado!"); await load(); }}>Aprovar cronograma</Btn>
              <Btn size="sm" variant="outline" onClick={() => { setAdjustText(""); setAdjustOpen(true); }}>Pedir ajuste</Btn>
            </div>
          )}

          {view === "list" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {entries.map((e) => (
                <div key={e.id} style={{ padding: 12, border: `1px solid ${T.border}`, borderRadius: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <div>
                      <p style={{ margin: 0, color: T.text, fontWeight: 600 }}>{e.title}</p>
                      <p style={{ margin: "4px 0 0", fontSize: 12, color: T.textMuted }}>
                        {e.publish_date} · {ENTRY_STATUS_LABEL[e.status]}
                      </p>
                      {e.hook && <p style={{ margin: "8px 0 0", fontSize: 13, color: T.textSec }}>{e.hook}</p>}
                    </div>
                    {canEdit && (
                      <Btn size="sm" variant="danger" onClick={() => deleteContentEntry(e.id).then(load)}>Remover</Btn>
                    )}
                  </div>
                </div>
              ))}
              {entries.length === 0 && <p style={{ color: T.textMuted, fontSize: 13 }}>Sem peças neste plano.</p>}
            </div>
          )}

          {view === "calendar" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                <Btn size="sm" variant="ghost" onClick={() => setCalMonth((c) => (c.m === 0 ? { y: c.y - 1, m: 11 } : { y: c.y, m: c.m - 1 }))}>‹</Btn>
                <span style={{ color: T.text, fontFamily: FONT.serif }}>{MONTHS_SHORT[calMonth.m]} {calMonth.y}</span>
                <Btn size="sm" variant="ghost" onClick={() => setCalMonth((c) => (c.m === 11 ? { y: c.y + 1, m: 0 } : { y: c.y, m: c.m + 1 }))}>›</Btn>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4, fontSize: 11, color: T.textMuted, marginBottom: 4 }}>
                {WEEKDAYS.map((w) => <div key={w} style={{ textAlign: "center" }}>{w}</div>)}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4 }}>
                {monthCells(calMonth.y, calMonth.m).map((key, idx) => (
                  <div
                    key={idx}
                    style={{
                      minHeight: 72,
                      background: key ? T.bgInput : "transparent",
                      border: `1px solid ${T.border}`,
                      borderRadius: 8,
                      padding: 4,
                    }}
                  >
                    {key && (
                      <>
                        <div style={{ fontSize: 11, color: T.textMuted }}>{key.slice(8)}</div>
                        {(entriesByDate[key] || []).map((e) => (
                          <div key={e.id} style={{ fontSize: 10, color: T.gold, marginTop: 2, lineHeight: 1.2 }}>{e.title}</div>
                        ))}
                      </>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <Modal open={newOpen} onClose={() => setNewOpen(false)} title="Novo plano de conteúdo" footer={<><Btn variant="secondary" onClick={() => setNewOpen(false)}>Cancelar</Btn><Btn disabled={busy} onClick={onCreatePlan}>Criar</Btn></>}>
        <Select label="Canal" value={planDraft.channel} onChange={(v) => setPlanDraft((d) => ({ ...d, channel: v }))} options={CHANNEL_OPTS} />
        <div style={{ height: 10 }} />
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <Input label="Início do período" type="date" value={planDraft.period_start} onChange={(v) => setPlanDraft((d) => ({ ...d, period_start: v }))} />
          <Input label="Fim do período" type="date" value={planDraft.period_end} onChange={(v) => setPlanDraft((d) => ({ ...d, period_end: v }))} />
        </div>
        <div style={{ height: 10 }} />
        <Input label="Rótulo (opcional)" value={planDraft.period_label} onChange={(v) => setPlanDraft((d) => ({ ...d, period_label: v }))} placeholder="Dezembro 2025" />
        <div style={{ height: 10 }} />
        <Input label="Notas" textarea value={planDraft.notes} onChange={(v) => setPlanDraft((d) => ({ ...d, notes: v }))} />
      </Modal>

      <Modal open={entryOpen} onClose={() => setEntryOpen(false)} title="Nova peça" footer={<><Btn variant="secondary" onClick={() => setEntryOpen(false)}>Cancelar</Btn><Btn disabled={busy} onClick={onAddEntry}>Salvar</Btn></>}>
        <Input label="Título" value={entryDraft.title} onChange={(v) => setEntryDraft((d) => ({ ...d, title: v }))} />
        <div style={{ height: 10 }} />
        <Input label="Data de publicação" type="date" value={entryDraft.publish_date} onChange={(v) => setEntryDraft((d) => ({ ...d, publish_date: v }))} />
        <div style={{ height: 10 }} />
        <Input label="Gancho" textarea value={entryDraft.hook} onChange={(v) => setEntryDraft((d) => ({ ...d, hook: v }))} />
        <div style={{ height: 10 }} />
        <Input label="Legenda" textarea value={entryDraft.caption} onChange={(v) => setEntryDraft((d) => ({ ...d, caption: v }))} />
      </Modal>

      <Modal
        open={adjustOpen}
        onClose={() => setAdjustOpen(false)}
        title="Pedir ajuste no cronograma"
        footer={<><Btn variant="secondary" onClick={() => setAdjustOpen(false)}>Cancelar</Btn><Btn onClick={async () => {
          try {
            await clientRequestPlanAdjustment(selectedPlan.id, adjustText);
            setAdjustOpen(false);
            setMsg("Ajuste enviado à equipe.");
            await load();
          } catch (e) {
            setMsg(e.message || "Erro");
          }
        }}>Enviar</Btn></>}
      >
        <Input label="O que mudar?" textarea value={adjustText} onChange={setAdjustText} placeholder="Descreva o ajuste desejado (obrigatório)" />
      </Modal>
    </div>
  );
}

function PlanHeader({ plan }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 14, gap: 12 }}>
      <div>
        <p style={sectionLabel}>Plano selecionado</p>
        <p style={{ margin: 0, color: T.text, fontSize: 16, fontWeight: 600 }}>{plan.period_label || "Cronograma"}</p>
        <p style={{ margin: "4px 0 0", fontSize: 12, color: T.textMuted }}>
          {channelLabel(plan.channel)} · {plan.period_start} → {plan.period_end}
        </p>
      </div>
      <Badge label={PLAN_STATUS_LABEL[plan.status] || plan.status} />
    </div>
  );
}