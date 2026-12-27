import { Tabs } from 'expo-router/js-tabs';
import { Icon, useTheme, type IconName } from '@/design-system';

const TABS: { name: string; title: string; icon: IconName }[] = [
  { name: 'index', title: 'Today', icon: 'sun' },
  { name: 'tasks', title: 'Tasks', icon: 'check-square' },
  { name: 'notes', title: 'Notes', icon: 'file-text' },
  { name: 'habits', title: 'Habits', icon: 'repeat' },
  { name: 'planner', title: 'Planner', icon: 'calendar' },
];

export default function TabsLayout() {
  const { colors } = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: colors.primaryText,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: { backgroundColor: colors.bg, borderTopColor: colors.border },
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      {TABS.map((t) => (
        <Tabs.Screen
          key={t.name}
          name={t.name}
          options={{
            title: t.title,
            tabBarIcon: ({ focused }) => <Icon name={t.icon} color={focused ? 'primaryText' : 'textMuted'} />,
          }}
        />
      ))}
    </Tabs>
  );
}
