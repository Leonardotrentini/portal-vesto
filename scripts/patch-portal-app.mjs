import fs from "fs";

let s = fs.readFileSync("src/features/portal/PortalApp.jsx", "utf8");

s = s.replace('from "./src/lib/files.js"', 'from "../../lib/files.js"');
s = s.replace('from "./src/lib/storage.js"', 'from "../../lib/storage.js"');

const inject = `import { T, FONT, LOGO_URL } from "../../theme.js";
import { getGreeting, dateKey, formatDayLabel, daysUntilDeadline, isOverdue as isOverdueDate, deadlineText, deadlineStyle as deadlineStyleFn, timeAgo } from "../../lib/dates.js";
import { Badge, Btn, Input, Select, Modal, Drawer, EmptyState, GoldLine, panelStyle, sectionLabel, s } from "../../components/ui/index.jsx";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
`;

s = s.replace(
  /import \{ uploadCatalogPdf[^\n]+\nimport \{ storageStatus \} from [^\n]+\n/,
  (m) => m + inject
);

s = s.replace(/\/\/ ─── Brand System V2 ───\nconst T = \{[\s\S]*?\};\nconst FONT = \{[^}]+\};\nconst LOGO_URL = [^;]+;\nconst LOGO_SM = LOGO_URL;\n+/, "");

s = s.replace(/const WEEKDAYS = \[[^\]]+\];\nconst MONTHS_SHORT = \[[^\]]+\];\n+/, "");
s = s.replace(/function getGreeting\(\) \{[\s\S]*?\n\}\n+/, "");
s = s.replace(/function dateKey\(d\) \{[\s\S]*?\n\}\n+/, "");
s = s.replace(/function formatDayLabel\(d\) \{[\s\S]*?\n\}\n+/, "");
s = s.replace(/function daysUntilDeadline\(deadline\) \{[\s\S]*?\n\}\n+/, "");
s = s.replace(/function isOverdue\(task\) \{[\s\S]*?\n\}\n+/, "function isOverdue(task) { return isOverdueDate(task); }\n");
s = s.replace(/function deadlineText\(deadline\) \{[\s\S]*?\n\}\n+/, "");
s = s.replace(/function deadlineStyle\(deadline\) \{[\s\S]*?\n\}\n+/, "function deadlineStyle(deadline) { return deadlineStyleFn(deadline, T); }\n");
s = s.replace(/function timeAgo\(iso\) \{[\s\S]*?\n\}\n+/, "");

s = s.replace(/\/\/ ─── Shared UI ───\nconst s =[\s\S]*?function EmptyState\([\s\S]*?\n\}\n+/, "");
s = s.replace(/const panelStyle = [^;]+;\nconst sectionLabel = [^;]+;\n+/, "");

fs.writeFileSync("src/features/portal/PortalApp.jsx", s);
console.log("patched, length", s.length);
console.log("local T?", /const T = \{/.test(s));
console.log("function Badge?", /function Badge\(/.test(s));
console.log("theme import?", s.includes("theme.js"));
console.log("files import?", s.includes("../../lib/files.js"));
