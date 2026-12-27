import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, Text, useKeyboardShown, type IconName } from './layout';
import { SlideThumb } from './motion';
import { useTheme } from './theme';
import { glass, radius, space } from './tokens';

export interface TabItem {
  key: string;
  title: string;
  icon: IconName;
  onPress: () => void;
  onLongPress: () => void;
}

/** A floating glass bar with a capsule that slides to the selected tab. Hidden while typing. */
export function GlassTabBar({ items, index }: { items: TabItem[]; index: number }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardShown();
  const [width, setWidth] = useState(0);
  const item = width / items.length;
  if (keyboard) return null;
  return (
    <View
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        paddingBottom: insets.bottom + space.s2,
        paddingLeft: insets.left + space.s3,
        paddingRight: insets.right + space.s3,
      }}
    >
      <View
        style={[glass(colors), { backgroundColor: colors.bar, borderRadius: radius.xl, padding: space.s1 }]}
      >
        <View
          accessibilityRole="tablist"
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          style={{ flexDirection: 'row' }}
        >
          {width > 0 && <SlideThumb index={index} width={item} corner={radius.xl - space.s1} />}
          {items.map((t, i) => {
            const selected = i === index;
            const color = selected ? 'primaryText' : 'textMuted';
            return (
              <Pressable
                key={t.key}
                accessibilityRole="tab"
                accessibilityLabel={t.title}
                accessibilityState={{ selected }}
                onPress={t.onPress}
                onLongPress={t.onLongPress}
                style={({ pressed }) => ({
                  flex: 1,
                  minHeight: 56,
                  alignItems: 'center',
                  justifyContent: 'center',
                  paddingVertical: space.s1,
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <Icon name={t.icon} color={color} />
                <Text
                  variant="caption"
                  color={color}
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.3}
                  style={selected && { fontWeight: '600' }}
                >
                  {t.title}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}
