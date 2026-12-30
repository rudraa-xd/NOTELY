import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { AppError, Note } from '@/core/contracts';
import { refreshData, useServices } from '@/core/services';

const SAVE_DELAY = 500;
export interface Draft {
  title: string;
  body: string;
}

/**
 * Autosave. Text is written shortly after typing stops, and at once when the screen closes or the
 * app goes to the background. A new note is created with its first character, never empty.
 */
export function useNoteDraft(initialId: string | undefined, folderId: string | null) {
  const { notes } = useServices();
  const [note, setNote] = useState<Note | null>(null);
  const [draft, setDraft] = useState<Draft>({ title: '', body: '' });
  const [ready, setReady] = useState(!initialId);
  const [error, setError] = useState<AppError | null>(null);
  /** True while typed text has not reached the database. */
  const [unsaved, setUnsaved] = useState(false);
  const id = useRef(initialId);
  const pending = useRef<Draft | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const gone = useRef(false);

  const reload = useCallback(async () => {
    if (!id.current) return;
    const r = await notes.get(id.current);
    if (r.ok) setNote(r.value);
    else setError(r.error);
  }, [notes]);

  useEffect(() => {
    if (!initialId) return;
    void notes.get(initialId).then((r) => {
      if (!r.ok) return setError(r.error);
      setNote(r.value);
      setDraft({ title: r.value.title, body: r.value.body });
      setReady(true);
    });
  }, [initialId, notes]);

  /** Writes run one after another, so an older text never overwrites a newer one. */
  const flush = useCallback((): Promise<void> => {
    clearTimeout(timer.current);
    chain.current = chain.current.then(async () => {
      const next = pending.current;
      if (!next || gone.current) return;
      pending.current = null;
      const r = id.current ? await notes.update(id.current, next) : await notes.create({ ...next, folderId });
      if (r.ok) {
        id.current = r.value.id;
        setNote(r.value);
        setError(null);
        setUnsaved(pending.current !== null);
        refreshData();
      } else {
        pending.current ??= next; // keep the text and try again on the next change or close
        setError(r.error);
      }
    });
    return chain.current;
  }, [notes, folderId]);

  const change = useCallback(
    (patch: Partial<Draft>) =>
      setDraft((d) => {
        const next = { ...d, ...patch };
        if (id.current || next.title.trim() || next.body.trim()) {
          pending.current = next;
          setUnsaved(true);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => void flush(), SAVE_DELAY);
        } else {
          pending.current = null;
          setUnsaved(false);
        }
        return next;
      }),
    [flush],
  );

  useEffect(() => {
    const s = AppState.addEventListener('change', (state) => {
      if (state !== 'active') void flush();
    });
    return () => {
      s.remove();
      void flush();
    };
  }, [flush]);

  /** Synchronizes state after an out-of-band atomic update (such as attachment import/removal). */
  const syncNote = useCallback((nextNote: Note) => {
    clearTimeout(timer.current);
    pending.current = null;
    id.current = nextNote.id;
    setNote(nextNote);
    setDraft({ title: nextNote.title, body: nextNote.body });
    setReady(true);
    setError(null);
    setUnsaved(false);
    refreshData();
  }, []);

  const getId = useCallback(() => id.current, []);

  /** After a delete, nothing may write the note back. */
  const discard = useCallback(() => {
    gone.current = true;
    pending.current = null;
    clearTimeout(timer.current);
  }, []);
  return { note, draft, ready, error, unsaved, change, flush, reload, discard, syncNote, getId };
}
