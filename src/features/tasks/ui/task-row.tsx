import { router } from 'expo-router';
import type { Priority, Task } from '@/core/contracts';
import { useAction, useServices } from '@/core/services';
import { addDays, formatLocalDate } from '@/core/time';
import { Checkbox, ListItem, type Colors } from '@/design-system';

export const PRIORITIES: { value: Priority; label: string; color: keyof Colors }[] = [
  { value: 0, label: 'Low', color: 'priorityLow' },
  { value: 1, label: 'Medium', color: 'priorityMed' },
  { value: 2, label: 'High', color: 'priorityHigh' },
];

export function describeDue(due: string, today: string): string {
  if (due === today) return 'Today';
  if (due === addDays(today, 1)) return 'Tomorrow';
  if (due === addDays(today, -1)) return 'Yesterday';
  return formatLocalDate(due, due.slice(0, 4) === today.slice(0, 4) ? 'EEE d MMM' : 'd MMM yyyy');
}

export function TaskRow({ task, today }: { task: Task; today: string }) {
  const { tasks } = useServices();
  const act = useAction();
  const done = task.completedAt !== null;
  const overdue = !done && task.dueDate !== null && task.dueDate < today;
  // Medium is the default, so only the unusual priorities are worth a label.
  const priority = task.priority === 1 ? undefined : PRIORITIES[task.priority];
  const high = task.priority === 2 && !done;
  const details = [
    task.dueDate && `${overdue ? 'Overdue: ' : ''}${describeDue(task.dueDate, today)}`,
    priority && `${priority.label} priority`,
  ].filter(Boolean);
  return (
    <ListItem
      title={task.title}
      subtitle={details.join(' · ') || undefined}
      subtitleColor={overdue ? 'danger' : high ? 'priorityHigh' : 'textMuted'}
      strike={done}
      onPress={() => router.push(`/task/${task.id}`)}
      leading={
        <Checkbox
          round
          label={`${task.title}, completed`}
          checked={done}
          onChange={(v) => void act(tasks.setCompleted(task.id, v))}
        />
      }
    />
  );
}
