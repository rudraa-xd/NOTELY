import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { describeError, useAction, usePreference, useQuery, useServices, useToday } from '@/core/services';
import { formatLocalDate, monthEnd, monthStart } from '@/core/time';
import {
  Banner,
  Button,
  Card,
  describeWeekdays,
  DestructiveConfirmDialog,
  IconButton,
  MonthGrid,
  Screen,
  Section,
  Text,
  space,
} from '@/design-system';
import { useHabit } from './use-habit';

const Stat = ({ value, label }: { value: string; label: string }) => (
  <View accessible style={{ flex: 1 }}>
    <Text variant="title" accessibilityRole="text">
      {value}
    </Text>
    <Text variant="bodySmall" color="textMuted">
      {label}
    </Text>
  </View>
);

export function HabitDetail({ id }: { id: string }) {
  const { habits, stats } = useServices();
  const act = useAction();
  const today = useToday();
  const weekStart = usePreference('week.startDay');
  const [month, setMonth] = useState(today);
  const [confirm, setConfirm] = useState(false);
  const { data, error } = useHabit(id);
  const { data: history } = useQuery(
    () => habits.getHistory(id, { from: monthStart(month), to: monthEnd(month) }),
    [id, month],
  );
  const { data: streaks } = useQuery(() => stats.habitStreaks(), [id]);
  const byDate = new Map(history?.map((d) => [d.date, d]));
  const habit = data?.habit;
  const archived = habit?.archivedOn != null;
  const longest = streaks?.find((s) => s.habitId === id)?.longest ?? 0;
  const due = history?.filter((d) => d.scheduled && d.date <= today) ?? [];
  const done = due.filter((d) => d.checked).length;

  return (
    <Screen
      title={habit?.name ?? 'Habit'}
      onBack={() => router.back()}
      actions={
        habit &&
        !archived && (
          <IconButton icon="edit-2" label="Edit habit" onPress={() => router.push(`/habit/edit?id=${id}`)} />
        )
      }
    >
      {error && <Banner tone="danger" text={describeError(error)} />}
      {habit && (
        <>
          {!!habit.description && <Text>{habit.description}</Text>}
          <Text variant="bodySmall" color="textMuted">
            {archived
              ? `Archived on ${formatLocalDate(habit.archivedOn ?? today, 'd MMM yyyy')}`
              : `${describeWeekdays(data.weekdays, weekStart)} · since ${formatLocalDate(habit.startDate, 'd MMM yyyy')}`}
          </Text>
          <Card style={{ flexDirection: 'row', gap: space.s4 }}>
            <Stat value={String(data.currentStreak)} label="Current streak" />
            <Stat value={String(longest)} label="Longest streak" />
            <Stat value={due.length ? `${done}/${due.length}` : '–'} label="This month" />
          </Card>
          <Section title="History">
            <MonthGrid
              month={month}
              onMonth={setMonth}
              weekStart={weekStart}
              day={(d) => {
                const h = byDate.get(d);
                const open = d <= today && d >= habit.startDate && h !== undefined && !h.archived;
                return {
                  filled: !!h?.checked,
                  outlined: !!h?.scheduled,
                  muted: !open,
                  status: h?.checked
                    ? 'done'
                    : !h?.scheduled
                      ? h?.archived
                        ? 'archived'
                        : 'not scheduled'
                      : d < today
                        ? 'missed'
                        : 'scheduled',
                  ...(open ? { onPress: () => void act(habits.setCheckin(id, d, !h?.checked)) } : {}),
                };
              }}
            />
            <Text variant="bodySmall" color="textMuted">
              Filled days are done. Outlined days were scheduled. Tap a past day to correct it.
            </Text>
          </Section>
          <Button
            kind="secondary"
            icon="archive"
            title={archived ? 'Bring back from archive' : 'Archive'}
            onPress={() => void act(habits.setArchived(id, !archived))}
          />
          <Button
            kind="dangerQuiet"
            icon="trash-2"
            title="Delete with history"
            onPress={() => setConfirm(true)}
          />
          {confirm && (
            <DestructiveConfirmDialog
              title={`Delete ${habit.name}?`}
              body="The habit and its whole history will be removed. Archive it instead if you want to keep the record."
              confirmLabel="Delete habit"
              onCancel={() => setConfirm(false)}
              onConfirm={() => {
                setConfirm(false);
                void act(habits.deleteWithHistory(id)).then((r) => r.ok && router.back());
              }}
            />
          )}
        </>
      )}
    </Screen>
  );
}
