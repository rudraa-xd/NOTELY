import { router } from 'expo-router';
import { useState } from 'react';
import type { PlannerOccurrence } from '@/core/contracts';
import { useAction, usePreference, useServices } from '@/core/services';
import { addDays, formatLocalDate } from '@/core/time';
import { BottomSheet, Button, describeWeekdays, DestructiveConfirmDialog, Text } from '@/design-system';
import { describeTime } from './planner-row';

export function OccurrenceSheet({
  occurrence: o,
  onClose,
}: {
  occurrence: PlannerOccurrence;
  onClose: () => void;
}) {
  const { planner } = useServices();
  const act = useAction();
  const weekStart = usePreference('week.startDay');
  const [confirm, setConfirm] = useState<'end' | 'delete' | null>(null);
  const { item, date } = o;
  const rule = item.recurrence;
  const day = formatLocalDate(date, 'EEEE d MMMM');
  const run = (work: Promise<{ ok: boolean }>) => void work.then(onClose);

  if (confirm === 'delete')
    return (
      <DestructiveConfirmDialog
        title={`Delete “${item.title}”?`}
        body={
          rule.type === 'weekly'
            ? 'Every occurrence and its completion history will be removed. To keep the history, stop repeating instead.'
            : 'This item will be removed from the planner.'
        }
        confirmLabel="Delete"
        onCancel={() => setConfirm(null)}
        onConfirm={() => run(act(planner.delete(item.id)))}
      />
    );
  if (confirm === 'end')
    return (
      <DestructiveConfirmDialog
        title="Stop repeating?"
        body={`${day} will be the last day. Earlier days and their history stay.`}
        confirmLabel="Stop after this day"
        onCancel={() => setConfirm(null)}
        onConfirm={() => run(act(planner.endRecurrence(item.id, date)))}
      />
    );
  return (
    <BottomSheet title={item.title} onClose={onClose}>
      <Text color="textMuted">{`${day} · ${describeTime(item.startMinute, item.durationMinutes)}`}</Text>
      {rule.type === 'weekly' && (
        <Text variant="bodySmall" color="textMuted">
          {[
            describeWeekdays(rule.weekdays, weekStart),
            rule.intervalWeeks > 1 && `every ${rule.intervalWeeks} weeks`,
            rule.endDate && `until ${formatLocalDate(rule.endDate, 'd MMM yyyy')}`,
          ]
            .filter(Boolean)
            .join(', ')}
        </Text>
      )}
      {!!item.details && <Text>{item.details}</Text>}
      <Button
        title={o.completed ? 'Mark as not done' : 'Mark as done'}
        onPress={() => run(act(planner.setOccurrenceCompleted(item.id, date, !o.completed)))}
      />
      <Button
        kind="secondary"
        title="Edit"
        onPress={() => {
          onClose();
          router.push(`/planner/${item.id}?date=${date}`);
        }}
      />
      {rule.type === 'weekly' && (
        <>
          <Button
            kind="secondary"
            title="Skip this day"
            disabled={o.completed}
            onPress={() => run(act(planner.skipOccurrence(item.id, date, true)))}
          />
          {(rule.endDate === null || rule.endDate >= addDays(date, 1)) && (
            <Button
              kind="secondary"
              title="Stop repeating after this day"
              onPress={() => setConfirm('end')}
            />
          )}
        </>
      )}
      <Button kind="dangerQuiet" icon="trash-2" title="Delete" onPress={() => setConfirm('delete')} />
    </BottomSheet>
  );
}
