import { matchAttachmentTokenLine, stripAttachmentTokens, type Id } from '@/core/contracts';

/** Basic Markdown (PRD FR-3): headings, lists, checkboxes, quotes, code, bold, italic, strike, links. */
export interface Span {
  text: string;
  bold?: true;
  italic?: true;
  strike?: true;
  code?: true;
  /** Shown next to the text. Links never open anything: the app is offline. */
  url?: string;
}
export type Block =
  | { type: 'heading'; level: 1 | 2 | 3; spans: Span[] }
  | { type: 'paragraph'; spans: Span[] }
  | { type: 'quote'; spans: Span[] }
  | { type: 'item'; depth: number; marker: string; checked?: boolean; line: number; spans: Span[] }
  | { type: 'code'; text: string }
  | { type: 'rule' }
  | { type: 'attachment'; attachmentId: Id };

const INLINE =
  /`([^`\n]+)`|\*\*(\S(?:.*?\S)?)\*\*(?!\*)|~~(\S(?:.*?\S)?)~~|\*(\S(?:.*?\S)?)\*|(?<![\w])_(\S(?:.*?\S)?)_(?![\w])|\[([^\]\n]+)\]\(([^)\s]+)\)/;

export function parseInline(source: string, style: Omit<Span, 'text'> = {}): Span[] {
  const out: Span[] = [];
  let rest = source;
  for (;;) {
    const m = INLINE.exec(rest);
    if (!m) break;
    if (m.index > 0) out.push({ ...style, text: rest.slice(0, m.index) });
    const [, code, bold, strike, star, under, label, url] = m;
    if (code !== undefined) out.push({ ...style, code: true, text: code });
    else if (bold !== undefined) out.push(...parseInline(bold, { ...style, bold: true }));
    else if (strike !== undefined) out.push(...parseInline(strike, { ...style, strike: true }));
    else if (label !== undefined && url !== undefined) out.push({ ...style, text: label, url });
    else out.push(...parseInline(star ?? under ?? '', { ...style, italic: true }));
    rest = rest.slice(m.index + m[0].length);
  }
  if (rest) out.push({ ...style, text: rest });
  return out;
}

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ type: 'paragraph', spans: parseInline(paragraph.join('\n')) });
    paragraph = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i] ?? '';
    const attachmentId = matchAttachmentTokenLine(rawLine);
    if (attachmentId) {
      flush();
      blocks.push({ type: 'attachment', attachmentId });
      continue;
    }
    const line = /^\\(::notely-att\[.*)$/.exec(rawLine)?.[1] ?? rawLine;
    if (/^\s*```/.test(line)) {
      flush();
      const code: string[] = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i] ?? '')) code.push(lines[i] ?? '');
      blocks.push({ type: 'code', text: code.join('\n') });
      continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    const item = /^(\s*)([-*+]|\d{1,9}[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/.exec(line);
    if (!line.trim()) flush();
    else if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flush();
      blocks.push({ type: 'rule' });
    } else if (heading) {
      flush();
      blocks.push({
        type: 'heading',
        level: (heading[1] ?? '#').length as 1 | 2 | 3,
        spans: parseInline(heading[2] ?? ''),
      });
    } else if (item) {
      flush();
      const [, indent = '', marker = '-', box, text = ''] = item;
      blocks.push({
        type: 'item',
        depth: Math.min(4, Math.floor(indent.replace(/\t/g, '  ').length / 2)),
        marker: /\d/.test(marker) ? marker : '•',
        ...(box !== undefined ? { checked: box !== ' ' } : {}),
        line: i,
        spans: parseInline(text),
      });
    } else if (/^\s*>/.test(line)) {
      flush();
      blocks.push({ type: 'quote', spans: parseInline(line.replace(/^\s*>\s?/, '')) });
    } else paragraph.push(line);
  }
  flush();
  return blocks;
}

/** Flips the checkbox on one source line. */
export function toggleCheckbox(source: string, line: number): string {
  const lines = source.split('\n');
  const old = lines[line];
  if (old === undefined) return source;
  lines[line] = old.replace(/\[([ xX])\]/, (_m, c: string) => (c === ' ' ? '[x]' : '[ ]'));
  return lines.join('\n');
}

export type Format = 'bold' | 'italic' | 'heading' | 'list' | 'checkbox';
/** Applies a toolbar button to the selection and says where the cursor goes. */
export function applyFormat(
  text: string,
  sel: { start: number; end: number },
  format: Format,
): { text: string; selection: { start: number; end: number } } {
  const wrap = format === 'bold' ? '**' : format === 'italic' ? '*' : null;
  if (wrap) {
    const picked = text.slice(sel.start, sel.end);
    return {
      text: text.slice(0, sel.start) + wrap + picked + wrap + text.slice(sel.end),
      selection: { start: sel.start + wrap.length, end: sel.end + wrap.length },
    };
  }
  const prefix = { heading: '## ', list: '- ', checkbox: '- [ ] ' }[
    format as 'heading' | 'list' | 'checkbox'
  ];
  const from = text.lastIndexOf('\n', sel.start - 1) + 1;
  const block = text.slice(from, sel.end);
  const lines = block.split('\n');
  const next = lines.every((l) => l.startsWith(prefix))
    ? lines.map((l) => l.slice(prefix.length))
    : lines.map((l) => (l.startsWith(prefix) ? l : prefix + l));
  const joined = next.join('\n');
  const end = Math.max(from, sel.end + joined.length - block.length);
  return { text: text.slice(0, from) + joined + text.slice(sel.end), selection: { start: end, end } };
}

/** The preview line in lists: Markdown marks and attachment tokens removed. */
export const plainPreview = (body: string): string =>
  stripAttachmentTokens(body)
    .replace(/^\s*(#{1,6}|>|[-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/gm, '')
    .replace(/[*_~`]{1,3}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
