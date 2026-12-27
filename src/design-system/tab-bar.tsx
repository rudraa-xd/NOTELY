import { useRef, useState, type ComponentRef } from 'react';
import { PanResponder, Pressable, View } from 'react-native';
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

/** A sideways drag, not a scroll that wandered. */
export const isSideways = (dx: number, dy: number) => Math.abs(dx) > 24 && Math.abs(dx) > 2 * Math.abs(dy);

/** The tab a sideways swipe lands on: the neighbour on the side the finger pulls in, or the same one at an end. */
export const swipeTarget = (index: number, dx: number, count: number) =>
  Math.abs(dx) < 60 ? index : Math.min(count - 1, Math.max(0, index - Math.sign(dx)));

/** A floating glass bar with a capsule that slides to the selected tab. Hidden while typing. */
export function GlassTabBar({ items, index }: { items: TabItem[]; index: number }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardShown();
  const [width, setWidth] = useState(0);
  const item = width / items.length;
  // Dragging along the bar carries the capsule; letting go opens the tab under it.
  const [dragged, setDragged] = useState<number | null>(null);
  const row = useRef<ComponentRef<typeof View>>(null);
  const left = useRef(0);
  const under = (pageX: number) =>
    Math.min(items.length - 1, Math.max(0, Math.floor((pageX - left.current) / item)));
  const drag = PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 8,
    onPanResponderMove: (_, g) => setDragged(under(g.moveX)),
    onPanResponderRelease: (_, g) => {
      setDragged(null);
      const to = under(g.moveX);
      if (to !== index) items[to]?.onPress();
    },
    onPanResponderTerminate: () => setDragged(null),
  });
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
          {...drag.panHandlers}
          ref={row}
          accessibilityRole="tablist"
          onLayout={(e) => {
            setWidth(e.nativeEvent.layout.width);
            row.current?.measureInWindow((x) => (left.current = x));
          }}
          style={{ flexDirection: 'row' }}
        >
          {width > 0 && <SlideThumb index={dragged ?? index} width={item} corner={radius.xl - space.s1} />}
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
