import { router } from 'expo-router';
import type { NoteSummary } from '@/core/contracts';
import { formatInstant } from '@/core/time';
import { Icon, ListItem } from '@/design-system';
import { plainPreview } from './markdown';

export function NoteRow({ note }: { note: NoteSummary }) {
  const preview = plainPreview(note.preview).slice(0, 90);
  const title = note.title || preview || 'Untitled note';
  const details = [
    note.archivedAt !== null && 'Archived',
    formatInstant(note.updatedAt, 'd MMM yyyy'),
    note.title && preview,
  ].filter(Boolean);
  return (
    <ListItem
      title={title}
      subtitle={details.join(' · ')}
      label={[note.isPinned && 'Pinned', title, ...details].filter(Boolean).join(', ')}
      onPress={() => router.push(`/note/${note.id}`)}
      trailing={note.isPinned && <Icon name="bookmark" size={18} color="primary" />}
    />
  );
}
