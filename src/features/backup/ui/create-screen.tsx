import { router } from 'expo-router';
import { useState } from 'react';
import type { ExportOutcome } from '@/core/services';
import { Button, Screen } from '@/design-system';
import { ExportPanel, ExportResult } from './export-panel';
import { useSecureScreen } from './use-secure-screen';

export function CreateBackupScreen() {
  useSecureScreen();
  const [result, setResult] = useState<Extract<ExportOutcome, { status: 'verified' | 'unverified' }> | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  return (
    <Screen title="Create backup" {...(busy ? {} : { onBack: () => router.back() })}>
      {result ? (
        <>
          <ExportResult outcome={result} />
          {result.status === 'unverified' && (
            <Button title="Create it again" onPress={() => setResult(null)} />
          )}
          <Button kind="secondary" title="Done" onPress={() => router.back()} />
        </>
      ) : (
        <ExportPanel onFinished={setResult} onBusy={setBusy} />
      )}
    </Screen>
  );
}
