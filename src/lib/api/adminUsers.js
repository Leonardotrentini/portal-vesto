import { supabase } from "../supabase.js";

async function invoke(action, payload = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error("Não autenticado");

  const { data, error } = await supabase.functions.invoke("admin-users", {
    body: { action, ...payload },
  });
  if (error) throw new Error(error.message || "Falha na função admin-users");
  if (data?.error) throw new Error(data.error);
  return data;
}

export const createUser = (payload) => invoke("create_user", payload);
export const resetPassword = (payload) => invoke("reset_password", payload);
export const setActive = (payload) => invoke("set_active", payload);
export const updateProfile = (payload) => invoke("update_profile", payload);
export const listLegacyCredentials = () => invoke("list_legacy_credentials");
export const rotateLegacyCredentials = (userIds) => invoke("rotate_legacy_credentials", { user_ids: userIds });
