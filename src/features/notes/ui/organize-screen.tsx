import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { Result } from '@/core/contracts';
import { useAction, useQuery, useServices } from '@/core/services';
import {
  Button,
  DestructiveConfirmDialog,
  Dialog,
  Divider,
  EmptyState,
  IconButton,
  ListItem,
  Screen,
  Section,
  TextField,
} from '@/design-system';

interface Named {
  id: string;
  name: string;
}
interface Repo {
  create(name: string): Promise<Result<Named>>;
  rename(id: string, name: string): Promise<Result<Named>>;
  delete(id: string): Promise<Result<void>>;
}

function NameList(p: {
  title: string;
  noun: string;
  items: Named[] | undefined;
  repo: Repo;
  deleteNote: string;
  maxLength: number;
}) {
  const act = useAction();
  const [edit, setEdit] = useState<{ id?: string; name: string } | null>(null);
  const [remove, setRemove] = useState<Named | null>(null);
  async function save() {
    if (!edit) return;
    const name = edit.name.trim();
    const r = await act(edit.id ? p.repo.rename(edit.id, name) : p.repo.create(name));
    if (r.ok) setEdit(null);
  }
  return (
    <Section
      title={p.title}
      action={
        <Button kind="ghost" icon="plus" title={`Add ${p.noun}`} onPress={() => setEdit({ name: '' })} />
      }
    >
      {p.items?.length === 0 && <EmptyState icon="inbox" title={`No ${p.title.toLowerCase()} yet`} />}
      <View>
        {p.items?.map((x, i) => (
          <View key={x.id}>
            {i > 0 && <Divider />}
            <ListItem
              title={x.name}
              label={`Rename ${p.noun} ${x.name}`}
              onPress={() => setEdit({ id: x.id, name: x.name })}
              trailing={
                <IconButton
                  icon="trash-2"
                  label={`Delete ${p.noun} ${x.name}`}
                  onPress={() => setRemove(x)}
                />
              }
            />
          </View>
        ))}
      </View>
      {edit && (
        <Dialog
          title={edit.id ? `Rename ${p.noun}` : `New ${p.noun}`}
          onClose={() => setEdit(null)}
          actions={
            <>
              <Button title="Save" disabled={!edit.name.trim()} onPress={() => void save()} />
              <Button kind="secondary" title="Cancel" onPress={() => setEdit(null)} />
            </>
          }
        >
          <TextField
            label="Name"
            autoFocus
            maxLength={p.maxLength}
            value={edit.name}
            onChangeText={(name) => setEdit({ ...edit, name })}
          />
        </Dialog>
      )}
      {remove && (
        <DestructiveConfirmDialog
          title={`Delete ${p.noun} “${remove.name}”?`}
          body={p.deleteNote}
          confirmLabel={`Delete ${p.noun}`}
          onCancel={() => setRemove(null)}
          onConfirm={() => {
            void act(p.repo.delete(remove.id));
            setRemove(null);
          }}
        />
      )}
    </Section>
  );
}

export function OrganizeScreen() {
  const { folders, tags } = useServices();
  const { data: folderList } = useQuery(() => folders.list(), []);
  const { data: tagList } = useQuery(() => tags.list(), []);
  return (
    <Screen title="Folders and tags" onBack={() => router.back()}>
      <NameList
        title="Folders"
        noun="folder"
        items={folderList}
        repo={folders}
        maxLength={80}
        deleteNote="Its notes are kept and move to “No folder”."
      />
      <NameList
        title="Tags"
        noun="tag"
        items={tagList}
        repo={tags}
        maxLength={40}
        deleteNote="Notes with this tag are kept."
      />
    </Screen>
  );
}
