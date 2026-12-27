import { router } from 'expo-router';
import { useState } from 'react';
import { useAction, usePreference, useServices } from '@/core/services';
import {
  Button,
  Card,
  DestructiveConfirmDialog,
  Divider,
  Icon,
  ListItem,
  Screen,
  Section,
  SegmentedControl,
  Text,
} from '@/design-system';
import { COPY } from '@/features/backup/ui/copy';

const THEMES = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
] as const;
const WEEK_STARTS = [
  { value: 'mon', label: 'Monday' },
  { value: 'sun', label: 'Sunday' },
  { value: 'sat', label: 'Saturday' },
] as const;

export function SettingsScreen({ onErase }: { onErase: () => Promise<void> }) {
  const { preferences, appVersion } = useServices();
  const act = useAction();
  const theme = usePreference('theme.mode');
  const weekStart = usePreference('week.startDay');
  const [erase, setErase] = useState(false);
  return (
    <Screen title="Settings" onBack={() => router.back()}>
      <Section title="Theme">
        <SegmentedControl
          label="Theme"
          hideLabel
          value={theme}
          options={THEMES}
          onChange={(v) => void act(preferences.set('theme.mode', v))}
        />
      </Section>
      <Section title="Week starts on">
        <SegmentedControl
          label="Week starts on"
          hideLabel
          value={weekStart}
          options={WEEK_STARTS}
          onChange={(v) => void act(preferences.set('week.startDay', v))}
        />
      </Section>
      <Section title="Your data">
        <Card>
          <ListItem
            title="Backup and restore"
            subtitle={COPY.androidBackup}
            onPress={() => router.push('/backup')}
            trailing={<Icon name="chevron-right" color="textMuted" />}
          />
          <Divider />
          <ListItem
            title="Statistics"
            onPress={() => router.push('/stats')}
            trailing={<Icon name="chevron-right" color="textMuted" />}
          />
        </Card>
      </Section>
      <Section title="Danger zone">
        <Button kind="danger" icon="trash-2" title="Erase all data" onPress={() => setErase(true)} />
      </Section>
      <Section title="About">
        <Text variant="bodySmall" color="textMuted">
          {`Notely ${appVersion}. Works fully offline: no account, no ads, no tracking, and no internet permission. Your data is stored in an encrypted database on this device. Notes are not hidden from someone who is using your unlocked phone.`}
        </Text>
      </Section>
      {erase && (
        <DestructiveConfirmDialog
          title="Erase all data?"
          body="Every note, task, habit and plan on this device will be deleted, together with the key that protects them. Only a backup file you saved can bring them back."
          confirmLabel="Erase everything"
          typed="ERASE"
          onCancel={() => setErase(false)}
          onConfirm={() => {
            setErase(false);
            void onErase();
          }}
        />
      )}
    </Screen>
  );
}
