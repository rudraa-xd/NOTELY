import { useLocalSearchParams } from 'expo-router';
import { HabitDetail } from '@/features/habits/ui/habit-detail';

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <HabitDetail key={id} id={id} />;
}
