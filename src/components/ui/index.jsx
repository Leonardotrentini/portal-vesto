import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { T, FONT } from "../../theme.js";

export const s = (base, extra) => ({ ...base, ...extra });

export const GoldLine = ({ w = 72, style: sx }) => (
  <div
    className="vesto-hairline"
    style={{ width: w, margin: "0 auto", ...sx }}
  />
);

export function Badge({ label, color, small }) {
  const c = color || T.gold;
  return (
    <span
      style={{
        background: `${c}14`,
        color: c,
        border: `1px solid ${c}28`,
        borderRadius: 6,
        fontSize: small ? 10 : 11,
        padding: small ? "2px 8px" : "3px 10px",
        fontWeight: 500,
        letterSpacing: ".04em",
        fontFamily: FONT.sans,
      }}
    >
      {label}
    </span>
  );
}

export function Btn({ children, onClick, variant = "primary", size = "md", disabled, type = "button", form, style: sx, title }) {
  const base = {
    display: "inline-flex",
    alignItems: "center",
    gap: 7,
    justifyContent: "center",
    borderRadius: T.radius.sm,
    fontWeight: 500,
    cursor: disabled ? "not-allowed" : "pointer",
    opacity: disabled ? 0.45 : 1,
    border: "none",
    transition: `transform ${T.motion.fast}, box-shadow ${T.motion.base}, background ${T.motion.base}, border-color ${T.motion.base}, color ${T.motion.base}`,
    fontFamily: FONT.sans,
    letterSpacing: ".01em",
  };
  const sizes = {
    sm: { fontSize: 12, padding: "7px 14px" },
    md: { fontSize: 13, padding: "10px 18px" },
  };
  const variants = {
    primary: {
      background: `linear-gradient(145deg, ${T.goldLight} 0%, ${T.gold} 55%, #b8974e 100%)`,
      color: T.bgDeep,
      fontWeight: 600,
      boxShadow: `${T.shadow.gold}, ${T.shadow.inset}`,
    },
    secondary: {
      background: "transparent",
      color: T.textSec,
      border: `1px solid ${T.border}`,
    },
    outline: {
      background: T.goldDim,
      color: T.goldLight,
      border: `1px solid ${T.goldBorder}`,
    },
    ghost: {
      background: "transparent",
      color: T.textSec,
      border: "none",
    },
    danger: {
      background: `${T.danger}14`,
      color: T.danger,
      border: `1px solid ${T.danger}33`,
    },
  };
  return (
    <button
      type={type}
      form={form}
      title={title}
      onClick={onClick}
      disabled={disabled}
      onMouseEnter={(e) => {
        if (disabled) return;
        if (variant === "primary") e.currentTarget.style.transform = "translateY(-1px)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.transform = "none";
      }}
      style={s(s(base, sizes[size]), s(variants[variant], sx))}
    >
      {children}
    </button>
  );
}

const labelStyle = {
  fontSize: 10,
  color: T.goldMuted,
  fontWeight: 600,
  textTransform: "uppercase",
  letterSpacing: ".12em",
  fontFamily: FONT.sans,
};

export function Input({ label, value, onChange, placeholder, type = "text", textarea, icon: Icon }) {
  const inputStyle = {
    width: "100%",
    background: T.bgInput,
    border: `1px solid ${T.border}`,
    borderRadius: T.radius.sm,
    padding: "10px 14px",
    paddingLeft: Icon ? 38 : 14,
    fontSize: 13,
    color: T.text,
    outline: "none",
    fontFamily: FONT.sans,
    resize: "vertical",
    transition: `border-color ${T.motion.base}, box-shadow ${T.motion.base}`,
    boxShadow: T.shadow.inset,
  };
  const focus = (e) => {
    e.currentTarget.style.borderColor = T.goldBorder;
    e.currentTarget.style.boxShadow = `0 0 0 3px ${T.goldGlow}, ${T.shadow.inset}`;
  };
  const blur = (e) => {
    e.currentTarget.style.borderColor = T.border;
    e.currentTarget.style.boxShadow = T.shadow.inset;
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
      {label && <label style={labelStyle}>{label}</label>}
      <div style={{ position: "relative" }}>
        {Icon && (
          <Icon
            size={14}
            style={{
              position: "absolute",
              left: 12,
              top: "50%",
              transform: "translateY(-50%)",
              color: T.textMuted,
              pointerEvents: "none",
            }}
          />
        )}
        {textarea ? (
          <textarea
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            rows={4}
            style={inputStyle}
            onFocus={focus}
            onBlur={blur}
          />
        ) : (
          <input
            type={type}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            style={inputStyle}
            onFocus={focus}
            onBlur={blur}
          />
        )}
      </div>
    </div>
  );
}

export function Select({ label, value, onChange, options }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
      {label && <label style={labelStyle}>{label}</label>}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{
          width: "100%",
          background: T.bgInput,
          border: `1px solid ${T.border}`,
          borderRadius: T.radius.sm,
          padding: "10px 14px",
          fontSize: 13,
          color: T.text,
          fontFamily: FONT.sans,
          boxShadow: T.shadow.inset,
        }}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide, footer }) {
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
        animation: "vesto-fade-in .2s ease",
      }}
    >
      <div style={{ position: "absolute", inset: 0, background: "rgba(2, 10, 6, .72)", backdropFilter: "blur(10px)" }} />
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          position: "relative",
          background: `linear-gradient(180deg, ${T.bgElevated} 0%, ${T.bgCard} 100%)`,
          border: `1px solid ${T.goldBorder}`,
          borderRadius: T.radius.lg,
          maxWidth: wide ? 640 : 480,
          width: "100%",
          maxHeight: "85vh",
          display: "flex",
          flexDirection: "column",
          boxShadow: T.shadow.lift,
          overflow: "hidden",
          animation: "vesto-scale-in .28s var(--vesto-ease)",
        }}
      >
        <div
          style={{
            padding: "18px 22px",
            borderBottom: `1px solid ${T.border}`,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexShrink: 0,
          }}
        >
          <h3 style={{ fontSize: 22, fontWeight: 600, color: T.text, margin: 0, fontFamily: FONT.serif }}>{title}</h3>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: T.bgInput,
              border: `1px solid ${T.border}`,
              borderRadius: 7,
              padding: 6,
              color: T.textMuted,
              cursor: "pointer",
              display: "flex",
            }}
          >
            <X size={16} />
          </button>
        </div>
        <div style={{ padding: footer ? "22px 22px 14px" : 22, overflowY: "auto", flex: 1, minHeight: 0 }}>{children}</div>
        {footer && (
          <div
            style={{
              padding: "14px 22px",
              borderTop: `1px solid ${T.border}`,
              display: "flex",
              gap: 8,
              justifyContent: "flex-end",
              flexShrink: 0,
              background: T.bgCard,
            }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

export function Drawer({ open, onClose, title, children, width = 480, footer }) {
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div style={{ position: "fixed", inset: 0, zIndex: 1000 }}>
      <div
        onClick={onClose}
        style={{
          position: "absolute",
          inset: 0,
          background: "rgba(2, 10, 6, .62)",
          backdropFilter: "blur(8px)",
          animation: "vesto-fade-in .2s ease",
        }}
      />
      <div
        style={{
          position: "absolute",
          top: 0,
          right: 0,
          bottom: 0,
          width: `min(100vw, ${width}px)`,
          background: `linear-gradient(180deg, ${T.bgElevated} 0%, ${T.bgCard} 100%)`,
          borderLeft: `1px solid ${T.goldBorder}`,
          display: "flex",
          flexDirection: "column",
          boxShadow: "-20px 0 60px rgba(0,0,0,.45)",
          animation: "vesto-slide-in .28s var(--vesto-ease)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            padding: "20px 22px",
            borderBottom: `1px solid ${T.border}`,
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: 12,
            flexShrink: 0,
          }}
        >
          <h3 style={{ fontSize: 24, fontWeight: 600, color: T.text, margin: 0, fontFamily: FONT.serif, lineHeight: 1.25 }}>
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: T.bgInput,
              border: `1px solid ${T.border}`,
              borderRadius: 7,
              padding: 6,
              color: T.textMuted,
              cursor: "pointer",
              display: "flex",
              flexShrink: 0,
            }}
          >
            <X size={16} />
          </button>
        </div>
        <div style={{ padding: footer ? "22px 22px 14px" : 22, overflowY: "auto", flex: 1, minHeight: 0 }}>{children}</div>
        {footer && (
          <div
            style={{
              padding: "14px 22px",
              borderTop: `1px solid ${T.border}`,
              display: "flex",
              gap: 8,
              justifyContent: "flex-end",
              flexShrink: 0,
              background: T.bgCard,
            }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

export function EmptyState({ icon: Icon, title, desc, action }) {
  return (
    <div
      className="vesto-enter"
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: "80px 24px",
        textAlign: "center",
      }}
    >
      <div
        style={{
          width: 56,
          height: 56,
          borderRadius: 16,
          background: `linear-gradient(145deg, ${T.goldDim}, transparent)`,
          border: `1px solid ${T.goldBorder}`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          marginBottom: 20,
          boxShadow: T.shadow.gold,
        }}
      >
        <Icon size={22} style={{ color: T.gold }} strokeWidth={1.5} />
      </div>
      <p style={{ color: T.text, fontWeight: 600, margin: "0 0 8px", fontFamily: FONT.serif, fontSize: 22 }}>{title}</p>
      <p style={{ color: T.textMuted, fontSize: 13, margin: "0 0 24px", maxWidth: 320, lineHeight: 1.65 }}>{desc}</p>
      {action}
    </div>
  );
}

export function Avatar({ name, color, size = 28 }) {
  const initial = (name || "?")[0]?.toUpperCase() || "?";
  return (
    <div
      title={name}
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        background: `${color || T.gold}28`,
        border: `1px solid ${color || T.goldBorder}`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: size * 0.38,
        fontWeight: 700,
        color: color || T.gold,
        flexShrink: 0,
        fontFamily: FONT.sans,
      }}
    >
      {initial}
    </div>
  );
}

/** Cabeçalho de página — marca tipográfica + ação */
export function PageHeader({ title, subtitle, actions, eyebrow }) {
  return (
    <div
      className="vesto-enter"
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "flex-end",
        gap: 16,
        marginBottom: 28,
        flexWrap: "wrap",
      }}
    >
      <div style={{ minWidth: 0 }}>
        {eyebrow && (
          <p
            style={{
              margin: "0 0 8px",
              fontSize: 10,
              fontWeight: 600,
              letterSpacing: ".16em",
              textTransform: "uppercase",
              color: T.goldMuted,
            }}
          >
            {eyebrow}
          </p>
        )}
        <h1
          style={{
            margin: 0,
            fontFamily: FONT.serif,
            fontSize: "clamp(28px, 3.2vw, 36px)",
            fontWeight: 600,
            color: T.text,
            letterSpacing: "-0.02em",
            lineHeight: 1.1,
          }}
        >
          {title}
        </h1>
        {subtitle && (
          <p style={{ margin: "10px 0 0", fontSize: 14, color: T.textSec, maxWidth: 520, lineHeight: 1.5 }}>{subtitle}</p>
        )}
      </div>
      {actions && <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>{actions}</div>}
    </div>
  );
}

export function Page({ children, narrow }) {
  return (
    <div
      className="vesto-enter"
      style={{
        flex: 1,
        overflowY: "auto",
        padding: "28px clamp(18px, 3vw, 36px) 40px",
        maxWidth: narrow ? 960 : undefined,
        width: "100%",
        margin: narrow ? "0 auto" : undefined,
      }}
    >
      {children}
    </div>
  );
}

export const panelStyle = {
  background: `linear-gradient(165deg, rgba(18, 46, 32, 0.92) 0%, ${T.bgCard} 100%)`,
  border: `1px solid ${T.border}`,
  borderRadius: T.radius.md,
  padding: 20,
  boxShadow: `${T.shadow.soft}, ${T.shadow.inset}`,
};

export const panelInteractive = {
  ...panelStyle,
  transition: `transform ${T.motion.base}, border-color ${T.motion.base}, box-shadow ${T.motion.base}`,
  cursor: "pointer",
};

export const sectionLabel = {
  fontSize: 10,
  fontWeight: 600,
  color: T.goldMuted,
  textTransform: "uppercase",
  letterSpacing: ".12em",
  margin: "0 0 14px",
  fontFamily: FONT.sans,
};
