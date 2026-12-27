import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import type { PlannerItem, PlannerItemInput, PlannerKind } from '@/core/contracts';
import { describeError, useAction, usePreference, useQuery, useServices, useToday } from '@/core/services';
import { weekdayIndex } from '@/core/time';
import {
  Banner,
  Button,
  Chip,
  ChipRow,
  DateField,
  Screen,
  Section,
  SegmentedControl,
  SwitchRow,
  Text,
  TextField,
  TimeField,
  WeekdayPicker,
} from '@/design-system';

const KINDS = [
  { value: 'activity', label: 'Activity' },
  { value: 'task', label: 'Task' },
] as const;
const INTERVALS = [1, 2, 3, 4].map((n) => ({
  value: n as 1 | 2 | 3 | 4,
  label: n === 1 ? 'Weekly' : `${n} weeks`,
}));
const DURATIONS = [15, 30, 45, 60, 90, 120];

export function PlannerEditor({ id, date }: { id?: string; date?: string }) {
  const { planner } = useServices();
  const act = useAction();
  const today = useToday();
  const weekStart = usePreference('week.startDay');
  const day = date ?? today;
  const { data: item, error } = useQuery<PlannerItem | null>(async () => {
    if (!id) return { ok: true, value: null };
    const r = await planner.getRange(day, day);
    if (!r.ok) return r;
    const found = r.value.find((o) => o.item.id === id);
    return found ? { ok: true, value: found.item } : { ok: false, error: { code: 'NOT_FOUND', message: '' } };
  }, [id, day]);

  const [form, setForm] = useState({
    title: '',
    details: '',
    kind: 'activity' as PlannerKind,
    startMinute: null as number | null,
    durationMinutes: null as number | null,
    repeats: false,
    start: day,
    weekdays: 1 << weekdayIndex(day),
    intervalWeeks: 1 as 1 | 2 | 3 | 4,
    endDate: null as string | null,
  });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const [loaded, setLoaded] = useState(!id);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!item || loaded) return;
    const r = item.recurrence;
    setForm((f) => ({
      ...f,
      title: item.title,
      details: item.details ?? '',
      kind: item.kind,
      startMinute: item.startMinute,
      durationMinutes: item.durationMinutes,
      repeats: r.type === 'weekly',
      start: r.type === 'weekly' ? r.anchorDate : r.oneOffDate,
      ...(r.type === 'weekly'
        ? { weekdays: r.weekdays, intervalWeeks: r.intervalWeeks, endDate: r.endDate }
        : { weekdays: 1 << weekdayIndex(r.oneOffDate) }),
    }));
    setLoaded(true);
  }, [item, loaded]);
  const badEnd = form.repeats && form.endDate !== null && form.endDate < form.start;

  async function save() {
    setBusy(true);
    const input: PlannerItemInput = {
      kind: form.kind,
      title: form.title.trim(),
      details: form.details.trim() || null,
      startMinute: form.startMinute,
      durationMinutes: form.durationMinutes,
      recurrence: form.repeats
        ? {
            type: 'weekly',
            weekdays: form.weekdays,
            intervalWeeks: form.intervalWeeks,
            anchorDate: form.start,
            endDate: form.endDate,
          }
        : { type: 'none', oneOffDate: form.start },
    };
    const r = await act(id ? planner.update(id, input) : planner.create(input));
    setBusy(false);
    if (r.ok) router.back();
  }
  return (
    <Screen
      title={id ? 'Edit planner item' : 'New planner item'}
      onBack={() => router.back()}
      footer={
        <Button
          title="Save"
          busy={busy}
          disabled={!loaded || !form.title.trim() || badEnd || (form.repeats && form.weekdays === 0)}
          onPress={() => void save()}
        />
      }
    >
      {error && <Banner tone="danger" text={describeError(error)} />}
      <TextField
        label="Title"
        value={form.title}
        onChangeText={(title) => set({ title })}
        maxLength={200}
        autoFocus={!id}
      />
      <SegmentedControl label="Type" value={form.kind} options={KINDS} onChange={(kind) => set({ kind })} />
      <DateField
        label={form.repeats ? 'Starts' : 'Date'}
        value={form.start}
        onChange={(d) => d && set({ start: d })}
        today={today}
        weekStart={weekStart}
      />
      <TimeField label="Time" value={form.startMinute} onChange={(startMinute) => set({ startMinute })} />
      <Section title="Length">
        <ChipRow>
          <Chip
            label="Not set"
            selected={form.durationMinutes === null}
            onPress={() => set({ durationMinutes: null })}
          />
          {[...new Set([...DURATIONS, ...(form.durationMinutes ? [form.durationMinutes] : [])])]
            .sort((a, b) => a - b)
            .map((m) => (
              <Chip
                key={m}
                label={`${m} min`}
                selected={form.durationMinutes === m}
                onPress={() => set({ durationMinutes: m })}
              />
            ))}
        </ChipRow>
      </Section>
      <SwitchRow label="Repeats" value={form.repeats} onChange={(repeats) => set({ repeats })} />
      {form.repeats && (
        <Section title="Repeat on">
          <WeekdayPicker
            value={form.weekdays}
            weekStart={weekStart}
            onChange={(weekdays) => set({ weekdays })}
          />
          <SegmentedControl
            label="Repeat every"
            value={form.intervalWeeks}
            options={INTERVALS}
            onChange={(intervalWeeks) => set({ intervalWeeks })}
          />
          <DateField
            label="Ends"
            emptyLabel="Never"
            value={form.endDate}
            min={form.start}
            onChange={(endDate) => set({ endDate })}
            today={today}
            weekStart={weekStart}
          />
          {badEnd && (
            <Text variant="bodySmall" color="danger">
              The end date is before the start date.
            </Text>
          )}
          {id && (
            <Text variant="bodySmall" color="textMuted">
              Days you already completed stay in your history.
            </Text>
          )}
        </Section>
      )}
      <TextField
        label="Details"
        multiline
        value={form.details}
        onChangeText={(details) => set({ details })}
      />
    </Screen>
  );
}
