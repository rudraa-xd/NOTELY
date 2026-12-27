import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import { describeError, useAction, useQuery, useServices } from '@/core/services';
import {
  Banner,
  BottomSheet,
  Button,
  Chip,
  ChipRow,
  DestructiveConfirmDialog,
  EmptyState,
  IconButton,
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
import { applyFormat, toggleCheckbox, type Format } from './markdown';
import { MarkdownView } from './markdown-view';
import { useNoteDraft } from './use-note-draft';

const TOOLS: { format: Format; icon: IconName; label: string }[] = [
  { format: 'heading', icon: 'hash', label: 'Heading' },
  { format: 'bold', icon: 'bold', label: 'Bold' },
  { format: 'italic', icon: 'italic', label: 'Italic' },
  { format: 'list', icon: 'list', label: 'Bulleted list' },
  { format: 'checkbox', icon: 'check-square', label: 'Checklist' },
];

export function NoteEditor({ id, folderId }: { id?: string; folderId?: string }) {
  const { colors } = useTheme();
  const { note, draft, ready, error, unsaved, change, flush, reload, discard } = useNoteDraft(
    id,
    folderId ?? null,
  );
  const [reading, setReading] = useState(!!id);
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const [forced, setForced] = useState<{ start: number; end: number } | undefined>();
  const [options, setOptions] = useState(false);

  function format(f: Format) {
    const r = applyFormat(draft.body, selection, f);
    change({ body: r.text });
    setSelection(r.selection);
    setForced(r.selection);
  }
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
            disabled={!note}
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
      {!ready ? null : reading ? (
        <ScrollView contentContainerStyle={{ padding: space.s4, paddingBottom: space.s7, gap: space.s3 }}>
          {!!draft.title && <Text variant="title">{draft.title}</Text>}
          {draft.body ? (
            <MarkdownView
              source={draft.body}
              onToggle={(line) => change({ body: toggleCheckbox(draft.body, line) })}
            />
          ) : (
            <EmptyState icon="file-text" title="This note is empty" />
          )}
        </ScrollView>
      ) : (
        <>
          <TextInput
            accessibilityLabel="Title"
            placeholder="Title"
            placeholderTextColor={colors.textMuted}
            selectionColor={colors.primary}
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
          <TextInput
            accessibilityLabel="Note text"
            placeholder="Write here. Markdown works."
            placeholderTextColor={colors.textMuted}
            selectionColor={colors.primary}
            multiline
            maxLength={200000}
            autoFocus={!id}
            value={draft.body}
            onChangeText={(body) => {
              setForced(undefined);
              change({ body });
            }}
            {...(forced ? { selection: forced } : {})}
            onSelectionChange={(e) => {
              setSelection(e.nativeEvent.selection);
              setForced(undefined);
            }}
            maxFontSizeMultiplier={2}
            style={[
              type.body,
              { flex: 1, color: colors.text, paddingHorizontal: space.s4, textAlignVertical: 'top' },
            ]}
          />
          <View
            accessibilityLabel="Formatting"
            style={{
              flexDirection: 'row',
              borderTopWidth: 1,
              borderColor: colors.border,
              paddingHorizontal: space.s2,
              paddingBottom: space.s2,
            }}
          >
            {TOOLS.map((t) =>
              t.format === 'heading' ? (
                <Pressable
                  key={t.format}
                  accessibilityRole="button"
                  accessibilityLabel={t.label}
                  onPress={() => format(t.format)}
                  style={{ width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Text variant="heading">H</Text>
                </Pressable>
              ) : (
                <IconButton key={t.format} icon={t.icon} label={t.label} onPress={() => format(t.format)} />
              ),
            )}
            <Text
              variant="caption"
              color="textMuted"
              style={{ flex: 1, alignSelf: 'center', textAlign: 'right', paddingRight: space.s2 }}
            >
              {unsaved ? 'Saving…' : note ? 'Saved' : ''}
            </Text>
          </View>
        </>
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
