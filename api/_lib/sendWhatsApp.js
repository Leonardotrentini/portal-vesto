/** Envio WhatsApp via integration_settings (Evolution / Z-API / webhook). */
export async function sendWhatsApp(admin, to, text) {
  const { data: settings } = await admin.from("integration_settings").select("*").eq("id", 1).maybeSingle();
  if (!settings?.whatsapp_enabled || settings.whatsapp_provider === "disabled") {
    return { ok: false, error: "WhatsApp desativado" };
  }
  const cfg = settings.whatsapp_config || {};
  const fromNumber = String(cfg.from_number || "554599061907");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    if (settings.whatsapp_provider === "evolution") {
      const baseUrl = String(cfg.baseUrl || "").replace(/\/$/, "");
      const res = await fetch(`${baseUrl}/message/sendText/${cfg.instance}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: cfg.apiKey },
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
      const headers = { "Content-Type": "application/json" };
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
