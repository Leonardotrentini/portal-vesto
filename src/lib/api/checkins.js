import { supabase } from "../supabase.js";

export async function getCheckin(profileId, date) {
  const { data, error } = await supabase
    .from("daily_checkins")
    .select("*")
    .eq("profile_id", profileId)
    .eq("date", date)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function upsertMorningCheckin(profileId, date, morning_focus) {
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("daily_checkins")
    .upsert({
      profile_id: profileId,
      date,
      morning_focus,
      morning_at: now,
    }, { onConflict: "profile_id,date" })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function upsertEveningCheckin(profileId, date, { done_summary, blockers }) {
  const now = new Date().toISOString();
  const { data: existing } = await supabase
    .from("daily_checkins")
    .select("id")
    .eq("profile_id", profileId)
    .eq("date", date)
    .maybeSingle();

  const payload = {
    profile_id: profileId,
    date,
    done_summary: done_summary || null,
    blockers: blockers || null,
    evening_at: now,
  };

  const { data, error } = existing?.id
    ? await supabase.from("daily_checkins").update(payload).eq("id", existing.id).select().single()
    : await supabase.from("daily_checkins").insert(payload).select().single();
  if (error) throw error;
  return data;
}

export async function listCheckinsInRange(from, to, profileId = null) {
  let q = supabase.from("daily_checkins").select("*, profile:profiles(id,name)").gte("date", from).lte("date", to);
  if (profileId) q = q.eq("profile_id", profileId);
  const { data, error } = await q.order("date");
  if (error) throw error;
  return data || [];
}