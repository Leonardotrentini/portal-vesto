import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

export type SendResult = { ok: boolean; providerMessageId?: string; error?: string };

function adminClient() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );
}

export async function sendWhatsApp(to: string, text: string): Promise<SendResult> {
  const sb = adminClient();
  const { data: settings, error } = await sb.from("integration_settings").select("*").eq("id", 1).maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!settings?.whatsapp_enabled || settings.whatsapp_provider === "disabled") {
    return { ok: false, error: "WhatsApp desativado" };
  }

  const cfg = settings.whatsapp_config || {};
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    const fromNumber = String(cfg.from_number || "554599061907");

    if (settings.whatsapp_provider === "evolution") {
      const baseUrl = String(cfg.baseUrl || "").replace(/\/$/, "");
      const instance = cfg.instance;
      const apiKey = cfg.apiKey;
      const res = await fetch(`${baseUrl}/message/sendText/${instance}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: apiKey },
        body: JSON.stringify({ number: to, text }),
        signal: controller.signal,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: JSON.stringify(body) };
      return { ok: true, providerMessageId: body?.key?.id || body?.messageId };
    }

    if (settings.whatsapp_provider === "zapi") {
      const res = await fetch(
        `https://api.z-api.io/instances/${cfg.instanceId}/token/${cfg.token}/send-text`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "Client-Token": cfg.clientToken },
          body: JSON.stringify({ phone: to, message: text }),
          signal: controller.signal,
        },
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: JSON.stringify(body) };
      return { ok: true, providerMessageId: body?.messageId || body?.id };
    }

    if (settings.whatsapp_provider === "webhook") {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (cfg.secretHeader) headers["X-Webhook-Secret"] = cfg.secretHeader;
      const res = await fetch(cfg.url, {
        method: "POST",
        headers,
        body: JSON.stringify({ to, text, from: fromNumber }),
        signal: controller.signal,
      });
      if (!res.ok) return { ok: false, error: await res.text() };
      return { ok: true };
    }

    return { ok: false, error: `Provedor desconhecido: ${settings.whatsapp_provider}` };
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  } finally {
    clearTimeout(timer);
  }
}
