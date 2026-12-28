import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AppState, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { DbGateState } from '@/core/contracts';
import { createApp, type AppRuntime } from '@/core/db/compose';
import { refreshData, ServicesProvider, useMessages, usePreference } from '@/core/services';
import { Snackbar, ThemeProvider, useTheme } from '@/design-system';
import { EraseContext } from '@/features/settings/ui/erase-context';
import { BlockedScreen } from '@/features/settings/ui/blocked-screen';

export { ErrorBoundary } from '@/features/settings/ui/error-boundary';

void SplashScreen.preventAutoHideAsync();
let runtime: AppRuntime | null = null;
const app = () => (runtime ??= createApp());
const FAILED: DbGateState = {
  status: 'blocked',
  reason: 'UNKNOWN',
  canRestoreFromBackup: false,
  canEraseAndStartFresh: false,
};

export default function RootLayout() {
  const [state, setState] = useState<DbGateState | null>(null);
  const run = useCallback(async (work: () => Promise<DbGateState>) => {
    setState(null);
    setState(await work().catch(() => FAILED));
    refreshData();
    void SplashScreen.hideAsync();
  }, []);
  const start = useCallback(() => void run(() => app().start()), [run]);
  const erase = useCallback(() => run(() => app().eraseAllData()), [run]);
  useEffect(start, [start]);
  useEffect(() => {
    // Coming back after midnight must show the new day.
    const s = AppState.addEventListener('change', (next) => next === 'active' && refreshData());
    return () => s.remove();
  }, []);

  if (!state) return null;
  if (state.status === 'blocked')
    return (
      <SafeAreaProvider>
        <ThemeProvider mode="system">
          <BlockedScreen state={state} onRetry={start} onErase={() => void erase()} />
        </ThemeProvider>
      </SafeAreaProvider>
    );
  return (
    <SafeAreaProvider>
      <ServicesProvider value={app().services}>
        <EraseContext.Provider value={erase}>
          <Themed>
            <Navigation />
          </Themed>
        </EraseContext.Provider>
      </ServicesProvider>
    </SafeAreaProvider>
  );
}

function Themed({ children }: { children: ReactNode }) {
  return <ThemeProvider mode={usePreference('theme.mode')}>{children}</ThemeProvider>;
}

function Navigation() {
  const { colors, isDark, reduceMotion } = useTheme();
  const { message, clear } = useMessages();
  useEffect(() => void SystemUI.setBackgroundColorAsync(colors.bg), [colors.bg]);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
          // Android's own transition takes 450 ms; this one takes 200.
          animation: reduceMotion ? 'none' : 'ios_from_right',
        }}
      />
      {message && <Snackbar key={message.key} text={message.text} onDismiss={clear} />}
    </View>
  );
}
