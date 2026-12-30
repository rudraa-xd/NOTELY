import type { Id } from './primitives';

export const ATTACHMENT_TOKEN_PREFIX = '::notely-att[';
const TOKEN_LINE =
  /^::notely-att\[([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\]$/;
const ESCAPED_TOKEN_LINE = /^\\(::notely-att\[.*)$/;

export type NoteSegment = { type: 'markdown'; text: string } | { type: 'attachment'; attachmentId: Id };

export const formatAttachmentToken = (id: Id): string => `::notely-att[${id}]`;

export function matchAttachmentTokenLine(line: string): Id | null {
  const m = TOKEN_LINE.exec(line);
  return m ? (m[1] as Id) : null;
}

const unescapeMarkdownLine = (line: string): string => {
  const m = ESCAPED_TOKEN_LINE.exec(line);
  return m ? (m[1] as string) : line;
};

const escapeMarkdownLine = (line: string): string =>
  line.startsWith(ATTACHMENT_TOKEN_PREFIX) || ESCAPED_TOKEN_LINE.test(line) ? `\\${line}` : line;

/**
 * Splits canonical `notes.body` into alternating Markdown and attachment segments, preserving exact
 * order. Guarantees at least one Markdown segment, and one Markdown segment before and after every
 * attachment so the user can always place a cursor around media.
 */
export function parseNoteSegments(body: string): NoteSegment[] {
  const normalized = body.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const hasToken = lines.some((l) => TOKEN_LINE.test(l));
  if (!hasToken) {
    return [{ type: 'markdown', text: lines.map(unescapeMarkdownLine).join('\n') }];
  }

  const out: NoteSegment[] = [];
  let mdLines: string[] = [];
  for (const line of lines) {
    const id = matchAttachmentTokenLine(line);
    if (id) {
      out.push({ type: 'markdown', text: mdLines.join('\n') });
      out.push({ type: 'attachment', attachmentId: id });
      mdLines = [];
    } else {
      mdLines.push(unescapeMarkdownLine(line));
    }
  }
  out.push({ type: 'markdown', text: mdLines.join('\n') });
  return out;
}

/**
 * Serializes ordered editor segments back into canonical `notes.body`. Any literal user line
 * starting with `::notely-att[` is backslash-escaped so user text never becomes an attachment ref.
 */
export function serializeNoteSegments(segments: readonly NoteSegment[]): string {
  const out: string[] = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    if (seg.type === 'attachment') {
      out.push(formatAttachmentToken(seg.attachmentId));
      continue;
    }
    const escaped = seg.text.replace(/\r\n?/g, '\n').split('\n').map(escapeMarkdownLine).join('\n');
    // Skip empty trailing/leading spacers? No: keep exact line joins so segments round-trip 1:1.
    out.push(escaped);
  }
  return out.join('\n');
}

export function extractAttachmentIds(body: string): Id[] {
  const ids: Id[] = [];
  for (const line of body.replace(/\r\n?/g, '\n').split('\n')) {
    const id = matchAttachmentTokenLine(line);
    if (id) ids.push(id);
  }
  return ids;
}

export function stripAttachmentTokens(body: string): string {
  return body
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((line) => !TOKEN_LINE.test(line))
    .map(unescapeMarkdownLine)
    .join('\n');
}
