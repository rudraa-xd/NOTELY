import { router } from 'expo-router';
import type { HabitDay } from '@/core/contracts';
import { useAction, useServices } from '@/core/services';
import { Checkbox, ListItem } from '@/design-system';

export const describeStreak = (n: number) => (n === 0 ? 'No streak yet' : `${n} in a row`);

export function HabitCheckRow({ day, date }: { day: HabitDay; date: string }) {
  const { habits } = useServices();
  const act = useAction();
  const archived = day.habit.archivedOn !== null && date >= day.habit.archivedOn;
  return (
    <ListItem
      title={day.habit.name}
      subtitle={
        archived
          ? 'Archived'
          : day.scheduled
            ? describeStreak(day.currentStreak)
            : `Not scheduled · ${describeStreak(day.currentStreak)}`
      }
      onPress={() => router.push(`/habit/${day.habit.id}`)}
      leading={
        <Checkbox
          label={`${day.habit.name}, done`}
          checked={day.checked}
          disabled={archived || date < day.habit.startDate}
          onChange={(v) => void act(habits.setCheckin(day.habit.id, date, v))}
        />
      }
    />
  );
}
