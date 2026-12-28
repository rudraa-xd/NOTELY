import { useState } from 'react';
import { Pressable, View } from 'react-native';
import type { LocalDate, WeekdayMask, WeekStart } from '@/core/contracts';
import {
  addDays,
  addMonthsToDate,
  formatLocalDate,
  formatMinuteOfDay,
  monthStart,
  startOfWeek,
  weekdayIndex,
} from '@/core/time';
import { Button, Chip, ChipRow } from './controls';
import { Icon, IconButton, Text } from './layout';
import { BottomSheet } from './overlays';
import { useTheme } from './theme';
import { radius, space, TOUCH } from './tokens';

const ANY_MONDAY = '2024-01-01';
const weekdayName = (i: number, pattern: 'EEEEEE' | 'EEEE') =>
  formatLocalDate(addDays(ANY_MONDAY, i), pattern);
/** Weekday indexes (Monday = 0) in display order. */
const order = (start: WeekStart) => {
  const first = weekdayIndex(startOfWeek(ANY_MONDAY, start));
  return Array.from({ length: 7 }, (_, i) => (first + i) % 7);
};

export function WeekdayPicker(p: {
  value: WeekdayMask;
  onChange: (m: WeekdayMask) => void;
  weekStart: WeekStart;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: space.s1 }}>
      {order(p.weekStart).map((i) => {
        const on = (p.value & (1 << i)) !== 0;
        return (
          <Pressable
            key={i}
            accessibilityRole="checkbox"
            accessibilityLabel={weekdayName(i, 'EEEE')}
            accessibilityState={{ checked: on }}
            onPress={() => p.onChange(p.value ^ (1 << i))}
            style={{
              flex: 1,
              height: TOUCH,
              borderRadius: radius.md,
              alignItems: 'center',
              justifyContent: 'center',
              borderWidth: 1,
              borderColor: colors.glassBorder,
              backgroundColor: on ? colors.primary : colors.surfaceAlt,
            }}
          >
            <Text variant="bodySmall" color={on ? 'onPrimary' : 'text'} maxFontSizeMultiplier={1.3}>
              {weekdayName(i, 'EEEEEE')}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function describeWeekdays(mask: WeekdayMask, start: WeekStart): string {
  if (mask === 127) return 'Every day';
  if (mask === 31) return 'Weekdays';
  if (mask === 96) return 'Weekends';
  return order(start)
    .filter((i) => mask & (1 << i))
    .map((i) => formatLocalDate(addDays(ANY_MONDAY, i), 'EEE'))
    .join(', ');
}

/** Seven days with a mark under those that have something. */
export function WeekStrip(p: {
  dates: LocalDate[];
  selected: LocalDate;
  today: LocalDate;
  marked?: (d: LocalDate) => boolean;
  onSelect: (d: LocalDate) => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row' }}>
      {p.dates.map((d) => {
        const selected = d === p.selected;
        const marked = p.marked?.(d) ?? false;
        return (
          <Pressable
            key={d}
            accessibilityRole="button"
            accessibilityLabel={`${formatLocalDate(d, 'EEEE d MMMM')}${d === p.today ? ', today' : ''}${marked ? ', has items' : ''}`}
            accessibilityState={{ selected }}
            onPress={() => p.onSelect(d)}
            style={{ flex: 1, alignItems: 'center', gap: 2, paddingVertical: space.s1 }}
          >
            <Text variant="caption" color="textMuted" maxFontSizeMultiplier={1.3}>
              {formatLocalDate(d, 'EEE')}
            </Text>
            <View
              style={{
                width: 38,
                height: 38,
                borderRadius: radius.pill,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: selected ? colors.primary : 'transparent',
                borderWidth: d === p.today && !selected ? 1 : 0,
                borderColor: colors.primary,
              }}
            >
              <Text color={selected ? 'onPrimary' : 'text'} maxFontSizeMultiplier={1.3}>
                {formatLocalDate(d, 'd')}
              </Text>
            </View>
            <View
              style={{
                width: 5,
                height: 5,
                borderRadius: 3,
                backgroundColor: marked ? colors.primary : 'transparent',
              }}
            />
          </Pressable>
        );
      })}
    </View>
  );
}

export function MonthGrid(p: {
  month: LocalDate;
  onMonth: (m: LocalDate) => void;
  weekStart: WeekStart;
  /** How a day looks and what it says; null days cannot be pressed. */
  day: (d: LocalDate) => {
    filled?: boolean;
    outlined?: boolean;
    muted?: boolean;
    status?: string;
    onPress?: () => void;
  };
}) {
  const { colors } = useTheme();
  const first = monthStart(p.month);
  const start = startOfWeek(first, p.weekStart);
  const next = addMonthsToDate(first, 1);
  const weeks: LocalDate[][] = [];
  for (let w = start; w < next; w = addDays(w, 7))
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(w, i)));
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text style={{ flex: 1, fontWeight: '600' }} accessibilityLiveRegion="polite">
          {formatLocalDate(first, 'MMMM yyyy')}
        </Text>
        <IconButton
          icon="chevron-left"
          label="Previous month"
          onPress={() => p.onMonth(addMonthsToDate(first, -1))}
        />
        <IconButton icon="chevron-right" label="Next month" onPress={() => p.onMonth(next)} />
      </View>
      <View style={{ flexDirection: 'row' }} importantForAccessibility="no-hide-descendants">
        {order(p.weekStart).map((i) => (
          <Text
            key={i}
            variant="caption"
            color="textMuted"
            maxFontSizeMultiplier={1.3}
            style={{ flex: 1, textAlign: 'center' }}
          >
            {weekdayName(i, 'EEEEEE')}
          </Text>
        ))}
      </View>
      {weeks.map((week) => (
        <View key={week[0]} style={{ flexDirection: 'row' }}>
          {week.map((d) => {
            if (d < first || d >= next) return <View key={d} style={{ flex: 1, height: TOUCH }} />;
            const v = p.day(d);
            return (
              <Pressable
                key={d}
                accessibilityRole="button"
                accessibilityLabel={[formatLocalDate(d, 'EEEE d MMMM'), v.status].filter(Boolean).join(', ')}
                accessibilityState={{ selected: !!v.filled, disabled: !v.onPress }}
                disabled={!v.onPress}
                onPress={v.onPress}
                style={{ flex: 1, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}
              >
                <View
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: radius.pill,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: v.filled ? colors.primary : 'transparent',
                    borderWidth: v.outlined ? 1 : 0,
                    borderColor: v.filled ? colors.primary : colors.textMuted,
                  }}
                >
                  <Text
                    variant="bodySmall"
                    maxFontSizeMultiplier={1.3}
                    color={v.filled ? 'onPrimary' : v.muted ? 'textMuted' : 'text'}
                  >
                    {formatLocalDate(d, 'd')}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const PickerRow = (p: { label: string; value: string; icon: 'calendar' | 'clock'; onPress: () => void }) => {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.s1 }}>
      <Text variant="bodySmall" color="textMuted">
        {p.label}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${p.label}: ${p.value}`}
        onPress={p.onPress}
        style={{
          minHeight: TOUCH,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.s2,
          paddingHorizontal: space.s3,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: colors.glassBorder,
          backgroundColor: colors.surfaceAlt,
        }}
      >
        <Icon name={p.icon} size={18} color="textMuted" />
        <Text>{p.value}</Text>
      </Pressable>
    </View>
  );
};

export function DateField(p: {
  label: string;
  value: LocalDate | null;
  onChange: (d: LocalDate | null) => void;
  today: LocalDate;
  weekStart: WeekStart;
  /** Shown for null and offered as a choice. Omit when a date is required. */
  emptyLabel?: string;
  min?: LocalDate;
}) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(p.value ?? p.today);
  const pick = (d: LocalDate | null) => {
    p.onChange(d);
    setOpen(false);
  };
  return (
    <>
      <PickerRow
        label={p.label}
        icon="calendar"
        value={p.value ? formatLocalDate(p.value, 'EEE d MMM yyyy') : (p.emptyLabel ?? 'Choose a date')}
        onPress={() => {
          setMonth(p.value ?? p.today);
          setOpen(true);
        }}
      />
      {open && (
        <BottomSheet title={p.label} onClose={() => setOpen(false)}>
          <ChipRow>
            <Chip label="Today" selected={p.value === p.today} onPress={() => pick(p.today)} />
            <Chip label="Tomorrow" onPress={() => pick(addDays(p.today, 1))} />
            <Chip label="In a week" onPress={() => pick(addDays(p.today, 7))} />
            {p.emptyLabel !== undefined && (
              <Chip label={p.emptyLabel} selected={p.value === null} onPress={() => pick(null)} />
            )}
          </ChipRow>
          <MonthGrid
            month={month}
            onMonth={setMonth}
            weekStart={p.weekStart}
            day={(d) => {
              const blocked = p.min !== undefined && d < p.min;
              return {
                filled: d === p.value,
                outlined: d === p.today,
                muted: blocked,
                ...(blocked ? {} : { onPress: () => pick(d) }),
              };
            }}
          />
        </BottomSheet>
      )}
    </>
  );
}

export function TimeField(p: {
  label: string;
  value: number | null;
  onChange: (minute: number | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const hour = p.value === null ? null : Math.floor(p.value / 60);
  const minute = p.value === null ? 0 : p.value % 60;
  return (
    <>
      <PickerRow
        label={p.label}
        icon="clock"
        value={p.value === null ? 'Any time' : formatMinuteOfDay(p.value)}
        onPress={() => setOpen(true)}
      />
      {open && (
        <BottomSheet title={p.label} onClose={() => setOpen(false)}>
          <Text variant="bodySmall" color="textMuted">
            Hour
          </Text>
          <ChipRow>
            {Array.from({ length: 24 }, (_, h) => (
              <Chip
                key={h}
                label={String(h).padStart(2, '0')}
                hint={`${h} hours`}
                selected={h === hour}
                onPress={() => p.onChange(h * 60 + minute)}
              />
            ))}
          </ChipRow>
          <Text variant="bodySmall" color="textMuted">
            Minutes
          </Text>
          <ChipRow>
            {Array.from({ length: 12 }, (_, i) => i * 5).map((m) => (
              <Chip
                key={m}
                label={String(m).padStart(2, '0')}
                hint={`${m} minutes`}
                selected={hour !== null && m === minute}
                onPress={() => p.onChange((hour ?? 9) * 60 + m)}
              />
            ))}
          </ChipRow>
          <Button
            title={p.value === null ? 'Close' : `Use ${formatMinuteOfDay(p.value)}`}
            onPress={() => setOpen(false)}
          />
          <Button
            kind="ghost"
            title="Any time"
            onPress={() => {
              p.onChange(null);
              setOpen(false);
            }}
          />
        </BottomSheet>
      )}
    </>
  );
}
