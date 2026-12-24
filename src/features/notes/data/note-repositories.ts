import { and, asc, desc, eq, inArray, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import {
  IdSchema,
  type FolderRepository,
  type Note,
  type NoteRepository,
  type NoteSummary,
  type TagRepository,
} from '@/core/contracts';
import { transaction } from '@/core/db/client';
import { folders, notes, noteTags, tags } from '@/core/db/schema';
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

export function createNoteRepository({ conn, orm, time, newId }: ServiceContext): NoteRepository {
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
  function query(where: SQL | undefined, max: number, offset = 0): NoteSummary[] {
    const rows = orm
      .select({
        id: notes.id,
        folderId: notes.folderId,
        title: notes.title,
        isPinned: notes.isPinned,
        archivedAt: notes.archivedAt,
        createdAt: notes.createdAt,
        updatedAt: notes.updatedAt,
        preview: sql<string>`substr(${notes.body}, 1, ${sql.raw(String(PREVIEW_CHARS))})`,
      })
      .from(notes)
      .where(where)
      .orderBy(desc(notes.isPinned), desc(notes.updatedAt), desc(notes.id))
      .limit(max)
      .offset(offset)
      .all();
    const tagMap = tagIdsFor(rows.map((r) => r.id));
    return rows.map((r) => ({ ...r, tagIds: tagMap.get(r.id) ?? [] }));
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
        transaction(conn, () => {
          orm
            .update(notes)
            .set({ ...columns, updatedAt: time.now() })
            .where(eq(notes.id, id))
            .run();
          if (tagIds) replaceTags(id, tagIds);
        });
        return find(id);
      }),
    get: (id) => attempt(() => find(id)),
    list: (q) =>
      attempt(() => {
        const f = parse(NoteQuerySchema, q);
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
            f.text ? matches(f.text) : undefined,
          ),
          f.limit ?? DEFAULT_LIMIT,
          f.offset,
        );
      }),
    search: (text, opts) =>
      attempt(() => {
        const where = matches(parse(z.string().max(500), text));
        if (!where) return [];
        const max = parse(limit, opts?.limit ?? DEFAULT_LIMIT);
        // PRD FR-3: archived notes are found too, but never push an active one out of the list.
        const active = query(and(isNull(notes.archivedAt), where), max);
        if (active.length === max) return active;
        return [...active, ...query(and(isNotNull(notes.archivedAt), where), max - active.length)];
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
        orm.delete(notes).where(eq(notes.id, id)).run();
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
