import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import type { PlannerOccurrence } from '@/core/contracts';
import { refreshData, useQuery, useServices, useToday } from '@/core/services';
import { formatLocalDate } from '@/core/time';
import {
  BrandAccent,
  Banner,
  Button,
  Card,
  Divider,
  Icon,
  IconButton,
  ProgressBar,
  Screen,
  Section,
  Text,
  LoadError,
  space,
  type IconName,
} from '@/design-system';
import { describeOverdue } from '@/features/backup/ui/copy';
import { HabitCheckRow } from '@/features/habits/ui/habit-check-row';
import { OccurrenceSheet } from '@/features/planner/ui/occurrence-sheet';
import { PlannerRow } from '@/features/planner/ui/planner-row';
import { SearchAction } from '@/features/search/ui/search-action';
import { TaskRow } from '@/features/tasks/ui/task-row';

/** A section with nothing in it is left out, so an empty day stays quiet. */
function Rows({ title, items }: { title: string; items: { key: string; row: ReactNode }[] }) {
  if (items.length === 0) return null;
  return (
    <Section title={title}>
      {/* One glass panel for the whole section; the rows themselves stay plain. */}
      <Card style={{ paddingVertical: space.s1, gap: space.s0 }}>
        {items.map((x, i) => (
          <View key={x.key}>
            {i > 0 && <Divider />}
            {x.row}
          </View>
        ))}
      </Card>
    </Section>
  );
}

/** One of the four quick actions. The tiles wrap when large text needs the room. */
function ActionTile(p: { icon: IconName; label: string; hint: string; onPress: () => void }) {
  return (
    <Card
      label={p.hint}
      onPress={p.onPress}
      style={{ flexGrow: 1, flexBasis: 72, alignItems: 'center', paddingHorizontal: space.s1, gap: space.s1 }}
    >
      <Icon name={p.icon} color="primaryText" />
      <Text variant="bodySmall" style={{ textAlign: 'center' }}>
        {p.label}
      </Text>
    </Card>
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

  const taskItems = (due ? [...due.overdue, ...due.dueToday] : []).map((t) => ({
    key: t.id,
    row: <TaskRow task={t} today={today} />,
  }));
  const habitItems = (habitDays ?? [])
    .filter((d) => d.scheduled)
    .map((d) => ({ key: d.habit.id, row: <HabitCheckRow day={d} date={today} /> }));
  const planItems = (plan ?? []).map((o) => ({
    key: o.item.id,
    row: <PlannerRow occurrence={o} onPress={() => setOpen(o)} />,
  }));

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
      <View style={{ gap: space.s2 }}>
        <Text color="textMuted">{formatLocalDate(today, 'EEEE, d MMMM')}</Text>
        <BrandAccent />
      </View>
      {(dueError || habitDaysError || planError || weekError) && <LoadError onRetry={refreshData} />}
      {reminder?.overdue && backup && (
        <Banner
          tone="warning"
          text={`Backup is overdue. ${describeOverdue(backup.lastVerifiedAt)}`}
          action={<Button kind="ghost" title="Open backup" onPress={() => router.push('/backup')} />}
        />
      )}
      <Card style={{ padding: space.s5, gap: space.s3 }}>
        <Text variant="bodySmall" color="textMuted">
          Habits this week
        </Text>
        <Text variant={week?.ratio == null ? 'title' : 'display'}>
          {weekError && !week
            ? 'Not available'
            : week?.ratio == null
              ? 'Nothing scheduled yet'
              : `${week.done} of ${week.scheduled} done`}
        </Text>
        <ProgressBar value={week?.ratio ?? null} label="Habits this week" />
      </Card>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s2 }}>
        <ActionTile
          icon="plus"
          label="Task"
          hint="New task for today"
          onPress={() => router.push(`/task/new?due=${today}`)}
        />
        <ActionTile icon="plus" label="Note" hint="New note" onPress={() => router.push('/note/new')} />
        <ActionTile
          icon="plus"
          label="Plan"
          hint="New planner item for today"
          onPress={() => router.push(`/planner/new?date=${today}`)}
        />
        <ActionTile
          icon="check"
          label="Check in"
          hint="Habit check-in"
          onPress={() => router.push('/habits')}
        />
      </View>
      <Rows title="Tasks" items={taskItems} />
      <Rows title="Habits" items={habitItems} />
      <Rows title="Planner" items={planItems} />
      {due && habitDays && plan && taskItems.length + habitItems.length + planItems.length === 0 && (
        <Text color="textMuted">Nothing due, planned or scheduled today.</Text>
      )}
      {open && <OccurrenceSheet occurrence={open} onClose={() => setOpen(null)} />}
    </Screen>
  );
}
