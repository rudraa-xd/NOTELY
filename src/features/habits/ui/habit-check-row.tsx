import { router } from 'expo-router';
import type { HabitDay } from '@/core/contracts';
import { useAction, useServices } from '@/core/services';
import { Checkbox, ListItem } from '@/design-system';
import { WeekDots } from './week-dots';

export const describeStreak = (n: number) => (n === 0 ? 'No streak yet' : `${n} in a row`);

export function HabitCheckRow({ day, date }: { day: HabitDay; date: string }) {
  const { habits } = useServices();
  const act = useAction();
  const { archived } = day;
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
      trailing={archived ? undefined : <WeekDots id={day.habit.id} date={date} />}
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
