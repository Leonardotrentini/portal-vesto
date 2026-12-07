/** Normaliza telefone BR para E.164 (55 + DDD + número). Retorna null se inválido. */
export function toE164BR(input) {
  if (!input) return null;
  let digits = String(input).replace(/\D/g, "");
  if (digits.startsWith("55") && digits.length >= 12) {
    // ok
  } else if (digits.length === 10 || digits.length === 11) {
    digits = "55" + digits;
  } else if (digits.length === 12 || digits.length === 13) {
    if (!digits.startsWith("55")) return null;
  } else {
    return null;
  }
  if (digits.length < 12 || digits.length > 13) return null;
  return digits;
}

export function formatPhoneBR(e164) {
  if (!e164) return "";
  const d = String(e164).replace(/\D/g, "");
  const local = d.startsWith("55") ? d.slice(2) : d;
  if (local.length === 11) {
    return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
  }
  if (local.length === 10) {
    return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
  }
  return e164;
}
