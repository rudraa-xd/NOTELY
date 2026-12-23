import { useLocalSearchParams } from 'expo-router';
import { HabitEditor } from '@/features/habits/ui/habit-editor';

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <HabitEditor id={id} />;
}
