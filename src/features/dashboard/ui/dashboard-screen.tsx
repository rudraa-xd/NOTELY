import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import type { PlannerOccurrence } from '@/core/contracts';
import { refreshData, useQuery, useServices, useToday } from '@/core/services';
import { formatLocalDate } from '@/core/time';
import {
  Banner,
  Button,
  Card,
  Chip,
  ChipRow,
  Divider,
  IconButton,
  ProgressBar,
  Screen,
  Section,
  Text,
  LoadError,
} from '@/design-system';
import { describeOverdue } from '@/features/backup/ui/copy';
import { HabitCheckRow } from '@/features/habits/ui/habit-check-row';
import { OccurrenceSheet } from '@/features/planner/ui/occurrence-sheet';
import { PlannerRow } from '@/features/planner/ui/planner-row';
import { SearchAction } from '@/features/search/ui/search-action';
import { TaskRow } from '@/features/tasks/ui/task-row';

function Rows({ items, empty }: { items: { key: string; row: ReactNode }[] | undefined; empty: string }) {
  if (!items) return null;
  if (items.length === 0)
    return (
      <Text variant="bodySmall" color="textMuted">
        {empty}
      </Text>
    );
  return (
    <View>
      {items.map((x, i) => (
        <View key={x.key}>
          {i > 0 && <Divider />}
          {x.row}
        </View>
      ))}
    </View>
  );
}

export function DashboardScreen() {
  const { tasks, habits, planner, stats, reminders, deviceStatus } = useServices();
  const today = useToday();
  const [open, setOpen] = useState<PlannerOccurrence | null>(null);
  const { data: due, error: dueError } = useQuery(() => tasks.listToday(), [today]);
  const { data: habitDays, error: habitDaysError } = useQuery(() => habits.listForDate(today), [today]);
  const { data: plan, error: planError } = useQuery(() => planner.getRange(today, today), [today]);
  const { data: week, error: weekError } = useQuery(() => stats.weeklyProgress(today), [today]);
  const { data: reminder } = useQuery(() => reminders.getState(), []);
  const { data: backup } = useQuery(() => deviceStatus.getBackupStatus(), []);

  return (
    <Screen
      root
      title="Today"
      actions={
        <>
          <SearchAction />
          <IconButton icon="bar-chart-2" label="Statistics" onPress={() => router.push('/stats')} />
          <IconButton icon="settings" label="Settings" onPress={() => router.push('/settings')} />
        </>
      }
    >
      <Text color="textMuted">{formatLocalDate(today, 'EEEE, d MMMM')}</Text>
      {(dueError || habitDaysError || planError || weekError) && <LoadError onRetry={refreshData} />}
      {reminder?.overdue && backup && (
        <Banner
          tone="warning"
          text={`Backup is overdue. ${describeOverdue(backup.lastVerifiedAt)}`}
          action={<Button kind="ghost" title="Open backup" onPress={() => router.push('/backup')} />}
        />
      )}
      <Card>
        <Text variant="bodySmall" color="textMuted">
          Habits this week
        </Text>
        <Text variant="heading">
          {weekError && !week
            ? 'Not available'
            : week?.ratio == null
              ? 'Nothing scheduled yet'
              : `${week.done} of ${week.scheduled} done`}
        </Text>
        <ProgressBar value={week?.ratio ?? null} label="Habits this week" />
      </Card>
      <ChipRow>
        <Chip
          icon="plus"
          label="Task"
          hint="New task for today"
          onPress={() => router.push(`/task/new?due=${today}`)}
        />
        <Chip icon="plus" label="Note" hint="New note" onPress={() => router.push('/note/new')} />
        <Chip
          icon="plus"
          label="Plan"
          hint="New planner item for today"
          onPress={() => router.push(`/planner/new?date=${today}`)}
        />
        <Chip icon="check" label="Check in" hint="Habit check-in" onPress={() => router.push('/habits')} />
      </ChipRow>
      <Section title="Tasks">
        <Rows
          empty="Nothing due today."
          items={
            due &&
            [...due.overdue, ...due.dueToday].map((t) => ({
              key: t.id,
              row: <TaskRow task={t} today={today} />,
            }))
          }
        />
      </Section>
      <Section title="Habits">
        <Rows
          empty="No habits scheduled today."
          items={habitDays
            ?.filter((d) => d.scheduled)
            .map((d) => ({ key: d.habit.id, row: <HabitCheckRow day={d} date={today} /> }))}
        />
      </Section>
      <Section title="Planner">
        <Rows
          empty="Nothing planned today."
          items={plan?.map((o) => ({
            key: o.item.id,
            row: <PlannerRow occurrence={o} onPress={() => setOpen(o)} />,
          }))}
        />
      </Section>
      {open && <OccurrenceSheet occurrence={open} onClose={() => setOpen(null)} />}
    </Screen>
  );
}
