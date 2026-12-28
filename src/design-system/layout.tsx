import Feather from '@expo/vector-icons/Feather';
import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  Text as RNText,
  ScrollView,
  View,
  type StyleProp,
  type TextProps as RNTextProps,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PressableScale } from './motion';
import { useTheme } from './theme';
import {
  ambient,
  BRAND_GRADIENT,
  glass,
  radius,
  space,
  TAB_BAR,
  TOUCH,
  type,
  type Colors,
  type TypeToken,
} from './tokens';

export type IconName = ComponentProps<typeof Feather>['name'];

/** Decorative: the control around it carries the label. */
export function Icon({
  name,
  color = 'text',
  size = 22,
}: {
  name: IconName;
  color?: keyof Colors;
  size?: number;
}) {
  const { colors } = useTheme();
  return <Feather name={name} size={size} color={colors[color]} importantForAccessibility="no" />;
}

export interface TextProps extends RNTextProps {
  variant?: TypeToken;
  color?: keyof Colors;
  strike?: boolean;
}
export function Text({ variant = 'body', color = 'text', strike, style, ...rest }: TextProps) {
  const { colors } = useTheme();
  return (
    <RNText
      maxFontSizeMultiplier={2}
      {...(variant === 'display' || variant === 'title' ? { accessibilityRole: 'header' as const } : {})}
      {...rest}
      style={[
        type[variant],
        { color: colors[color] },
        strike && { textDecorationLine: 'line-through' },
        style,
      ]}
    />
  );
}

export function IconButton(p: {
  icon: IconName;
  label: string;
  onPress: () => void;
  color?: keyof Colors;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={p.label}
      accessibilityState={{ disabled: !!p.disabled }}
      disabled={p.disabled}
      onPress={p.onPress}
      android_ripple={{ color: colors.surfaceAlt, borderless: true, radius: TOUCH / 2 }}
      style={{
        width: TOUCH,
        height: TOUCH,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: p.disabled ? 0.4 : 1,
      }}
    >
      <Icon name={p.icon} color={p.color ?? 'text'} />
    </Pressable>
  );
}

export function AppBar(p: {
  title: string;
  onBack?: (() => void) | undefined;
  actions?: ReactNode;
  large?: boolean;
}) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: 56,
        paddingLeft: p.onBack ? space.s1 : space.s4,
        paddingRight: space.s1,
      }}
    >
      {p.onBack && <IconButton icon="arrow-left" label="Back" onPress={p.onBack} />}
      <Text
        variant={p.large ? 'display' : 'heading'}
        numberOfLines={1}
        accessibilityRole="header"
        style={{ flex: 1 }}
      >
        {p.title}
      </Text>
      {p.actions}
    </View>
  );
}

export interface ScreenProps {
  title: string;
  onBack?: () => void;
  actions?: ReactNode;
  /** Tab roots use the large title and leave the bottom inset to the tab bar. */
  root?: boolean;
  /** Lists scroll by themselves. */
  scroll?: boolean;
  floating?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}
export function useKeyboardShown(): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const subs = [
      Keyboard.addListener('keyboardDidShow', () => setShown(true)),
      Keyboard.addListener('keyboardDidHide', () => setShown(false)),
    ];
    return () => subs.forEach((s) => s.remove());
  }, []);
  return shown;
}

/** Room a tab screen's scrolling content leaves at the end, so rows scroll under the bar and clear it. */
export function useTabBarSpace(): number {
  const insets = useSafeAreaInsets();
  return useKeyboardShown() ? 0 : TAB_BAR + insets.bottom;
}

/** A flick travels farther than Android's default (0.985), and rows are filled in soon enough to keep up. */
export const SCROLL = { decelerationRate: 0.993 } as const;
export const LIST_SCROLL = { ...SCROLL, updateCellsBatchingPeriod: 16, maxToRenderPerBatch: 16 } as const;

export function Screen({
  title,
  onBack,
  actions,
  root,
  scroll = true,
  floating,
  footer,
  children,
}: ScreenProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  // The keyboard covers the navigation bar, so its space is only kept free while no keyboard shows.
  const keyboard = useKeyboardShown();
  const bar = useTabBarSpace();
  const bottom = root ? bar : keyboard ? 0 : insets.bottom;
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.bg,
        paddingTop: insets.top,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }}
    >
      <View
        pointerEvents="none"
        renderToHardwareTextureAndroid
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: 0,
          right: 0,
          experimental_backgroundImage: ambient(colors),
        }}
      />
      <AppBar title={title} onBack={onBack} actions={actions} large={!!root} />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        {scroll ? (
          <ScrollView
            {...SCROLL}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              padding: space.s4,
              paddingTop: space.s2,
              paddingBottom: (footer ? space.s4 : bottom + space.s5) + (floating ? 72 : 0),
              gap: space.s4,
            }}
          >
            {children}
          </ScrollView>
        ) : (
          <View style={{ flex: 1, paddingBottom: root ? 0 : bottom }}>{children}</View>
        )}
        {floating && (
          <View style={{ position: 'absolute', right: space.s4, bottom: bottom + space.s4 }}>{floating}</View>
        )}
        {footer && (
          <View
            style={{
              padding: space.s4,
              paddingTop: space.s3,
              paddingBottom: bottom + space.s3,
              borderTopWidth: 1,
              borderColor: colors.glassBorder,
              backgroundColor: colors.glass,
            }}
          >
            {footer}
          </View>
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

export function Card({
  children,
  style,
  onPress,
  label,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  label?: string;
}) {
  const { colors } = useTheme();
  const box: ViewStyle = {
    ...glass(colors),
    borderRadius: radius.lg,
    padding: space.s4,
    gap: space.s2,
    overflow: 'hidden',
  };
  if (!onPress) return <View style={[box, style]}>{children}</View>;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[box, style]}
    >
      {children}
    </PressableScale>
  );
}

/** One glass surface around a group of rows. The rows themselves stay plain, so long lists cost no more. */
export const Panel = ({ children }: { children: ReactNode }) => (
  <Card style={{ paddingVertical: space.s1, gap: space.s0 }}>{children}</Card>
);

export function Section(p: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <View style={{ gap: space.s2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 32 }}>
        <Text variant="heading" accessibilityRole="header" style={{ flex: 1 }}>
          {p.title}
        </Text>
        {p.action}
      </View>
      {p.children}
    </View>
  );
}

export function ListItem(p: {
  title: string;
  subtitle?: string | undefined;
  /** Spoken instead of the title and subtitle. */
  label?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  strike?: boolean;
  onPress?: () => void;
  subtitleColor?: keyof Colors;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 56 }}>
      {p.leading}
      <Pressable
        accessibilityRole={p.onPress ? 'button' : 'text'}
        accessibilityLabel={p.label ?? [p.title, p.subtitle].filter(Boolean).join(', ')}
        disabled={!p.onPress}
        onPress={p.onPress}
        android_ripple={{ color: colors.surfaceAlt }}
        style={{
          flex: 1,
          minHeight: 56,
          justifyContent: 'center',
          paddingVertical: space.s2,
          paddingLeft: p.leading ? space.s1 : 0,
        }}
      >
        <Text strike={!!p.strike} color={p.strike ? 'textMuted' : 'text'}>
          {p.title}
        </Text>
        {!!p.subtitle && (
          <Text variant="bodySmall" color={p.subtitleColor ?? 'textMuted'}>
            {p.subtitle}
          </Text>
        )}
      </Pressable>
      {p.trailing}
    </View>
  );
}

/** The one place the brand gradient appears in the app. Decorative. */
export const BrandAccent = () => (
  <View
    importantForAccessibility="no"
    style={{ width: 56, height: 3, borderRadius: radius.pill, experimental_backgroundImage: BRAND_GRADIENT }}
  />
);

export const Divider = () => {
  const { colors } = useTheme();
  return <View style={{ height: 1, backgroundColor: colors.glassBorder }} />;
};

export function EmptyState(p: {
  icon: IconName;
  title: string;
  body?: string | undefined;
  action?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={{ alignItems: 'center', gap: space.s2, paddingVertical: space.s6, paddingHorizontal: space.s5 }}
    >
      <View
        style={[
          glass(colors),
          {
            width: 64,
            height: 64,
            borderRadius: radius.pill,
            alignItems: 'center',
            justifyContent: 'center',
          },
        ]}
      >
        <Icon name={p.icon} color="textMuted" size={28} />
      </View>
      <Text style={{ textAlign: 'center', fontWeight: '600' }}>{p.title}</Text>
      {!!p.body && (
        <Text variant="bodySmall" color="textMuted" style={{ textAlign: 'center' }}>
          {p.body}
        </Text>
      )}
      {p.action}
    </View>
  );
}

const BANNER = {
  info: { icon: 'info', color: 'primary' },
  warning: { icon: 'alert-triangle', color: 'warning' },
  danger: { icon: 'alert-octagon', color: 'danger' },
} as const;
export function Banner(p: { tone: keyof typeof BANNER; text: string; action?: ReactNode }) {
  const { colors } = useTheme();
  const { icon, color } = BANNER[p.tone];
  return (
    <View
      accessibilityRole="alert"
      style={[
        glass(colors),
        {
          flexDirection: 'row',
          gap: space.s3,
          padding: space.s3,
          borderRadius: radius.md,
          borderColor: colors[color],
        },
      ]}
    >
      <View style={{ paddingTop: 1 }}>
        <Icon name={icon} color={color} size={20} />
      </View>
      <View style={{ flex: 1, gap: space.s1 }}>
        <Text variant="bodySmall">{p.text}</Text>
        {p.action}
      </View>
    </View>
  );
}

/** `value` null shows an empty bar: nothing was scheduled, which is not the same as 0%. */
export function ProgressBar({ value, label }: { value: number | null; label: string }) {
  const { colors } = useTheme();
  const percent = Math.round((value ?? 0) * 100);
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      style={{ height: 8, borderRadius: radius.pill, backgroundColor: colors.surfaceAlt, overflow: 'hidden' }}
    >
      <View
        style={{
          width: `${percent}%`,
          height: 8,
          borderRadius: radius.pill,
          backgroundColor: colors.primary,
        }}
      />
    </View>
  );
}
