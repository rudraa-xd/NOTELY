import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useEffect } from 'react';
import { ActivityIndicator, BackHandler, View } from 'react-native';
import type { Progress } from '@/core/contracts';
import { Button, ProgressBar, space, Text, useTheme } from '@/design-system';
import { describePhase } from './copy';

/** Shown only while work runs: keeps the screen on and stops Back from leaving halfway. */
export function Working({
  progress,
  onCancel,
}: {
  progress: Progress | null;
  onCancel?: (() => void) | undefined;
}) {
  const { colors } = useTheme();
  useEffect(() => {
    void activateKeepAwakeAsync('backup');
    const back = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => {
      void deactivateKeepAwake('backup');
      back.remove();
    };
  }, []);
  const label = describePhase(progress?.phase ?? '');
  return (
    <View style={{ gap: space.s4, paddingVertical: space.s5 }}>
      <Text accessibilityLiveRegion="polite">{label}</Text>
      {progress?.total ? (
        <ProgressBar value={Math.min(1, progress.done / progress.total)} label={label} />
      ) : (
        <ActivityIndicator color={colors.primary} />
      )}
      {onCancel && <Button kind="secondary" title="Cancel" onPress={onCancel} />}
    </View>
  );
}
