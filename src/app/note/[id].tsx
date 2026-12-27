import { useLocalSearchParams } from 'expo-router';
import { NoteEditor } from '@/features/notes/ui/note-editor';

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <NoteEditor key={id} id={id} />;
}
