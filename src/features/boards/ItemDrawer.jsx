import { useEffect, useState } from "react";
import { T, FONT } from "../../theme.js";
import { Drawer, Btn, Input, Select } from "../../components/ui/index.jsx";
import { updateItem, listItemUpdates, addComment, completeItem } from "../../lib/api/items.js";
import { useAuth } from "../auth/AuthProvider.jsx";

export default function ItemDrawer({ item, open, onClose, onSaved }) {
  const { profile } = useAuth();
  const [draft, setDraft] = useState(null);
  const [updates, setUpdates] = useState([]);
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(item ? { ...item } : null);
    if (item?.id) listItemUpdates(item.id).then(setUpdates).catch(() => setUpdates([]));
  }, [item]);

  if (!draft) {
    return <Drawer open={open} onClose={onClose} title="Item" children={null} />;
  }

  const save = async (patch) => {
    setSaving(true);
    try {
      const next = { ...draft, ...patch };
      setDraft(next);
      await updateItem(draft.id, patch);
      onSaved?.();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={draft.title}
      width={520}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>Fechar</Btn>
          <Btn onClick={() => completeItem(draft.id, profile.id).then(() => { onSaved?.(); onClose(); })}>Concluir</Btn>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <Input label="Título" value={draft.title || ""} onChange={(v) => setDraft((d) => ({ ...d, title: v }))} />
        <Btn size="sm" disabled={saving} onClick={() => save({ title: draft.title })}>Salvar título</Btn>
        <Select
          label="Status"
          value={draft.status || "todo"}
          onChange={(v) => save({ status: v })}
          options={[
            { value: "todo", label: "A Fazer" },
            { value: "doing", label: "Em Andamento" },
            { value: "waiting", label: "Aguardando Cliente" },
            { value: "review", label: "Em Revisão" },
            { value: "done", label: "Concluído" },
          ]}
        />
        <Select
          label="Prioridade"
          value={draft.priority || "media"}
          onChange={(v) => save({ priority: v })}
          options={[
            { value: "urgente", label: "Urgente" },
            { value: "alta", label: "Alta" },
            { value: "media", label: "Média" },
            { value: "baixa", label: "Baixa" },
          ]}
        />
        <Input label="Prazo" type="date" value={draft.due_date || ""} onChange={(v) => save({ due_date: v || null })} />
        <Input label="Descrição" textarea value={draft.description || ""} onChange={(v) => setDraft((d) => ({ ...d, description: v }))} />
        <Btn size="sm" onClick={() => save({ description: draft.description })}>Salvar descrição</Btn>
        <Input label="Instruções" textarea value={draft.instructions || ""} onChange={(v) => setDraft((d) => ({ ...d, instructions: v }))} />
        <Btn size="sm" onClick={() => save({ instructions: draft.instructions })}>Salvar instruções</Btn>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: T.textSec }}>
          <input type="checkbox" checked={Boolean(draft.visible_to_client)} onChange={(e) => save({ visible_to_client: e.target.checked })} />
          Visível para o cliente
        </label>

        <div>
          <p style={{ fontSize: 12, color: T.goldMuted, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".08em" }}>Updates</p>
          <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
            <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Comentar..." style={{ flex: 1, background: T.bgInput, border: `1px solid ${T.border}`, borderRadius: 8, padding: "8px 10px", color: T.text, fontFamily: FONT.sans, fontSize: 13 }} />
            <Btn size="sm" onClick={async () => {
              if (!comment.trim()) return;
              await addComment(draft.id, profile.id, comment.trim());
              setComment("");
              setUpdates(await listItemUpdates(draft.id));
            }}>Enviar</Btn>
          </div>
          {updates.map((u) => (
            <div key={u.id} style={{ padding: "8px 0", borderBottom: `1px solid ${T.border}` }}>
              <p style={{ margin: 0, fontSize: 11, color: T.textMuted }}>{u.author?.name || "Sistema"} · {u.kind}</p>
              <p style={{ margin: "4px 0 0", fontSize: 13, color: T.text, whiteSpace: "pre-wrap" }}>{u.body}</p>
            </div>
          ))}
        </div>
      </div>
    </Drawer>
  );
}
