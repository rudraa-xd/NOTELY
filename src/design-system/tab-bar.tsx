import { useState } from 'react';
import { Animated, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, Text, useKeyboardShown, type IconName } from './layout';
import { useSlide } from './motion';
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
  const position = useSlide(index);
  const item = width / items.length;
  if (keyboard) return null;
  return (
    <View
      style={{
        backgroundColor: colors.bg,
        paddingTop: space.s1,
        paddingBottom: insets.bottom + space.s2,
        paddingLeft: insets.left + space.s3,
        paddingRight: insets.right + space.s3,
      }}
    >
      <View style={[glass(colors), { borderRadius: radius.xl, padding: space.s1 }]}>
        <View
          accessibilityRole="tablist"
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          style={{ flexDirection: 'row' }}
        >
          {width > 0 && (
            <Animated.View
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: 0,
                width: item,
                borderRadius: radius.xl - space.s1,
                borderWidth: 1,
                borderColor: colors.glassBorder,
                backgroundColor: colors.accentGlass,
                transform: [{ translateX: Animated.multiply(position, item) }],
              }}
            />
          )}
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
