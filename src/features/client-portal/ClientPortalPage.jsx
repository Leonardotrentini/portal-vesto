import { useEffect, useState } from "react";
import { T, FONT } from "../../theme.js";
import { Btn, panelStyle, sectionLabel } from "../../components/ui/index.jsx";
import { useAuth } from "../auth/AuthProvider.jsx";
import { supabase } from "../../lib/supabase.js";
import { completeItem, addComment, listItemUpdates } from "../../lib/api/items.js";
import { listReports } from "../../lib/api/reports.js";

export default function ClientPortalPage() {
  const { profile } = useAuth();
  const [tab, setTab] = useState("tarefas");
  const [items, setItems] = useState([]);
  const [reports, setReports] = useState([]);
  const [selected, setSelected] = useState(null);
  const [updates, setUpdates] = useState([]);
  const [comment, setComment] = useState("");

  const clientId = profile?.client_id;

  const load = async () => {
    if (!clientId) return;
    const { data } = await supabase
      .from("items")
      .select("id,title,status,due_date,priority,description,instructions,assignee_ids,visible_to_client")
      .eq("client_id", clientId)
      .eq("visible_to_client", true)
      .eq("archived", false)
      .order("due_date", { ascending: true });
    setItems(data || []);
    setReports(await listReports(clientId));
  };

  useEffect(() => { load(); }, [clientId]);

  useEffect(() => {
    if (selected?.id) listItemUpdates(selected.id).then(setUpdates).catch(() => setUpdates([]));
  }, [selected?.id]);

  return (
    <div style={{ flex: 1, overflow: "auto", padding: 24, maxWidth: 900, margin: "0 auto", width: "100%" }}>
      <h1 style={{ fontFamily: FONT.serif, color: T.text, margin: "0 0 8px" }}>Olá, {profile?.name}</h1>
      <p style={{ color: T.textMuted, margin: "0 0 20px", fontSize: 13 }}>Acompanhe suas tarefas e relatórios.</p>
      <div style={{ display: "flex", gap: 8, marginBottom: 20 }}>
        {[["tarefas", "Tarefas"], ["relatorios", "Relatórios"]].map(([id, label]) => (
          <button key={id} type="button" onClick={() => setTab(id)} style={{ padding: "7px 14px", borderRadius: 99, border: `1px solid ${tab === id ? T.goldBorder : T.border}`, background: tab === id ? T.goldDim : "transparent", color: tab === id ? T.gold : T.textMuted, cursor: "pointer" }}>{label}</button>
        ))}
      </div>

      {tab === "tarefas" && items.map((it) => (
        <div key={it.id} style={{ ...panelStyle, marginBottom: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
            <div>
              <p style={{ margin: 0, color: T.text, fontWeight: 600 }}>{it.title}</p>
              <p style={{ margin: "4px 0 0", fontSize: 12, color: T.textMuted }}>{it.status} · {it.due_date || "sem prazo"}</p>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <Btn size="sm" variant="outline" onClick={() => setSelected(it)}>Detalhes</Btn>
              {it.assignee_ids?.includes(profile.id) && it.status !== "done" && (
                <Btn size="sm" onClick={() => completeItem(it.id, profile.id).then(load)}>Concluir</Btn>
              )}
            </div>
          </div>
          {selected?.id === it.id && (
            <div style={{ marginTop: 12, borderTop: `1px solid ${T.border}`, paddingTop: 12 }}>
              {it.description && <p style={{ color: T.textSec, fontSize: 13 }}>{it.description}</p>}
              {it.instructions && <p style={{ color: T.textMuted, fontSize: 12 }}>Instruções: {it.instructions}</p>}
              <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Comentar..." style={{ flex: 1, background: T.bgInput, border: `1px solid ${T.border}`, borderRadius: 8, padding: "8px 10px", color: T.text }} />
                <Btn size="sm" onClick={async () => {
                  if (!comment.trim()) return;
                  await addComment(it.id, profile.id, comment.trim());
                  setComment("");
                  setUpdates(await listItemUpdates(it.id));
                }}>Enviar</Btn>
              </div>
              {updates.filter((u) => u.kind === "comment").map((u) => (
                <p key={u.id} style={{ fontSize: 12, color: T.textSec }}>{u.body}</p>
              ))}
            </div>
          )}
        </div>
      ))}

      {tab === "relatorios" && (
        reports.length === 0 ? <p style={{ color: T.textMuted }}>Nenhum relatório ainda.</p> : reports.map((r) => (
          <div key={r.id} style={{ ...panelStyle, marginBottom: 10 }}>
            <p style={{ margin: 0, color: T.text }}>{r.title || `Relatório ${r.month}/${r.year}`}</p>
            {r.link && <a href={r.link} target="_blank" rel="noreferrer" style={{ color: T.gold, fontSize: 13 }}>Abrir link</a>}
          </div>
        ))
      )}
    </div>
  );
}
