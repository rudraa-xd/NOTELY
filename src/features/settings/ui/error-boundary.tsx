import type { ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { Pressable, Text, useColorScheme, View } from 'react-native';
import { dark, light, space, TOUCH, type } from '@/design-system';

/** Outside every provider, so it relies on nothing but tokens. The error itself is never shown or logged. */
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  const c = useColorScheme() === 'dark' ? dark : light;
  useEffect(() => void SplashScreen.hideAsync(), []);
  return (
    <View
      style={{ flex: 1, justifyContent: 'center', padding: space.s5, gap: space.s4, backgroundColor: c.bg }}
    >
      <Text accessibilityRole="header" style={[type.title, { color: c.text }]}>
        Something went wrong
      </Text>
      <Text style={[type.body, { color: c.text }]}>
        This screen stopped working. Your saved data was not changed.
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => void retry()}
        style={{ minHeight: TOUCH, justifyContent: 'center' }}
      >
        <Text style={[type.body, { color: c.primaryText, fontWeight: '600' }]}>Try again</Text>
      </Pressable>
    </View>
  );
}
