import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { removeDatabaseFiles, removeFile, toUri } from '@/core/db/expo-platform';
import type { EngineFiles } from './ports';

const file = (p: string) => new File(toUri(p));
const toPath = (uri: string) => decodeURIComponent(uri.replace(/^file:\/\//, ''));

export const expoEngineFiles: EngineFiles = {
  exists: (p) => file(p).exists,
  size: (p) => file(p).size,
  openRead: (p) => {
    const h = file(p).open(FileMode.ReadOnly);
    return { read: (n) => h.readBytes(n), close: () => h.close() };
  },
  create: (p) => {
    const f = file(p);
    f.create({ overwrite: true });
    const h = f.open(FileMode.WriteOnly);
    return { write: (b) => h.writeBytes(b), close: () => h.close() };
  },
  move: (from, to) => file(from).moveSync(file(to), { overwrite: true }),
  moveDir: (from, to) => {
    const src = new Directory(toUri(from));
    const dst = new Directory(toUri(to));
    if (dst.exists) dst.delete();
    if (!src.exists) return;
    dst.parentDirectory.create({ intermediates: true, idempotent: true });
    src.moveSync(dst, { overwrite: true });
  },
  remove: removeFile,
  removeDir: (d) => {
    const dir = new Directory(toUri(d));
    if (dir.exists) dir.delete();
  },
  removeDatabase: removeDatabaseFiles,
  list: (d) => {
    const dir = new Directory(toUri(d));
    return dir.exists ? dir.list().map((e) => toPath(e.uri)) : [];
  },
  ensureDir: (d) => new Directory(toUri(d)).create({ intermediates: true, idempotent: true }),
  readText: (p) => file(p).textSync(),
  writeText: (p, text) => {
    const f = file(p);
    if (!f.exists) f.create();
    f.writeSync(text);
  },
  freeBytes: () => Paths.availableDiskSpace,
};
