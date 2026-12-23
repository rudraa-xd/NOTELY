import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { HabitDay } from '@/core/contracts';
import { useQuery, useServices, useToday } from '@/core/services';
import { addDays, eachDay, formatLocalDate } from '@/core/time';
import { Button, Divider, EmptyState, Fab, Screen, Section, WeekStrip } from '@/design-system';
import { HabitCheckRow } from './habit-check-row';

const Rows = ({ days, date }: { days: HabitDay[]; date: string }) => (
  <View>
    {days.map((d, i) => (
      <View key={d.habit.id}>
        {i > 0 && <Divider />}
        <HabitCheckRow day={d} date={date} />
      </View>
    ))}
  </View>
);

export function HabitsScreen() {
  const { habits } = useServices();
  const today = useToday();
  const [picked, setPicked] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const date = picked ?? today;
  const { data } = useQuery(() => habits.listForDate(date, { includeArchived: true }), [date]);
  const archived = data?.filter((d) => d.habit.archivedOn !== null && date >= d.habit.archivedOn) ?? [];
  const active = data?.filter((d) => !archived.includes(d)) ?? [];
  const due = active.filter((d) => d.scheduled);
  const other = active.filter((d) => !d.scheduled);
  return (
    <Screen
      root
      title="Habits"
      floating={<Fab label="New habit" onPress={() => router.push('/habit/new')} />}
    >
      <WeekStrip
        dates={eachDay(addDays(today, -6), today)}
        selected={date}
        today={today}
        onSelect={setPicked}
      />
      {data && active.length === 0 && (
        <EmptyState
          icon="repeat"
          title="No habits yet"
          body="Pick something small and the days you want to do it."
          action={<Button title="Add a habit" onPress={() => router.push('/habit/new')} />}
        />
      )}
      {due.length > 0 && (
        <Section title={date === today ? 'Today' : formatLocalDate(date, 'EEEE d MMMM')}>
          <Rows days={due} date={date} />
        </Section>
      )}
      {other.length > 0 && (
        <Section title="Not scheduled">
          <Rows days={other} date={date} />
        </Section>
      )}
      {archived.length > 0 && (
        <>
          <Button
            kind="ghost"
            title={showArchived ? 'Hide archived' : `Show archived (${archived.length})`}
            onPress={() => setShowArchived(!showArchived)}
          />
          {showArchived && <Rows days={archived} date={date} />}
        </>
      )}
    </Screen>
  );
}
