import { brand, dark, light, type Colors } from '../tokens';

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
  'primaryText',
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
    for (const ground of ['bg', 'surface', 'surfaceAlt', 'elevated'] as const)
      expect({ ink, ground, ok: ratio(c[ink], c[ground]) >= 4.5 }).toEqual({ ink, ground, ok: true });
  expect(ratio(c.onPrimary, c.primary)).toBeGreaterThanOrEqual(4.5);
  expect(ratio(c.onDanger, c.dangerFill)).toBeGreaterThanOrEqual(4.5);
  expect(ratio(c.onInverse, c.inverse)).toBeGreaterThanOrEqual(4.5);
  // Checkboxes, progress and chart bars are not text: 3:1 is enough.
  for (const ground of ['bg', 'surface', 'surfaceAlt', 'elevated'] as const)
    expect(ratio(c.primary, c[ground])).toBeGreaterThanOrEqual(3);
});

test('both themes are built on the approved brand values', () => {
  expect(Object.values(brand)).toEqual(['#E85002', '#000000', '#A7A7A7', '#F9F9F9', '#646464', '#333333']);
  for (const c of [light, dark]) expect([c.primary, c.onPrimary]).toEqual([brand.orange, brand.black]);
  expect([dark.bg, dark.surface, dark.text]).toEqual([brand.black, brand.darkGray, brand.white]);
  expect([light.bg, light.text, light.textMuted]).toEqual([brand.white, brand.black, brand.gray]);
});
