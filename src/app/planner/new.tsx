import { useLocalSearchParams } from 'expo-router';
import { PlannerEditor } from '@/features/planner/ui/planner-editor';

export default function Route() {
  const { date } = useLocalSearchParams<{ date?: string }>();
  return <PlannerEditor {...(date ? { date } : {})} />;
}
