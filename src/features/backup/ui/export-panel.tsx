import { useRef, useState } from 'react';
import type { Progress } from '@/core/contracts';
import { describeError, refreshData, useServices, type ExportOutcome } from '@/core/services';
import { Banner, Button, Text, TextField } from '@/design-system';
import { COPY, describeVerified } from './copy';
import { Working } from './progress';

/** Passphrase twice, then create, save, read back and verify. Also used for the recovery backup. */
export function ExportPanel({
  onFinished,
  onBusy,
}: {
  onFinished: (o: Extract<ExportOutcome, { status: 'verified' | 'unverified' }>) => void;
  onBusy?: (busy: boolean) => void;
}) {
  const { backup, exportBackup } = useServices();
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [progress, setProgress] = useState<Progress | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'info' | 'danger'; text: string } | null>(null);
  const cancel = useRef({ cancelled: false });
  const longEnough = backup.validatePassphrase(first).ok;
  const matches = first === second;
  /** Once the file is being saved there is nothing left to cancel safely. */
  const cancellable = !progress || progress.phase === 'deriving-key' || progress.phase === 'encrypting';

  async function run() {
    cancel.current = { cancelled: false };
    setNotice(null);
    setProgress(null);
    setBusy(true);
    onBusy?.(true);
    const outcome = await exportBackup({
      passphrase: first,
      onProgress: setProgress,
      cancel: cancel.current,
    });
    setBusy(false);
    onBusy?.(false);
    refreshData();
    if (outcome.status === 'cancelled') setNotice({ tone: 'info', text: 'Cancelled. No backup was saved.' });
    else if (outcome.status === 'failed')
      setNotice({ tone: 'danger', text: `${describeError(outcome.error)} No backup was saved.` });
    else {
      setFirst('');
      setSecond('');
      onFinished(outcome);
    }
  }
  if (busy)
    return (
      <Working
        progress={progress}
        onCancel={cancellable ? () => void (cancel.current.cancelled = true) : undefined}
      />
    );
  return (
    <>
      {notice && <Banner tone={notice.tone} text={notice.text} />}
      <Banner tone="warning" text={COPY.passphraseLoss} />
      <TextField
        secret
        label="Passphrase"
        value={first}
        onChangeText={setFirst}
        error={first && !longEnough ? 'Use at least 12 characters.' : undefined}
      />
      <TextField
        secret
        label="Repeat passphrase"
        value={second}
        onChangeText={setSecond}
        error={second && !matches ? 'The passphrases do not match.' : undefined}
      />
      <Text variant="bodySmall" color="textMuted">
        {COPY.offline}
      </Text>
      <Button
        title="Create and choose where to save"
        disabled={!longEnough || !matches}
        onPress={() => void run()}
      />
    </>
  );
}

export function ExportResult({
  outcome,
}: {
  outcome: Extract<ExportOutcome, { status: 'verified' | 'unverified' }>;
}) {
  return outcome.status === 'verified' ? (
    <Banner tone="info" text={`Backup saved. ${describeVerified(outcome.at, outcome.fileName)}`} />
  ) : (
    <Banner tone="danger" text={`${COPY.exportUnverified} ${describeError(outcome.error)}`} />
  );
}
