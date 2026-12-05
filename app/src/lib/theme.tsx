// The app's Material 3 theme: colours from the phone's wallpaper (Material You)
// on Android 12+, Material's baseline colours on older phones, and light or
// dark to match the phone's setting. Shared with React Native Paper (buttons,
// chips, cards...) and with the navigation headers.
import { ThemeProvider as NavThemeProvider, DarkTheme as NavDark, DefaultTheme as NavLight } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState, useColorScheme } from 'react-native';
import { MD3DarkTheme, MD3LightTheme, PaperProvider, useTheme, type MD3Theme } from 'react-native-paper';
import { getSystemPalette } from '../../modules/reads-colors';
import { schemeFromPalette } from './m3';

export type AppTheme = MD3Theme & { colors: MD3Theme['colors'] & { success: string } };

export const useAppTheme = () => useTheme<AppTheme>();

export function ThemeRoot({ children }: { children: ReactNode }) {
  const dark = useColorScheme() === 'dark';
  // Re-read the palette when the app comes back, in case the wallpaper changed.
  const [palette, setPalette] = useState(getSystemPalette);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') setPalette(getSystemPalette()); });
    return () => sub.remove();
  }, []);

  const theme = useMemo<AppTheme>(() => {
    const base = dark ? MD3DarkTheme : MD3LightTheme;
    const dynamic = schemeFromPalette(palette, dark);
    return {
      ...base,
      roundness: 4,
      colors: { ...base.colors, ...(dynamic ?? {}), success: dark ? '#8BD69B' : '#2E6B3F' },
    };
  }, [dark, palette]);

  const nav = useMemo(() => {
    const base = dark ? NavDark : NavLight;
    const c = theme.colors;
    return {
      ...base,
      colors: { ...base.colors, primary: c.primary, background: c.background, card: c.surface, text: c.onSurface, border: c.outlineVariant, notification: c.error },
    };
  }, [dark, theme]);

  return (
    <PaperProvider theme={theme}>
      <NavThemeProvider value={nav}>
        <StatusBar style={dark ? 'light' : 'dark'} />
        {children}
      </NavThemeProvider>
    </PaperProvider>
  );
}
