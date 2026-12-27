import { router } from 'expo-router';
import { useDeferredValue, useState } from 'react';
import { View } from 'react-native';
import { refreshData, useQuery, useServices, useToday } from '@/core/services';
import { addDays, formatLocalDate } from '@/core/time';
import { Divider, EmptyState, ListItem, Screen, Section, TextField, LoadError } from '@/design-system';
import { NoteRow } from '@/features/notes/ui/note-row';
import { TaskRow } from '@/features/tasks/ui/task-row';

const MAX = 20;
/** Planner items repeat, so search covers a window around today and shows each item once. */
const PLANNER_DAYS = 90;

export function SearchScreen() {
  const { notes, tasks, habits, planner } = useServices();
  const today = useToday();
  const [text, setText] = useState('');
  const needle = useDeferredValue(text.trim());
  const { data, error } = useQuery(async () => {
    if (!needle) return { ok: true as const, value: null };
    const lower = needle.toLocaleLowerCase();
    const has = (...fields: (string | null)[]) => fields.some((f) => f?.toLocaleLowerCase().includes(lower));
    const [n, t, h, p] = await Promise.all([
      notes.search(needle, { limit: MAX }),
      tasks.list(),
      habits.listForDate(today, { includeArchived: true }),
      planner.getRange(addDays(today, -PLANNER_DAYS), addDays(today, PLANNER_DAYS)),
    ]);
    if (!n.ok) return n;
    if (!t.ok) return t;
    if (!h.ok) return h;
    if (!p.ok) return p;
    const items = new Map<string, (typeof p.value)[number]>();
    for (const o of p.value) {
      const seen = items.get(o.item.id);
      if (has(o.item.title, o.item.details) && (!seen || (seen.date < today && o.date >= today)))
        items.set(o.item.id, o);
    }
    return {
      ok: true as const,
      value: {
        notes: n.value,
        tasks: t.value.filter((x) => has(x.title, x.details)).slice(0, MAX),
        habits: h.value.filter((x) => has(x.habit.name, x.habit.description)).slice(0, MAX),
        planner: [...items.values()].slice(0, MAX),
      },
    };
  }, [needle, today]);
  const groups = data
    ? [
        { title: 'Notes', rows: data.notes.map((n) => ({ id: n.id, row: <NoteRow note={n} /> })) },
        {
          title: 'Tasks',
          rows: data.tasks.map((t) => ({ id: t.id, row: <TaskRow task={t} today={today} /> })),
        },
        {
          title: 'Habits',
          rows: data.habits.map((h) => ({
            id: h.habit.id,
            row: (
              <ListItem
                title={h.habit.name}
                subtitle={h.habit.archivedOn ? 'Archived' : undefined}
                onPress={() => router.push(`/habit/${h.habit.id}`)}
              />
            ),
          })),
        },
        {
          title: 'Planner',
          rows: data.planner.map((o) => ({
            id: o.item.id,
            row: (
              <ListItem
                title={o.item.title}
                subtitle={formatLocalDate(o.date, 'EEE d MMM yyyy')}
                onPress={() => router.push(`/planner/${o.item.id}?date=${o.date}`)}
              />
            ),
          })),
        },
      ].filter((g) => g.rows.length > 0)
    : [];
  return (
    <Screen title="Search" onBack={() => router.back()}>
      <TextField
        hideLabel
        autoFocus
        label="Search everything"
        placeholder="Notes, tasks, habits and plans"
        value={text}
        onChangeText={setText}
        autoCorrect={false}
        returnKeyType="search"
      />
      {error && <LoadError onRetry={refreshData} />}
      {groups.map((g) => (
        <Section key={g.title} title={g.title}>
          <View>
            {g.rows.map((r, i) => (
              <View key={r.id}>
                {i > 0 && <Divider />}
                {r.row}
              </View>
            ))}
          </View>
        </Section>
      ))}
      {data && !error && groups.length === 0 && (
        <EmptyState icon="search" title="Nothing found" body="Archived notes and habits are searched too." />
      )}
    </Screen>
  );
}
