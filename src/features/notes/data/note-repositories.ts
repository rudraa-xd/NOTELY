import { and, asc, desc, eq, inArray, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import {
  extractAttachmentIds,
  IdSchema,
  MAX_ATTACHMENTS_PER_NOTE,
  stripAttachmentTokens,
  type FolderRepository,
  type Note,
  type NoteRepository,
  type NoteSummary,
  type TagRepository,
} from '@/core/contracts';
import { transaction } from '@/core/db/client';
import { folders, noteAttachments, notes, noteTags, tags } from '@/core/db/schema';
import type { ServiceContext } from '@/core/db/service-context';
import { attempt, CodedError, parse } from '@/core/result';

export const PREVIEW_CHARS = 200;
const DEFAULT_LIMIT = 200;

const NoteInputSchema = z.strictObject({
  title: z.string().max(200).exactOptional(),
  body: z.string().max(200_000).exactOptional(),
  folderId: IdSchema.nullable().exactOptional(),
  tagIds: z.array(IdSchema).max(100).exactOptional(),
});
const limit = z.number().int().min(1).max(10_000).exactOptional();
const NoteQuerySchema = z.strictObject({
  folderId: z.union([z.literal('any'), IdSchema.nullable()]).exactOptional(),
  tagId: IdSchema.exactOptional(),
  archived: z.boolean().exactOptional(),
  text: z.string().max(500).exactOptional(),
  limit,
  offset: z.number().int().min(0).exactOptional(),
});
const FolderName = z.string().trim().min(1).max(80);
const TagName = z.string().trim().min(1).max(40);

const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export interface NoteRepositoryHooks {
  onAttachmentsDeleted?: (ids: string[]) => void;
}

export function createNoteRepository(
  { conn, orm, time, newId }: ServiceContext,
  hooks?: NoteRepositoryHooks,
): NoteRepository {
  function find(id: string): Note {
    const row = orm
      .select()
      .from(notes)
      .where(eq(notes.id, parse(IdSchema, id)))
      .get();
    if (!row) throw new CodedError('NOT_FOUND');
    return { ...row, tagIds: tagIdsFor([id]).get(id) ?? [] };
  }
  function tagIdsFor(ids: string[]): Map<string, string[]> {
    const out = new Map<string, string[]>();
    // SQLite caps bound parameters, so large lists are read in slices.
    for (let i = 0; i < ids.length; i += 500)
      for (const r of orm
        .select()
        .from(noteTags)
        .where(inArray(noteTags.noteId, ids.slice(i, i + 500)))
        .orderBy(asc(noteTags.tagId))
        .all()) {
        const list = out.get(r.noteId);
        if (list) list.push(r.tagId);
        else out.set(r.noteId, [r.tagId]);
      }
    return out;
  }
  function replaceTags(noteId: string, tagIds: string[]) {
    orm.delete(noteTags).where(eq(noteTags.noteId, noteId)).run();
    const unique = [...new Set(tagIds)];
    if (unique.length)
      orm
        .insert(noteTags)
        .values(unique.map((tagId) => ({ noteId, tagId })))
        .run();
  }
  function query(where: SQL | undefined, max: number, offset = 0, filterNeedle?: string): NoteSummary[] {
    const rows = orm
      .select({
        id: notes.id,
        folderId: notes.folderId,
        title: notes.title,
        isPinned: notes.isPinned,
        archivedAt: notes.archivedAt,
        createdAt: notes.createdAt,
        updatedAt: notes.updatedAt,
        body: notes.body,
      })
      .from(notes)
      .where(where)
      .orderBy(desc(notes.isPinned), desc(notes.updatedAt), desc(notes.id))
      .limit(max)
      .offset(offset)
      .all();

    const filtered = filterNeedle
      ? rows.filter((r) => {
          const n = filterNeedle.toLocaleLowerCase();
          return (
            r.title.toLocaleLowerCase().includes(n) ||
            stripAttachmentTokens(r.body).toLocaleLowerCase().includes(n)
          );
        })
      : rows;

    const tagMap = tagIdsFor(filtered.map((r) => r.id));
    return filtered.map(({ body, ...rest }) => ({
      ...rest,
      preview: stripAttachmentTokens(body).slice(0, PREVIEW_CHARS),
      tagIds: tagMap.get(rest.id) ?? [],
    }));
  }
  const matches = (text: string): SQL | undefined => {
    const t = text.trim();
    if (!t) return undefined;
    const p = likePattern(t);
    return sql`(${notes.title} LIKE ${p} ESCAPE '\\' OR ${notes.body} LIKE ${p} ESCAPE '\\')`;
  };

  return {
    create: (input) =>
      attempt(() => {
        const i = parse(NoteInputSchema, input);
        if (i.body && extractAttachmentIds(i.body).length > 0) {
          throw new CodedError('VALIDATION_FAILED');
        }
        const now = time.now();
        const id = newId();
        transaction(conn, () => {
          orm
            .insert(notes)
            .values({
              id,
              title: i.title ?? '',
              body: i.body ?? '',
              folderId: i.folderId ?? null,
              createdAt: now,
              updatedAt: now,
            })
            .run();
          if (i.tagIds) replaceTags(id, i.tagIds);
        });
        return find(id);
      }),
    update: (id, patch) =>
      attempt(() => {
        find(id);
        const { tagIds, ...columns } = parse(NoteInputSchema, patch);
        let removedAttachmentIds: string[] = [];

        transaction(conn, () => {
          if (columns.body !== undefined) {
            const refs = extractAttachmentIds(columns.body);
            if (refs.length > MAX_ATTACHMENTS_PER_NOTE) throw new CodedError('VALIDATION_FAILED');
            const owned = orm
              .select({ id: noteAttachments.id })
              .from(noteAttachments)
              .where(eq(noteAttachments.noteId, id))
              .all()
              .map((r) => r.id);
            const ownedSet = new Set(owned);
            const seen = new Set<string>();
            for (const ref of refs) {
              if (seen.has(ref) || !ownedSet.has(ref)) throw new CodedError('VALIDATION_FAILED');
              seen.add(ref);
            }
            removedAttachmentIds = owned.filter((attId) => !seen.has(attId));
            if (removedAttachmentIds.length) {
              orm
                .delete(noteAttachments)
                .where(and(eq(noteAttachments.noteId, id), inArray(noteAttachments.id, removedAttachmentIds)))
                .run();
            }
          }
          orm
            .update(notes)
            .set({ ...columns, updatedAt: time.now() })
            .where(eq(notes.id, id))
            .run();
          if (tagIds) replaceTags(id, tagIds);
        });

        if (removedAttachmentIds.length) hooks?.onAttachmentsDeleted?.(removedAttachmentIds);
        return find(id);
      }),
    get: (id) => attempt(() => find(id)),
    list: (q) =>
      attempt(() => {
        const f = parse(NoteQuerySchema, q);
        const needle = f.text?.trim() || undefined;
        return query(
          and(
            f.archived ? isNotNull(notes.archivedAt) : isNull(notes.archivedAt),
            f.folderId === undefined || f.folderId === 'any'
              ? undefined
              : f.folderId === null
                ? isNull(notes.folderId)
                : eq(notes.folderId, f.folderId),
            f.tagId
              ? inArray(
                  notes.id,
                  orm.select({ id: noteTags.noteId }).from(noteTags).where(eq(noteTags.tagId, f.tagId)),
                )
              : undefined,
            needle ? matches(needle) : undefined,
          ),
          f.limit ?? DEFAULT_LIMIT,
          f.offset,
          needle,
        );
      }),
    search: (text, opts) =>
      attempt(() => {
        const trimmed = parse(z.string().max(500), text).trim();
        const where = matches(trimmed);
        if (!where) return [];
        const max = parse(limit, opts?.limit ?? DEFAULT_LIMIT);
        // PRD FR-3: archived notes are found too, but never push an active one out of the list.
        const active = query(and(isNull(notes.archivedAt), where), max, 0, trimmed);
        if (active.length === max) return active;
        return [
          ...active,
          ...query(and(isNotNull(notes.archivedAt), where), max - active.length, 0, trimmed),
        ];
      }),
    // Pinning and archiving are not edits, so `updatedAt` keeps its place in the list.
    setPinned: (id, isPinned) =>
      attempt(() => {
        find(id);
        orm.update(notes).set({ isPinned }).where(eq(notes.id, id)).run();
      }),
    setArchived: (id, archived) =>
      attempt(() => {
        const n = find(id);
        if ((n.archivedAt !== null) === archived) return;
        orm
          .update(notes)
          .set({ archivedAt: archived ? time.now() : null })
          .where(eq(notes.id, id))
          .run();
      }),
    delete: (id) =>
      attempt(() => {
        find(id);
        const attIds = orm
          .select({ id: noteAttachments.id })
          .from(noteAttachments)
          .where(eq(noteAttachments.noteId, id))
          .all()
          .map((r) => r.id);
        orm.delete(notes).where(eq(notes.id, id)).run();
        if (attIds.length) hooks?.onAttachmentsDeleted?.(attIds);
      }),
  };
}

export function createFolderRepository({ orm, time, newId }: ServiceContext): FolderRepository {
  const find = (id: string) => {
    const row = orm
      .select()
      .from(folders)
      .where(eq(folders.id, parse(IdSchema, id)))
      .get();
    if (!row) throw new CodedError('NOT_FOUND');
    return row;
  };
  return {
    create: (raw) =>
      attempt(() => {
        const now = time.now();
        const row = { id: newId(), name: parse(FolderName, raw), createdAt: now, updatedAt: now };
        orm.insert(folders).values(row).run();
        return row;
      }),
    rename: (id, raw) =>
      attempt(() => {
        find(id);
        orm
          .update(folders)
          .set({ name: parse(FolderName, raw), updatedAt: time.now() })
          .where(eq(folders.id, id))
          .run();
        return find(id);
      }),
    delete: (id) =>
      attempt(() => {
        find(id);
        orm.delete(folders).where(eq(folders.id, id)).run();
      }),
    list: () =>
      attempt(() =>
        orm
          .select()
          .from(folders)
          .orderBy(sql`${folders.name} COLLATE NOCASE`)
          .all(),
      ),
  };
}

export function createTagRepository({ orm, time, newId }: ServiceContext): TagRepository {
  const find = (id: string) => {
    const row = orm
      .select()
      .from(tags)
      .where(eq(tags.id, parse(IdSchema, id)))
      .get();
    if (!row) throw new CodedError('NOT_FOUND');
    return row;
  };
  return {
    create: (raw) =>
      attempt(() => {
        const row = { id: newId(), name: parse(TagName, raw), createdAt: time.now() };
        orm.insert(tags).values(row).run();
        return row;
      }),
    rename: (id, raw) =>
      attempt(() => {
        find(id);
        orm
          .update(tags)
          .set({ name: parse(TagName, raw) })
          .where(eq(tags.id, id))
          .run();
        return find(id);
      }),
    delete: (id) =>
      attempt(() => {
        find(id);
        orm.delete(tags).where(eq(tags.id, id)).run();
      }),
    list: () =>
      attempt(() =>
        orm
          .select()
          .from(tags)
          .orderBy(sql`${tags.name} COLLATE NOCASE`)
          .all(),
      ),
  };
}
