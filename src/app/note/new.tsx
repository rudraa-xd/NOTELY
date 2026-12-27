import { NoteEditor } from '@/features/notes/ui/note-editor';
import { useNotesFilter } from '@/features/notes/ui/notes-screen';

/** A note started while a folder is selected belongs to that folder. */
export default function Route() {
  const folderId = useNotesFilter((s) => s.folderId);
  return <NoteEditor {...(folderId !== 'any' ? { folderId } : {})} />;
}
