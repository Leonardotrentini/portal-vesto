import { useEffect, useState } from "react";
import { T, FONT } from "../../theme.js";
import { Btn, Input, Select, panelStyle, sectionLabel } from "../../components/ui/index.jsx";
import { blockLabel, getRaioxStats, listCriteria, upsertCriterion } from "../../lib/api/raiox.js";

export default function RaioxAdminPanel() {
  const [tab, setTab] = useState("criterios");
  const [criteria, setCriteria] = useState([]);
  const [stats, setStats] = useState({ ranking: [], suggestions: {} });
  const [edit, setEdit] = useState(null);
  const [msg, setMsg] = useState("");

  const load = async () => {
    const [c, s] = await Promise.all([listCriteria(false), getRaioxStats()]);
    setCriteria(c);
    setStats(s);
  };

  useEffect(() => { load(); }, []);

  const save = async () => {
    if (!edit) return;
    await upsertCriterion(edit);
    setEdit(null);
    setMsg("Critério salvo.");
    load();
  };

  return (
    <div>
      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        {[["criterios", "Critérios"], ["stats", "Estatísticas"]].map(([id, label]) => (
          <button key={id} type="button" onClick={() => setTab(id)} style={{ padding: "6px 12px", borderRadius: 99, border: `1px solid ${tab === id ? T.goldBorder : T.border}`, background: tab === id ? T.goldDim : "transparent", color: tab === id ? T.gold : T.textMuted, cursor: "pointer", fontSize: 12 }}>{label}</button>
        ))}
      </div>
      {msg && <p style={{ color: T.gold, fontSize: 13 }}>{msg}</p>}

      {tab === "criterios" && (
        <div>
          <Btn size="sm" style={{ marginBottom: 12 }} onClick={() => setEdit({ block: "posicionamento", item: "", good_when: "", guidance: "", position: criteria.length, active: true })}>Novo critério</Btn>
          {criteria.map((c) => (
            <div key={c.id} style={{ ...panelStyle, marginBottom: 8, display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
              <div>
                <p style={{ margin: 0, color: T.text, fontFamily: FONT.serif }}>{blockLabel(c.block)} · {c.item}</p>
                <p style={{ margin: "4px 0 0", fontSize: 12, color: T.textMuted }}>{c.good_when}</p>
                {!c.active && <span style={{ fontSize: 11, color: T.danger }}>Inativo</span>}
              </div>
              <Btn size="sm" variant="outline" onClick={() => setEdit({ ...c })}>Editar</Btn>
            </div>
          ))}
          {edit && (
            <div style={{ ...panelStyle, marginTop: 16 }}>
              <p style={sectionLabel}>Editor</p>
              <Select label="Bloco" value={edit.block} onChange={(v) => setEdit((e) => ({ ...e, block: v }))} options={[
                { value: "posicionamento", label: "Posicionamento" },
                { value: "comercial", label: "Comercial" },
                { value: "pos_venda", label: "Pós-venda" },
              ]} />
              <div style={{ height: 8 }} />
              <Input label="Item" value={edit.item} onChange={(v) => setEdit((e) => ({ ...e, item: v }))} />
              <Input label="🟢 Quando" textarea value={edit.good_when} onChange={(v) => setEdit((e) => ({ ...e, good_when: v }))} />
              <Input label="Orientação" textarea value={edit.guidance || ""} onChange={(v) => setEdit((e) => ({ ...e, guidance: v }))} />
              <Input label="Posição" type="number" value={String(edit.position ?? 0)} onChange={(v) => setEdit((e) => ({ ...e, position: Number(v) }))} />
              <label style={{ display: "flex", gap: 8, alignItems: "center", color: T.textSec, fontSize: 13, marginTop: 8 }}>
                <input type="checkbox" checked={edit.active !== false} onChange={(e) => setEdit((x) => ({ ...x, active: e.target.checked }))} />
                Ativo
              </label>
              <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                <Btn variant="secondary" onClick={() => setEdit(null)}>Cancelar</Btn>
                <Btn onClick={save}>Salvar</Btn>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "stats" && (
        <div>
          <p style={sectionLabel}>Ranking — itens em amarelo/vermelho</p>
          {stats.ranking.length === 0 ? (
            <p style={{ color: T.textMuted }}>Sem dados ainda.</p>
          ) : (
            stats.ranking.map((r, i) => (
              <div key={`${r.block}-${r.item}`} style={{ ...panelStyle, marginBottom: 8, display: "grid", gridTemplateColumns: "40px 1fr 80px 80px 80px", gap: 8, fontSize: 13, alignItems: "center" }}>
                <span style={{ color: T.textMuted }}>#{i + 1}</span>
                <span>{blockLabel(r.block)} · {r.item}</span>
                <span style={{ color: T.danger }}>🔴 {r.vermelho}</span>
                <span style={{ color: T.warning }}>🟡 {r.amarelo}</span>
                <span style={{ color: T.textMuted }}>{r.total}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}