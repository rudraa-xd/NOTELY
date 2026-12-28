import { router } from 'expo-router';
import { FlatList, View } from 'react-native';
import { create } from 'zustand';
import type { Task } from '@/core/contracts';
import { refreshData, useQuery, useServices, useToday } from '@/core/services';
import {
  Button,
  Chip,
  Divider,
  EmptyState,
  Fab,
  Screen,
  LIST_SCROLL,
  useTabBarSpace,
  space,
  LoadError,
} from '@/design-system';
import { SearchAction } from '@/features/search/ui/search-action';
import { TaskRow } from './task-row';

type Filter = 'open' | 'today' | 'overdue' | 'nodate' | 'done';
const FILTERS: { value: Filter; label: string; empty: string }[] = [
  { value: 'open', label: 'Open', empty: 'No open tasks' },
  { value: 'today', label: 'Today', empty: 'Nothing due today' },
  { value: 'overdue', label: 'Overdue', empty: 'Nothing is overdue' },
  { value: 'nodate', label: 'No date', empty: 'No tasks without a date' },
  { value: 'done', label: 'Done', empty: 'No completed tasks yet' },
];
const useTaskFilter = create<{ filter: Filter; setFilter: (f: Filter) => void }>((set) => ({
  filter: 'open',
  setFilter: (filter) => set({ filter }),
}));

export function TasksScreen() {
  const { tasks } = useServices();
  const today = useToday();
  const tabBar = useTabBarSpace();
  const { filter, setFilter } = useTaskFilter();
  const { data, error } = useQuery<Task[]>(() => {
    if (filter === 'today') return tasks.list({ dueOn: today });
    if (filter === 'overdue') return tasks.list({ completed: false, dueBefore: today });
    return tasks.list({ completed: filter === 'done' });
  }, [filter, today]);
  const shown = filter === 'nodate' ? data?.filter((t) => t.dueDate === null) : data;
  const current = FILTERS.find((f) => f.value === filter);
  return (
    <Screen
      root
      title="Tasks"
      scroll={false}
      actions={<SearchAction />}
      floating={<Fab label="New task" onPress={() => router.push('/task/new')} />}
    >
      <FlatList
        {...LIST_SCROLL}
        // The default keeps 21 screens of rows mounted, which costs memory on long lists.
        windowSize={11}
        data={shown ?? []}
        keyExtractor={(t) => t.id}
        renderItem={({ item }) => <TaskRow task={item} today={today} />}
        ItemSeparatorComponent={Divider}
        contentContainerStyle={{ paddingHorizontal: space.s4, paddingBottom: 96 + tabBar }}
        ListHeaderComponent={
          <View style={{ gap: space.s2, paddingVertical: space.s2 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s2 }}>
              {FILTERS.map((f) => (
                <Chip
                  key={f.value}
                  label={f.label}
                  selected={f.value === filter}
                  onPress={() => setFilter(f.value)}
                />
              ))}
            </View>
            {error && <LoadError onRetry={refreshData} />}
          </View>
        }
        ListEmptyComponent={
          <>
            {shown && !error && (
              <EmptyState
                icon="check-square"
                title={current?.empty ?? ''}
                action={
                  filter === 'done' || filter === 'overdue' ? undefined : (
                    <Button
                      title="Add a task"
                      onPress={() => router.push(filter === 'today' ? `/task/new?due=${today}` : '/task/new')}
                    />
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
