import { X } from "lucide-react";
import { T, FONT } from "../../theme.js";

export const s = (base, extra) => ({ ...base, ...extra });

export const GoldLine = ({ w = 60 }) => (
  <div style={{ width: w, height: 1, background: `linear-gradient(to right, transparent, ${T.gold}55, transparent)`, margin: "0 auto" }} />
);

export function Badge({ label, color, small }) {
  return <span style={{ background: (color || T.gold) + "14", color: color || T.gold, border: `1px solid ${(color || T.gold)}28`, borderRadius: 99, fontSize: small ? 10 : 11, padding: small ? "2px 9px" : "3px 11px", fontWeight: 500, letterSpacing: ".04em" }}>{label}</span>;
}

export function Btn({ children, onClick, variant = "primary", size = "md", disabled, type = "button", form, style: sx }) {
  const base = { display: "inline-flex", alignItems: "center", gap: 6, justifyContent: "center", borderRadius: 8, fontWeight: 500, cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? .45 : 1, border: "none", transition: "all .2s ease", fontFamily: FONT.sans, letterSpacing: ".01em" };
  const sizes = { sm: { fontSize: 12, padding: "7px 14px" }, md: { fontSize: 13, padding: "9px 20px" } };
  const variants = {
    primary: { background: `linear-gradient(135deg, ${T.goldLight}, ${T.gold})`, color: T.bg, fontWeight: 600, boxShadow: `0 2px 12px ${T.gold}22` },
    secondary: { background: "transparent", color: T.textSec, border: `1px solid ${T.border}` },
    outline: { background: "transparent", color: T.gold, border: `1px solid ${T.goldBorder}` },
    ghost: { background: "transparent", color: T.textSec, border: "none" },
    danger: { background: T.danger + "14", color: T.danger, border: `1px solid ${T.danger}33` },
  };
  return <button type={type} form={form} onClick={onClick} disabled={disabled} style={s(s(base, sizes[size]), s(variants[variant], sx))}>{children}</button>;
}

export function Input({ label, value, onChange, placeholder, type = "text", textarea, icon: Icon }) {
  const inputStyle = { width: "100%", background: T.bgInput, border: `1px solid ${T.border}`, borderRadius: 8, padding: "10px 14px", paddingLeft: Icon ? 36 : 14, fontSize: 13, color: T.text, outline: "none", fontFamily: FONT.sans, resize: "vertical", transition: "border-color .2s" };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {label && <label style={{ fontSize: 10, color: T.goldMuted, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".1em" }}>{label}</label>}
      <div style={{ position: "relative" }}>
        {Icon && <Icon size={14} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: T.textMuted }} />}
        {textarea ? <textarea value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} rows={4} style={inputStyle} /> : <input type={type} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} style={inputStyle} />}
      </div>
    </div>
  );
}

export function Select({ label, value, onChange, options }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {label && <label style={{ fontSize: 10, color: T.goldMuted, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".1em" }}>{label}</label>}
      <select value={value} onChange={e => onChange(e.target.value)} style={{ width: "100%", background: T.bgInput, border: `1px solid ${T.border}`, borderRadius: 8, padding: "10px 14px", fontSize: 13, color: T.text, fontFamily: FONT.sans }}>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide, footer }) {
  if (!open) return null;
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 50, display: "flex", alignItems: "center", justifyContent: "center", padding: 16, animation: "fadeIn .2s ease" }}>
      <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,.75)", backdropFilter: "blur(6px)" }} />
      <div onClick={e => e.stopPropagation()} style={{ position: "relative", background: T.bgElevated, border: `1px solid ${T.goldBorder}`, borderRadius: 14, maxWidth: wide ? 640 : 480, width: "100%", maxHeight: "85vh", display: "flex", flexDirection: "column", boxShadow: "0 24px 64px rgba(0,0,0,.5)", overflow: "hidden" }}>
        <div style={{ padding: "18px 24px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0 }}>
          <h3 style={{ fontSize: 20, fontWeight: 600, color: T.text, margin: 0, fontFamily: FONT.serif }}>{title}</h3>
          <button onClick={onClose} style={{ background: T.bgInput, border: `1px solid ${T.border}`, borderRadius: 6, padding: 6, color: T.textMuted, cursor: "pointer", display: "flex" }}><X size={16} /></button>
        </div>
        <div style={{ padding: footer ? "24px 24px 16px" : 24, overflowY: "auto", flex: 1, minHeight: 0 }}>{children}</div>
        {footer && (
          <div style={{ padding: "14px 24px", borderTop: `1px solid ${T.border}`, display: "flex", gap: 8, justifyContent: "flex-end", flexShrink: 0, background: T.bgElevated }}>
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function Drawer({ open, onClose, title, children, width = 480, footer }) {
  if (!open) return null;
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 60 }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,.6)", backdropFilter: "blur(4px)", animation: "fadeIn .2s ease" }} />
      <div style={{ position: "absolute", top: 0, right: 0, bottom: 0, width: "min(100vw, " + width + "px)", background: T.bgElevated, borderLeft: `1px solid ${T.goldBorder}`, display: "flex", flexDirection: "column", boxShadow: "-12px 0 48px rgba(0,0,0,.4)", animation: "slideIn .25s ease", overflow: "hidden" }}>
        <div style={{ padding: "20px 24px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexShrink: 0 }}>
          <h3 style={{ fontSize: 22, fontWeight: 600, color: T.text, margin: 0, fontFamily: FONT.serif, lineHeight: 1.3 }}>{title}</h3>
          <button onClick={onClose} style={{ background: T.bgInput, border: `1px solid ${T.border}`, borderRadius: 6, padding: 6, color: T.textMuted, cursor: "pointer", display: "flex", flexShrink: 0 }}><X size={16} /></button>
        </div>
        <div style={{ padding: footer ? "24px 24px 16px" : 24, overflowY: "auto", flex: 1, minHeight: 0 }}>{children}</div>
        {footer && (
          <div style={{ padding: "14px 24px", borderTop: `1px solid ${T.border}`, display: "flex", gap: 8, justifyContent: "flex-end", flexShrink: 0, background: T.bgElevated }}>
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function EmptyState({ icon: Icon, title, desc, action }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "72px 24px", textAlign: "center" }}>
      <div style={{ width: 52, height: 52, borderRadius: 14, background: T.goldDim, border: `1px solid ${T.goldBorder}`, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 20 }}><Icon size={22} style={{ color: T.gold }} strokeWidth={1.5} /></div>
      <p style={{ color: T.text, fontWeight: 500, margin: "0 0 6px", fontFamily: FONT.serif, fontSize: 18 }}>{title}</p>
      <p style={{ color: T.textMuted, fontSize: 13, margin: "0 0 24px", maxWidth: 300, lineHeight: 1.6 }}>{desc}</p>
      {action}
    </div>
  );
}

export function Avatar({ name, color, size = 28 }) {
  const initial = (name || "?")[0]?.toUpperCase() || "?";
  return (
    <div title={name} style={{ width: size, height: size, borderRadius: "50%", background: (color || T.gold) + "33", border: `1px solid ${color || T.goldBorder}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.4, fontWeight: 700, color: color || T.gold, flexShrink: 0 }}>
      {initial}
    </div>
  );
}

export const panelStyle = { background: T.bgCard, border: `1px solid ${T.border}`, borderRadius: 12, padding: 20 };
export const sectionLabel = { fontSize: 10, fontWeight: 600, color: T.goldMuted, textTransform: "uppercase", letterSpacing: ".08em", margin: "0 0 14px" };
