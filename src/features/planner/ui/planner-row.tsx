import type { PlannerOccurrence } from '@/core/contracts';
import { useAction, useServices } from '@/core/services';
import { formatMinuteOfDay } from '@/core/time';
import { Checkbox, ListItem } from '@/design-system';

export function describeTime(start: number | null, duration: number | null): string {
  if (start === null) return duration ? `${duration} min` : 'Any time';
  if (!duration) return formatMinuteOfDay(start);
  const end = start + duration;
  return `${formatMinuteOfDay(start)} to ${formatMinuteOfDay(end % 1440)}${end >= 1440 ? ' (next day)' : ''}`;
}

export function PlannerRow({
  occurrence: o,
  onPress,
}: {
  occurrence: PlannerOccurrence;
  onPress: () => void;
}) {
  const { planner } = useServices();
  const act = useAction();
  return (
    <ListItem
      title={o.item.title}
      subtitle={[
        describeTime(o.item.startMinute, o.item.durationMinutes),
        o.item.kind === 'activity' && 'Activity',
        o.item.recurrence.type === 'weekly' && 'Repeats',
      ]
        .filter(Boolean)
        .join(' · ')}
      strike={o.completed}
      onPress={onPress}
      leading={
        <Checkbox
          round
          label={`${o.item.title}, completed`}
          checked={o.completed}
          onChange={(v) => void act(planner.setOccurrenceCompleted(o.item.id, o.date, v))}
        />
      }
    />
  );
}
