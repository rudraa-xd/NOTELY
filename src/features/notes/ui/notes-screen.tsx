import { router } from 'expo-router';
import { useDeferredValue, useEffect, useState } from 'react';
import { FlatList, View } from 'react-native';
import { create } from 'zustand';
import type { NoteQuery } from '@/core/contracts';
import { refreshData, useQuery, useServices } from '@/core/services';
import {
  Button,
  Chip,
  ChipRow,
  Divider,
  EmptyState,
  Fab,
  IconButton,
  Screen,
  LIST_SCROLL,
  useTabBarSpace,
  TextField,
  space,
  LoadError,
} from '@/design-system';
import { SearchAction } from '@/features/search/ui/search-action';
import { NoteRow } from './note-row';

const PAGE = 50;
interface NotesFilter {
  folderId: string | 'any';
  tagId: string | null;
  archived: boolean;
  set: (f: Partial<Pick<NotesFilter, 'folderId' | 'tagId' | 'archived'>>) => void;
}
export const useNotesFilter = create<NotesFilter>((set) => ({
  folderId: 'any',
  tagId: null,
  archived: false,
  set,
}));

export function NotesScreen() {
  const { notes, folders, tags } = useServices();
  const filter = useNotesFilter();
  const tabBar = useTabBarSpace();
  const [text, setText] = useState('');
  const needle = useDeferredValue(text.trim());
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => setLimit(PAGE), [needle, filter.folderId, filter.tagId, filter.archived]);

  const { data: folderList } = useQuery(() => folders.list(), []);
  const { data: tagList } = useQuery(() => tags.list(), []);
  const { data, error } = useQuery(() => {
    const q: NoteQuery = { archived: filter.archived, folderId: filter.folderId, limit };
    if (filter.tagId) q.tagId = filter.tagId;
    if (needle) q.text = needle;
    return notes.list(q);
  }, [needle, filter.folderId, filter.tagId, filter.archived, limit]);
  const narrowed = !!needle || filter.folderId !== 'any' || filter.tagId !== null || filter.archived;

  // A folder or tag deleted elsewhere must not leave an invisible filter behind.
  useEffect(() => {
    if (folderList && filter.folderId !== 'any' && !folderList.some((f) => f.id === filter.folderId))
      filter.set({ folderId: 'any' });
    if (tagList && filter.tagId && !tagList.some((t) => t.id === filter.tagId)) filter.set({ tagId: null });
  }, [folderList, tagList, filter]);

  return (
    <Screen
      root
      title="Notes"
      scroll={false}
      actions={
        <>
          <SearchAction />
          <IconButton icon="folder" label="Folders and tags" onPress={() => router.push('/note/organize')} />
        </>
      }
      floating={<Fab label="New note" onPress={() => router.push('/note/new')} />}
    >
      <FlatList
        {...LIST_SCROLL}
        // The default keeps 21 screens of rows mounted, which costs memory on long lists.
        windowSize={11}
        data={data ?? []}
        keyExtractor={(n) => n.id}
        renderItem={({ item }) => <NoteRow note={item} />}
        ItemSeparatorComponent={Divider}
        keyboardShouldPersistTaps="handled"
        onEndReachedThreshold={0.5}
        onEndReached={() => data && data.length >= limit && setLimit(limit + PAGE)}
        contentContainerStyle={{ paddingHorizontal: space.s4, paddingBottom: 96 + tabBar }}
        ListHeaderComponent={
          <View style={{ gap: space.s3, paddingVertical: space.s2 }}>
            <TextField
              hideLabel
              label="Search notes"
              placeholder="Search notes"
              value={text}
              onChangeText={setText}
              autoCorrect={false}
              returnKeyType="search"
            />
            <ChipRow>
              <Chip
                label="All"
                selected={filter.folderId === 'any' && !filter.tagId && !filter.archived}
                onPress={() => filter.set({ folderId: 'any', tagId: null, archived: false })}
              />
              {folderList?.map((f) => (
                <Chip
                  key={f.id}
                  icon="folder"
                  label={f.name}
                  hint={`Folder ${f.name}`}
                  selected={filter.folderId === f.id}
                  onPress={() => filter.set({ folderId: filter.folderId === f.id ? 'any' : f.id })}
                />
              ))}
              {tagList?.map((t) => (
                <Chip
                  key={t.id}
                  icon="tag"
                  label={t.name}
                  hint={`Tag ${t.name}`}
                  selected={filter.tagId === t.id}
                  onPress={() => filter.set({ tagId: filter.tagId === t.id ? null : t.id })}
                />
              ))}
              <Chip
                icon="archive"
                label="Archived"
                selected={filter.archived}
                onPress={() => filter.set({ archived: !filter.archived })}
              />
            </ChipRow>
            {error && <LoadError onRetry={refreshData} />}
          </View>
        }
        ListEmptyComponent={
          <>
            {data && !error && (
              <EmptyState
                icon="file-text"
                title={narrowed ? 'No matching notes' : 'No notes yet'}
                body={narrowed ? 'Try other words or clear the filters.' : undefined}
                action={
                  narrowed ? undefined : (
                    <Button title="Write a note" onPress={() => router.push('/note/new')} />
                  )
                }
              />
            )}
          </>
        }
      />
    </Screen>
  );
}
