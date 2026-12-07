import { useEffect, useState } from "react";
import { T, FONT } from "../../theme.js";
import { Btn, Input, Select, Modal, panelStyle, sectionLabel } from "../../components/ui/index.jsx";
import { NICHOS } from "../../constants/nichos.js";
import { listClients } from "../../lib/api/clients.js";
import {
  analyzeCreative,
  createDraftsFromLinks,
  createLibraryItem,
  listLibraryItems,
  updateLibraryItem,
  uploadLibraryMedia,
} from "../../lib/api/library.js";
import { signedFileUrl } from "../../lib/api/fileStorage.js";
import { useAuth } from "../auth/AuthProvider.jsx";

const FORMAT_OPTS = ["reels", "estatico", "carrossel", "stories", "criativo_anuncio", "ugc"];
const PLAT_OPTS = ["instagram", "tiktok", "meta_ads", "youtube", "outro"];
const OBJ_OPTS = ["conexao", "autoridade", "prova", "venda", "trend", "bastidores"];

export default function LibraryPage() {
  const { profile } = useAuth();
  const [items, setItems] = useState([]);
  const [clients, setClients] = useState([]);
  const [filters, setFilters] = useState({ q: "", format: "", nicho: "", objetivo: "", platform: "", client_id: "", championOnly: false });
  const [addOpen, setAddOpen] = useState(false);
  const [draft, setDraft] = useState({ title: "", url: "", source: "vesto", format: "", platform: "instagram", nicho: "", objetivo: "", client_id: "" });
  const [mineText, setMineText] = useState("");
  const [detail, setDetail] = useState(null);
  const [thumbs, setThumbs] = useState({});
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const rows = await listLibraryItems({
      format: filters.format || undefined,
      nicho: filters.nicho || undefined,
      objetivo: filters.objetivo || undefined,
      platform: filters.platform || undefined,
      client_id: filters.client_id || undefined,
      is_champion: filters.championOnly || undefined,
      q: filters.q || undefined,
    });
    setItems(rows);
    const t = {};
    for (const it of rows) {
      if (it.thumb_path) t[it.id] = await signedFileUrl(it.thumb_path);
    }
    setThumbs(t);
  };

  useEffect(() => { listClients().then(setClients).catch(() => {}); }, []);
  useEffect(() => { load(); }, [filters]);

  const onAdd = async () => {
    setBusy(true);
    setMsg("");
    try {
      const row = await createLibraryItem({
        ...draft,
        added_by: profile.id,
        client_id: draft.client_id || null,
      });
      setAddOpen(false);
      setDraft({ title: "", url: "", source: "vesto", format: "", platform: "instagram", nicho: "", objetivo: "", client_id: "" });
      setDetail(row);
      await load();
    } catch (e) {
      setMsg(e.message || "Erro ao adicionar");
    } finally {
      setBusy(false);
    }
  };

  const onMine = async () => {
    setBusy(true);
    try {
      const rows = await createDraftsFromLinks(mineText, profile.id);
      setMineText("");
      setMsg(`${rows.length} rascunho(s) de mineração criados.`);
      load();
    } catch (e) {
      setMsg(e.message || "Erro na mineração");
    } finally {
      setBusy(false);
    }
  };

  const onAnalyze = async (item) => {
    setBusy(true);
    try {
      const ai = await analyzeCreative(item);
      const updated = await updateLibraryItem(item.id, {
        hook: ai.hook || item.hook,
        structure: ai.structure || item.structure,
        why_it_works: ai.why_it_works || item.why_it_works,
        objetivo: ai.objetivo || item.objetivo,
      });
      setDetail(updated);
      load();
      setMsg("Análise aplicada — revise antes de considerar final.");
    } catch (e) {
      setMsg(e.message || "Falha na IA");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ flex: 1, overflow: "auto", padding: 28 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <h1 style={{ margin: 0, fontFamily: FONT.serif, fontSize: 28, color: T.text }}>Biblioteca de campeões</h1>
        <Btn onClick={() => setAddOpen(true)}>Adicionar</Btn>
      </div>

      {msg && <p style={{ color: T.gold, fontSize: 13, marginBottom: 12 }}>{msg}</p>}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
        <Input label="" value={filters.q} onChange={(v) => setFilters((f) => ({ ...f, q: v }))} placeholder="Buscar..." />
        <Select label="" value={filters.format} onChange={(v) => setFilters((f) => ({ ...f, format: v }))} options={[{ value: "", label: "Formato" }, ...FORMAT_OPTS.map((x) => ({ value: x, label: x }))]} />
        <Select label="" value={filters.nicho} onChange={(v) => setFilters((f) => ({ ...f, nicho: v }))} options={[{ value: "", label: "Nicho" }, ...NICHOS.map((n) => ({ value: n, label: n }))]} />
        <Select label="" value={filters.objetivo} onChange={(v) => setFilters((f) => ({ ...f, objetivo: v }))} options={[{ value: "", label: "Objetivo" }, ...OBJ_OPTS.map((x) => ({ value: x, label: x }))]} />
        <Select label="" value={filters.platform} onChange={(v) => setFilters((f) => ({ ...f, platform: v }))} options={[{ value: "", label: "Plataforma" }, ...PLAT_OPTS.map((x) => ({ value: x, label: x }))]} />
        <Select label="" value={filters.client_id} onChange={(v) => setFilters((f) => ({ ...f, client_id: v }))} options={[{ value: "", label: "Cliente" }, ...clients.map((c) => ({ value: c.id, label: c.company }))]} />
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: T.textSec }}>
          <input type="checkbox" checked={filters.championOnly} onChange={(e) => setFilters((f) => ({ ...f, championOnly: e.target.checked }))} />
          Só campeões 🏆
        </label>
      </div>

      <div style={{ ...panelStyle, marginBottom: 20 }}>
        <p style={sectionLabel}>Mineração — colar vários links</p>
        <Input label="" textarea value={mineText} onChange={setMineText} placeholder="Um link por linha ou separados por espaço" />
        <Btn size="sm" style={{ marginTop: 8 }} disabled={busy} onClick={onMine}>Criar rascunhos</Btn>
        <p style={{ margin: "8px 0 0", fontSize: 11, color: T.textMuted }}>Busca automática na Biblioteca de Anúncios da Meta fica fora desta versão (API pública limitada no Brasil).</p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 14 }}>
        {items.map((it) => (
          <button key={it.id} type="button" onClick={() => setDetail(it)} style={{ ...panelStyle, padding: 0, textAlign: "left", cursor: "pointer", border: `1px solid ${T.border}`, overflow: "hidden" }}>
            <div style={{ height: 120, background: T.bgInput, display: "flex", alignItems: "center", justifyContent: "center", color: T.textMuted, fontSize: 12 }}>
              {thumbs[it.id] ? <img src={thumbs[it.id]} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : (it.format || "criativo")}
            </div>
            <div style={{ padding: 12 }}>
              <p style={{ margin: 0, color: T.text, fontSize: 13, fontWeight: 600 }}>{it.title}</p>
              <p style={{ margin: "4px 0", fontSize: 11, color: T.textMuted }}>{it.nicho || "—"} · {it.objetivo || "—"}</p>
              {it.is_champion && <span>🏆</span>}
              {it.metrics?.views != null && <p style={{ margin: 0, fontSize: 11, color: T.goldMuted }}>views: {it.metrics.views}</p>}
            </div>
          </button>
        ))}
      </div>

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Adicionar à biblioteca" footer={<><Btn variant="secondary" onClick={() => setAddOpen(false)}>Cancelar</Btn><Btn disabled={busy} onClick={onAdd}>Salvar rascunho</Btn></>}>
        <div style={{ display: "grid", gap: 10 }}>
          <Input label="Título" value={draft.title} onChange={(v) => setDraft((d) => ({ ...d, title: v }))} />
          <Input label="Link" value={draft.url} onChange={(v) => setDraft((d) => ({ ...d, url: v }))} />
          <Select label="Origem" value={draft.source} onChange={(v) => setDraft((d) => ({ ...d, source: v }))} options={[{ value: "vesto", label: "Vesto" }, { value: "cliente", label: "Cliente" }, { value: "mineracao", label: "Mineração" }]} />
          <Select label="Cliente" value={draft.client_id || ""} onChange={(v) => setDraft((d) => ({ ...d, client_id: v }))} options={[{ value: "", label: "—" }, ...clients.map((c) => ({ value: c.id, label: c.company }))]} />
          <Select label="Formato" value={draft.format} onChange={(v) => setDraft((d) => ({ ...d, format: v }))} options={[{ value: "", label: "—" }, ...FORMAT_OPTS.map((x) => ({ value: x, label: x }))]} />
          <Select label="Plataforma" value={draft.platform} onChange={(v) => setDraft((d) => ({ ...d, platform: v }))} options={PLAT_OPTS.map((x) => ({ value: x, label: x }))} />
          <Select label="Nicho" value={draft.nicho} onChange={(v) => setDraft((d) => ({ ...d, nicho: v }))} options={[{ value: "", label: "—" }, ...NICHOS.map((n) => ({ value: n, label: n }))]} />
        </div>
      </Modal>

      <Modal open={Boolean(detail)} onClose={() => setDetail(null)} title={detail?.title || "Item"} wide footer={detail && (
        <>
          <Btn variant="secondary" onClick={() => setDetail(null)}>Fechar</Btn>
          <Btn variant="outline" disabled={busy} onClick={() => onAnalyze(detail)}>Analisar com IA</Btn>
          <Btn onClick={async () => {
            await updateLibraryItem(detail.id, detail);
            setMsg("Salvo.");
            load();
          }}>Salvar</Btn>
        </>
      )}>
        {detail && (
          <div style={{ display: "grid", gap: 10 }}>
            <Input label="Legenda / transcrição" textarea value={detail.transcription || ""} onChange={(v) => setDetail((d) => ({ ...d, transcription: v }))} />
            <Input label="Gancho" value={detail.hook || ""} onChange={(v) => setDetail((d) => ({ ...d, hook: v }))} />
            <Input label="Estrutura" textarea value={detail.structure || ""} onChange={(v) => setDetail((d) => ({ ...d, structure: v }))} />
            <Input label="Por que funciona" textarea value={detail.why_it_works || ""} onChange={(v) => setDetail((d) => ({ ...d, why_it_works: v }))} />
            <Select label="Objetivo" value={detail.objetivo || ""} onChange={(v) => setDetail((d) => ({ ...d, objetivo: v }))} options={[{ value: "", label: "—" }, ...OBJ_OPTS.map((x) => ({ value: x, label: x }))]} />
            <label style={{ display: "flex", gap: 8, alignItems: "center", color: T.textSec, fontSize: 13 }}>
              <input type="checkbox" checked={Boolean(detail.is_champion)} onChange={(e) => setDetail((d) => ({ ...d, is_champion: e.target.checked }))} />
              Marcar como campeão 🏆
            </label>
            <label style={{ fontSize: 12, color: T.textSec }}>
              Thumb / vídeo
              <input type="file" accept="image/*,video/*" style={{ display: "block", marginTop: 6 }} onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const path = await uploadLibraryMedia(detail.id, file, file.type.startsWith("video") ? "media" : "thumb");
                const patch = file.type.startsWith("image") ? { thumb_path: path, media_paths: [...(detail.media_paths || []), path] } : { media_paths: [...(detail.media_paths || []), path], thumb_path: detail.thumb_path || path };
                const updated = await updateLibraryItem(detail.id, patch);
                setDetail(updated);
                load();
              }} />
            </label>
          </div>
        )}
      </Modal>
    </div>
  );
}