import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import {
  MAX_ATTACHMENTS_PER_NOTE,
  parseNoteSegments,
  serializeNoteSegments,
  type Id,
  type NoteAttachment,
  type NoteSegment,
} from '@/core/contracts';
import { describeError, useAction, useMessages, useQuery, useServices } from '@/core/services';
import {
  Banner,
  BottomSheet,
  Button,
  Chip,
  ChipRow,
  DestructiveConfirmDialog,
  EmptyState,
  IconButton,
  ProgressBar,
  Screen,
  space,
  SwitchRow,
  Text,
  TextField,
  type,
  useTheme,
  type IconName,
  TOUCH,
} from '@/design-system';
import { InlineAttachmentBlock } from './attachment-blocks';
import { applyFormat, toggleCheckbox, type Format } from './markdown';
import { MarkdownView } from './markdown-view';
import { useNoteDraft } from './use-note-draft';

function mergeSurroundingText(before: string, after: string): string {
  if (!before) return after;
  if (!after) return before;
  if (before.endsWith('\n') || after.startsWith('\n')) return before + after;
  return `${before}\n${after}`;
}

const TOOLS: { format: Format; icon: IconName; label: string }[] = [
  { format: 'heading', icon: 'hash', label: 'Heading' },
  { format: 'bold', icon: 'bold', label: 'Bold' },
  { format: 'italic', icon: 'italic', label: 'Italic' },
  { format: 'list', icon: 'list', label: 'Bulleted list' },
  { format: 'checkbox', icon: 'check-square', label: 'Checklist' },
];

export function NoteEditor({ id, folderId }: { id?: string; folderId?: string }) {
  const { colors } = useTheme();
  const { attachments: attachmentSvc, noteAttachmentFiles } = useServices();
  const showMessage = useMessages((s) => s.show);
  const { note, draft, ready, error, unsaved, change, flush, reload, discard, syncNote, getId } =
    useNoteDraft(id, folderId ?? null);
  const activeNoteId = note?.id ?? id;
  const { data: noteAttachments } = useQuery<NoteAttachment[]>(
    () =>
      activeNoteId
        ? attachmentSvc.listForNote(activeNoteId)
        : Promise.resolve({ ok: true as const, value: [] }),
    [activeNoteId],
  );
  const [reading, setReading] = useState(!!id);
  const [selection, setSelection] = useState({ segIndex: 0, start: 0, end: 0 });
  const [forced, setForced] = useState<{ segIndex: number; start: number; end: number } | undefined>();
  const [options, setOptions] = useState(false);
  const [attachSheet, setAttachSheet] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importRatio, setImportRatio] = useState<number | null>(null);
  const [removingId, setRemovingId] = useState<Id | null>(null);
  const [localAttachments, setLocalAttachments] = useState<Record<Id, NoteAttachment>>({});

  const segments = useMemo(() => parseNoteSegments(draft.body), [draft.body]);
  const attachmentMap = useMemo(() => {
    const map = new Map<Id, NoteAttachment>();
    for (const a of noteAttachments ?? []) map.set(a.id, a);
    for (const a of Object.values(localAttachments)) map.set(a.id, a);
    return map;
  }, [noteAttachments, localAttachments]);

  function resolveMarkdownTarget(): { segIndex: number; text: string; start: number; end: number } {
    const candidate = segments[selection.segIndex];
    const segIndex =
      candidate?.type === 'markdown'
        ? selection.segIndex
        : Math.max(
            0,
            segments.findIndex((s) => s.type === 'markdown'),
          );
    const seg = segments[segIndex];
    const text = seg?.type === 'markdown' ? seg.text : '';
    const start = Math.max(0, Math.min(selection.start, text.length));
    const end = Math.max(start, Math.min(selection.end, text.length));
    return { segIndex, text, start, end };
  }

  function updateMarkdownSegment(segIndex: number, text: string) {
    const next = segments.map((s, idx) => (idx === segIndex ? { type: 'markdown' as const, text } : s));
    change({ body: serializeNoteSegments(next) });
  }

  function format(f: Format) {
    const target = resolveMarkdownTarget();
    const r = applyFormat(target.text, { start: target.start, end: target.end }, f);
    updateMarkdownSegment(target.segIndex, r.text);
    const nextSel = { segIndex: target.segIndex, ...r.selection };
    setSelection(nextSel);
    setForced(nextSel);
  }

  async function handleInsert(kind: 'image' | 'pdf') {
    setAttachSheet(false);
    if (importing) return;
    if ((noteAttachments?.length ?? 0) >= MAX_ATTACHMENTS_PER_NOTE) {
      showMessage(`A note can have at most ${MAX_ATTACHMENTS_PER_NOTE} attachments.`);
      return;
    }
    const picked =
      kind === 'image' ? await noteAttachmentFiles.pickImage() : await noteAttachmentFiles.pickPdf();
    if (!picked.ok) {
      if (picked.error.code !== 'USER_CANCELLED') showMessage(describeError(picked.error));
      return;
    }
    setImporting(true);
    setImportRatio(0);
    try {
      await flush();
      const target = resolveMarkdownTarget();
      const bodyBefore = serializeNoteSegments([
        ...segments.slice(0, target.segIndex),
        { type: 'markdown', text: target.text.slice(0, target.start) },
      ]);
      const bodyAfter = serializeNoteSegments([
        { type: 'markdown', text: target.text.slice(target.end) },
        ...segments.slice(target.segIndex + 1),
      ]);
      const res = await attachmentSvc.importPickedFile({
        noteId: getId() ?? null,
        draft: {
          title: draft.title,
          bodyBefore,
          bodyAfter,
          folderId: folderId ?? null,
        },
        sourcePath: picked.value.cachePath,
        suggestedFileName: picked.value.displayName,
        declaredMimeType: picked.value.mimeType,
        onProgress: (p) => setImportRatio(p.total && p.total > 0 ? p.done / p.total : null),
      });
      if (res.ok) {
        setLocalAttachments((prev) => ({ ...prev, [res.value.attachment.id]: res.value.attachment }));
        syncNote(res.value.note);
        const nextSel = { segIndex: target.segIndex + 2, start: 0, end: 0 };
        setSelection(nextSel);
        setForced(nextSel);
      } else {
        showMessage(describeError(res.error));
      }
    } finally {
      setImporting(false);
      setImportRatio(null);
      void noteAttachmentFiles.deletePickedCacheFile(picked.value.cachePath);
    }
  }

  async function handleRemoveAttachment(attachmentId: Id, segIndex: number) {
    if (removingId || importing) return;
    setRemovingId(attachmentId);
    try {
      await flush();
      const prev = segments[segIndex - 1];
      const next = segments[segIndex + 1];
      const merged: NoteSegment = {
        type: 'markdown',
        text: mergeSurroundingText(
          prev?.type === 'markdown' ? prev.text : '',
          next?.type === 'markdown' ? next.text : '',
        ),
      };
      const rebuilt: NoteSegment[] = [
        ...segments.slice(0, Math.max(0, segIndex - 1)),
        merged,
        ...segments.slice(segIndex + 2),
      ];
      const nextBody = serializeNoteSegments(rebuilt);
      const currentId = getId();
      if (currentId) {
        const res = await attachmentSvc.removeFromNote(currentId, attachmentId, nextBody);
        if (res.ok) {
          setLocalAttachments((prev) => {
            const copy = { ...prev };
            delete copy[attachmentId];
            return copy;
          });
          syncNote(res.value);
        } else {
          showMessage(describeError(res.error));
        }
      } else {
        change({ body: nextBody });
      }
    } finally {
      setRemovingId(null);
    }
  }

  const hasAttachments = segments.some((s) => s.type === 'attachment');

  return (
    <Screen
      title={id ? 'Note' : 'New note'}
      onBack={() => router.back()}
      scroll={false}
      actions={
        <>
          <Chip
            icon={reading ? 'edit-2' : 'eye'}
            label={reading ? 'Edit' : 'Preview'}
            hint={reading ? 'Edit note' : 'Read note'}
            onPress={() => setReading(!reading)}
          />
          <IconButton
            icon="more-vertical"
            label="Note options"
            disabled={!note || importing}
            onPress={() => void flush().then(() => setOptions(true))}
          />
        </>
      }
    >
      {error && (
        <View style={{ padding: space.s4 }}>
          <Banner
            tone="danger"
            text={ready ? `${describeError(error)} Your latest text is not saved yet.` : describeError(error)}
            action={ready && <Button kind="ghost" title="Try again" onPress={() => void flush()} />}
          />
        </View>
      )}
      {importing && (
        <View style={{ paddingHorizontal: space.s4, paddingTop: space.s2 }}>
          <ProgressBar value={importRatio} label="Encrypting attachment…" />
        </View>
      )}
      {!ready ? null : reading ? (
        <ScrollView contentContainerStyle={{ padding: space.s4, paddingBottom: space.s7, gap: space.s3 }}>
          {!!draft.title && <Text variant="title">{draft.title}</Text>}
          {draft.body ? (
            <MarkdownView
              source={draft.body}
              attachments={Array.from(attachmentMap.values())}
              attachmentsLoaded={!activeNoteId || noteAttachments !== undefined}
              onToggle={(line) => change({ body: toggleCheckbox(draft.body, line) })}
            />
          ) : (
            <EmptyState icon="file-text" title="This note is empty" />
          )}
        </ScrollView>
      ) : (
        <>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            style={{ flex: 1 }}
            contentContainerStyle={{ flexGrow: 1, paddingBottom: space.s6, gap: space.s2 }}
          >
            <TextInput
              accessibilityLabel="Title"
              placeholder="Title"
              placeholderTextColor={colors.textMuted}
              selectionColor={colors.primary}
              editable={!importing}
              value={draft.title}
              onChangeText={(title) => change({ title })}
              maxLength={200}
              maxFontSizeMultiplier={2}
              style={[
                type.title,
                {
                  minHeight: TOUCH,
                  color: colors.text,
                  paddingHorizontal: space.s4,
                  paddingVertical: space.s2,
                },
              ]}
            />
            {segments.map((seg, idx) =>
              seg.type === 'attachment' ? (
                <View key={`${seg.attachmentId}-${idx}`} style={{ paddingHorizontal: space.s4 }}>
                  <InlineAttachmentBlock
                    attachmentId={seg.attachmentId}
                    {...(attachmentMap.get(seg.attachmentId)
                      ? { meta: attachmentMap.get(seg.attachmentId)! }
                      : {})}
                    loaded={!activeNoteId || noteAttachments !== undefined}
                    removing={removingId === seg.attachmentId}
                    onRemove={() => void handleRemoveAttachment(seg.attachmentId, idx)}
                  />
                </View>
              ) : (
                <TextInput
                  key={`md-${idx}`}
                  accessibilityLabel={idx === 0 ? 'Note text' : `Note text section ${idx + 1}`}
                  placeholder={idx === 0 ? 'Write here. Markdown works.' : 'Continue writing…'}
                  placeholderTextColor={colors.textMuted}
                  selectionColor={colors.primary}
                  multiline
                  scrollEnabled={false}
                  editable={!importing}
                  maxLength={200000}
                  autoFocus={!id && !hasAttachments && idx === 0}
                  value={seg.text}
                  onFocus={() => setSelection((s) => ({ ...s, segIndex: idx }))}
                  onChangeText={(text) => {
                    setForced(undefined);
                    updateMarkdownSegment(idx, text);
                  }}
                  {...(forced && forced.segIndex === idx
                    ? { selection: { start: forced.start, end: forced.end } }
                    : {})}
                  onSelectionChange={(e) => {
                    setSelection({ segIndex: idx, ...e.nativeEvent.selection });
                    setForced(undefined);
                  }}
                  maxFontSizeMultiplier={2}
                  style={[
                    type.body,
                    idx === segments.length - 1
                      ? { flex: 1, minHeight: hasAttachments ? 140 : 260 }
                      : { minHeight: TOUCH },
                    { color: colors.text, paddingHorizontal: space.s4, textAlignVertical: 'top' },
                  ]}
                />
              ),
            )}
          </ScrollView>
          <View
            accessibilityLabel="Formatting"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              borderTopWidth: 1,
              borderColor: colors.border,
              paddingHorizontal: space.s2,
              paddingBottom: space.s2,
            }}
          >
            <IconButton
              icon="plus"
              label="Add attachment"
              disabled={importing}
              onPress={() => setAttachSheet(true)}
            />
            {TOOLS.map((t) =>
              t.format === 'heading' ? (
                <Pressable
                  key={t.format}
                  accessibilityRole="button"
                  accessibilityLabel={t.label}
                  disabled={importing}
                  onPress={() => format(t.format)}
                  style={{ width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Text variant="heading">H</Text>
                </Pressable>
              ) : (
                <IconButton
                  key={t.format}
                  icon={t.icon}
                  label={t.label}
                  disabled={importing}
                  onPress={() => format(t.format)}
                />
              ),
            )}
            <Text
              variant="caption"
              color="textMuted"
              style={{ flex: 1, alignSelf: 'center', textAlign: 'right', paddingRight: space.s2 }}
            >
              {importing ? 'Importing…' : unsaved ? 'Saving…' : note ? 'Saved' : ''}
            </Text>
          </View>
        </>
      )}
      {attachSheet && (
        <BottomSheet title="Insert attachment" onClose={() => setAttachSheet(false)}>
          <Button
            kind="secondary"
            icon="image"
            title="Image (JPG, PNG, WebP)"
            onPress={() => void handleInsert('image')}
          />
          <Button
            kind="secondary"
            icon="file-text"
            title="PDF document"
            onPress={() => void handleInsert('pdf')}
          />
        </BottomSheet>
      )}
      {options && note && (
        <NoteOptions
          note={note}
          onChanged={reload}
          onClose={() => setOptions(false)}
          onDeleted={() => {
            discard();
            router.back();
          }}
        />
      )}
    </Screen>
  );
}

function NoteOptions({
  note,
  onChanged,
  onClose,
  onDeleted,
}: {
  note: NonNullable<ReturnType<typeof useNoteDraft>['note']>;
  onChanged: () => Promise<void>;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { notes, folders, tags } = useServices();
  const act = useAction();
  const { data: folderList } = useQuery(() => folders.list(), []);
  const { data: tagList } = useQuery(() => tags.list(), []);
  const [newTag, setNewTag] = useState('');
  const [confirm, setConfirm] = useState(false);
  const run = async (work: Promise<{ ok: boolean }>) => {
    await work;
    await onChanged();
  };
  async function addTag() {
    const created = await act(tags.create(newTag.trim()));
    if (!created.ok) return;
    setNewTag('');
    await run(act(notes.update(note.id, { tagIds: [...note.tagIds, created.value.id] })));
  }
  if (confirm)
    return (
      <DestructiveConfirmDialog
        title="Delete this note?"
        body="The note will be removed from this device. This cannot be undone."
        confirmLabel="Delete note"
        onCancel={() => setConfirm(false)}
        onConfirm={() => void act(notes.delete(note.id)).then((r) => (r.ok ? onDeleted() : onClose()))}
      />
    );
  return (
    <BottomSheet title="Note options" onClose={onClose}>
      <SwitchRow
        label="Pin to top"
        value={note.isPinned}
        onChange={(v) => void run(act(notes.setPinned(note.id, v)))}
      />
      <SwitchRow
        label="Archive"
        hint="Archived notes leave the list. Find them under Archived or with search."
        value={note.archivedAt !== null}
        onChange={(v) => void run(act(notes.setArchived(note.id, v)))}
      />
      <Text variant="bodySmall" color="textMuted">
        Folder
      </Text>
      <ChipRow>
        <Chip
          label="No folder"
          selected={note.folderId === null}
          onPress={() => void run(act(notes.update(note.id, { folderId: null })))}
        />
        {folderList?.map((f) => (
          <Chip
            key={f.id}
            label={f.name}
            selected={note.folderId === f.id}
            onPress={() => void run(act(notes.update(note.id, { folderId: f.id })))}
          />
        ))}
      </ChipRow>
      <Text variant="bodySmall" color="textMuted">
        Tags
      </Text>
      <ChipRow>
        {tagList?.map((t) => {
          const on = note.tagIds.includes(t.id);
          return (
            <Chip
              key={t.id}
              label={t.name}
              selected={on}
              onPress={() =>
                void run(
                  act(
                    notes.update(note.id, {
                      tagIds: on ? note.tagIds.filter((x) => x !== t.id) : [...note.tagIds, t.id],
                    }),
                  ),
                )
              }
            />
          );
        })}
      </ChipRow>
      <TextField
        label="New tag"
        value={newTag}
        onChangeText={setNewTag}
        maxLength={40}
        returnKeyType="done"
        onSubmitEditing={() => newTag.trim() && void addTag()}
      />
      <Button kind="secondary" title="Add tag" disabled={!newTag.trim()} onPress={() => void addTag()} />
      <Button kind="dangerQuiet" icon="trash-2" title="Delete note" onPress={() => setConfirm(true)} />
    </BottomSheet>
  );
}
