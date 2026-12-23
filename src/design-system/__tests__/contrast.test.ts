import { dark, light, type Colors } from '../tokens';

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};
const TEXT: (keyof Colors)[] = [
  'text',
  'textMuted',
  'primary',
  'success',
  'warning',
  'danger',
  'priorityLow',
  'priorityMed',
  'priorityHigh',
];

test.each([
  ['light', light],
  ['dark', dark],
] as const)('%s theme: every text color reaches 4.5:1 on every surface', (_name, c) => {
  for (const ink of TEXT)
    for (const ground of ['bg', 'surface', 'surfaceAlt'] as const)
      expect({ ink, ground, ok: ratio(c[ink], c[ground]) >= 4.5 }).toEqual({ ink, ground, ok: true });
  expect(ratio(c.onPrimary, c.primary)).toBeGreaterThanOrEqual(4.5);
  expect(ratio(c.onPrimary, c.danger)).toBeGreaterThanOrEqual(4.5);
});
