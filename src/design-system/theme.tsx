import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, useColorScheme } from 'react-native';
import { dark, light, type Colors } from './tokens';

interface Theme {
  colors: Colors;
  isDark: boolean;
  reduceMotion: boolean;
}
const Context = createContext<Theme>({ colors: light, isDark: false, reduceMotion: false });
export const useTheme = () => useContext(Context);

export function ThemeProvider({
  mode,
  children,
}: {
  mode: 'system' | 'light' | 'dark';
  children: ReactNode;
}) {
  const system = useColorScheme();
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
    const s = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => s.remove();
  }, []);
  const isDark = mode === 'dark' || (mode === 'system' && system === 'dark');
  return (
    <Context.Provider value={{ colors: isDark ? dark : light, isDark, reduceMotion }}>
      {children}
    </Context.Provider>
  );
}
