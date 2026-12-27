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
  const to = (toValue: number) => {
    if (reduceMotion) return scale.setValue(1);
    Animated.spring(scale, { toValue, speed: 40, bounciness: 6, useNativeDriver: true }).start();
  };
  return (
    <AnimatedPressable
      {...rest}
      onPressIn={(e) => {
        to(0.96);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        to(1);
        onPressOut?.(e);
      }}
      style={[style, { transform: [{ scale }] }]}
    />
  );
}

/** The position, in items, of the selection. Springs to a new index, or jumps with reduced motion. */
function useSlide(index: number) {
  const { reduceMotion } = useTheme();
  const [position] = useState(() => new Animated.Value(index));
  useEffect(() => {
    if (reduceMotion) return position.setValue(index);
    const spring = Animated.spring(position, {
      toValue: index,
      stiffness: 260,
      damping: 24,
      mass: 0.9,
      useNativeDriver: true,
    });
    spring.start();
    return () => spring.stop();
  }, [index, reduceMotion, position]);
  return position;
}

/** The capsule behind the selected one of a row of equal items. It slides to a new selection. */
export function SlideThumb(p: { index: number; width: number; corner?: number }) {
  const { colors } = useTheme();
  const position = useSlide(p.index);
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
        backgroundColor: colors.accentGlass,
        transform: [{ translateX: Animated.multiply(position, step) }],
      }}
    />
  );
}
