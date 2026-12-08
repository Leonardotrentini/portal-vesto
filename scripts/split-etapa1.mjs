/**
 * One-shot splitter: gera base da Etapa 1 (theme, dates, phone, ui, api stubs).
 * Run: node scripts/split-etapa1.mjs
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");

function write(rel, content) {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content.replace(/\n+$/, "") + "\n", "utf8");
  console.log("wrote", rel);
}

write(
  "src/theme.js",
  `export const T = {
  bg: "#061a10", bgCard: "#0c2418", bgElevated: "#122e20", bgInput: "#0f2a1c", bgHover: "#152f21",
  gold: "#c4a962", goldLight: "#d4bc82", goldMuted: "#8a7d4a", goldDim: "#c4a96218", goldBorder: "#c4a96230",
  text: "#ede8dc", textSec: "#9a9588", textMuted: "#5c5749",
  border: "#1a3d2e", borderStrong: "#244a38",
  success: "#6b9e78", warning: "#c4a962", danger: "#c47070",
};
export const FONT = { serif: "'Cormorant Garamond', Georgia, serif", sans: "Inter, system-ui, sans-serif" };
export const LOGO_URL = "/logo-vesto.png";
export const LOGO_SM = LOGO_URL;
`
);

write(
  "src/lib/dates.js",
  `const TZ = "America/Sao_Paulo";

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
  return \`\${y}-\${m}-\${day}\`;
}

export function todayKey() {
  return dateKey(nowSP());
}

export function formatDayLabel(d) {
  return \`\${WEEKDAYS[d.getDay()]}, \${d.getDate()} \${MONTHS_SHORT[d.getMonth()]}\`;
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
  if (days < 0) return \`Atrasada há \${Math.abs(days)} dia\${Math.abs(days) === 1 ? "" : "s"}\`;
  if (days === 0) return "Vence hoje";
  if (days === 1) return "Vence amanhã";
  if (days <= 7) return \`Faltam \${days} dias\`;
  return \`Faltam \${days} dias\`;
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
  if (mins < 60) return \`\${mins}min\`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return \`\${hrs}h\`;
  const days = Math.floor(hrs / 24);
  return \`\${days}d\`;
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
`
);

write(
  "src/lib/phone.js",
  `/** Normaliza telefone BR para E.164 (55 + DDD + número). Retorna null se inválido. */
export function toE164BR(input) {
  if (!input) return null;
  let digits = String(input).replace(/\\D/g, "");
  if (digits.startsWith("55") && digits.length >= 12) {
    // ok
  } else if (digits.length === 10 || digits.length === 11) {
    digits = "55" + digits;
  } else if (digits.length === 12 || digits.length === 13) {
    if (!digits.startsWith("55")) return null;
  } else {
    return null;
  }
  if (digits.length < 12 || digits.length > 13) return null;
  return digits;
}

export function formatPhoneBR(e164) {
  if (!e164) return "";
  const d = String(e164).replace(/\\D/g, "");
  const local = d.startsWith("55") ? d.slice(2) : d;
  if (local.length === 11) {
    return \`(\${local.slice(0, 2)}) \${local.slice(2, 7)}-\${local.slice(7)}\`;
  }
  if (local.length === 10) {
    return \`(\${local.slice(0, 2)}) \${local.slice(2, 6)}-\${local.slice(6)}\`;
  }
  return e164;
}
`
);

for (const name of ["clients", "boards", "items", "reports", "profiles", "notifications", "settings"]) {
  write(
    `src/lib/api/${name}.js`,
    `/** @todo Etapa 3+ — API relacional para ${name} */\nexport async function list() { throw new Error("API v3 ainda não conectada"); }\n`
  );
}

console.log("done base");
