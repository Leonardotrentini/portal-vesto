import { useEffect, useMemo, useState } from "react";
import { T } from "../../theme.js";
import { Btn, panelStyle, sectionLabel } from "../../components/ui/index.jsx";
import { todayKey } from "../../lib/dates.js";
import { getCheckin, upsertMorningCheckin, upsertEveningCheckin } from "../../lib/api/checkins.js";
import { updateItem } from "../../lib/api/items.js";
import { getAppSettings } from "../../lib/api/settings.js";
import { nowSP } from "../../lib/dates.js";

function minutesNowSP() {
  const d = nowSP();
  return d.getHours() * 60 + d.getMinutes();
}

function parseTime(t) {
  if (!t) return 18 * 60;
  const [h, m] = String(t).slice(0, 5).split(":").map(Number);
  return h * 60 + m;
}

export default function CheckinCards({ profileId, todayItems, onRefresh }) {
  const today = todayKey();
  const [checkin, setCheckin] = useState(null);
  const [focus, setFocus] = useState("");
  const [blockers, setBlockers] = useState("");
  const [summary, setSummary] = useState("");
  const [closingOpen, setClosingOpen] = useState(false);
  const [closingMin, setClosingMin] = useState(18 * 60);

  useEffect(() => {
    if (!profileId) return;
    getCheckin(profileId, today).then((c) => {
      setCheckin(c);
      setFocus(c?.morning_focus || "");
      setBlockers(c?.blockers || "");
      setSummary(c?.done_summary || "");
    });
    getAppSettings().then((s) => setClosingMin(parseTime(s?.closing_report_time)));
  }, [profileId, today]);

  const showEvening = useMemo(() => minutesNowSP() >= closingMin - 60, [closingMin]);
  const doneToday = todayItems.filter((i) => i.completed_at?.startsWith?.(today) || i.status === "done");
  const pendingToday = todayItems.filter((i) => i.due_date === today && i.status !== "done");

  const saveMorning = async () => {
    const c = await upsertMorningCheckin(profileId, today, focus.trim());
    setCheckin(c);
  };

  const saveEvening = async () => {
    const c = await upsertEveningCheckin(profileId, today, {
      done_summary: summary.trim() || `Concluídas: ${doneToday.length}. Pendentes: ${pendingToday.length}.`,
      blockers: blockers.trim(),
    });
    setCheckin(c);
    setClosingOpen(false);
    onRefresh?.();
  };

  const reschedulePending = async () => {
    const tomorrow = new Date(today + "T12:00:00");
    tomorrow.setDate(tomorrow.getDate() + 1);
    const key = tomorrow.toISOString().slice(0, 10);
    for (const it of pendingToday) {
      await updateItem(it.id, { due_date: key });
    }
    onRefresh?.();
  };

  return (
    <>
      <div style={panelStyle}>
        <p style={sectionLabel}>Check-in da manhã</p>
        {!checkin?.morning_at ? (
          <>
            <p style={{ fontSize: 12, color: T.textSec, margin: "0 0 8px" }}>
              Você tem {todayItems.filter((i) => i.due_date === today).length} tarefa(s) hoje. O que é prioridade?
            </p>
            <textarea
              value={focus}
              onChange={(e) => setFocus(e.target.value)}
              rows={3}
              placeholder="Hoje meu foco é…"
              style={{ width: "100%", background: T.bgInput, border: `1px solid ${T.border}`, borderRadius: 8, padding: 12, color: T.text, fontSize: 13 }}
            />
            <Btn size="sm" style={{ marginTop: 8 }} onClick={saveMorning}>Salvar foco</Btn>
          </>
        ) : (
          <p style={{ margin: 0, fontSize: 13, color: T.text, whiteSpace: "pre-wrap" }}>{checkin.morning_focus}</p>
        )}
      </div>

      {showEvening && (
        <div style={panelStyle}>
          <p style={sectionLabel}>Fechamento do dia</p>
          {!checkin?.evening_at ? (
            <>
              <p style={{ fontSize: 12, color: T.textSec }}>✅ {doneToday.length} concluída(s) · ⏳ {pendingToday.length} ficou(ram) para depois</p>
              {pendingToday.length > 0 && (
                <Btn size="sm" variant="outline" style={{ margin: "8px 0" }} onClick={reschedulePending}>Reagendar pendentes de hoje para amanhã</Btn>
              )}
              <textarea
                value={blockers}
                onChange={(e) => setBlockers(e.target.value)}
                rows={2}
                placeholder="Travou em quê? / Preciso de…"
                style={{ width: "100%", background: T.bgInput, border: `1px solid ${T.border}`, borderRadius: 8, padding: 12, color: T.text, fontSize: 13, marginTop: 8 }}
              />
              {!closingOpen ? (
                <Btn size="sm" style={{ marginTop: 8 }} onClick={() => setClosingOpen(true)}>Fazer fechamento</Btn>
              ) : (
                <>
                  <textarea
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                    rows={2}
                    placeholder="Resumo do que foi feito (opcional)"
                    style={{ width: "100%", background: T.bgInput, border: `1px solid ${T.border}`, borderRadius: 8, padding: 12, color: T.text, fontSize: 13, marginTop: 8 }}
                  />
                  <Btn size="sm" style={{ marginTop: 8 }} onClick={saveEvening}>Salvar fechamento</Btn>
                </>
              )}
            </>
          ) : (
            <p style={{ margin: 0, fontSize: 13, color: T.textSec, whiteSpace: "pre-wrap" }}>
              {checkin.done_summary}
              {checkin.blockers ? `\n\nBloqueios: ${checkin.blockers}` : ""}
            </p>
          )}
        </div>
      )}
    </>
  );
}