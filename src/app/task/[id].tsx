import { useLocalSearchParams } from 'expo-router';
import { TaskEditor } from '@/features/tasks/ui/task-editor';

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <TaskEditor key={id} id={id} />;
}
