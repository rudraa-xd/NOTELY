import { Tabs } from 'expo-router/js-tabs';
import { GlassTabBar, useTheme, type IconName } from '@/design-system';

const TABS: { name: string; title: string; icon: IconName }[] = [
  { name: 'index', title: 'Today', icon: 'sun' },
  { name: 'tasks', title: 'Tasks', icon: 'check-square' },
  { name: 'notes', title: 'Notes', icon: 'file-text' },
  { name: 'habits', title: 'Habits', icon: 'repeat' },
  { name: 'planner', title: 'Planner', icon: 'calendar' },
];

export default function TabsLayout() {
  const { colors, reduceMotion } = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.bg },
        animation: reduceMotion ? 'none' : 'shift',
      }}
      tabBar={({ state, emitter, navigateToTab }) => (
        <GlassTabBar
          index={state.index}
          items={state.routes.map((route, i) => ({
            key: route.key,
            // Every route in this group is one of the screens listed below.
            ...TABS.find((t) => t.name === route.name)!,
            onPress: () => {
              const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (i !== state.index && !event.defaultPrevented) navigateToTab(route.key);
            },
            onLongPress: () => emitter.emit({ type: 'tabLongPress', target: route.key }),
          }))}
        />
      )}
    >
      {TABS.map((t) => (
        <Tabs.Screen key={t.name} name={t.name} options={{ title: t.title }} />
      ))}
    </Tabs>
  );
}
