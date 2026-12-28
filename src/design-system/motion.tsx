import { useEffect, useState } from 'react';
import {
  Animated,
  I18nManager,
  Pressable,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTheme } from './theme';
import { radius } from './tokens';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** A control that gives a little under the finger. Runs on the native driver, only while touched. */
export function PressableScale({
  style,
  onPressIn,
  onPressOut,
  ...rest
}: Omit<PressableProps, 'style'> & { style?: StyleProp<ViewStyle> }) {
  const { reduceMotion } = useTheme();
  const [scale] = useState(() => new Animated.Value(1));
  const [down, setDown] = useState(false);
  const to = (toValue: number) => {
    if (reduceMotion) return scale.setValue(1);
    Animated.spring(scale, { toValue, speed: 40, bounciness: 6, useNativeDriver: true }).start();
  };
  return (
    <AnimatedPressable
      {...rest}
      onPressIn={(e) => {
        setDown(true);
        to(0.96);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        setDown(false);
        to(1);
        onPressOut?.(e);
      }}
      // With reduced motion nothing shrinks, so the press shows as a dim instead.
      style={[style, { transform: [{ scale }] }, reduceMotion && down && { opacity: 0.7 }]}
    />
  );
}

/** The position, in items, of the selection. Springs to a new index, or jumps with reduced motion. */
function useSlide(index: number, follow: boolean) {
  const { reduceMotion } = useTheme();
  const [position] = useState(() => new Animated.Value(index));
  useEffect(() => {
    if (reduceMotion || follow) return position.setValue(index);
    const spring = Animated.spring(position, {
      toValue: index,
      stiffness: 520,
      damping: 34,
      mass: 0.7,
      // The ends of a row are walls: the capsule must not poke out of the bar.
      overshootClamping: true,
      useNativeDriver: true,
    });
    spring.start();
    return () => spring.stop();
  }, [index, follow, reduceMotion, position]);
  return position;
}

/** The capsule behind the selected one of a row of equal items. It slides to a new selection. */
export function SlideThumb(p: { index: number; width: number; corner?: number; follow?: boolean }) {
  const { colors } = useTheme();
  const position = useSlide(p.index, !!p.follow);
  // A right-to-left layout starts the row, and this capsule, at the right.
  const step = I18nManager.isRTL ? -p.width : p.width;
  return (
    <Animated.View
      style={{
        position: 'absolute',
        top: 0,
        bottom: 0,
        left: 0,
        width: p.width,
        borderRadius: p.corner ?? radius.md - 2,
        borderWidth: 1,
        borderColor: colors.glassBorder,
        borderTopColor: colors.rim,
        backgroundColor: colors.accentGlass,
        // Stretches on the way, like a drop of liquid, and is itself again on arrival.
        transform: [
          { translateX: Animated.multiply(position, step) },
          {
            scaleX: Animated.modulo(position, 1).interpolate({
              inputRange: [0, 0.5, 1],
              outputRange: [1, 1.3, 1],
            }),
          },
        ],
      }}
    />
  );
}
