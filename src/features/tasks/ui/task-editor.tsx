import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import type { Priority } from '@/core/contracts';
import { describeError, useAction, usePreference, useQuery, useServices, useToday } from '@/core/services';
import {
  Banner,
  Button,
  DateField,
  DestructiveConfirmDialog,
  IconButton,
  Screen,
  SegmentedControl,
  SwitchRow,
  TextField,
} from '@/design-system';
import { PRIORITIES } from './task-row';

export function TaskEditor({ id, dueDate }: { id?: string; dueDate?: string }) {
  const { tasks } = useServices();
  const act = useAction();
  const today = useToday();
  const weekStart = usePreference('week.startDay');
  const [form, setForm] = useState({
    title: '',
    details: '',
    priority: 1 as Priority,
    dueDate: dueDate ?? (null as string | null),
  });
  const [loaded, setLoaded] = useState(!id);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const { data: task, error } = useQuery(
    () => (id ? tasks.get(id) : Promise.resolve({ ok: true as const, value: null })),
    [id],
  );
  useEffect(() => {
    if (!task || loaded) return;
    setForm({
      title: task.title,
      details: task.details ?? '',
      priority: task.priority,
      dueDate: task.dueDate,
    });
    setLoaded(true);
  }, [task, loaded]);

  async function save() {
    setBusy(true);
    const input = { ...form, title: form.title.trim(), details: form.details.trim() || null };
    const r = await act(id ? tasks.update(id, input) : tasks.create(input));
    setBusy(false);
    if (r.ok) router.back();
  }
  async function remove() {
    setConfirm(false);
    if (id && (await act(tasks.delete(id))).ok) router.back();
  }
  return (
    <Screen
      title={id ? 'Edit task' : 'New task'}
      onBack={() => router.back()}
      actions={id && <IconButton icon="trash-2" label="Delete task" onPress={() => setConfirm(true)} />}
      footer={
        <Button
          title="Save"
          busy={busy}
          disabled={!loaded || !form.title.trim()}
          onPress={() => void save()}
        />
      }
    >
      {error && <Banner tone="danger" text={describeError(error)} />}
      <TextField
        label="Title"
        value={form.title}
        onChangeText={(title) => setForm((f) => ({ ...f, title }))}
        maxLength={500}
        autoFocus={!id}
        returnKeyType="done"
      />
      <DateField
        label="Due date"
        emptyLabel="No date"
        value={form.dueDate}
        onChange={(d) => setForm((f) => ({ ...f, dueDate: d }))}
        today={today}
        weekStart={weekStart}
      />
      <SegmentedControl
        label="Priority"
        value={form.priority}
        options={PRIORITIES}
        onChange={(priority) => setForm((f) => ({ ...f, priority }))}
      />
      <TextField
        label="Details"
        multiline
        value={form.details}
        onChangeText={(details) => setForm((f) => ({ ...f, details }))}
      />
      {task && (
        <SwitchRow
          label="Completed"
          value={task.completedAt !== null}
          onChange={(v) => void act(tasks.setCompleted(task.id, v))}
        />
      )}
      {confirm && (
        <DestructiveConfirmDialog
          title="Delete this task?"
          body="It will be removed from this device, including from your completed history."
          confirmLabel="Delete task"
          onConfirm={() => void remove()}
          onCancel={() => setConfirm(false)}
        />
      )}
    </Screen>
  );
}
