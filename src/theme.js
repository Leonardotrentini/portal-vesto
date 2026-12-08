/** Identidade Vesto — verde floresta + dourado + Cormorant/Inter (intocável). */
export const T = {
  bg: "#061a10",
  bgDeep: "#04140c",
  bgCard: "#0c2418",
  bgElevated: "#122e20",
  bgInput: "#0f2a1c",
  bgHover: "#152f21",
  bgGlass: "rgba(12, 36, 24, 0.72)",

  gold: "#c4a962",
  goldLight: "#d4bc82",
  goldMuted: "#8a7d4a",
  goldDim: "rgba(196, 169, 98, 0.12)",
  goldBorder: "rgba(196, 169, 98, 0.28)",
  goldGlow: "rgba(196, 169, 98, 0.18)",

  text: "#ede8dc",
  textSec: "#b0aa9a",
  textMuted: "#6e6858",

  border: "rgba(26, 61, 46, 0.9)",
  borderStrong: "#244a38",
  borderSoft: "rgba(196, 169, 98, 0.1)",

  success: "#6b9e78",
  warning: "#c4a962",
  danger: "#c47070",

  radius: { sm: 8, md: 12, lg: 16, xl: 20 },
  shadow: {
    soft: "0 8px 32px rgba(0,0,0,0.28)",
    lift: "0 16px 48px rgba(0,0,0,0.38)",
    gold: "0 8px 28px rgba(196, 169, 98, 0.14)",
    inset: "inset 0 1px 0 rgba(237, 232, 220, 0.04)",
  },
  space: { xs: 6, sm: 10, md: 16, lg: 24, xl: 32, xxl: 48 },
  motion: {
    fast: "140ms ease",
    base: "220ms cubic-bezier(.22,.61,.36,1)",
    slow: "420ms cubic-bezier(.22,.61,.36,1)",
  },
};

export const FONT = {
  serif: "'Cormorant Garamond', Georgia, serif",
  sans: "'Inter', system-ui, sans-serif",
};

export const LOGO_URL = "/logo-vesto.png";
export const LOGO_SM = LOGO_URL;

/** Fundo ambiente reutilizável (gradiente + vinheta). */
export const ambientBg = {
  backgroundColor: T.bg,
  backgroundImage: `
    radial-gradient(ellipse 90% 55% at 50% -10%, rgba(20, 61, 42, 0.55) 0%, transparent 55%),
    radial-gradient(ellipse 50% 40% at 100% 0%, rgba(196, 169, 98, 0.06) 0%, transparent 45%),
    radial-gradient(ellipse 40% 35% at 0% 100%, rgba(107, 158, 120, 0.05) 0%, transparent 50%),
    linear-gradient(180deg, ${T.bg} 0%, ${T.bgDeep} 100%)
  `,
  backgroundAttachment: "fixed",
};
