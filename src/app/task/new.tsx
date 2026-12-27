import { useLocalSearchParams } from 'expo-router';
import { TaskEditor } from '@/features/tasks/ui/task-editor';

export default function Route() {
  const { due } = useLocalSearchParams<{ due?: string }>();
  return <TaskEditor {...(due ? { dueDate: due } : {})} />;
}
