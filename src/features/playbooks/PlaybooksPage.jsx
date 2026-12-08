import { useEffect, useMemo, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { T, FONT } from "../../theme.js";
import { Btn, Input, panelStyle, sectionLabel, EmptyState } from "../../components/ui/index.jsx";
import { BookMarked } from "lucide-react";
import { useAuth } from "../auth/AuthProvider.jsx";
import { listPlaybooks, getPlaybook, updatePlaybook, listPlaybookVersions } from "../../lib/api/playbooks.js";

function renderMarkdown(md) {
  if (!md) return null;
  const lines = md.split("\n");
  return lines.map((line, i) => {
    if (line.startsWith("# ")) return <h2 key={i} style={{ fontFamily: FONT.serif, color: T.text, margin: "16px 0 8px" }}>{line.slice(2)}</h2>;
    if (line.startsWith("## ")) return <h3 key={i} style={{ color: T.gold, margin: "14px 0 6px", fontSize: 15 }}>{line.slice(3)}</h3>;
    if (line.startsWith("> ")) return <blockquote key={i} style={{ borderLeft: `3px solid ${T.goldBorder}`, margin: "10px 0", paddingLeft: 12, color: T.textSec, fontStyle: "italic" }}>{line.slice(2)}</blockquote>;
    if (line.startsWith("- ")) return <li key={i} style={{ marginLeft: 18, color: T.text, fontSize: 14 }}>{line.slice(2)}</li>;
    if (!line.trim()) return <div key={i} style={{ height: 8 }} />;
    return <p key={i} style={{ margin: "6px 0", color: T.text, fontSize: 14, lineHeight: 1.5 }}>{line}</p>;
  });
}

const CATEGORIES = {
  funcoes: "Funções",
  onboarding: "Onboarding",
  raiox: "Raio-X",
  rotina: "Rotina de contas",
  conteudo: "Conteúdo",
  comercial: "Comercial",
};

export default function PlaybooksPage() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const [list, setList] = useState([]);
  const [current, setCurrent] = useState(null);
  const [body, setBody] = useState("");
  const [search, setSearch] = useState("");
  const [versions, setVersions] = useState([]);
  const { profile } = useAuth();

  const [listError, setListError] = useState("");

  const loadList = async () => {
    try {
      setListError("");
      setList(await listPlaybooks());
    } catch (e) {
      setList([]);
      setListError(e.message || "Falha ao carregar playbooks");
    }
  };

  useEffect(() => { loadList(); }, []);

  useEffect(() => {
    if (!slug) { setCurrent(null); return; }
    getPlaybook(slug).then(async (p) => {
      setCurrent(p);
      setBody(p?.body_md || "");
      if (p?.id) setVersions(await listPlaybookVersions(p.id).catch(() => []));
    });
  }, [slug]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    if (!q) return list;
    return list.filter((p) => p.title.toLowerCase().includes(q) || p.body_md.toLowerCase().includes(q));
  }, [list, search]);

  return (
    <div style={{ flex: 1, display: "flex", overflow: "hidden" }}>
      <aside
        style={{
          width: 300,
          borderRight: `1px solid ${T.border}`,
          padding: 18,
          overflowY: "auto",
          background: "rgba(6, 26, 16, 0.45)",
          backdropFilter: "blur(8px)",
        }}
      >
        <h1 style={{ margin: "0 0 6px", fontFamily: FONT.serif, fontSize: 28, color: T.text, fontWeight: 600 }}>Playbooks</h1>
        <p style={{ margin: "0 0 16px", fontSize: 12, color: T.textMuted, lineHeight: 1.45 }}>Central de processos da Vesto.</p>
        <Input label="" value={search} onChange={setSearch} placeholder="Buscar…" />
        {listError && <p style={{ fontSize: 12, color: T.danger, marginTop: 8 }}>{listError}</p>}
        {!listError && list.length === 0 && (
          <p style={{ fontSize: 12, color: T.warning, marginTop: 12, lineHeight: 1.45 }}>
            Nenhum playbook no banco. Aplique <code>supabase/APPLY-V4.sql</code> no SQL Editor.
          </p>
        )}
        {filtered.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => navigate(`/playbooks/${p.slug}`)}
            style={{
              display: "block",
              width: "100%",
              textAlign: "left",
              padding: "12px 12px",
              marginTop: 8,
              borderRadius: 10,
              border: `1px solid ${current?.id === p.id ? T.goldBorder : T.border}`,
              background: current?.id === p.id ? T.goldDim : "transparent",
              color: T.text,
              cursor: "pointer",
              fontSize: 13,
              transition: `border-color ${T.motion.fast}, background ${T.motion.fast}`,
              boxShadow: current?.id === p.id ? T.shadow.inset : "none",
            }}
          >
            <span style={{ fontSize: 10, color: T.goldMuted, letterSpacing: ".08em", textTransform: "uppercase", fontWeight: 600 }}>
              {CATEGORIES[p.category] || p.category}
            </span>
            <br />
            <span style={{ fontFamily: FONT.serif, fontSize: 15, fontWeight: 600 }}>{p.title}</span>
          </button>
        ))}
      </aside>
      <main style={{ flex: 1, overflowY: "auto", padding: "28px clamp(18px, 3vw, 36px)" }}>
        {!current ? (
          <EmptyState
            icon={BookMarked}
            title="Escolha um playbook"
            desc="Processos da operação: funções, onboarding, Raio-X, rotina e tom de voz."
          />
        ) : (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
              <h2 style={{ margin: 0, fontFamily: FONT.serif, color: T.text, flex: 1 }}>{current.title}</h2>
              {isAdmin && (
                <Btn size="sm" onClick={async () => {
                  await updatePlaybook(current.id, { body_md: body }, profile?.id);
                  loadList();
                  setVersions(await listPlaybookVersions(current.id));
                }}>Salvar versão</Btn>
              )}
            </div>
            {isAdmin ? (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                <textarea
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  style={{ minHeight: 420, background: T.bgInput, border: `1px solid ${T.border}`, borderRadius: 8, padding: 14, color: T.text, fontFamily: "monospace", fontSize: 13 }}
                />
                <div style={panelStyle}>{renderMarkdown(body)}</div>
              </div>
            ) : (
              <div style={panelStyle}>{renderMarkdown(current.body_md)}</div>
            )}
            {versions.length > 0 && (
              <div style={{ marginTop: 20 }}>
                <p style={sectionLabel}>Histórico</p>
                {versions.slice(0, 5).map((v) => (
                  <p key={v.id} style={{ fontSize: 12, color: T.textMuted }}>
                    {new Date(v.created_at).toLocaleString("pt-BR")} — {v.editor?.name || "Admin"}
                  </p>
                ))}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}