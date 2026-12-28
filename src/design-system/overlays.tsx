import { useEffect, useState, type ReactNode } from 'react';
import { Animated, KeyboardAvoidingView, Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, TextField } from './controls';
import { IconButton, Text } from './layout';
import { useTheme } from './theme';
import { radius, sheen, space } from './tokens';

const SCRIM = 'rgba(0,0,0,0.6)';

/** Popups appear in under a sixth of a second; the platform's own animation takes about twice that. */
function useEnter(): Animated.Value {
  const { reduceMotion } = useTheme();
  const [shown] = useState(() => new Animated.Value(reduceMotion ? 1 : 0));
  useEffect(() => {
    Animated.timing(shown, { toValue: 1, duration: 140, useNativeDriver: true }).start();
  }, [shown]);
  return shown;
}

export function Dialog(p: { title: string; onClose: () => void; children: ReactNode; actions: ReactNode }) {
  const { colors } = useTheme();
  const shown = useEnter();
  return (
    <Modal
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType="none"
      onRequestClose={p.onClose}
    >
      <Animated.View style={{ flex: 1, opacity: shown }}>
        <KeyboardAvoidingView
          behavior="padding"
          style={{ flex: 1, backgroundColor: SCRIM, justifyContent: 'center', padding: space.s5 }}
        >
          <View
            accessibilityViewIsModal
            style={{
              backgroundColor: colors.elevated,
              borderWidth: 1,
              borderColor: colors.glassBorder,
              experimental_backgroundImage: sheen(colors.highlight),
              borderRadius: radius.xl,
              padding: space.s5,
              gap: space.s4,
              maxHeight: '90%',
              width: '100%',
              maxWidth: 480,
              alignSelf: 'center',
            }}
          >
            <Text variant="title">{p.title}</Text>
            <ScrollView
              style={{ flexGrow: 0 }}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ gap: space.s3 }}
            >
              {p.children}
            </ScrollView>
            <View style={{ gap: space.s2 }}>{p.actions}</View>
          </View>
        </KeyboardAvoidingView>
      </Animated.View>
    </Modal>
  );
}

/** Never one tap. With `typed`, the exact word must be entered as well. */
export function DestructiveConfirmDialog(p: {
  title: string;
  body: string;
  confirmLabel: string;
  typed?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState('');
  return (
    <Dialog
      title={p.title}
      onClose={p.onCancel}
      actions={
        <>
          <Button
            kind="danger"
            title={p.confirmLabel}
            disabled={p.typed !== undefined && text.trim() !== p.typed}
            onPress={p.onConfirm}
          />
          <Button kind="secondary" title="Cancel" onPress={p.onCancel} />
        </>
      }
    >
      <Text>{p.body}</Text>
      {p.typed !== undefined && (
        <TextField
          label={`Type ${p.typed} to continue`}
          value={text}
          onChangeText={setText}
          autoCapitalize="characters"
          autoCorrect={false}
        />
      )}
    </Dialog>
  );
}

export function BottomSheet(p: { title: string; onClose: () => void; children: ReactNode }) {
  const { colors } = useTheme();
  const shown = useEnter();
  const insets = useSafeAreaInsets();
  return (
    <Modal
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType="none"
      onRequestClose={p.onClose}
    >
      <Animated.View style={{ flex: 1, opacity: shown }}>
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Pressable
            accessibilityLabel="Close"
            accessibilityRole="button"
            onPress={p.onClose}
            style={{ flex: 1, backgroundColor: SCRIM }}
          />
          <Animated.View
            accessibilityViewIsModal
            style={{
              transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [64, 0] }) }],
              backgroundColor: colors.elevated,
              borderWidth: 1,
              borderBottomWidth: 0,
              borderColor: colors.glassBorder,
              experimental_backgroundImage: sheen(colors.highlight),
              borderTopLeftRadius: radius.xl,
              borderTopRightRadius: radius.xl,
              maxHeight: '80%',
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                paddingLeft: space.s4,
                paddingTop: space.s2,
              }}
            >
              <Text variant="heading" accessibilityRole="header" style={{ flex: 1 }}>
                {p.title}
              </Text>
              <IconButton icon="x" label="Close" onPress={p.onClose} />
            </View>
            <ScrollView
              style={{ flexGrow: 0 }}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{
                padding: space.s4,
                paddingTop: 0,
                paddingBottom: insets.bottom + space.s4,
                gap: space.s3,
              }}
            >
              {p.children}
            </ScrollView>
          </Animated.View>
        </KeyboardAvoidingView>
      </Animated.View>
    </Modal>
  );
}

export function Snackbar({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  useEffect(() => {
    const t = setTimeout(onDismiss, 5000);
    return () => clearTimeout(t);
  }, [text, onDismiss]);
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        position: 'absolute',
        left: space.s4,
        right: space.s4,
        bottom: insets.bottom + 88,
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: space.s4,
        borderRadius: radius.md,
        backgroundColor: colors.inverse,
      }}
    >
      <Text variant="bodySmall" color="onInverse" style={{ flex: 1, paddingVertical: space.s3 }}>
        {text}
      </Text>
      <IconButton icon="x" label="Dismiss message" color="onInverse" onPress={onDismiss} />
    </View>
  );
}
