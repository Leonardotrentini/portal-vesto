import { supabase } from "../supabase.js";

export async function getRecurrence(id) {
  const { data, error } = await supabase.from("item_recurrences").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data;
}

export async function getRecurrenceByTemplate(templateItemId) {
  const { data, error } = await supabase
    .from("item_recurrences")
    .select("*")
    .eq("template_item_id", templateItemId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** Transforma o item atual em modelo arquivado e cria a recorrência. */
export async function createRecurrenceFromItem(item, ruleConfig, profileId) {
  const { data: template, error: tErr } = await supabase
    .from("items")
    .update({ archived: true, status: item.status || "todo" })
    .eq("id", item.id)
    .select()
    .single();
  if (tErr) throw tErr;

  const { data: rec, error: rErr } = await supabase
    .from("item_recurrences")
    .insert({
      template_item_id: template.id,
      rule: ruleConfig.rule,
      weekdays: ruleConfig.weekdays || [],
      month_day: ruleConfig.month_day || null,
      due_time: ruleConfig.due_time || null,
      start_date: ruleConfig.start_date || new Date().toISOString().slice(0, 10),
      end_date: ruleConfig.end_date || null,
      active: true,
      created_by: profileId,
    })
    .select()
    .single();
  if (rErr) throw rErr;

  // Primeira ocorrência hoje (se a regra permitir — a edge function também cria; aqui criamos já)
  const today = new Date().toISOString().slice(0, 10);
  const { data: occurrence, error: oErr } = await supabase
    .from("items")
    .insert({
      board_id: template.board_id,
      group_id: template.group_id,
      title: template.title,
      description: template.description,
      instructions: template.instructions,
      reference_link: template.reference_link,
      status: "todo",
      priority: template.priority || "media",
      assignee_ids: template.assignee_ids || [],
      due_date: today,
      due_time: ruleConfig.due_time || template.due_time || null,
      client_id: template.client_id,
      visible_to_client: template.visible_to_client || false,
      labels: template.labels || [],
      created_by: profileId,
      recurrence_id: rec.id,
      archived: false,
    })
    .select()
    .single();
  if (oErr) throw oErr;

  await supabase.from("item_recurrences").update({ last_generated_for: today }).eq("id", rec.id);
  return { recurrence: rec, occurrence, template };
}

export async function updateRecurrence(id, patch) {
  const { data, error } = await supabase.from("item_recurrences").update(patch).eq("id", id).select().single();
  if (error) throw error;
  return data;
}

export async function deactivateRecurrence(id) {
  return updateRecurrence(id, { active: false });
}
