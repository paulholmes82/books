// The app's outer frame: theme, settings and the phone's database are
// available to every screen; the tabs sit underneath, and a book's page,
// the barcode scanner, the chat, your stats and your preferences open on top.
import { Stack } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { DataProvider } from '../lib/data';
import { SettingsProvider } from '../lib/settings';
import { ThemeRoot, useAppTheme } from '../lib/theme';

function Screens() {
  const theme = useAppTheme();
  return (
    <DataProvider fallback={<View style={{ flex: 1, justifyContent: 'center', backgroundColor: theme.colors.background }}><ActivityIndicator color={theme.colors.primary} /></View>}>
      <Stack screenOptions={{
        headerShadowVisible: false,
        headerStyle: { backgroundColor: theme.colors.surface },
        headerTintColor: theme.colors.onSurface,
        headerTitleStyle: { fontSize: 22 },
        contentStyle: { backgroundColor: theme.colors.background },
      }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="book/[id]" options={{ title: '' }} />
        <Stack.Screen name="scan" options={{ title: 'Scan a barcode', headerShown: false, animation: 'slide_from_bottom' }} />
        <Stack.Screen name="scans" options={{ title: 'Scanned offline' }} />
        <Stack.Screen name="edit" options={{ title: 'Add by hand' }} />
        <Stack.Screen name="chat" options={{ title: 'Ask about books' }} />
        <Stack.Screen name="stats" options={{ title: 'Your reading' }} />
        <Stack.Screen name="preferences" options={{ title: 'Your tastes' }} />
      </Stack>
    </DataProvider>
  );
}

export default function Root() {
  return (
    <SettingsProvider>
      <ThemeRoot>
        <Screens />
      </ThemeRoot>
    </SettingsProvider>
  );
}
