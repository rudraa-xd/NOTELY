import { View } from 'react-native';
import { useQuery, useServices } from '@/core/services';
import { addDays } from '@/core/time';
import { radius, useTheme } from '@/design-system';

/** The seven days up to `date`: filled is done, a ring is scheduled and not done, a speck is neither. */
export function WeekDots({ id, date }: { id: string; date: string }) {
  const { habits } = useServices();
  const { colors } = useTheme();
  const { data } = useQuery(() => habits.getHistory(id, { from: addDays(date, -6), to: date }), [id, date]);
  if (!data) return null;
  const scheduled = data.filter((d) => d.scheduled);
  const done = scheduled.filter((d) => d.checked).length;
  return (
    <View
      accessible
      accessibilityLabel={`Last 7 days: ${done} of ${scheduled.length} done`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}
    >
      {data.map((d) => {
        const size = d.checked || d.scheduled ? 8 : 3;
        return (
          <View key={d.date} style={{ width: 8, alignItems: 'center' }}>
            <View
              style={{
                width: size,
                height: size,
                borderRadius: radius.pill,
                borderWidth: d.scheduled && !d.checked ? 1 : 0,
                borderColor: colors.textMuted,
                backgroundColor: d.checked ? colors.primary : d.scheduled ? 'transparent' : colors.border,
              }}
            />
          </View>
        );
      })}
    </View>
  );
}
