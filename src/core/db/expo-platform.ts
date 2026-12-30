import * as SecureStore from 'expo-secure-store';
import { File, FileMode } from 'expo-file-system';
import type { DbFiles, DbKeyStore } from './db-gate';

const KEY_ALIAS = 'db.key.v1';
const ATTACHMENT_KEY_ALIAS = 'attachments.key.v1';

export const toUri = (path: string): string =>
  path.startsWith('file://') ? path : `file://${path.split('/').map(encodeURIComponent).join('/')}`;

export function removeFile(path: string): void {
  const f = new File(toUri(path));
  if (f.exists) f.delete();
}
export function removeDatabaseFiles(path: string): void {
  for (const suffix of ['', '-wal', '-shm', '-journal']) removeFile(path + suffix);
}

export const expoDbFiles: DbFiles = {
  exists: (p) => new File(toUri(p)).exists,
  readHead: (p, n) => {
    const handle = new File(toUri(p)).open(FileMode.ReadOnly);
    try {
      return handle.readBytesSync(n);
    } finally {
      handle.close();
    }
  },
  deleteDatabase: removeDatabaseFiles,
};

/** Keystore-backed storage. Reading never prompts, and the value never leaves this device. */
export const expoKeyStore: DbKeyStore = {
  read: () => SecureStore.getItemAsync(KEY_ALIAS),
  write: (hex) => SecureStore.setItemAsync(KEY_ALIAS, hex),
  remove: () => SecureStore.deleteItemAsync(KEY_ALIAS),
};

export const expoAttachmentKeyStore: DbKeyStore = {
  read: () => SecureStore.getItemAsync(ATTACHMENT_KEY_ALIAS),
  write: (hex) => SecureStore.setItemAsync(ATTACHMENT_KEY_ALIAS, hex),
  remove: () => SecureStore.deleteItemAsync(ATTACHMENT_KEY_ALIAS),
};
