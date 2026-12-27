import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { Consistency } from '@/core/contracts';
import { refreshData, usePreference, useQuery, useServices, useToday } from '@/core/services';
import { addDays, addMonthsToDate, formatLocalDate, monthEnd, monthStart } from '@/core/time';
import {
  Button,
  Card,
  Divider,
  EmptyState,
  ListItem,
  ProgressBar,
  radius,
  Screen,
  Section,
  SegmentedControl,
  space,
  Text,
  useTheme,
  LoadError,
} from '@/design-system';

const RANGES = [
  { value: 7, label: '7 days' },
  { value: 30, label: '30 days' },
] as const;
const WEEKS = 8;
/** Percent of the chart a full bar takes, leaving room for its number. */
const BAR_MAX = 80;
const MONTHS = 6;
const percent = (c: Consistency) =>
  c.ratio === null ? 'Nothing scheduled' : `${Math.round(c.ratio * 100)}%`;

/** Newest first. Empty periods before the first scheduled habit are left out. */
function Buckets({ rows: all }: { rows: { label: string; value: Consistency }[] }) {
  const rows = all.slice(0, Math.max(1, all.findLastIndex((r) => r.value.scheduled > 0) + 1));
  return (
    <Card>
      {rows.map((r) => (
        <View key={r.label} style={{ gap: space.s1 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
            <Text variant="bodySmall">{r.label}</Text>
            <Text variant="bodySmall" color="textMuted">
              {r.value.ratio === null
                ? percent(r.value)
                : `${percent(r.value)} (${r.value.done} of ${r.value.scheduled})`}
            </Text>
          </View>
          <ProgressBar value={r.value.ratio} label={`Habit consistency, ${r.label}`} />
        </View>
      ))}
    </Card>
  );
}

export function StatsScreen() {
  const { stats, habits } = useServices();
  const { colors } = useTheme();
  const today = useToday();
  const weekStart = usePreference('week.startDay');
  const [days, setDays] = useState<7 | 30>(7);
  const { data: daily, error: dailyError } = useQuery(
    () => stats.dailyCompletion({ from: addDays(today, 1 - days), to: today }),
    [days, today],
  );
  const { data: weeks, error: weeksError } = useQuery(
    () => stats.habitConsistency({ from: addDays(today, -7 * (WEEKS - 1)), to: today }, 'week'),
    [today, weekStart],
  );
  const { data: months, error: monthsError } = useQuery(
    () =>
      stats.habitConsistency(
        { from: monthStart(addMonthsToDate(monthStart(today), 1 - MONTHS)), to: monthEnd(today) },
        'month',
      ),
    [today],
  );
  const { data: streaks, error: streaksError } = useQuery(() => stats.habitStreaks(), []);
  const { data: habitDays } = useQuery(() => habits.listForDate(today, { includeArchived: true }), [today]);
  const names = new Map(habitDays?.map((d) => [d.habit.id, d.habit.name]));

  const total = (d: { tasks: number; planner: number; habits: number }) => d.tasks + d.planner + d.habits;
  const max = Math.max(1, ...(daily?.map(total) ?? []));
  const sum = daily?.reduce(
    (a, d) => ({ tasks: a.tasks + d.tasks, planner: a.planner + d.planner, habits: a.habits + d.habits }),
    { tasks: 0, planner: 0, habits: 0 },
  );
  return (
    <Screen title="Statistics" onBack={() => router.back()}>
      {(dailyError || weeksError || monthsError || streaksError) && <LoadError onRetry={refreshData} />}
      <Section title="Completed each day">
        <SegmentedControl label="Range" hideLabel value={days} options={RANGES} onChange={setDays} />
        <Card>
          <Text variant="bodySmall" color="textMuted">
            {days === 7
              ? 'Tasks, habits and planner items completed'
              : `Items completed per day. Most in one day: ${Math.max(0, ...(daily?.map(total) ?? []))}`}
          </Text>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'flex-end',
              height: 120,
              gap: days === 7 ? space.s2 : 2,
            }}
          >
            {daily?.map((d) => (
              <View
                key={d.date}
                accessible
                accessibilityLabel={`${formatLocalDate(d.date, 'd MMMM')}: ${total(d)} completed`}
                style={{ flex: 1, height: '100%', justifyContent: 'flex-end' }}
              >
                {days === 7 && (
                  <Text variant="caption" style={{ textAlign: 'center' }} maxFontSizeMultiplier={1.3}>
                    {total(d)}
                  </Text>
                )}
                <View
                  style={{
                    height: `${Math.max(total(d) === 0 ? 2 : 6, (total(d) / max) * BAR_MAX)}%`,
                    borderTopLeftRadius: days === 7 ? radius.sm : 2,
                    borderTopRightRadius: days === 7 ? radius.sm : 2,
                    backgroundColor: total(d) === 0 ? colors.border : colors.primary,
                  }}
                />
              </View>
            ))}
          </View>
          {days === 7 ? (
            <View style={{ flexDirection: 'row', gap: space.s2 }}>
              {daily?.map((d) => (
                <Text
                  key={d.date}
                  variant="caption"
                  color="textMuted"
                  maxFontSizeMultiplier={1.3}
                  style={{ flex: 1, textAlign: 'center' }}
                >
                  {formatLocalDate(d.date, 'EEE')}
                </Text>
              ))}
            </View>
          ) : (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text variant="caption" color="textMuted">
                {formatLocalDate(addDays(today, 1 - days), 'd MMM')}
              </Text>
              <Text variant="caption" color="textMuted">
                Today
              </Text>
            </View>
          )}
          {sum && (
            <Text variant="bodySmall">{`Tasks: ${sum.tasks} · Habits: ${sum.habits} · Planner: ${sum.planner}`}</Text>
          )}
        </Card>
      </Section>
      <Section title="Habits by week">
        <Buckets
          rows={(weeks ?? [])
            .slice()
            .reverse()
            .map((w) => ({
              label: `${formatLocalDate(w.bucket.start, 'd MMM')} to ${formatLocalDate(w.bucket.end, 'd MMM')}`,
              value: w,
            }))}
        />
      </Section>
      <Section title="Habits by month">
        <Buckets
          rows={(months ?? [])
            .slice()
            .reverse()
            .map((m) => ({ label: formatLocalDate(m.bucket.start, 'MMMM yyyy'), value: m }))}
        />
      </Section>
      <Section title="Streaks">
        {streaks?.length === 0 && (
          <EmptyState
            icon="bar-chart-2"
            title="No habits yet"
            body="Streaks appear once you check in."
            action={<Button title="Add a habit" onPress={() => router.push('/habit/new')} />}
          />
        )}
        <View>
          {streaks?.map((s, i) => (
            <View key={s.habitId}>
              {i > 0 && <Divider />}
              <ListItem
                title={names.get(s.habitId) ?? 'Habit'}
                subtitle={`Current ${s.current} · Longest ${s.longest}`}
                onPress={() => router.push(`/habit/${s.habitId}`)}
              />
            </View>
          ))}
        </View>
      </Section>
    </Screen>
  );
}
