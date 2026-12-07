import { useCallback, useEffect, useMemo, useState } from "react";
import { T, FONT } from "../../theme.js";
import { Btn, Input, Select, Modal, panelStyle, sectionLabel } from "../../components/ui/index.jsx";
import {
  blockLabel,
  countProgress,
  createSession,
  generateActionPlan,
  generateMaterial,
  getSessionBundle,
  listSessionsForClient,
  listCriteria,
  publishSession,
  updateFinding,
  updateSession,
  appendFindingEvidence,
  findingIsEvaluated,
  getRaioxStats,
} from "../../lib/api/raiox.js";
import { uploadToFilesBucket, signedFileUrls } from "../../lib/api/fileStorage.js";
import { listBoards } from "../../lib/api/boards.js";
import { supabase } from "../../lib/supabase.js";

const SCORE_OPTS = [
  { value: "verde", label: "🟢 Verde" },
  { value: "amarelo", label: "🟡 Amarelo" },
  { value: "vermelho", label: "🔴 Vermelho" },
];

export default function RaioxTab({ client, profile }) {
  const [sessions, setSessions] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [bundle, setBundle] = useState(null);
  const [boards, setBoards] = useState([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [evidenceUrls, setEvidenceUrls] = useState({});
  const [suggestions, setSuggestions] = useState({});
  const [criteriaMap, setCriteriaMap] = useState({});
  const [pasteTarget, setPasteTarget] = useState(null);

  const loadSessions = useCallback(async () => {
    const [s, bs] = await Promise.all([listSessionsForClient(client.id), listBoards()]);
    setSessions(s);
    setBoards(bs.filter((b) => b.client_id === client.id));
    if (!activeId && s[0]) setActiveId(s[0].id);
  }, [client.id, activeId]);

  const loadBundle = useCallback(async (id) => {
    if (!id) return;
    const b = await getSessionBundle(id);
    setBundle(b);
    const paths = b.findings.flatMap((f) => f.evidence_paths || []);
    setEvidenceUrls(await signedFileUrls(paths));
  }, []);

  useEffect(() => { loadSessions(); }, [loadSessions]);
  useEffect(() => { if (activeId) loadBundle(activeId); }, [activeId, loadBundle]);

  useEffect(() => {
    listCriteria(false).then((rows) => {
      const m = {};
      for (const c of rows) m[c.id] = c;
      setCriteriaMap(m);
    }).catch(() => {});
    getRaioxStats().then((s) => setSuggestions(s.suggestions || {})).catch(() => {});
  }, []);

  const progress = useMemo(() => countProgress(bundle?.findings || []), [bundle]);

  const onNew = async () => {
    setBusy(true);
    setMsg("");
    try {
      const b = await createSession(client.id, profile.id);
      setActiveId(b.session.id);
      await loadSessions();
      setBundle(b);
    } catch (e) {
      setMsg(e.message || "Erro ao criar sessão");
    } finally {
      setBusy(false);
    }
  };

  const saveFinding = async (id, patch) => {
    const row = await updateFinding(id, patch);
    setBundle((prev) => prev && {
      ...prev,
      findings: prev.findings.map((f) => (f.id === id ? { ...f, ...row } : f)),
    });
  };

  const onUploadEvidence = async (findingId, file) => {
    if (!bundle?.session) return;
    const path = await uploadToFilesBucket(file, `raiox/${bundle.session.id}/${findingId}`);
    await appendFindingEvidence(findingId, path);
    await loadBundle(bundle.session.id);
  };

  const onPaste = useCallback(async (e) => {
    if (!pasteTarget) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const it of items) {
      if (it.type.startsWith("image/")) {
        e.preventDefault();
        const file = it.getAsFile();
        if (file) await onUploadEvidence(pasteTarget, file);
        setPasteTarget(null);
        break;
      }
    }
  }, [pasteTarget, bundle]);

  useEffect(() => {
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [onPaste]);

  const onGenerateMaterial = async () => {
    if (!bundle?.session) return;
    setBusy(true);
    setMsg("");
    try {
      const res = await generateMaterial(bundle.session.id, client, bundle.findings);
      await loadBundle(bundle.session.id);
      setMsg("Material gerado. Revise o resumo e o HTML antes de publicar.");
      return res;
    } catch (e) {
      setMsg(e.message || "Falha ao gerar material");
    } finally {
      setBusy(false);
    }
  };

  const onPlano = async () => {
    if (!bundle?.session) return;
    setBusy(true);
    setMsg("");
    try {
      const profiles = await supabase.from("profiles").select("id,role,client_id");
      if (profiles.error) throw profiles.error;
      const created = await generateActionPlan(bundle.session.id, client, bundle.findings, boards, profiles.data || []);
      await loadBundle(bundle.session.id);
      setMsg(`${created.length} tarefa(s) criada(s) no quadro do cliente.`);
    } catch (e) {
      setMsg(e.message || "Falha no plano de ação");
    } finally {
      setBusy(false);
    }
  };

  const onPublish = async () => {
    if (!bundle?.session) return;
    setBusy(true);
    setMsg("");
    try {
      await publishSession(bundle.session, client);
      await loadSessions();
      await loadBundle(bundle.session.id);
      setMsg("Publicado. Cliente na fase implementação e notificação enviada ao dono.");
    } catch (e) {
      setMsg(e.message || "Falha ao publicar");
    } finally {
      setBusy(false);
    }
  };

  const findingsByBlock = useMemo(() => {
    const map = {};
    for (const f of bundle?.findings || []) {
      if (!map[f.block]) map[f.block] = [];
      map[f.block].push(f);
    }
    return map;
  }, [bundle]);

  const session = bundle?.session;

  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 16, alignItems: "center" }}>
        <Btn onClick={onNew} disabled={busy}>Novo Raio-X</Btn>
        <Select
          label=""
          value={activeId || ""}
          onChange={setActiveId}
          options={[{ value: "", label: "Sessão..." }, ...sessions.map((s) => ({
            value: s.id,
            label: `${new Date(s.created_at).toLocaleDateString("pt-BR")} — ${s.status}`,
          }))]}
        />
        {session && (
          <>
            <Btn variant="outline" size="sm" disabled={busy} onClick={onGenerateMaterial}>Gerar material com IA</Btn>
            <Btn variant="outline" size="sm" disabled={busy} onClick={onPlano}>Gerar plano de ação</Btn>
            <Btn size="sm" disabled={busy || session.status === "publicado"} onClick={onPublish}>Publicar</Btn>
            {session.material_html && (
              <Btn variant="ghost" size="sm" onClick={() => setPreviewOpen(true)}>Pré-visualizar / PDF</Btn>
            )}
          </>
        )}
      </div>

      {msg && <p style={{ color: T.gold, fontSize: 13 }}>{msg}</p>}

      {session && (
        <div style={{ marginBottom: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6, fontSize: 12, color: T.textMuted }}>
            <span>Progresso: {progress.done}/{progress.total} itens avaliados</span>
            <span>{progress.pct}%</span>
          </div>
          <div style={{ height: 8, background: T.bgInput, borderRadius: 99, overflow: "hidden" }}>
            <div style={{ width: `${progress.pct}%`, height: "100%", background: T.gold, transition: "width .3s" }} />
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
            <Select label="" value={session.status} onChange={(v) => updateSession(session.id, { status: v }).then(() => loadBundle(session.id))} options={[
              { value: "rascunho", label: "Rascunho" },
              { value: "em_revisao", label: "Em revisão" },
              { value: "publicado", label: "Publicado" },
            ]} />
            <div style={{ flex: 1, minWidth: 240 }}>
              <Input label="Resumo executivo" textarea value={session.summary || ""} onChange={(v) => setBundle((b) => b && ({ ...b, session: { ...b.session, summary: v } }))} />
              <Btn size="sm" style={{ marginTop: 6 }} onClick={() => updateSession(session.id, { summary: session.summary }).then(() => loadBundle(session.id))}>Salvar resumo</Btn>
            </div>
          </div>
        </div>
      )}

      {!session ? (
        <p style={{ color: T.textMuted }}>Crie um Raio-X para começar o diagnóstico.</p>
      ) : (
        Object.entries(findingsByBlock).map(([block, items]) => (
          <div key={block} style={{ marginBottom: 24 }}>
            <p style={sectionLabel}>{blockLabel(block)}</p>
            {items.map((f) => {
              const crit = criteriaMap[f.criteria_id];
              const sugg = suggestions[f.item] || [];
              return (
                <div key={f.id} style={{ ...panelStyle, marginBottom: 12, display: "grid", gridTemplateColumns: "minmax(200px, 280px) 1fr", gap: 16 }}>
                  <p style={{ margin: 0, fontSize: 12, color: T.textMuted }}>
                    <strong style={{ color: T.text, display: "block", marginBottom: 6, fontFamily: FONT.serif, fontSize: 16 }}>{f.item}</strong>
                    <span style={{ color: T.goldMuted }}>🟢 quando</span><br />
                    {(crit?.good_when) || "—"}
                    {crit?.guidance && (
                      <>
                        <br /><br /><span style={{ color: T.goldMuted }}>Como avaliar</span><br />{crit.guidance}
                      </>
                    )}
                  </p>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <Select label="Semáforo" value={f.score} onChange={(v) => saveFinding(f.id, { score: v })} options={SCORE_OPTS} />
                    <Select label="Impacto" value={f.impact || ""} onChange={(v) => saveFinding(f.id, { impact: v || null })} options={[
                      { value: "", label: "—" },
                      { value: "alto", label: "Alto" },
                      { value: "medio", label: "Médio" },
                      { value: "baixo", label: "Baixo" },
                    ]} />
                    <Input label="Falha" textarea value={f.failure || ""} onChange={(v) => saveFinding(f.id, { failure: v })} />
                    <Input label="Recomendação" textarea value={f.recommendation || ""} onChange={(v) => saveFinding(f.id, { recommendation: v })} />
                    {sugg.length > 0 && (
                      <div style={{ fontSize: 11, color: T.textMuted }}>
                        Sugestões frequentes:{" "}
                        {sugg.map((s) => (
                          <button key={s} type="button" onClick={() => saveFinding(f.id, { recommendation: s })} style={{ marginRight: 6, marginBottom: 4, padding: "2px 8px", borderRadius: 99, border: `1px solid ${T.border}`, background: T.bgInput, color: T.textSec, cursor: "pointer", fontSize: 11 }}>{s.length > 42 ? `${s.slice(0, 40)}…` : s}</button>
                        ))}
                      </div>
                    )}
                    <Input label="Evidência (texto/link)" value={f.evidence_text || ""} onChange={(v) => saveFinding(f.id, { evidence_text: v })} />
                    <Input label="Referência" value={f.reference || ""} onChange={(v) => saveFinding(f.id, { reference: v })} />
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                      <Select label="Lado" value={f.owner_side || ""} onChange={(v) => saveFinding(f.id, { owner_side: v || null })} options={[
                        { value: "", label: "—" },
                        { value: "cliente", label: "Cliente" },
                        { value: "vesto", label: "Vesto" },
                      ]} />
                      <Input label="Prazo" type="date" value={f.due_date || ""} onChange={(v) => saveFinding(f.id, { due_date: v || null })} />
                    </div>
                    <div>
                      <p style={{ fontSize: 10, color: T.goldMuted, margin: "0 0 6px", textTransform: "uppercase" }}>Prints</p>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                        <Btn size="sm" variant="outline" onClick={() => setPasteTarget(f.id)}>{pasteTarget === f.id ? "Cole agora (Ctrl+V)" : "Colar imagem"}</Btn>
                        <label style={{ fontSize: 12, color: T.textSec, cursor: "pointer" }}>
                          Upload
                          <input type="file" accept="image/*" hidden onChange={(e) => { const file = e.target.files?.[0]; if (file) onUploadEvidence(f.id, file); e.target.value = ""; }} />
                        </label>
                      </div>
                      <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
                        {(f.evidence_paths || []).map((p) => (
                          evidenceUrls[p] ? <img key={p} src={evidenceUrls[p]} alt="" style={{ width: 72, height: 72, objectFit: "cover", borderRadius: 6, border: `1px solid ${T.border}` }} /> : null
                        ))}
                      </div>
                    </div>
                    <p style={{ fontSize: 11, color: findingIsEvaluated(f) ? T.success : T.textMuted, margin: 0 }}>
                      {findingIsEvaluated(f) ? "Item avaliado" : "Preencha a falha ou marque verde"}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        ))
      )}

      <Modal open={previewOpen} onClose={() => setPreviewOpen(false)} title="Material Raio-X" wide footer={
        <>
          <Btn variant="secondary" onClick={() => setPreviewOpen(false)}>Fechar</Btn>
          <Btn onClick={() => {
            const w = window.open("", "_blank");
            if (w && session?.material_html) {
              w.document.write(session.material_html);
              w.document.close();
              w.focus();
              w.print();
            }
          }}>Baixar PDF</Btn>
        </>
      }>
        {session?.material_html ? (
          <div>
            <textarea
              value={session.material_html}
              onChange={(e) => setBundle((b) => b && ({ ...b, session: { ...b.session, material_html: e.target.value } }))}
              style={{ width: "100%", minHeight: 200, fontFamily: "monospace", fontSize: 11, background: T.bgInput, color: T.text, border: `1px solid ${T.border}`, borderRadius: 8, padding: 10 }}
            />
            <Btn size="sm" style={{ marginTop: 8 }} onClick={() => updateSession(session.id, { material_html: session.material_html }).then(() => loadBundle(session.id))}>Salvar HTML</Btn>
            <div style={{ marginTop: 16, border: `1px solid ${T.border}`, borderRadius: 8, overflow: "hidden", background: "#fff", minHeight: 200 }}>
              <iframe title="preview" srcDoc={session.material_html} style={{ width: "100%", height: 360, border: "none" }} />
            </div>
          </div>
        ) : (
          <p style={{ color: T.textMuted }}>Gere o material com IA primeiro.</p>
        )}
      </Modal>
    </div>
  );
}