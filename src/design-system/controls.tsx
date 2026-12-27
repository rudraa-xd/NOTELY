import { useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  Switch as RNSwitch,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { Icon, IconButton, Text, type IconName } from './layout';
import { PressableScale, useSlide } from './motion';
import { useTheme } from './theme';
import { glass, radius, sheen, space, TOUCH, type } from './tokens';

/** `dangerQuiet` is a destructive action that asks for confirmation before it does anything. */
type Kind = 'primary' | 'secondary' | 'danger' | 'ghost' | 'dangerQuiet';
export function Button(p: {
  title: string;
  onPress: () => void;
  kind?: Kind;
  icon?: IconName;
  disabled?: boolean;
  busy?: boolean;
}) {
  const { colors } = useTheme();
  const kind = p.kind ?? 'primary';
  const blocked = !!p.disabled || !!p.busy;
  const filled = kind === 'primary' || kind === 'danger';
  const ink =
    kind === 'primary'
      ? 'onPrimary'
      : kind === 'danger'
        ? 'onDanger'
        : kind === 'ghost'
          ? 'primaryText'
          : kind === 'dangerQuiet'
            ? 'danger'
            : 'text';
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityState={{ disabled: blocked, busy: !!p.busy }}
      disabled={blocked}
      onPress={p.onPress}
      android_ripple={{ color: filled ? colors.border : colors.surfaceAlt }}
      style={{
        minHeight: TOUCH,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: space.s2,
        paddingHorizontal: kind === 'ghost' || kind === 'dangerQuiet' ? space.s2 : space.s4,
        paddingVertical: space.s2,
        borderRadius: radius.md,
        overflow: 'hidden',
        borderWidth: kind === 'secondary' ? 1 : 0,
        borderColor: colors.glassBorder,
        backgroundColor:
          kind === 'primary'
            ? colors.primary
            : kind === 'danger'
              ? colors.dangerFill
              : kind === 'secondary'
                ? colors.glass
                : 'transparent',
        ...(filled ? { experimental_backgroundImage: sheen('rgba(255,255,255,0.16)') } : {}),
        opacity: p.disabled ? 0.45 : 1,
      }}
    >
      {p.busy ? (
        <ActivityIndicator color={colors[ink]} />
      ) : (
        p.icon && <Icon name={p.icon} color={ink} size={18} />
      )}
      <Text color={ink} style={{ fontWeight: '600', textAlign: 'center', flexShrink: 1 }}>
        {p.title}
      </Text>
    </PressableScale>
  );
}

/** The one primary action of a list screen. */
export function Fab({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      android_ripple={{ color: colors.border }}
      style={{
        width: 60,
        height: 60,
        borderRadius: radius.lg,
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.primary,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.3)',
        experimental_backgroundImage: sheen('rgba(255,255,255,0.28)'),
        boxShadow: '0px 8px 20px rgba(232,80,2,0.35)',
      }}
    >
      <Icon name="plus" color="onPrimary" size={28} />
    </PressableScale>
  );
}

export interface TextFieldProps extends Omit<TextInputProps, 'style'> {
  label: string;
  error?: string | undefined;
  /** Masks the text, offers a reveal button, and still allows paste for password managers. */
  secret?: boolean;
  hideLabel?: boolean;
  ref?: Ref<ComponentRef<typeof TextInput>>;
}
export function TextField({ label, error, secret, hideLabel, ref, multiline, ...rest }: TextFieldProps) {
  const { colors } = useTheme();
  const [visible, setVisible] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: space.s1 }}>
      {!hideLabel && (
        <Text variant="bodySmall" color="textMuted">
          {label}
        </Text>
      )}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: TOUCH,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: error ? colors.danger : focused ? colors.primary : colors.glassBorder,
          backgroundColor: colors.surfaceAlt,
        }}
      >
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.primary}
          maxFontSizeMultiplier={2}
          multiline={!!multiline}
          {...(secret
            ? {
                secureTextEntry: !visible,
                autoCapitalize: 'none' as const,
                autoCorrect: false,
                autoComplete: 'off' as const,
              }
            : {})}
          {...rest}
          onFocus={(e) => {
            setFocused(true);
            rest.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            rest.onBlur?.(e);
          }}
          style={[
            type.body,
            {
              flex: 1,
              minHeight: TOUCH,
              color: colors.text,
              paddingHorizontal: space.s3,
              paddingVertical: space.s2,
            },
            multiline && { minHeight: 96, textAlignVertical: 'top' },
          ]}
        />
        {secret && (
          <IconButton
            icon={visible ? 'eye-off' : 'eye'}
            label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
            onPress={() => setVisible(!visible)}
          />
        )}
      </View>
      {!!error && (
        <Text variant="bodySmall" color="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      )}
    </View>
  );
}

export function Checkbox(p: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  round?: boolean;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={p.label}
      accessibilityState={{ checked: p.checked, disabled: !!p.disabled }}
      disabled={p.disabled}
      onPress={() => p.onChange(!p.checked)}
      style={{
        width: TOUCH,
        height: TOUCH,
        marginLeft: -space.s3,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: p.disabled ? 0.4 : 1,
      }}
    >
      <View
        style={{
          width: 24,
          height: 24,
          borderRadius: p.round ? radius.pill : radius.sm,
          borderWidth: 2,
          alignItems: 'center',
          justifyContent: 'center',
          borderColor: p.checked ? colors.primary : colors.textMuted,
          backgroundColor: p.checked ? colors.primary : 'transparent',
        }}
      >
        {p.checked && <Icon name="check" size={16} color="onPrimary" />}
      </View>
    </Pressable>
  );
}

export function SwitchRow(p: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={p.label}
      accessibilityHint={p.hint}
      accessibilityState={{ checked: p.value }}
      onPress={() => p.onChange(!p.value)}
      style={{ flexDirection: 'row', alignItems: 'center', minHeight: 56, gap: space.s3 }}
    >
      <View style={{ flex: 1 }}>
        <Text>{p.label}</Text>
        {!!p.hint && (
          <Text variant="bodySmall" color="textMuted">
            {p.hint}
          </Text>
        )}
      </View>
      {/* The whole row is the control, so the switch itself is only drawn. */}
      <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
        <RNSwitch
          value={p.value}
          trackColor={{ true: colors.primary, false: colors.border }}
          thumbColor={p.value ? colors.onPrimary : colors.textMuted}
        />
      </View>
    </Pressable>
  );
}

export function Chip(p: {
  label: string;
  selected?: boolean;
  onPress: () => void;
  icon?: IconName;
  hint?: string;
}) {
  const { colors } = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={p.hint ?? p.label}
      accessibilityState={{ selected: !!p.selected }}
      onPress={p.onPress}
      // The pill stays small; the area that takes the touch is a full target.
      style={{ minHeight: TOUCH, minWidth: TOUCH, justifyContent: 'center' }}
    >
      <View
        style={{
          minHeight: 36,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: space.s1,
          paddingHorizontal: space.s3,
          paddingVertical: space.s1,
          borderRadius: radius.pill,
          borderWidth: 1,
          borderColor: p.selected ? 'rgba(255,255,255,0.3)' : colors.glassBorder,
          backgroundColor: p.selected ? colors.primary : colors.glass,
          experimental_backgroundImage: sheen(p.selected ? 'rgba(255,255,255,0.22)' : colors.highlight),
        }}
      >
        {p.icon && <Icon name={p.icon} size={16} color={p.selected ? 'onPrimary' : 'text'} />}
        <Text variant="bodySmall" color={p.selected ? 'onPrimary' : 'text'}>
          {p.label}
        </Text>
      </View>
    </PressableScale>
  );
}
export const ChipRow = ({ children }: { children: ReactNode }) => (
  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s2 }}>{children}</View>
);

export function SegmentedControl<T extends string | number>(p: {
  label: string;
  /** When a heading above already says it. */
  hideLabel?: boolean;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const position = useSlide(
    Math.max(
      0,
      p.options.findIndex((o) => o.value === p.value),
    ),
  );
  const item = width / p.options.length;
  return (
    <View style={{ gap: space.s1 }}>
      {!p.hideLabel && (
        <Text variant="bodySmall" color="textMuted">
          {p.label}
        </Text>
      )}
      <View style={[glass(colors), { borderRadius: radius.md, padding: 2 }]}>
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={p.label}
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
                borderRadius: radius.md - 2,
                borderWidth: 1,
                borderColor: colors.glassBorder,
                backgroundColor: colors.accentGlass,
                transform: [{ translateX: Animated.multiply(position, item) }],
              }}
            />
          )}
          {p.options.map((o) => {
            const selected = o.value === p.value;
            return (
              <Pressable
                key={String(o.value)}
                accessibilityRole="radio"
                accessibilityLabel={`${p.label}: ${o.label}`}
                accessibilityState={{ checked: selected }}
                onPress={() => p.onChange(o.value)}
                style={{
                  flex: 1,
                  minHeight: TOUCH,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text
                  variant="bodySmall"
                  color={selected ? 'primaryText' : 'textMuted'}
                  style={selected && { fontWeight: '600' }}
                >
                  {o.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}
