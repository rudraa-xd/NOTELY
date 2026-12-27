/** DESIGN.md sections 2 to 4. Screens never hardcode colors, sizes or fonts. */
export interface Colors {
  bg: string;
  surface: string;
  surfaceAlt: string;
  text: string;
  textMuted: string;
  border: string;
  primary: string;
  onPrimary: string;
  success: string;
  warning: string;
  danger: string;
  priorityLow: string;
  priorityMed: string;
  priorityHigh: string;
}
export const light: Colors = {
  bg: '#FFFFFF',
  surface: '#F4F5F7',
  surfaceAlt: '#E9EBEF',
  text: '#14161A',
  textMuted: '#565C66',
  border: '#D5D9E0',
  primary: '#2F5BEA',
  onPrimary: '#FFFFFF',
  success: '#177A41',
  warning: '#9A5B00',
  danger: '#C62828',
  priorityLow: '#4F5EB5',
  priorityMed: '#9A5B00',
  priorityHigh: '#C62828',
};
export const dark: Colors = {
  bg: '#0E0F11',
  surface: '#17181B',
  surfaceAlt: '#202226',
  text: '#ECEEF1',
  textMuted: '#A3A9B3',
  border: '#2C2F35',
  primary: '#7C9BFF',
  onPrimary: '#0E0F11',
  success: '#4CC38A',
  warning: '#F0B34A',
  danger: '#FF6B6B',
  priorityLow: '#9FA8DA',
  priorityMed: '#F0B34A',
  priorityHigh: '#FF6B6B',
};
export const space = { s0: 0, s1: 4, s2: 8, s3: 12, s4: 16, s5: 24, s6: 32, s7: 48 } as const;
export const radius = { sm: 6, md: 12, lg: 20, pill: 999 } as const;
export const TOUCH = 48;
export const type = {
  display: { fontSize: 28, lineHeight: 34, fontWeight: '700' },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '600' },
  heading: { fontSize: 18, lineHeight: 24, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 24, fontWeight: '400' },
  bodySmall: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '400' },
} as const;
export type TypeToken = keyof typeof type;
