import { useLocalSearchParams } from 'expo-router';
import { PlannerEditor } from '@/features/planner/ui/planner-editor';

export default function Route() {
  const { id, date } = useLocalSearchParams<{ id: string; date: string }>();
  return <PlannerEditor key={id} id={id} date={date} />;
}
