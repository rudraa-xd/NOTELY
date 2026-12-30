import fs from 'node:fs';
import { join } from 'node:path';
import { render, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import type { BackupFileGateway, NoteAttachmentGateway } from '@/core/contracts';
import { createLiveConnection } from '@/core/db/live-connection';
import { createFixture, value } from '@/core/db/testing/fixture';
import { refreshData, ServicesProvider, useMessages, type AppServices } from '@/core/services';
import { Snackbar, ThemeProvider } from '@/design-system';
import type { PdfOpener } from '@/features/notes/data/attachment-service';
import { createDevice, PASSPHRASE } from '@/features/backup/engine/testing/harness';
import { createReferenceCrypto } from '@/features/backup/engine/testing/node-ports';
import { createExportFlow } from '@/features/backup/platform/export-flow';
import { createReminderScheduler, type Notifier } from '@/features/backup/platform/reminder-scheduler';

/**
 * The real services over an in-memory database, with real encryption. Only what Android provides is
 * replaced: the file picker (a folder on disk), PDF intent viewer, and notifications.
 */
export async function createTestApp(o: { crypto?: boolean } = {}) {
  const crypto = o.crypto === false ? null : await createReferenceCrypto();
  const device = createDevice(crypto);
  const launched = await device.launch();
  const pdfOpener = {
    openPdf: jest.fn<Promise<void>, Parameters<PdfOpener['openPdf']>>(async () => undefined),
  };
  const app = createFixture(
    createLiveConnection(() => launched.conn()),
    '2026-03-11',
    {
      crypto,
      attachmentsDir: device.paths.liveAttachments,
      attachmentKeys: launched.attachmentKeys,
      pdfOpener,
    },
  );
  app.preferences.ensureFirstRun();
  const { store: preferences, deviceStatus } = app.preferences;
  const shared = join(device.root, 'shared');
  fs.mkdirSync(shared, { recursive: true });

  const picker: {
    source: string | null;
    destination: boolean;
    attachmentImage: { path: string; name: string; mimeType?: string } | null;
    attachmentPdf: { path: string; name: string; mimeType?: string } | null;
  } = { source: null, destination: true, attachmentImage: null, attachmentPdf: null };
  const cancelled = { ok: false, error: { code: 'USER_CANCELLED', message: '' } } as const;
  const toCache = (from: string) => {
    const cachePath = join(device.cacheDir, `picked-${app.newId()}`);
    fs.mkdirSync(device.cacheDir, { recursive: true });
    fs.copyFileSync(from, cachePath);
    return cachePath;
  };
  const backupFiles: BackupFileGateway = {
    chooseDestination: async (name) =>
      picker.destination
        ? { ok: true, value: { opaqueUri: join(shared, name), displayName: name } }
        : cancelled,
    copyCacheFileToDestination: async (cachePath, d) => {
      fs.copyFileSync(cachePath, d.opaqueUri);
      return { ok: true, value: { bytesWritten: fs.statSync(d.opaqueUri).size } };
    },
    readBackFromDestination: async (d) => ({ ok: true, value: { cachePath: toCache(d.opaqueUri) } }),
    chooseSourceFile: async () => {
      if (!picker.source) return cancelled;
      const sizeBytes = fs.statSync(picker.source).size;
      return {
        ok: true,
        value: { cachePath: toCache(picker.source), displayName: 'picked.notelybak', sizeBytes },
      };
    },
    deleteCacheFile: async (p) => {
      fs.rmSync(p, { force: true });
      return { ok: true, value: undefined };
    },
  };
  const noteAttachmentFiles: NoteAttachmentGateway = {
    pickImage: async () => {
      if (!picker.attachmentImage) return cancelled;
      const cachePath = toCache(picker.attachmentImage.path);
      return {
        ok: true,
        value: {
          cachePath,
          displayName: picker.attachmentImage.name,
          mimeType: picker.attachmentImage.mimeType ?? 'image/png',
          byteSize: fs.statSync(cachePath).size,
        },
      };
    },
    pickPdf: async () => {
      if (!picker.attachmentPdf) return cancelled;
      const cachePath = toCache(picker.attachmentPdf.path);
      return {
        ok: true,
        value: {
          cachePath,
          displayName: picker.attachmentPdf.name,
          mimeType: picker.attachmentPdf.mimeType ?? 'application/pdf',
          byteSize: fs.statSync(cachePath).size,
        },
      };
    },
    deletePickedCacheFile: async (p) => {
      fs.rmSync(p, { force: true });
    },
  };
  const notifier: jest.Mocked<Notifier> = {
    permission: jest.fn(async () => 'granted' as const),
    request: jest.fn(async () => 'granted' as const),
    schedule: jest.fn(async (_at: number) => 'n1'),
    cancel: jest.fn(async (_id: string) => undefined),
  };
  const reminders = createReminderScheduler({
    preferences,
    deviceStatus,
    notifier,
    time: app.time,
    backupAvailable: o.crypto !== false,
  });
  const services: AppServices = {
    ...app,
    preferences,
    deviceStatus,
    noteAttachmentFiles,
    backup: launched.service,
    backupAvailable: o.crypto !== false,
    backupFiles,
    exportBackup: createExportFlow({
      backup: launched.service,
      files: backupFiles,
      deviceStatus,
      reminders,
      time: app.time,
    }).run,
    reminders,
    appVersion: '0.1.0',
  };
  return {
    ...app,
    services,
    device,
    shared,
    picker,
    notifier,
    pdfOpener,
    value,
    destroy: () => {
      app.cleanupAttachments();
      device.destroy();
    },
  };
}
export type TestApp = Awaited<ReturnType<typeof createTestApp>>;

function Messages() {
  const { message, clear } = useMessages();
  return message && <Snackbar key={message.key} text={message.text} onDismiss={clear} />;
}
export const show = (app: TestApp, ui: ReactElement) =>
  render(
    <ServicesProvider value={app.services}>
      <ThemeProvider mode="light">
        {ui}
        <Messages />
      </ThemeProvider>
    </ServicesProvider>,
  );
export { PASSPHRASE, refreshData, screen, waitFor };
