import type { AttachmentMime, BackupSummary, CancelToken, Progress } from '@/core/contracts';
import { EXPORTED_TABLES } from '@/core/db/backup-registry';
import type { SqlConnection, SqlValue } from '@/core/db/client';
import { CodedError } from '@/core/result';
import {
  CHUNK_OVERHEAD,
  concat,
  DEFAULT_CHUNK,
  encodePrefix,
  FORMAT_VERSION,
  LIMITS,
  toBase64,
  uint32,
  uint64BE,
  type Header,
} from './format';
import type { ByteWriter, CryptoPort } from './ports';

/** Notes can be 200k characters each, so pages stay small enough to bound memory. */
const PAGE: Record<string, number> = { notes: 20 };
const DEFAULT_PAGE = 500;
const ATT_FRAME_MAGIC = Uint8Array.of(0x41, 0x54); // "AT"
const ATT_END_MAGIC = Uint8Array.of(0x41, 0x45, 0x4e, 0x44); // "AEND"

const hexToBytes = (hex: string): Uint8Array =>
  Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));

export interface ExportAttachmentRef {
  id: string;
  noteId: string;
  mimeType: AttachmentMime;
  byteSize: number;
  sha256: string;
  streamHeaderB64: string;
}

export interface WriteArchiveInput {
  /** A dedicated connection: the whole export is one read transaction on it. */
  snapshot: SqlConnection;
  out: ByteWriter;
  crypto: CryptoPort;
  key: Uint8Array;
  salt: Uint8Array;
  kdf: { opslimit: number; memlimitBytes: number };
  schemaVersion: number;
  appVersion: string;
  createdAt: number;
  readAttachment?: (
    att: ExportAttachmentRef,
    onChunk: (plainChunk: Uint8Array) => Promise<void>,
  ) => Promise<void>;
  onProgress?: ((p: Progress) => void) | undefined;
  cancel?: CancelToken | undefined;
}

export async function writeArchive(a: WriteArchiveInput): Promise<BackupSummary> {
  const { state, header: streamHeader } = a.crypto.streamInitPush(a.key);
  const header: Header = {
    app: 'notely',
    appVersion: a.appVersion,
    cipher: {
      alg: 'xchacha20poly1305-secretstream',
      chunkPlainBytes: DEFAULT_CHUNK,
      streamHeaderB64: toBase64(streamHeader),
    },
    createdAtUtcMs: a.createdAt,
    formatVersion: FORMAT_VERSION,
    kdf: { alg: 'argon2id13', ...a.kdf, saltB64: toBase64(a.salt) },
    payload: { compression: 'none', encoding: 'ndjson-bin-v2' },
    schemaVersion: a.schemaVersion,
  };
  const prefix = encodePrefix(header);
  await a.out.write(prefix);

  const encoder = new TextEncoder();
  const buffer = new Uint8Array(DEFAULT_CHUNK);
  let used = 0;
  let payloadBytes = 0;
  let archiveBytes = prefix.length;
  let first = true;

  async function seal(final: boolean) {
    if (a.cancel?.cancelled) throw new CodedError('CANCELLED');
    const sealed = a.crypto.streamPush(state, buffer.subarray(0, used), first ? prefix : null, final);
    first = false;
    used = 0;
    archiveBytes += 4 + sealed.length;
    if (archiveBytes > LIMITS.fileBytes) throw new CodedError('INSUFFICIENT_STORAGE');
    await a.out.write(uint32(sealed.length));
    await a.out.write(sealed);
  }

  async function pushBytes(bytes: Uint8Array) {
    payloadBytes += bytes.length;
    for (let at = 0; at < bytes.length;) {
      // Seal only once more data is known to follow: the last chunk has to carry FINAL.
      if (used === buffer.length) await seal(false);
      const take = Math.min(buffer.length - used, bytes.length - at);
      buffer.set(bytes.subarray(at, at + take), used);
      used += take;
      at += take;
    }
  }

  const line = (record: unknown) => pushBytes(encoder.encode(`${JSON.stringify(record)}\n`));

  const attachments: ExportAttachmentRef[] = [];
  let attachmentBytes = 0;

  a.snapshot.exec('BEGIN');
  try {
    const rowCounts: Record<string, number> = {};
    for (const t of EXPORTED_TABLES)
      rowCounts[t.name] = a.snapshot.get<{ n: number }>(`SELECT count(*) AS n FROM ${t.name}`)?.n ?? 0;

    const attMeta = a.snapshot.get<{ count: number; total: number | null }>(
      'SELECT count(*) AS count, sum(byte_size) AS total FROM note_attachments',
    );
    const attCount = attMeta?.count ?? 0;
    attachmentBytes = attMeta?.total ?? 0;

    // Pre-check 512 MiB limit before doing heavy streaming when attachments alone exceed ceiling.
    const minSealedSize =
      prefix.length + attachmentBytes + Math.ceil(attachmentBytes / DEFAULT_CHUNK) * CHUNK_OVERHEAD;
    if (minSealedSize > LIMITS.fileBytes) throw new CodedError('INSUFFICIENT_STORAGE');

    const totalRows = Object.values(rowCounts).reduce((x, y) => x + y, 0);

    await line({
      t: 'manifest',
      formatVersion: FORMAT_VERSION,
      schemaVersion: a.schemaVersion,
      createdAtUtcMs: a.createdAt,
      tables: Object.fromEntries(Object.entries(rowCounts).map(([k, rows]) => [k, { rows }])),
      attachments: { count: attCount, totalBytes: attachmentBytes },
    });

    let done = 0;
    for (const t of EXPORTED_TABLES) {
      const keys = t.key.join(', ');
      const page = PAGE[t.name] ?? DEFAULT_PAGE;
      const after = `WHERE (${keys}) > (${t.key.map(() => '?').join(', ')})`;
      let last: SqlValue[] | null = null;
      for (;;) {
        const rows: SqlValue[][] = a.snapshot.raw(
          `SELECT ${t.columns.join(', ')} FROM ${t.name} ${last ? after : ''} ORDER BY ${keys} LIMIT ${page}`,
          last ?? [],
        );
        for (const r of rows) {
          const d = Object.fromEntries(t.columns.map((c, i) => [c, r[i]]));
          if (t.name === 'note_attachments') {
            attachments.push({
              id: d.id as string,
              noteId: d.note_id as string,
              mimeType: d.mime_type as AttachmentMime,
              byteSize: d.byte_size as number,
              sha256: d.sha256 as string,
              streamHeaderB64: d.stream_header_b64 as string,
            });
          }
          await line({ t: 'row', table: t.name, d });
        }
        done += rows.length;
        a.onProgress?.({ phase: 'encrypting', done, total: totalRows + attCount });
        const tail = rows.at(-1);
        if (!tail || rows.length < page) break;
        last = t.key.map((k) => tail[t.columns.indexOf(k)] ?? null);
      }
    }
    await line({ t: 'end', rows: totalRows });
  } finally {
    a.snapshot.exec('ROLLBACK');
  }

  try {
    if (attachments.length > 0 && !a.readAttachment) {
      throw new CodedError('ATTACHMENT_MISSING');
    }
    for (let i = 0; i < attachments.length; i++) {
      const att = attachments[i]!;
      const frameHeader = concat(
        ATT_FRAME_MAGIC,
        encoder.encode(att.id),
        uint64BE(att.byteSize),
        hexToBytes(att.sha256),
      );
      await pushBytes(frameHeader);
      let writtenForAtt = 0;
      await a.readAttachment!(att, async (plainChunk) => {
        writtenForAtt += plainChunk.length;
        if (writtenForAtt > att.byteSize) throw new CodedError('ATTACHMENT_CORRUPT');
        await pushBytes(plainChunk);
      });
      if (writtenForAtt !== att.byteSize) throw new CodedError('ATTACHMENT_CORRUPT');
      a.onProgress?.({
        phase: 'encrypting',
        done: Object.values(
          // Progress includes attachments
          { ok: i + 1 },
        )[0]!,
        total: attachments.length,
      });
    }
    await pushBytes(ATT_END_MAGIC);
    await seal(true);
    const rowCounts: Record<string, number> = {};
    for (const t of EXPORTED_TABLES)
      rowCounts[t.name] = a.snapshot.get<{ n: number }>(`SELECT count(*) AS n FROM ${t.name}`)?.n ?? 0;
    return {
      createdAt: a.createdAt,
      appVersion: a.appVersion,
      schemaVersion: a.schemaVersion,
      formatVersion: FORMAT_VERSION,
      rowCounts,
      payloadBytes,
      attachmentCount: attachments.length,
      attachmentBytes,
    };
  } finally {
    a.crypto.wipe(buffer);
  }
}
