import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { Search } from "lucide-react";
import { T, FONT } from "../../theme.js";
import { supabase } from "../../lib/supabase.js";
import { listPlaybooks } from "../../lib/api/playbooks.js";

export default function GlobalSearch() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [results, setResults] = useState([]);
  const [idx, setIdx] = useState(0);
  const navigate = useNavigate();

  const search = useCallback(async (term) => {
    const t = term.trim();
    if (t.length < 2) { setResults([]); return; }
    const like = `%${t}%`;
    const [items, clients, boards, library, playbooks] = await Promise.all([
      supabase.from("items").select("id,title").ilike("title", like).eq("archived", false).limit(8),
      supabase.from("clients").select("id,company").ilike("company", like).limit(8),
      supabase.from("boards").select("id,name").ilike("name", like).limit(6),
      supabase.from("library_items").select("id,title").ilike("title", like).limit(6),
      listPlaybooks().then((all) => all.filter((p) => p.title.toLowerCase().includes(t.toLowerCase())).slice(0, 6)),
    ]);
    const rows = [
      ...(items.data || []).map((r) => ({ type: "item", id: r.id, label: r.title, to: `/meu-dia?item=${r.id}` })),
      ...(clients.data || []).map((r) => ({ type: "cliente", id: r.id, label: r.company, to: `/clientes/${r.id}` })),
      ...(boards.data || []).map((r) => ({ type: "quadro", id: r.id, label: r.name, to: `/quadros/${r.id}` })),
      ...(library.data || []).map((r) => ({ type: "biblioteca", id: r.id, label: r.title, to: "/biblioteca" })),
      ...(playbooks || []).map((r) => ({ type: "playbook", id: r.id, label: r.title, to: `/playbooks/${r.slug}` })),
    ];
    setResults(rows);
    setIdx(0);
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
      if (e.key === "ArrowDown") { e.preventDefault(); setIdx((i) => Math.min(i + 1, Math.max(0, results.length - 1))); }
      if (e.key === "ArrowUp") { e.preventDefault(); setIdx((i) => Math.max(i - 1, 0)); }
      if (e.key === "Enter" && results[idx]) {
        navigate(results[idx].to);
        setOpen(false);
        setQ("");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, results, idx, navigate]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => search(q), 200);
    return () => clearTimeout(t);
  }, [q, search, open]);

  if (!open) return null;

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", zIndex: 9999, display: "flex", alignItems: "flex-start", justifyContent: "center", paddingTop: "12vh" }} onClick={() => setOpen(false)}>
      <div style={{ width: "min(560px, 92vw)", background: T.bgCard, border: `1px solid ${T.border}`, borderRadius: 12, boxShadow: "0 20px 60px #0008", overflow: "hidden" }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 14px", borderBottom: `1px solid ${T.border}` }}>
          <Search size={18} color={T.textMuted} />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar itens, clientes, quadros…"
            style={{ flex: 1, background: "transparent", border: "none", outline: "none", color: T.text, fontSize: 15, fontFamily: FONT.sans }}
          />
          <span style={{ fontSize: 10, color: T.textMuted }}>ESC</span>
        </div>
        <div style={{ maxHeight: 320, overflowY: "auto" }}>
          {results.length === 0 ? (
            <p style={{ padding: 16, margin: 0, color: T.textMuted, fontSize: 13 }}>Digite para buscar…</p>
          ) : results.map((r, i) => (
            <button
              key={`${r.type}-${r.id}`}
              type="button"
              onClick={() => { navigate(r.to); setOpen(false); setQ(""); }}
              style={{
                display: "block",
                width: "100%",
                textAlign: "left",
                padding: "10px 16px",
                border: "none",
                background: i === idx ? T.goldDim : "transparent",
                color: T.text,
                cursor: "pointer",
                fontSize: 13,
              }}
            >
              <span style={{ fontSize: 10, color: T.goldMuted, textTransform: "uppercase" }}>{r.type}</span>
              <br />
              {r.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}