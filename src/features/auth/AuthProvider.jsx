import { createContext, useContext, useEffect, useMemo, useState, useCallback } from "react";
import { supabase, supabaseConfigured } from "../../lib/supabase.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadProfile = useCallback(async (userId) => {
    if (!supabase || !userId) {
      setProfile(null);
      return null;
    }
    const { data, error: err } = await supabase
      .from("profiles")
      .select("id,email,name,role,client_id,whatsapp,avatar_color,job_title,active,must_change_password,notify_prefs")
      .eq("id", userId)
      .maybeSingle();
    if (err) throw err;
    setProfile(data);
    return data;
  }, []);

  useEffect(() => {
    if (!supabaseConfigured || !supabase) {
      setLoading(false);
      setError("Supabase não configurado");
      return;
    }

    let mounted = true;
    (async () => {
      try {
        const { data: { session: s } } = await supabase.auth.getSession();
        if (!mounted) return;
        setSession(s);
        if (s?.user) await loadProfile(s.user.id);
      } catch (e) {
        if (mounted) setError(e.message || String(e));
      } finally {
        if (mounted) setLoading(false);
      }
    })();

    const { data: sub } = supabase.auth.onAuthStateChange(async (event, s) => {
      setSession(s);
      if (!s?.user) {
        setProfile(null);
        return;
      }
      // Evita reload duplicado do perfil no boot / TOKEN_REFRESHED
      if (event === "INITIAL_SESSION" || event === "TOKEN_REFRESHED") return;
      try {
        await loadProfile(s.user.id);
      } catch (e) {
        setError(e.message);
      }
    });

    return () => {
      mounted = false;
      sub?.subscription?.unsubscribe?.();
    };
  }, [loadProfile]);

  const signIn = useCallback(async (email, password) => {
    if (!supabase) throw new Error("Supabase não configurado");
    const { data, error: err } = await supabase.auth.signInWithPassword({
      email: email.toLowerCase().trim(),
      password,
    });
    if (err) throw err;
    setSession(data.session);
    const p = await loadProfile(data.user.id);
    if (p && p.active === false) {
      await supabase.auth.signOut();
      setSession(null);
      setProfile(null);
      throw new Error("Acesso desativado. Fale com um administrador.");
    }
    return p;
  }, [loadProfile]);

  const signOut = useCallback(async () => {
    if (supabase) await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
  }, []);

  const resetPasswordForEmail = useCallback(async (email) => {
    if (!supabase) throw new Error("Supabase não configurado");
    const redirectTo = `${window.location.origin}/login`;
    const { error: err } = await supabase.auth.resetPasswordForEmail(email.toLowerCase().trim(), { redirectTo });
    if (err) throw err;
  }, []);

  const updatePassword = useCallback(async (newPassword) => {
    if (!supabase) throw new Error("Supabase não configurado");
    const { error: err } = await supabase.auth.updateUser({ password: newPassword });
    if (err) throw err;
    if (profile?.id) {
      await supabase.from("profiles").update({ must_change_password: false }).eq("id", profile.id);
      await loadProfile(profile.id);
    }
  }, [profile, loadProfile]);

  const refreshProfile = useCallback(async () => {
    if (session?.user?.id) return loadProfile(session.user.id);
    return null;
  }, [session, loadProfile]);

  const value = useMemo(() => ({
    session,
    user: session?.user || null,
    profile,
    loading,
    error,
    configured: supabaseConfigured,
    signIn,
    signOut,
    resetPasswordForEmail,
    updatePassword,
    refreshProfile,
    isAdmin: profile?.role === "admin",
    isStaff: profile?.role === "admin" || profile?.role === "team",
    isClient: profile?.role === "client",
  }), [session, profile, loading, error, signIn, signOut, resetPasswordForEmail, updatePassword, refreshProfile]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth deve ser usado dentro de AuthProvider");
  return ctx;
}
