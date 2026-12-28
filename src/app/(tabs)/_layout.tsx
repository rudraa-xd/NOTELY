import { Tabs } from 'expo-router/js-tabs';
import { useEffect, useRef, useState } from 'react';
import { PanResponder, View } from 'react-native';
import {
  GlassTabBar,
  isSideways,
  swipeTarget,
  useTabBarSpace,
  useTheme,
  type IconName,
} from '@/design-system';

const TABS: { name: string; title: string; icon: IconName }[] = [
  { name: 'index', title: 'Today', icon: 'sun' },
  { name: 'tasks', title: 'Tasks', icon: 'check-square' },
  { name: 'notes', title: 'Notes', icon: 'file-text' },
  { name: 'habits', title: 'Habits', icon: 'repeat' },
  { name: 'planner', title: 'Planner', icon: 'calendar' },
];

export default function TabsLayout() {
  const { colors, reduceMotion } = useTheme();
  // Where the tabs are now, for the swipe across a screen.
  const tabs = useRef({ index: 0, open: (_: number) => {} });
  // Touches on the bar belong to the bar, which has its own drag.
  const barSpace = useTabBarSpace();
  const [height, setHeight] = useState(0);
  const barTop = useRef(Infinity);
  useEffect(() => {
    // No bar means the keyboard is up: then a sideways drag is for the text, not the tabs.
    barTop.current = !height ? Infinity : barSpace ? height - barSpace : 0;
  }, [height, barSpace]);
  const swiped = useRef(false);
  const [swipe] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (e, g) =>
        e.nativeEvent.pageY < barTop.current && isSideways(g.dx, g.dy),
      onPanResponderGrant: () => {
        swiped.current = false;
      },
      // Acts while the finger is still moving: one tab per swipe.
      onPanResponderMove: (_, g) => {
        const { index, open } = tabs.current;
        const to = swipeTarget(index, g.dx, TABS.length);
        if (swiped.current || to === index) return;
        swiped.current = true;
        open(to);
      },
    }),
  );
  return (
    <View style={{ flex: 1 }} onLayout={(e) => setHeight(e.nativeEvent.layout.height)} {...swipe.panHandlers}>
      <Tabs
        screenOptions={{
          headerShown: false,
          // All five are built at start, so the first visit to a tab does not stall.
          lazy: false,
          sceneStyle: { backgroundColor: colors.bg },
          animation: reduceMotion ? 'none' : 'shift',
          transitionSpec: { animation: 'timing', config: { duration: 110 } },
        }}
        tabBar={({ state, emitter, navigateToTab }) => {
          tabs.current = { index: state.index, open: (i) => navigateToTab(state.routes[i]!.key) };
          return (
            <GlassTabBar
              index={state.index}
              items={state.routes.map((route, i) => ({
                key: route.key,
                // Every route in this group is one of the screens listed below.
                ...TABS.find((t) => t.name === route.name)!,
                onPress: () => {
                  const event = emitter.emit({
                    type: 'tabPress',
                    target: route.key,
                    canPreventDefault: true,
                  });
                  if (i !== state.index && !event.defaultPrevented) navigateToTab(route.key);
                },
                onLongPress: () => emitter.emit({ type: 'tabLongPress', target: route.key }),
              }))}
            />
          );
        }}
      >
        {TABS.map((t) => (
          <Tabs.Screen key={t.name} name={t.name} options={{ title: t.title }} />
        ))}
      </Tabs>
    </View>
  );
}
