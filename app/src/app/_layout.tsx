// The app's outer frame: settings and the phone's database are available to
// every screen; the tabs sit underneath, and a book's page opens on top.
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View } from 'react-native';
import { DataProvider } from '../lib/data';
import { SettingsProvider } from '../lib/settings';
import { colors } from '../lib/theme';

export default function Root() {
  return (
    <SettingsProvider>
      <DataProvider fallback={<View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator color={colors.accent} /></View>}>
        <StatusBar style="dark" />
        <Stack screenOptions={{ headerTintColor: colors.accent, headerTitleStyle: { color: colors.text } }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="book/[id]" options={{ title: '' }} />
        </Stack>
      </DataProvider>
    </SettingsProvider>
  );
}
