import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import type { BackupInspection, Progress, StagedRestore, StorageEstimate } from '@/core/contracts';
import { describeError, refreshData, useServices, type ExportOutcome } from '@/core/services';
import {
  Banner,
  Button,
  Card,
  DestructiveConfirmDialog,
  Screen,
  Section,
  Text,
  TextField,
} from '@/design-system';
import { COPY, describeCounts, formatBytes, formatWhen } from './copy';
import { ExportPanel, ExportResult } from './export-panel';
import { Working } from './progress';
import { useSecureScreen } from './use-secure-screen';

type Step =
  | { at: 'pick' }
  | { at: 'unlock'; cachePath: string; name: string; info: BackupInspection; storage: StorageEstimate }
  | { at: 'working'; cancellable: boolean }
  | { at: 'review'; staged: StagedRestore }
  | { at: 'recovery'; staged: StagedRestore }
  | { at: 'done' };

/** BACKUP_RESTORE.md section 4. Current data stays untouched until the last confirmation. */
export function RestoreScreen() {
  useSecureScreen();
  const { backup, backupFiles, reminders } = useServices();
  const [step, setStep] = useState<Step>({ at: 'pick' });
  const [error, setError] = useState<string | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [progress, setProgress] = useState<Progress | null>(null);
  const [exported, setExported] = useState<Extract<
    ExportOutcome,
    { status: 'verified' | 'unverified' }
  > | null>(null);
  const [asking, setAsking] = useState<'skip' | 'replace' | null>(null);
  const [exporting, setExporting] = useState(false);
  const cancel = useRef({ cancelled: false });
  const cleanup = useRef<{ planId: string | null }>({ planId: null });

  useEffect(
    () => () => {
      const { planId } = cleanup.current;
      if (planId) void backup.discardStaged({ planId });
      void backup.discardCacheFiles();
    },
    [backup],
  );

  async function choose() {
    setError(null);
    const picked = await backupFiles.chooseSourceFile();
    if (!picked.ok) {
      if (picked.error.code !== 'USER_CANCELLED') setError(describeError(picked.error));
      return;
    }
    const { cachePath, displayName } = picked.value;
    const info = await backup.inspect({ cachePath });
    if (!info.ok) return setError(describeError(info.error));
    const storage = await backup.estimateRestoreStorage({ cachePath, includeRecoveryBackup: true });
    if (!storage.ok) return setError(describeError(storage.error));
    setStep({ at: 'unlock', cachePath, name: displayName, info: info.value, storage: storage.value });
  }
  async function stage(from: Extract<Step, { at: 'unlock' }>) {
    setError(null);
    setProgress(null);
    cancel.current = { cancelled: false };
    setStep({ at: 'working', cancellable: true });
    const r = await backup.stageRestore({
      cachePath: from.cachePath,
      passphrase,
      onProgress: setProgress,
      cancel: cancel.current,
    });
    if (!r.ok) {
      if (r.error.code !== 'CANCELLED') setError(`${describeError(r.error)} Your data was not changed.`);
      return setStep(from);
    }
    setPassphrase('');
    cleanup.current.planId = r.value.planId;
    setStep({ at: 'review', staged: r.value });
  }
  async function activate(staged: StagedRestore) {
    setAsking(null);
    setProgress({ phase: 'checking', done: 0, total: null });
    setStep({ at: 'working', cancellable: false });
    const r = await backup.activateRestore({ planId: staged.planId });
    cleanup.current.planId = null;
    refreshData();
    if (r.ok) {
      await reminders.reconcile();
      setStep({ at: 'done' });
    } else {
      setError(describeError(r.error));
      setStep({ at: 'pick' });
    }
  }
  async function leave() {
    if (step.at === 'review' || step.at === 'recovery') {
      await backup.discardStaged({ planId: step.staged.planId });
      cleanup.current.planId = null;
    }
    router.back();
  }

  const locked = step.at === 'working' || exporting;
  return (
    <Screen title="Restore from backup" {...(locked ? {} : { onBack: () => void leave() })}>
      {error && <Banner tone="danger" text={error} />}
      {step.at === 'pick' && (
        <>
          <Text>
            Choose a .notelybak file. It is checked completely before anything on this device changes.
          </Text>
          <Button icon="file" title="Choose a file" onPress={() => void choose()} />
        </>
      )}
      {step.at === 'unlock' && (
        <>
          <Card>
            <Text style={{ fontWeight: '600' }}>{step.name}</Text>
            <Text variant="bodySmall">{`Says it was made ${formatWhen(step.info.createdAt)} by version ${step.info.appVersion}.`}</Text>
            <Text variant="bodySmall" color="textMuted">
              These details are unverified until the file is decrypted.
            </Text>
          </Card>
          {!step.storage.sufficient && (
            <Banner
              tone="warning"
              text={`Restoring with a recovery backup needs about ${formatBytes(step.storage.requiredBytes)}, and ${formatBytes(step.storage.availableBytes)} is free. Free up space first.`}
            />
          )}
          <TextField secret label="Passphrase" value={passphrase} onChangeText={setPassphrase} />
          <Button title="Check this backup" disabled={!passphrase} onPress={() => void stage(step)} />
          <Button kind="secondary" title="Choose another file" onPress={() => void choose()} />
        </>
      )}
      {step.at === 'working' && (
        <Working
          progress={progress}
          onCancel={step.cancellable ? () => void (cancel.current.cancelled = true) : undefined}
        />
      )}
      {step.at === 'review' && (
        <>
          <Section title="Will be restored">
            <Card>
              <Text>{describeCounts(step.staged.willRestore)}</Text>
              <Text
                variant="bodySmall"
                color="textMuted"
              >{`From ${formatWhen(step.staged.summary.createdAt)}`}</Text>
            </Card>
          </Section>
          <Section title="Will be deleted from this device">
            <Card>
              <Text>{describeCounts(step.staged.willDelete)}</Text>
            </Card>
          </Section>
          {step.staged.liveDataIsEmpty ? (
            <Button title="Restore" onPress={() => setAsking('replace')} />
          ) : (
            <>
              <Banner tone="warning" text={COPY.replace} />
              {exported && <ExportResult outcome={exported} />}
              {exported?.status === 'verified' ? (
                <Button kind="danger" title="Continue to restore" onPress={() => setAsking('replace')} />
              ) : (
                <>
                  <Button
                    title="Back up current data first"
                    onPress={() => setStep({ at: 'recovery', staged: step.staged })}
                  />
                  <Button
                    kind="secondary"
                    title="Continue without a backup"
                    onPress={() => setAsking('skip')}
                  />
                </>
              )}
            </>
          )}
          <Button kind="ghost" title="Cancel restore" onPress={() => void leave()} />
        </>
      )}
      {step.at === 'recovery' && (
        <>
          <Text>
            Save a backup of what is on this device now. You can restore it later if you change your mind.
          </Text>
          <ExportPanel
            onBusy={setExporting}
            onFinished={(o) => {
              setExported(o);
              setStep({ at: 'review', staged: step.staged });
            }}
          />
          {!exporting && (
            <Button
              kind="ghost"
              title="Go back"
              onPress={() => setStep({ at: 'review', staged: step.staged })}
            />
          )}
        </>
      )}
      {step.at === 'done' && (
        <>
          <Banner tone="info" text="Your data was restored from the backup." />
          <Button title="Go to Today" onPress={() => router.dismissTo('/')} />
        </>
      )}
      {asking === 'skip' && step.at === 'review' && (
        <DestructiveConfirmDialog
          title="Continue without a backup?"
          body="What is on this device now will be gone for good after the restore."
          confirmLabel="Continue without a backup"
          onCancel={() => setAsking(null)}
          onConfirm={() => setAsking('replace')}
        />
      )}
      {asking === 'replace' && step.at === 'review' && (
        <DestructiveConfirmDialog
          title={step.staged.liveDataIsEmpty ? 'Restore this backup?' : 'Replace all data?'}
          body={
            step.staged.liveDataIsEmpty
              ? 'There is nothing on this device yet, so nothing will be lost.'
              : COPY.replace
          }
          confirmLabel={step.staged.liveDataIsEmpty ? 'Restore' : 'Replace all data'}
          {...(step.staged.liveDataIsEmpty ? {} : { typed: 'REPLACE' })}
          onCancel={() => setAsking(null)}
          onConfirm={() => void activate(step.staged)}
        />
      )}
    </Screen>
  );
}
