import { openSettings } from 'expo-linking';
import { router } from 'expo-router';
import { useState } from 'react';
import type { ReminderConfig } from '@/core/contracts';
import { refreshData, useAction, usePreference, useQuery, useServices } from '@/core/services';
import { toLocalDate, formatLocalDate } from '@/core/time';
import {
  Banner,
  Button,
  Card,
  Chip,
  ChipRow,
  Screen,
  Section,
  Text,
  TextField,
  LoadError,
} from '@/design-system';
import { COPY, describeExport, describeOverdue, describeVerified } from './copy';

const MODES: { mode: ReminderConfig['mode']; label: string }[] = [
  { mode: 'off', label: 'Off' },
  { mode: 'weekly', label: 'Weekly' },
  { mode: 'biweekly', label: 'Every 2 weeks' },
  { mode: 'monthly', label: 'Monthly' },
  { mode: 'custom', label: 'Custom' },
];

export function BackupScreen() {
  const { backupAvailable, deviceStatus, reminders } = useServices();
  const { data: status, error: statusError } = useQuery(() => deviceStatus.getBackupStatus(), []);
  const { data: state } = useQuery(() => reminders.getState(), []);
  return (
    <Screen title="Backup and restore" onBack={() => router.back()}>
      {!backupAvailable && <Banner tone="warning" text={COPY.unavailable} />}
      {state?.overdue && status && (
        <Banner tone="warning" text={`Backup is overdue. ${describeOverdue(status.lastVerifiedAt)}`} />
      )}
      {state?.unverifiedExport && <Banner tone="danger" text={COPY.exportUnverified} />}
      {statusError && <LoadError onRetry={refreshData} />}
      {status && (
        <Card>
          <Text>{describeExport(status.lastExportAt)}</Text>
          <Text variant="bodySmall" color="textMuted">
            {describeVerified(status.lastVerifiedAt, status.lastVerifiedFileName)}
          </Text>
        </Card>
      )}
      <Button
        icon="download"
        title="Create backup"
        disabled={!backupAvailable}
        onPress={() => router.push('/backup/create')}
      />
      <Button
        kind="secondary"
        title="Verify a backup file"
        disabled={!backupAvailable}
        onPress={() => router.push('/backup/verify')}
      />
      <Button
        kind="secondary"
        title="Restore from backup"
        disabled={!backupAvailable}
        onPress={() => router.push('/backup/restore')}
      />
      {backupAvailable && <Reminders />}
      <Text variant="bodySmall" color="textMuted">
        {COPY.androidBackup}
      </Text>
      <Text variant="bodySmall" color="textMuted">
        {COPY.offline}
      </Text>
    </Screen>
  );
}

function Reminders() {
  const { preferences, reminders } = useServices();
  const act = useAction();
  const config = usePreference('backup.reminder');
  const { data: state } = useQuery(() => reminders.getState(), [config.mode, config.customDays]);
  const [days, setDays] = useState<string | null>(null);
  const shown = days ?? String(config.customDays ?? 30);
  const parsed = /^\d{1,3}$/.test(shown) ? Number(shown) : 0;
  const valid = parsed >= 1 && parsed <= 365;

  async function apply(next: ReminderConfig) {
    const saved = await act(preferences.set('backup.reminder', next));
    if (!saved.ok) return;
    // Asked only now, because this is the first moment it is needed.
    if (next.mode !== 'off' && state?.permission !== 'granted') await reminders.requestPermission();
    await reminders.reconcile();
    refreshData();
  }
  return (
    <Section title="Reminders">
      <ChipRow>
        {MODES.map((m) => (
          <Chip
            key={m.mode}
            label={m.label}
            hint={`Remind me: ${m.label}`}
            selected={config.mode === m.mode}
            onPress={() =>
              void apply(
                m.mode === 'custom'
                  ? { mode: 'custom', customDays: config.customDays ?? 30 }
                  : { mode: m.mode },
              )
            }
          />
        ))}
      </ChipRow>
      {config.mode === 'custom' && (
        <TextField
          label="Days between backups (1 to 365)"
          keyboardType="number-pad"
          maxLength={3}
          value={shown}
          onChangeText={setDays}
          error={valid ? undefined : 'Enter a number from 1 to 365.'}
          onEndEditing={() => valid && void apply({ mode: 'custom', customDays: parsed })}
        />
      )}
      {state?.nextDueAt != null && !state.overdue && (
        <Text variant="bodySmall">{`Next backup due ${formatLocalDate(toLocalDate(state.nextDueAt), 'EEEE d MMMM')}.`}</Text>
      )}
      {config.mode !== 'off' && state?.permission === 'denied' && (
        <Banner
          tone="info"
          text="Notifications are off for Notely, so only the banner inside the app will remind you."
          action={<Button kind="ghost" title="Open Android settings" onPress={() => void openSettings()} />}
        />
      )}
      <Text variant="bodySmall" color="textMuted">
        {`${COPY.reminders} They count from your last verified backup.`}
      </Text>
    </Section>
  );
}
