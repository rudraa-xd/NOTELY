import { and, asc, eq, inArray } from 'drizzle-orm';
import {
  extractAttachmentIds,
  formatAttachmentToken,
  IdSchema,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_NOTE,
  type AttachmentService,
  type Id,
  type Note,
  type NoteAttachment,
} from '@/core/contracts';
import { transaction } from '@/core/db/client';
import { noteAttachments, notes, noteTags } from '@/core/db/schema';
import type { ServiceContext } from '@/core/db/service-context';
import { attempt, CodedError, parse } from '@/core/result';
import type { ByteReader, EngineFiles } from '@/features/backup/engine/ports';
import type { AttachmentStore } from './attachment-store';
import { parseImageDimensions, validateAttachmentHeader } from './file-sniff';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const MAX_LRU_BYTES = 24 * 1024 * 1024;
const MAX_CACHED_ITEM_BYTES = 12 * 1024 * 1024;

function bytesToBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  const block = 3 * 4096; // multiple of 3 so intermediate blocks have no '=' padding
  for (let start = 0; start < bytes.length; start += block) {
    const end = Math.min(start + block, bytes.length);
    let out = '';
    for (let i = start; i < end; i += 3) {
      const b0 = bytes[i]!;
      const b1 = i + 1 < end ? bytes[i + 1]! : 0;
      const b2 = i + 2 < end ? bytes[i + 2]! : 0;
      const n = (b0 << 16) | (b1 << 8) | b2;
      out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]!;
      out += i + 1 < end ? B64[(n >> 6) & 63]! : '=';
      out += i + 2 < end ? B64[n & 63]! : '=';
    }
    parts.push(out);
  }
  return parts.join('');
}

export interface PdfOpener {
  openPdf(a: {
    encPath: string;
    key: Uint8Array;
    streamHeaderB64: string;
    attachmentId: Id;
    noteId: Id;
    mimeType: 'application/pdf';
    sha256: string;
    byteSize: number;
    fileName: string;
  }): Promise<void>;
}

export interface AttachmentServiceDeps {
  ctx: ServiceContext;
  store: AttachmentStore;
  sourceFiles: Pick<EngineFiles, 'exists' | 'size' | 'openRead' | 'freeBytes'>;
  pdfOpener: PdfOpener | null;
}

export function createAttachmentService({
  ctx,
  store,
  sourceFiles,
  pdfOpener,
}: AttachmentServiceDeps): AttachmentService {
  const { conn, orm, time, newId } = ctx;
  const imageCache = new Map<Id, { dataUri: string; bytes: number }>();
  let cacheBytes = 0;

  const evictCache = (id: Id) => {
    const hit = imageCache.get(id);
    if (hit) {
      cacheBytes -= hit.bytes;
      imageCache.delete(id);
    }
  };
  const putCache = (id: Id, dataUri: string) => {
    if (dataUri.length > MAX_CACHED_ITEM_BYTES) return;
    evictCache(id);
    while (cacheBytes + dataUri.length > MAX_LRU_BYTES && imageCache.size > 0) {
      const oldest = imageCache.keys().next().value as Id;
      evictCache(oldest);
    }
    imageCache.set(id, { dataUri, bytes: dataUri.length });
    cacheBytes += dataUri.length;
  };

  function getNote(id: Id): Note {
    const row = orm.select().from(notes).where(eq(notes.id, id)).get();
    if (!row) throw new CodedError('NOT_FOUND');
    const tagIds = orm
      .select({ tagId: noteTags.tagId })
      .from(noteTags)
      .where(eq(noteTags.noteId, id))
      .orderBy(asc(noteTags.tagId))
      .all()
      .map((r) => r.tagId);
    return { ...row, tagIds };
  }

  function toAttachment(r: typeof noteAttachments.$inferSelect): NoteAttachment {
    return {
      id: r.id,
      noteId: r.noteId,
      kind: r.kind,
      mimeType: r.mimeType,
      fileName: r.fileName,
      byteSize: r.byteSize,
      sha256: r.sha256,
      width: r.width,
      height: r.height,
      createdAt: r.createdAt,
    };
  }

  function getRow(id: Id) {
    const row = orm
      .select()
      .from(noteAttachments)
      .where(eq(noteAttachments.id, parse(IdSchema, id)))
      .get();
    if (!row) throw new CodedError('NOT_FOUND');
    return row;
  }

  function hasAnyDbAttachments(): boolean {
    return (conn.get<{ n: number }>('SELECT count(*) AS n FROM note_attachments')?.n ?? 0) > 0;
  }

  function validateBodyRefs(noteId: Id, body: string, allowedIds: Set<string>) {
    const refs = extractAttachmentIds(body);
    if (refs.length > MAX_ATTACHMENTS_PER_NOTE) throw new CodedError('VALIDATION_FAILED');
    const seen = new Set<string>();
    for (const ref of refs) {
      if (seen.has(ref) || !allowedIds.has(ref)) throw new CodedError('VALIDATION_FAILED');
      seen.add(ref);
    }
  }

  return {
    importPickedFile: (input) =>
      attempt(async () => {
        if (!sourceFiles.exists(input.sourcePath)) throw new CodedError('NOT_FOUND');
        const totalBytes = sourceFiles.size(input.sourcePath);
        if (totalBytes <= 0) throw new CodedError('VALIDATION_FAILED');
        if (totalBytes > MAX_ATTACHMENT_BYTES) throw new CodedError('ATTACHMENT_TOO_LARGE');

        const free = sourceFiles.freeBytes();
        if (free < totalBytes * 2 + 16 * 1024 * 1024) throw new CodedError('INSUFFICIENT_STORAGE');

        const targetNoteId = input.noteId ? parse(IdSchema, input.noteId) : newId();
        let existingIds = new Set<string>();
        let currentNoteBody = '';
        if (input.noteId) {
          const existing = getNote(targetNoteId);
          currentNoteBody = existing.body;
          const rows = orm
            .select({ id: noteAttachments.id })
            .from(noteAttachments)
            .where(eq(noteAttachments.noteId, targetNoteId))
            .all();
          if (rows.length >= MAX_ATTACHMENTS_PER_NOTE) throw new CodedError('VALIDATION_FAILED');
          existingIds = new Set(rows.map((r) => r.id));
        }

        const reader = sourceFiles.openRead(input.sourcePath);
        let head: Uint8Array;
        try {
          head = await reader.read(65_536);
          const sniffed = validateAttachmentHeader(head, input.suggestedFileName, input.declaredMimeType);
          const dims = sniffed.kind === 'image' ? parseImageDimensions(head, sniffed.mimeType) : null;

          const attachmentId = newId();
          const token = formatAttachmentToken(attachmentId);
          const nextBody = input.draft
            ? `${input.draft.bodyBefore}\n${token}\n${input.draft.bodyAfter}`
            : currentNoteBody
              ? `${currentNoteBody}\n${token}`
              : `${token}\n`;

          if (nextBody.length > 200_000) throw new CodedError('VALIDATION_FAILED');
          const allowed = new Set(existingIds);
          allowed.add(attachmentId);
          validateBodyRefs(targetNoteId, nextBody, allowed);

          let sentHead = false;
          const combinedReader: ByteReader = {
            async read(length: number) {
              if (!sentHead) {
                sentHead = true;
                return head;
              }
              return reader.read(length);
            },
            close: () => reader.close(),
          };

          const encrypted = await store.encryptFromReader({
            id: attachmentId,
            noteId: targetNoteId,
            mimeType: sniffed.mimeType,
            reader: combinedReader,
            totalBytes,
            hasExistingAttachments: hasAnyDbAttachments(),
            onProgress: input.onProgress,
            cancel: input.cancel,
          });

          const now = time.now();
          try {
            transaction(conn, () => {
              if (!input.noteId) {
                const title = (input.draft?.title ?? '').slice(0, 200);
                orm
                  .insert(notes)
                  .values({
                    id: targetNoteId,
                    title,
                    body: nextBody,
                    folderId: input.draft?.folderId ?? null,
                    createdAt: now,
                    updatedAt: now,
                  })
                  .run();
                if (input.draft?.tagIds?.length) {
                  const unique = [...new Set(input.draft.tagIds)];
                  orm
                    .insert(noteTags)
                    .values(unique.map((tagId) => ({ noteId: targetNoteId, tagId })))
                    .run();
                }
              } else {
                const titlePatch =
                  input.draft?.title !== undefined ? { title: input.draft.title.slice(0, 200) } : {};
                orm
                  .update(notes)
                  .set({ ...titlePatch, body: nextBody, updatedAt: now })
                  .where(eq(notes.id, targetNoteId))
                  .run();
              }

              orm
                .insert(noteAttachments)
                .values({
                  id: attachmentId,
                  noteId: targetNoteId,
                  kind: sniffed.kind,
                  mimeType: sniffed.mimeType,
                  fileName: sniffed.fileName,
                  byteSize: encrypted.byteSize,
                  sha256: encrypted.sha256,
                  streamHeaderB64: encrypted.streamHeaderB64,
                  width: dims?.width ?? null,
                  height: dims?.height ?? null,
                  createdAt: now,
                })
                .run();
            });
          } catch (e) {
            store.removeFiles(attachmentId);
            throw e;
          }

          return {
            note: getNote(targetNoteId),
            attachment: toAttachment(getRow(attachmentId)),
            token,
          };
        } finally {
          reader.close();
        }
      }),

    listForNote: (noteId) =>
      attempt(() => {
        const id = parse(IdSchema, noteId);
        return orm
          .select()
          .from(noteAttachments)
          .where(eq(noteAttachments.noteId, id))
          .orderBy(asc(noteAttachments.createdAt), asc(noteAttachments.id))
          .all()
          .map(toAttachment);
      }),

    readImageDataUri: (attachmentId) =>
      attempt(async () => {
        const id = parse(IdSchema, attachmentId);
        const cached = imageCache.get(id);
        if (cached) {
          // Refresh LRU position
          imageCache.delete(id);
          imageCache.set(id, cached);
          return cached.dataUri;
        }
        const row = getRow(id);
        if (row.kind !== 'image') throw new CodedError('VALIDATION_FAILED');
        const plain = new Uint8Array(row.byteSize);
        let at = 0;
        await store.decryptToChunks({
          id: row.id,
          noteId: row.noteId,
          mimeType: row.mimeType,
          streamHeaderB64: row.streamHeaderB64,
          expectedSize: row.byteSize,
          expectedSha256: row.sha256,
          onChunk: (chunk) => {
            if (at + chunk.length > plain.length) throw new CodedError('ATTACHMENT_CORRUPT');
            plain.set(chunk, at);
            at += chunk.length;
          },
        });
        if (at !== plain.length) throw new CodedError('ATTACHMENT_CORRUPT');
        const uri = `data:${row.mimeType};base64,${bytesToBase64(plain)}`;
        plain.fill(0);
        putCache(id, uri);
        return uri;
      }),

    openPdf: (attachmentId) =>
      attempt(async () => {
        const id = parse(IdSchema, attachmentId);
        const row = getRow(id);
        if (row.kind !== 'pdf' || row.mimeType !== 'application/pdf') {
          throw new CodedError('VALIDATION_FAILED');
        }
        const encPath = store.encPath(row.id);
        if (!sourceFiles.exists(encPath)) throw new CodedError('ATTACHMENT_MISSING');
        if (!pdfOpener) throw new CodedError('ANDROID_VERSION_UNSUPPORTED');
        const key = await store.requireExistingKey();
        try {
          await pdfOpener.openPdf({
            encPath,
            key,
            streamHeaderB64: row.streamHeaderB64,
            attachmentId: row.id,
            noteId: row.noteId,
            mimeType: 'application/pdf',
            sha256: row.sha256,
            byteSize: row.byteSize,
            fileName: row.fileName,
          });
        } finally {
          key.fill(0);
        }
      }),

    removeFromNote: (noteId, attachmentId, nextBody) =>
      attempt(() => {
        const nid = parse(IdSchema, noteId);
        const aid = parse(IdSchema, attachmentId);
        getNote(nid);
        const row = getRow(aid);
        if (row.noteId !== nid) throw new CodedError('NOT_FOUND');
        if (nextBody.length > 200_000) throw new CodedError('VALIDATION_FAILED');

        const existingRows = orm
          .select({ id: noteAttachments.id })
          .from(noteAttachments)
          .where(eq(noteAttachments.noteId, nid))
          .all();
        const allowed = new Set(existingRows.map((r) => r.id).filter((id) => id !== aid));
        validateBodyRefs(nid, nextBody, allowed);

        const removedIds = existingRows
          .map((r) => r.id)
          .filter((id) => !extractAttachmentIds(nextBody).includes(id));

        transaction(conn, () => {
          orm.update(notes).set({ body: nextBody, updatedAt: time.now() }).where(eq(notes.id, nid)).run();
          if (removedIds.length) {
            orm
              .delete(noteAttachments)
              .where(and(eq(noteAttachments.noteId, nid), inArray(noteAttachments.id, removedIds)))
              .run();
          }
        });

        for (const id of removedIds) {
          evictCache(id);
          store.removeFiles(id);
        }
        return getNote(nid);
      }),

    sweepOrphans: () =>
      attempt(() => {
        const ids = new Set(
          orm
            .select({ id: noteAttachments.id })
            .from(noteAttachments)
            .all()
            .map((r) => r.id),
        );
        const removedFiles = store.sweepOrphans(ids);
        // Clear stale image cache entries for deleted attachments
        for (const id of [...imageCache.keys()]) {
          if (!ids.has(id)) evictCache(id);
        }
        return { removedFiles };
      }),
  };
}
