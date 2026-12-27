import { useEffect, useState } from 'react';
import { Animated, Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from './theme';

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

/** The position, in items, of a selection indicator. Springs to a new index, or jumps with reduced motion. */
export function useSlide(index: number) {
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
