const TZ = "America/Sao_Paulo";

export const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
export const MONTHS_SHORT = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

export function nowSP() {
  return new Date(new Date().toLocaleString("en-US", { timeZone: TZ }));
}

export function getGreeting() {
  const h = nowSP().getHours();
  if (h >= 5 && h < 12) return "Bom dia";
  if (h >= 12 && h < 18) return "Boa tarde";
  return "Boa noite";
}

export function dateKey(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function todayKey() {
  return dateKey(nowSP());
}

export function formatDayLabel(d) {
  return `${WEEKDAYS[d.getDay()]}, ${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
}

export function daysUntilDeadline(deadline) {
  const today = nowSP();
  today.setHours(0, 0, 0, 0);
  const due = new Date(deadline + "T00:00:00");
  return Math.ceil((due - today) / 86400000);
}

export function isOverdue(task) {
  return task.deadline && task.status !== "done" && daysUntilDeadline(task.deadline) < 0;
}

export function deadlineText(deadline) {
  const days = daysUntilDeadline(deadline);
  if (days < 0) return `Atrasada há ${Math.abs(days)} dia${Math.abs(days) === 1 ? "" : "s"}`;
  if (days === 0) return "Vence hoje";
  if (days === 1) return "Vence amanhã";
  if (days <= 7) return `Faltam ${days} dias`;
  return `Faltam ${days} dias`;
}

export function deadlineStyle(deadline, T) {
  const days = daysUntilDeadline(deadline);
  if (days < 0) return { color: T.danger, bg: T.danger + "18" };
  if (days <= 1) return { color: T.warning, bg: T.warning + "18" };
  if (days <= 3) return { color: "#eab308", bg: "#eab30818" };
  return { color: T.textMuted, bg: T.bgInput };
}

export function timeAgo(iso) {
  if (!iso) return "";
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "agora";
  if (mins < 60) return `${mins}min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d`;
}

export function addBusinessDays(startKey, days) {
  const d = new Date(startKey + "T12:00:00");
  let left = days;
  while (left > 0) {
    d.setDate(d.getDate() + 1);
    const wd = d.getDay();
    if (wd !== 0 && wd !== 6) left--;
  }
  return dateKey(d);
}

export function subtractBusinessDays(startKey, days) {
  const d = new Date(startKey + "T12:00:00");
  let left = days;
  while (left > 0) {
    d.setDate(d.getDate() - 1);
    const wd = d.getDay();
    if (wd !== 0 && wd !== 6) left--;
  }
  return dateKey(d);
}
