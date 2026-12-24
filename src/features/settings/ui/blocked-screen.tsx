import { useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { DbGateState } from '@/core/contracts';
import { Button, DestructiveConfirmDialog, Icon, space, Text, useTheme } from '@/design-system';

type Blocked = Extract<DbGateState, { status: 'blocked' }>;
/** DESIGN.md section 9. Fixed copy. */
const COPY: Record<Blocked['reason'], string> = {
  ENCRYPTION_UNAVAILABLE:
    'Secure storage is not available in this build, so the app has stopped to protect your data. Reinstall the official build.',
  PLAINTEXT_DB_REFUSED:
    'An unencrypted database was found. The app will not open it. Restore from a backup or erase and start fresh.',
  KEY_MISSING:
    'This device no longer has the key for the stored data. Restore from a backup, or erase and start fresh.',
  MIGRATION_FAILED:
    'The data could not be upgraded. Your data was not changed. Please update the app or restore from a backup.',
  RESTORE_RECOVERY_FAILED:
    'A restore did not finish, and Notely could not open the data from before or after it. Nothing was deleted. Try again, or restart your phone.',
  UNKNOWN: 'Your data could not be opened. Nothing was changed. Try again, or restart your phone.',
};

export function BlockedScreen(p: { state: Blocked; onRetry: () => void; onErase: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [confirm, setConfirm] = useState(false);
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.bg,
        justifyContent: 'center',
        padding: space.s5,
        paddingBottom: insets.bottom + space.s5,
        gap: space.s4,
      }}
    >
      <Icon name="lock" size={32} color="warning" />
      <Text variant="title">Notely cannot open your data</Text>
      <Text>{COPY[p.state.reason]}</Text>
      <Button title="Try again" onPress={p.onRetry} />
      {p.state.canEraseAndStartFresh && (
        <>
          <Button kind="secondary" title="Erase and start fresh" onPress={() => setConfirm(true)} />
          {p.state.canRestoreFromBackup && (
            <Text variant="bodySmall" color="textMuted">
              To use a backup file, start fresh first. Then open Settings, Backup and restore.
            </Text>
          )}
        </>
      )}
      {confirm && (
        <DestructiveConfirmDialog
          title="Erase and start fresh?"
          body="The stored data on this device will be deleted for good. Only a backup file you saved can bring it back."
          confirmLabel="Erase everything"
          typed="ERASE"
          onCancel={() => setConfirm(false)}
          onConfirm={() => {
            setConfirm(false);
            p.onErase();
          }}
        />
      )}
    </View>
  );
}
