import { applyFormat, parseInline, parseMarkdown, plainPreview, toggleCheckbox } from '../markdown';

test('blocks: headings, lists, checkboxes, quotes, code, rules and paragraphs', () => {
  const blocks = parseMarkdown(
    '# Title\nfirst\nsecond\n\n- a\n  - b\n1. one\n- [x] done\n- [ ] open\n> quoted\n---\n```\n**raw**\n```\nend',
  );
  expect(blocks).toEqual([
    { type: 'heading', level: 1, spans: [{ text: 'Title' }] },
    { type: 'paragraph', spans: [{ text: 'first\nsecond' }] },
    { type: 'item', depth: 0, marker: '•', line: 4, spans: [{ text: 'a' }] },
    { type: 'item', depth: 1, marker: '•', line: 5, spans: [{ text: 'b' }] },
    { type: 'item', depth: 0, marker: '1.', line: 6, spans: [{ text: 'one' }] },
    { type: 'item', depth: 0, marker: '•', checked: true, line: 7, spans: [{ text: 'done' }] },
    { type: 'item', depth: 0, marker: '•', checked: false, line: 8, spans: [{ text: 'open' }] },
    { type: 'quote', spans: [{ text: 'quoted' }] },
    { type: 'rule' },
    { type: 'code', text: '**raw**' },
    { type: 'paragraph', spans: [{ text: 'end' }] },
  ]);
  expect(parseMarkdown('```\nnever closed')).toEqual([{ type: 'code', text: 'never closed' }]);
  expect(parseMarkdown('')).toEqual([]);
});

test('inline styles nest, and ordinary characters stay as typed', () => {
  expect(parseInline('a **b *c*** ~~d~~ `*e*` [f](http://g.h)')).toEqual([
    { text: 'a ' },
    { text: 'b ', bold: true },
    { text: 'c', bold: true, italic: true },
    { text: ' ' },
    { text: 'd', strike: true },
    { text: ' ' },
    { text: '*e*', code: true },
    { text: ' ' },
    { text: 'f', url: 'http://g.h' },
  ]);
  for (const plain of ['snake_case_name', '2 * 3 * 4', '**', 'a ** b', '<b>html</b>'])
    expect(parseInline(plain)).toEqual([{ text: plain }]);
});

test('ticking a checkbox changes only that line', () => {
  const text = '- [ ] a\n- [x] b [ ]';
  expect(toggleCheckbox(text, 0)).toBe('- [x] a\n- [x] b [ ]');
  expect(toggleCheckbox(text, 1)).toBe('- [ ] a\n- [ ] b [ ]');
  expect(toggleCheckbox(text, 9)).toBe(text);
});

test('toolbar buttons wrap the selection or prefix whole lines', () => {
  expect(applyFormat('make this bold', { start: 5, end: 9 }, 'bold')).toEqual({
    text: 'make **this** bold',
    selection: { start: 7, end: 11 },
  });
  const list = applyFormat('one\ntwo\nthree', { start: 1, end: 6 }, 'list');
  expect(list.text).toBe('- one\n- two\nthree');
  expect(applyFormat(list.text, { start: 0, end: 11 }, 'list').text).toBe('one\ntwo\nthree');
  expect(applyFormat('', { start: 0, end: 0 }, 'checkbox')).toEqual({
    text: '- [ ] ',
    selection: { start: 6, end: 6 },
  });
});

test('list previews drop the marks', () => {
  expect(plainPreview('# Plan\n- [x] book *train*\n> `now`')).toBe('Plan book train now');
});
