/** DESIGN.md sections 2 to 4. Screens never hardcode colors, sizes or fonts. */
import type { ViewStyle } from 'react-native';

/** The approved brand values. Themes below are built from these; tints exist only for contrast. */
export const brand = {
  orange: '#E85002',
  black: '#000000',
  lightGray: '#A7A7A7',
  white: '#F9F9F9',
  gray: '#646464',
  darkGray: '#333333',
} as const;
/** Used for one brand accent only, never behind text. */
export const BRAND_GRADIENT = 'linear-gradient(90deg, #000000 0%, #C10801 35%, #F16001 68%, #D9C3AB 100%)';

export interface Colors {
  bg: string;
  surfaceAlt: string;
  /** Dialogs and bottom sheets. */
  elevated: string;
  text: string;
  textMuted: string;
  border: string;
  /** Fills and indicators. */
  primary: string;
  onPrimary: string;
  /** Orange that is readable as text on every surface. */
  primaryText: string;
  success: string;
  warning: string;
  /** Danger as text, icons and borders. */
  danger: string;
  /** The fill of a destructive button: the deep red of the brand gradient, in both themes. */
  dangerFill: string;
  onDanger: string;
  /** Snackbar. */
  inverse: string;
  onInverse: string;
  priorityLow: string;
  priorityMed: string;
  priorityHigh: string;
  /** Liquid glass: a translucent layer over `bg` or `elevated`, with no blur. */
  glass: string;
  glassBorder: string;
  /** The light caught along the top edge of a glass surface. */
  highlight: string;
  /** The bright rim on the upper edge of a glass surface. */
  rim: string;
  /** The still coloured light behind every screen: without something behind it, glass looks flat. */
  glow: string;
  glowDeep: string;
  /** The floating tab bar: nearly opaque, so labels stay readable over the rows passing under it. */
  bar: string;
  /** The orange tint behind the selected tab. */
  accentGlass: string;
}
export const dark: Colors = {
  bg: brand.black,
  surfaceAlt: '#222222',
  elevated: '#111111',
  text: brand.white,
  textMuted: brand.lightGray,
  border: brand.gray,
  primary: brand.orange,
  onPrimary: brand.black,
  primaryText: '#FF7A33',
  success: '#5FD08A',
  warning: '#F2C94C',
  danger: '#FF7A7A',
  dangerFill: '#C10801',
  onDanger: brand.white,
  inverse: brand.white,
  onInverse: brand.black,
  priorityLow: brand.lightGray,
  priorityMed: '#F2C94C',
  priorityHigh: '#FF7A7A',
  glass: 'rgba(255,255,255,0.08)',
  glassBorder: 'rgba(255,255,255,0.14)',
  highlight: 'rgba(255,255,255,0.06)',
  rim: 'rgba(255,255,255,0.28)',
  glow: 'rgba(232,80,2,0.20)',
  glowDeep: 'rgba(193,8,1,0.22)',
  bar: 'rgba(24,22,21,0.86)',
  accentGlass: 'rgba(232,80,2,0.24)',
};
export const light: Colors = {
  bg: brand.white,
  surfaceAlt: '#E6E6E6',
  elevated: brand.white,
  text: brand.black,
  textMuted: brand.gray,
  border: brand.lightGray,
  primary: brand.orange,
  onPrimary: brand.black,
  primaryText: '#B23D00',
  success: '#1B6E3C',
  warning: '#755500',
  danger: '#C10801',
  dangerFill: '#C10801',
  onDanger: brand.white,
  inverse: brand.darkGray,
  onInverse: brand.white,
  priorityLow: brand.gray,
  priorityMed: '#755500',
  priorityHigh: '#C10801',
  glass: 'rgba(255,255,255,0.72)',
  glassBorder: 'rgba(0,0,0,0.09)',
  highlight: 'rgba(255,255,255,0.9)',
  rim: '#FFFFFF',
  glow: 'rgba(232,80,2,0.16)',
  glowDeep: 'rgba(193,8,1,0.09)',
  bar: 'rgba(255,255,255,0.92)',
  accentGlass: 'rgba(232,80,2,0.13)',
};
export const space = { s0: 0, s1: 4, s2: 8, s3: 12, s4: 16, s5: 24, s6: 32, s7: 48 } as const;
export const radius = { sm: 6, md: 12, lg: 20, xl: 28, pill: 999 } as const;
export const TOUCH = 48;

/** A sheen along the top edge. Fixed depth, so it costs the same on a tall card as on a button. */
export const sheen = (color: string) => `linear-gradient(180deg, ${color} 0px, rgba(255,255,255,0) 40px)`;
/** The one recipe for a glass surface. Static: no blur, no animation. */
export const glass = (c: Colors): ViewStyle => ({
  backgroundColor: c.glass,
  borderWidth: 1,
  borderColor: c.glassBorder,
  experimental_backgroundImage: sheen(c.highlight),
  boxShadow: `inset 0px 1px 1px 0px ${c.rim}`,
});
/** Three soft pools of light. One static layer per screen. */
export const ambient = (c: Colors) =>
  [
    `radial-gradient(circle at 90% 4%, ${c.glow} 0%, rgba(232,80,2,0) 45%)`,
    `radial-gradient(circle at 0% 45%, ${c.glowDeep} 0%, rgba(193,8,1,0) 50%)`,
    `radial-gradient(circle at 100% 85%, ${c.glow} 0%, rgba(232,80,2,0) 45%)`,
  ].join(', ');
/** Height of the floating tab bar above the system inset: what a tab's last row must clear. */
export const TAB_BAR = 78;
export const type = {
  display: { fontSize: 30, lineHeight: 36, fontWeight: '700', letterSpacing: -0.5 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '600', letterSpacing: -0.25 },
  heading: { fontSize: 18, lineHeight: 24, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 24, fontWeight: '400' },
  bodySmall: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '400' },
} as const;
export type TypeToken = keyof typeof type;
