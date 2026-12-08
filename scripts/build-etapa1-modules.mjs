/**
 * Constrói módulos da Etapa 1 a partir de portal-vesto.jsx.
 * Preserva comportamento; adiciona exports e imports.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const lines = fs.readFileSync(path.join(root, "portal-vesto.jsx"), "utf8").split(/\r?\n/);

function slice(a, b) {
  return lines.slice(a - 1, b).join("\n");
}
function write(rel, content) {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content.replace(/\n+$/, "") + "\n", "utf8");
  console.log("wrote", rel, "(" + content.split("\n").length + " lines)");
}

// ── UI (já temos index.jsx — sobrescrever com versão limpa do monolito) ──
// skip — already written

// ── helpers / constants / data layer pieces ──
const helpersBody = slice(18, 353)
  .replace(/^const T = [\s\S]*?^const LOGO_SM = LOGO_URL;\n?/m, "")
  .replace(/^const FONT = .*?\n/m, "")
  .replace(/^const LOGO_URL = .*?\n/m, "")
  .replace(/function getGreeting\(\) \{[\s\S]*?\n\}\n/, "")
  .replace(/function dateKey\(d\) \{[\s\S]*?\n\}\n/, "")
  .replace(/function formatDayLabel\(d\) \{[\s\S]*?\n\}\n/, "")
  .replace(/const WEEKDAYS = .*?\n/, "")
  .replace(/const MONTHS_SHORT = .*?\n/, "")
  .replace(/function daysUntilDeadline\(deadline\) \{[\s\S]*?\n\}\n/, "")
  .replace(/function isOverdue\(task\) \{[\s\S]*?\n\}\n/, "")
  .replace(/function deadlineText\(deadline\) \{[\s\S]*?\n\}\n/, "")
  .replace(/function deadlineStyle\(deadline\) \{[\s\S]*?\n\}\n/, "")
  .replace(/function timeAgo\(iso\) \{[\s\S]*?\n\}\n/, "");

write(
  "src/lib/portal-helpers.js",
  `import { AlertCircle, Clock, CheckCircle2, ClipboardList, BarChart3 } from "lucide-react";
import { daysUntilDeadline, isOverdue, deadlineText, timeAgo } from "./dates.js";

${helpersBody}

export {
  STORAGE_KEY, READ_NOTIFS_KEY, SIDEBAR_KEY,
  DEFAULT_ADMINS, normalizeAdmins, normalizeData, findAdmin,
  getClientsForAdmin, isClientResponsible, isVestoResponsible,
  getResponsibleLabel, buildResponsibleOptions, normalizeTaskResponsible, taskAssignedToClient,
  DEFAULT_LABELS, DEFAULT_STATUSES, NICHOS,
  uid, emptyData, emptyClient, emptyTask, emptyReport,
  TASK_FILE_ACCEPT, REPORT_FILE_ACCEPT, VIEWABLE_REPORT_EXTS,
  openStoredFile, loadData, saveData, loadReadNotifs, saveReadNotifs,
  makeEvent, buildTaskEvents, getReminderNotifs, getClientNotifications, getAdminNotifications,
};
`
);

// Transform component bodies: replace local T/FONT/UI refs — they stay as imports

const sharedImports = `import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { Plus, X, Check, Clock, AlertCircle, User, Building2, ChevronRight, ChevronLeft, LogOut, Edit3, Trash2, Calendar, Tag, Users, Link, Instagram, FileText, ClipboardList, BarChart3, Settings, Eye, EyeOff, Phone, Copy, CheckCircle2, Circle, Loader2, Search, Mail, Lock, Filter, Bell, LayoutDashboard, ArrowLeft, ListChecks, StickyNote, Pin, ChevronDown } from "lucide-react";
import { uploadCatalogPdf, MAX_CATALOG_LABEL } from "../../lib/files.js";
import { storageStatus } from "../../lib/storage.js";
import { T, FONT, LOGO_URL } from "../../theme.js";
import { getGreeting, dateKey, formatDayLabel, daysUntilDeadline, isOverdue, deadlineText, deadlineStyle, timeAgo } from "../../lib/dates.js";
import { Badge, Btn, Input, Select, Modal, Drawer, EmptyState, GoldLine, Avatar, panelStyle, sectionLabel, s } from "../../components/ui/index.jsx";
import {
  STORAGE_KEY, READ_NOTIFS_KEY, SIDEBAR_KEY,
  DEFAULT_ADMINS, normalizeAdmins, normalizeData, findAdmin,
  getClientsForAdmin, isClientResponsible, isVestoResponsible,
  getResponsibleLabel, buildResponsibleOptions, normalizeTaskResponsible, taskAssignedToClient,
  DEFAULT_LABELS, DEFAULT_STATUSES, NICHOS,
  uid, emptyData, emptyClient, emptyTask, emptyReport,
  TASK_FILE_ACCEPT, REPORT_FILE_ACCEPT, VIEWABLE_REPORT_EXTS,
  openStoredFile, loadData, saveData, loadReadNotifs, saveReadNotifs,
  makeEvent, buildTaskEvents, getReminderNotifs, getClientNotifications, getAdminNotifications,
} from "../../lib/portal-helpers.js";
`;

// ClientTasksDrawer + AdminDashboard → my-day
const myDayBody = slice(456, 969)
  .replace(/^function ClientTasksDrawer/, "export function ClientTasksDrawer")
  .replace(/^function AdminDashboard/, "export function AdminDashboard");

write("src/features/my-day/AdminDashboard.jsx", sharedImports + "\n" + myDayBody + "\n");

// NotificationBell + Topbar
const layoutBody = slice(971, 1046)
  .replace(/^function NotificationBell/, "export function NotificationBell")
  .replace(/^function Topbar/, "export function Topbar");
write(
  "src/features/layout/Topbar.jsx",
  sharedImports.replace("../../", "../".repeat(2) ? "../../" : "../../") + "\n" + layoutBody + "\nexport { NotificationBell };\n"
);

// Login
const loginBody = slice(1049, 1095).replace(/^function LoginScreen/, "export function LoginScreen");
write("src/features/auth/LoginScreen.jsx", sharedImports + "\n" + loginBody + "\n");

// Clients: ClientForm through ClientWorkspace (1097-1848)
const clientsBody = slice(1097, 1848)
  .replace(/^function ClientForm/, "export function ClientForm")
  .replace(/^function TaskCard/, "export function TaskCard")
  .replace(/^function TaskDetailDrawer/, "export function TaskDetailDrawer")
  .replace(/^function matchesResponsibleFilter/, "export function matchesResponsibleFilter")
  .replace(/^function TaskFilterBar/, "export function TaskFilterBar")
  .replace(/^function ReportFilterBar/, "export function ReportFilterBar")
  .replace(/^function TaskForm/, "export function TaskForm")
  .replace(/^function ReportForm/, "export function ReportForm")
  .replace(/^function ClientWorkspace/, "export function ClientWorkspace");

write("src/features/clients/ClientWorkspace.jsx", sharedImports + "\n" + clientsBody + "\n");
write(
  "src/features/clients/ClientForm.jsx",
  `export { ClientForm } from "./ClientWorkspace.jsx";\n`
);

// Placeholders
write(
  "src/features/general-panel/GeneralPanelPage.jsx",
  `import { LayoutDashboard } from "lucide-react";
import { T, FONT } from "../../theme.js";
import { EmptyState } from "../../components/ui/index.jsx";

export default function GeneralPanelPage() {
  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <EmptyState icon={LayoutDashboard} title="Painel geral" desc="Em breve — visão consolidada das tarefas da equipe." />
    </div>
  );
}
`
);

write(
  "src/features/boards/BoardsPage.jsx",
  `import { useParams } from "react-router-dom";
import { LayoutDashboard } from "lucide-react";
import { EmptyState } from "../../components/ui/index.jsx";

export function BoardsListPage() {
  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <EmptyState icon={LayoutDashboard} title="Quadros" desc="Em breve — quadros personalizáveis estilo Monday." />
    </div>
  );
}

export function BoardDetailPage() {
  const { boardId } = useParams();
  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <EmptyState icon={LayoutDashboard} title="Quadro" desc={\`Quadro \${boardId} — em breve.\`} />
    </div>
  );
}
`
);

write(
  "src/features/admin/AdminPage.jsx",
  `import { Settings } from "lucide-react";
import { EmptyState } from "../../components/ui/index.jsx";

export default function AdminPage() {
  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <EmptyState icon={Settings} title="Administração" desc="Em breve — equipe, WhatsApp e configurações." />
    </div>
  );
}
`
);

write(
  "src/features/client-portal/ClientPortalPage.jsx",
  `export { default } from "./ClientPortalView.jsx";\n`
);

console.log("modules extracted");
`
);
