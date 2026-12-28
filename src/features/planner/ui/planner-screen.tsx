import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { create } from 'zustand';
import type { PlannerOccurrence } from '@/core/contracts';
import { refreshData, usePreference, useQuery, useServices, useToday } from '@/core/services';
import { addDays, formatLocalDate } from '@/core/time';
import {
  Button,
  Chip,
  Divider,
  Fab,
  IconButton,
  Screen,
  Section,
  space,
  Text,
  WeekStrip,
  LoadError,
  Panel,
} from '@/design-system';
import { OccurrenceSheet } from './occurrence-sheet';
import { PlannerRow } from './planner-row';

/** Null follows today, so the planner is on the current week after midnight and after a restart. */
const useSelectedDay = create<{ day: string | null; setDay: (d: string | null) => void }>((set) => ({
  day: null,
  setDay: (day) => set({ day }),
}));

export function PlannerScreen() {
  const { planner, time } = useServices();
  const today = useToday();
  const weekStart = usePreference('week.startDay');
  const { day, setDay } = useSelectedDay();
  const [wholeWeek, setWholeWeek] = useState(true);
  const [open, setOpen] = useState<PlannerOccurrence | null>(null);
  const selected = day ?? today;
  const week = time.weekDates(selected, weekStart);
  const from = week[0] ?? selected;
  const to = week[6] ?? selected;
  const { data, error } = useQuery(() => planner.getRange(from, to), [from, to]);
  const on = (d: string) => data?.filter((o) => o.date === d) ?? [];
  return (
    <Screen
      root
      title="Planner"
      floating={<Fab label="New planner item" onPress={() => router.push(`/planner/new?date=${selected}`)} />}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text variant="heading" style={{ flex: 1 }} accessibilityLiveRegion="polite">
          {`${formatLocalDate(from, 'd MMM')} to ${formatLocalDate(to, 'd MMM')}`}
        </Text>
        {!week.includes(today) && <Chip label="This week" onPress={() => setDay(null)} />}
        <IconButton icon="chevron-left" label="Previous week" onPress={() => setDay(addDays(selected, -7))} />
        <IconButton icon="chevron-right" label="Next week" onPress={() => setDay(addDays(selected, 7))} />
      </View>
      <WeekStrip
        dates={week}
        selected={selected}
        today={today}
        marked={(d) => on(d).length > 0}
        onSelect={(d) => {
          setDay(d);
          setWholeWeek(false);
        }}
      />
      {error && <LoadError onRetry={refreshData} />}
      {(wholeWeek ? week : [selected]).map((d) => {
        const items = on(d);
        const title = d === today ? 'Today' : formatLocalDate(d, 'EEEE d MMM');
        // An empty day takes one line, so the rest of the week stays in view.
        if (data && items.length === 0)
          return (
            <View key={d} style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.s3 }}>
              <Text accessibilityRole="header" style={{ flexGrow: 1 }}>
                {title}
              </Text>
              <Text variant="bodySmall" color="textMuted">
                Nothing planned
              </Text>
            </View>
          );
        return (
          <Section key={d} title={title}>
            <Panel>
              {items.map((o, i) => (
                <View key={o.item.id}>
                  {i > 0 && <Divider />}
                  <PlannerRow occurrence={o} onPress={() => setOpen(o)} />
                </View>
              ))}
            </Panel>
          </Section>
        );
      })}
      <Button
        kind="ghost"
        title={wholeWeek ? 'Show one day' : 'Show the whole week'}
        onPress={() => setWholeWeek(!wholeWeek)}
      />
      {open && <OccurrenceSheet occurrence={open} onClose={() => setOpen(null)} />}
    </Screen>
  );
}
