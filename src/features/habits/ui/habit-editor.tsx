import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { describeError, useAction, usePreference, useServices, useToday } from '@/core/services';
import {
  Banner,
  Button,
  Chip,
  ChipRow,
  DateField,
  Screen,
  Section,
  Text,
  TextField,
  WeekdayPicker,
} from '@/design-system';
import { useHabit } from './use-habit';

const PRESETS = [
  { label: 'Every day', mask: 127 },
  { label: 'Weekdays', mask: 31 },
  { label: 'Weekends', mask: 96 },
];

export function HabitEditor({ id }: { id?: string }) {
  const { habits } = useServices();
  const act = useAction();
  const today = useToday();
  const weekStart = usePreference('week.startDay');
  const { data, error } = useHabit(id);
  const [form, setForm] = useState({ name: '', description: '', weekdays: 127, startDate: today });
  const [loaded, setLoaded] = useState(!id);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!data || loaded) return;
    setForm({
      name: data.habit.name,
      description: data.habit.description ?? '',
      weekdays: data.weekdays || 127,
      startDate: data.habit.startDate,
    });
    setLoaded(true);
  }, [data, loaded]);

  async function save() {
    setBusy(true);
    const text = { name: form.name.trim(), description: form.description.trim() || null };
    let ok: boolean;
    if (!id)
      ok = (await act(habits.create({ ...text, weekdays: form.weekdays, startDate: form.startDate }))).ok;
    else {
      ok = (await act(habits.update(id, text))).ok;
      if (ok && data && data.weekdays !== form.weekdays) {
        const from = data.habit.startDate > today ? data.habit.startDate : today;
        ok = (await act(habits.changeSchedule(id, form.weekdays, from))).ok;
      }
    }
    setBusy(false);
    if (ok) router.back();
  }
  return (
    <Screen
      title={id ? 'Edit habit' : 'New habit'}
      onBack={() => router.back()}
      footer={
        <Button
          title="Save"
          busy={busy}
          disabled={!loaded || !form.name.trim() || form.weekdays === 0}
          onPress={() => void save()}
        />
      }
    >
      {error && <Banner tone="danger" text={describeError(error)} />}
      <TextField
        label="Name"
        value={form.name}
        onChangeText={(name) => setForm((f) => ({ ...f, name }))}
        maxLength={200}
        autoFocus={!id}
      />
      <Section title="Days">
        <ChipRow>
          {PRESETS.map((p) => (
            <Chip
              key={p.mask}
              label={p.label}
              selected={form.weekdays === p.mask}
              onPress={() => setForm((f) => ({ ...f, weekdays: p.mask }))}
            />
          ))}
        </ChipRow>
        <WeekdayPicker
          value={form.weekdays}
          weekStart={weekStart}
          onChange={(weekdays) => setForm((f) => ({ ...f, weekdays }))}
        />
        {form.weekdays === 0 && (
          <Text variant="bodySmall" color="danger">
            Choose at least one day.
          </Text>
        )}
        {id && (
          <Text variant="bodySmall" color="textMuted">
            New days apply from today. Your past record stays as it was.
          </Text>
        )}
      </Section>
      {!id && (
        <DateField
          label="Starts"
          value={form.startDate}
          onChange={(d) => d && setForm((f) => ({ ...f, startDate: d }))}
          today={today}
          weekStart={weekStart}
        />
      )}
      <TextField
        label="Description"
        multiline
        value={form.description}
        onChangeText={(description) => setForm((f) => ({ ...f, description }))}
      />
    </Screen>
  );
}
