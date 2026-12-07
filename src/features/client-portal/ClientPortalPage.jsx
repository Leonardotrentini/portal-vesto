import { useEffect, useMemo, useState } from "react";

import { T, FONT } from "../../theme.js";

import { Btn, Input, Modal, panelStyle, Badge } from "../../components/ui/index.jsx";

import { useAuth } from "../auth/AuthProvider.jsx";

import { supabase } from "../../lib/supabase.js";

import { completeItem, listItemUpdates } from "../../lib/api/items.js";

import { listReports } from "../../lib/api/reports.js";

import { getPublishedSessionForClient } from "../../lib/api/raiox.js";

import {

  listPendingApprovalsForClient,

  listItemFilesForPreview,

  clientApproveItem,

  clientRequestItemAdjustment,

  APPROVAL_STATUS_LABEL,

} from "../../lib/api/approvals.js";

import { signedFileUrl } from "../../lib/api/fileStorage.js";

import ContentPage from "../content/ContentPage.jsx";



export default function ClientPortalPage() {

  const { profile } = useAuth();

  const [tab, setTab] = useState("aprovar");

  const [actionItems, setActionItems] = useState([]);

  const [clientTasks, setClientTasks] = useState([]);

  const [reports, setReports] = useState([]);

  const [pending, setPending] = useState([]);

  const [selected, setSelected] = useState(null);

  const [fileUrls, setFileUrls] = useState([]);

  const [updates, setUpdates] = useState([]);

  const [adjustText, setAdjustText] = useState("");

  const [adjustOpen, setAdjustOpen] = useState(false);

  const [diagnostico, setDiagnostico] = useState(null);

  const [msg, setMsg] = useState("");



  const clientId = profile?.client_id;



  const load = async () => {

    if (!clientId) return;

    const [{ data: visible }, { data: assigned }] = await Promise.all([

      supabase

        .from("items")

        .select("id,title,status,due_date,priority,description,instructions,assignee_ids,visible_to_client,group_id,boards(name)")

        .eq("client_id", clientId)

        .eq("visible_to_client", true)

        .eq("archived", false)

        .order("due_date", { ascending: true }),

      supabase

        .from("items")

        .select("id,title,status,due_date,priority,description,instructions,assignee_ids,visible_to_client")

        .eq("client_id", clientId)

        .contains("assignee_ids", [profile.id])

        .eq("archived", false)

        .order("due_date", { ascending: true }),

    ]);

    setActionItems(visible || []);

    setClientTasks(assigned || []);

    setReports(await listReports(clientId));

    setPending(await listPendingApprovalsForClient(clientId));

    getPublishedSessionForClient(clientId).then(setDiagnostico).catch(() => setDiagnostico(null));

  };



  useEffect(() => { load(); }, [clientId, profile?.id]);



  useEffect(() => {

    if (!selected?.id) {

      setUpdates([]);

      setFileUrls([]);

      return;

    }

    listItemUpdates(selected.id).then(setUpdates).catch(() => setUpdates([]));

    listItemFilesForPreview(selected.id).then(async (files) => {

      const urls = [];

      for (const f of files) urls.push({ name: f.file_name, url: await signedFileUrl(f.storage_path) });

      setFileUrls(urls.filter((x) => x.url));

    });

  }, [selected?.id]);



  const planoGroups = useMemo(() => {

    const g = {};

    for (const it of actionItems) {

      const key = it.boards?.name || "Plano de ação";

      g[key] = g[key] || [];

      g[key].push(it);

    }

    return g;

  }, [actionItems]);



  const tabs = [

    ["aprovar", "Para aprovar"],

    ["plano", "Plano de ação"],

    ["conteudo", "Conteúdo"],

    ["diagnostico", "Diagnóstico"],

    ["tarefas", "Minhas tarefas"],

    ["relatorios", "Relatórios"],

  ];



  return (

    <div style={{ flex: 1, overflow: "auto", padding: 24, maxWidth: 960, margin: "0 auto", width: "100%" }}>

      <h1 style={{ fontFamily: FONT.serif, color: T.text, margin: "0 0 8px" }}>Olá, {profile?.name}</h1>

      <p style={{ color: T.textMuted, margin: "0 0 20px", fontSize: 13 }}>Diagnóstico, plano, conteúdo e aprovações em um só lugar.</p>

      {msg && <p style={{ fontSize: 13, color: T.textSec, marginBottom: 12 }}>{msg}</p>}

      <div style={{ display: "flex", gap: 8, marginBottom: 20, flexWrap: "wrap" }}>

        {tabs.map(([id, label]) => (

          <button key={id} type="button" onClick={() => setTab(id)} style={{ padding: "7px 14px", borderRadius: 99, border: `1px solid ${tab === id ? T.goldBorder : T.border}`, background: tab === id ? T.goldDim : "transparent", color: tab === id ? T.gold : T.textMuted, cursor: "pointer", fontSize: 12 }}>{label}</button>

        ))}

      </div>



      {tab === "aprovar" && (

        pending.length === 0 ? (

          <p style={{ color: T.textMuted }}>Nada pendente de aprovação no momento.</p>

        ) : (

          pending.map((it) => (

            <div key={it.id} style={{ ...panelStyle, marginBottom: 12 }}>

              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start" }}>

                <div>

                  <p style={{ margin: 0, color: T.text, fontWeight: 600 }}>{it.title}</p>

                  <p style={{ margin: "6px 0 0", fontSize: 12, color: T.textMuted }}>

                    <Badge label={APPROVAL_STATUS_LABEL[it.client_approval_status] || it.client_approval_status} small />

                  </p>

                </div>

                <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>

                  <Btn size="sm" variant="outline" onClick={() => setSelected(it)}>Prévia</Btn>

                  <Btn size="sm" onClick={async () => { await clientApproveItem(it.id); setMsg("Aprovado. Obrigado!"); setSelected(null); await load(); }}>Aprovar</Btn>

                  <Btn size="sm" variant="secondary" onClick={() => { setSelected(it); setAdjustText(""); setAdjustOpen(true); }}>Pedir ajuste</Btn>

                </div>

              </div>

            </div>

          ))

        )

      )}



      {tab === "plano" && (

        Object.keys(planoGroups).length === 0 ? (

          <p style={{ color: T.textMuted }}>Seu plano de ação aparecerá aqui quando a equipe liberar tarefas visíveis.</p>

        ) : Object.entries(planoGroups).map(([group, items]) => (

          <div key={group} style={{ marginBottom: 20 }}>

            <p style={{ fontSize: 11, color: T.goldMuted, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".08em", margin: "0 0 10px" }}>{group}</p>

            {items.map((it) => (

              <div key={it.id} style={{ ...panelStyle, marginBottom: 8, padding: 14 }}>

                <p style={{ margin: 0, color: T.text, fontWeight: 600 }}>{it.title}</p>

                <p style={{ margin: "4px 0 0", fontSize: 12, color: T.textMuted }}>{it.status} · {it.due_date || "sem prazo"}</p>

                {it.description && <p style={{ margin: "8px 0 0", fontSize: 13, color: T.textSec }}>{it.description}</p>}

              </div>

            ))}

          </div>

        ))

      )}



      {tab === "conteudo" && <ContentPage readOnly title="Cronogramas" />}



      {tab === "diagnostico" && (

        !diagnostico?.material_html ? (

          <p style={{ color: T.textMuted }}>Seu Raio-X ainda não foi publicado. Quando estiver pronto, aparece aqui.</p>

        ) : (

          <div style={panelStyle}>

            {diagnostico.summary && <p style={{ color: T.textSec, fontSize: 14, marginBottom: 16 }}>{diagnostico.summary}</p>}

            <iframe title="Diagnóstico Raio-X" srcDoc={diagnostico.material_html} style={{ width: "100%", minHeight: 480, border: `1px solid ${T.border}`, borderRadius: 8, background: "#fff" }} />

            <Btn size="sm" style={{ marginTop: 12 }} variant="outline" onClick={() => { const w = window.open("", "_blank"); if (w) { w.document.write(diagnostico.material_html); w.document.close(); w.print(); } }}>Imprimir / PDF</Btn>

          </div>

        )

      )}



      {tab === "tarefas" && (

        clientTasks.length === 0 ? <p style={{ color: T.textMuted }}>Nenhuma tarefa atribuída a você.</p> : clientTasks.map((it) => (

          <div key={it.id} style={{ ...panelStyle, marginBottom: 10 }}>

            <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>

              <div>

                <p style={{ margin: 0, color: T.text, fontWeight: 600 }}>{it.title}</p>

                <p style={{ margin: "4px 0 0", fontSize: 12, color: T.textMuted }}>{it.status} · {it.due_date || "sem prazo"}</p>

              </div>

              {it.status !== "done" && (

                <Btn size="sm" onClick={() => completeItem(it.id, profile.id).then(load)}>Concluir</Btn>

              )}

            </div>

          </div>

        ))

      )}



      {tab === "relatorios" && (

        reports.length === 0 ? <p style={{ color: T.textMuted }}>Nenhum relatório ainda.</p> : reports.map((r) => (

          <div key={r.id} style={{ ...panelStyle, marginBottom: 10 }}>

            <p style={{ margin: 0, color: T.text }}>{r.title || `Relatório ${r.month}/${r.year}`}</p>

            {r.link && <a href={r.link} target="_blank" rel="noreferrer" style={{ color: T.gold, fontSize: 13 }}>Abrir link</a>}

          </div>

        ))

      )}



      <Modal open={Boolean(selected && !adjustOpen)} onClose={() => setSelected(null)} title={selected?.title || "Prévia"} wide footer={<Btn variant="secondary" onClick={() => setSelected(null)}>Fechar</Btn>}>

        {selected?.description && <p style={{ color: T.textSec, fontSize: 14 }}>{selected.description}</p>}

        {selected?.instructions && <p style={{ color: T.textMuted, fontSize: 13, marginTop: 8 }}>Instruções: {selected.instructions}</p>}

        {fileUrls.length > 0 && (

          <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 10 }}>

            {fileUrls.map((f) => (

              <a key={f.url} href={f.url} target="_blank" rel="noreferrer" style={{ color: T.gold, fontSize: 13 }}>{f.name}</a>

            ))}

          </div>

        )}

        {updates.filter((u) => u.kind === "comment").slice(0, 5).map((u) => (

          <p key={u.id} style={{ fontSize: 12, color: T.textSec, marginTop: 8 }}>{u.body}</p>

        ))}

      </Modal>



      <Modal

        open={adjustOpen}

        onClose={() => setAdjustOpen(false)}

        title="Pedir ajuste"

        footer={<><Btn variant="secondary" onClick={() => setAdjustOpen(false)}>Cancelar</Btn><Btn onClick={async () => {

          if (!selected?.id) return;

          try {

            await clientRequestItemAdjustment(selected.id, adjustText);

            setAdjustOpen(false);

            setSelected(null);

            setMsg("Pedido de ajuste enviado à equipe.");

            await load();

          } catch (e) {

            setMsg(e.message || "Erro");

          }

        }}>Enviar</Btn></>}

      >

        <Input label="Descreva o ajuste" textarea value={adjustText} onChange={setAdjustText} placeholder="Obrigatório" />

      </Modal>

    </div>

  );

}
