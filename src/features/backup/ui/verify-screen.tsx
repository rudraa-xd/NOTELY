import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import type { BackupSummary, Progress } from '@/core/contracts';
import { describeError, useServices } from '@/core/services';
import { Banner, Button, Card, Screen, Text, TextField } from '@/design-system';
import { describeCounts, formatWhen } from './copy';
import { Working } from './progress';
import { useSecureScreen } from './use-secure-screen';

/** Reports what it finds and changes nothing: not the last-verified time, not reminders (PD-2). */
export function VerifyScreen() {
  useSecureScreen();
  const { backup, backupFiles } = useServices();
  const [file, setFile] = useState<{ cachePath: string; displayName: string } | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<BackupSummary | null>(null);
  const cached = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (cached.current) void backupFiles.deleteCacheFile(cached.current);
    },
    [backupFiles],
  );

  async function choose() {
    setError(null);
    setSummary(null);
    const picked = await backupFiles.chooseSourceFile();
    if (!picked.ok) {
      if (picked.error.code !== 'USER_CANCELLED') setError(describeError(picked.error));
      return;
    }
    cached.current = picked.value.cachePath;
    const seen = await backup.inspect({ cachePath: picked.value.cachePath });
    if (seen.ok) setFile(picked.value);
    else setError(describeError(seen.error));
  }
  async function verify() {
    if (!file) return;
    setError(null);
    setProgress(null);
    setBusy(true);
    const r = await backup.verify({ cachePath: file.cachePath, passphrase, onProgress: setProgress });
    setBusy(false);
    if (r.ok) {
      setSummary(r.value);
      setPassphrase('');
    } else setError(describeError(r.error));
  }
  return (
    <Screen title="Verify a backup file" {...(busy ? {} : { onBack: () => router.back() })}>
      <Text variant="bodySmall" color="textMuted">
        Checks that a backup file opens with your passphrase. Nothing on this device changes, and it does not
        count towards reminders.
      </Text>
      {error && <Banner tone="danger" text={error} />}
      {busy ? (
        <Working progress={progress} />
      ) : summary ? (
        <>
          <Card>
            <Text style={{ fontWeight: '600' }}>This file was read and authenticated.</Text>
            <Text variant="bodySmall">{`Made ${formatWhen(summary.createdAt)}`}</Text>
            <Text variant="bodySmall">{`Contains ${describeCounts(summary.rowCounts)}.`}</Text>
          </Card>
          <Button kind="secondary" title="Done" onPress={() => router.back()} />
        </>
      ) : (
        <>
          <Button
            kind={file ? 'secondary' : 'primary'}
            icon="file"
            title={file ? 'Choose another file' : 'Choose a file'}
            onPress={() => void choose()}
          />
          {file && (
            <>
              <Text>{file.displayName}</Text>
              <TextField secret label="Passphrase" value={passphrase} onChangeText={setPassphrase} />
              <Button title="Verify" disabled={!passphrase} onPress={() => void verify()} />
            </>
          )}
        </>
      )}
    </Screen>
  );
}
