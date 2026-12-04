// The app's frame: three tabs along the bottom. Every file in src/app is a screen.
import { Tabs } from 'expo-router/tabs';
import { StatusBar } from 'expo-status-bar';
import { Text, type ColorValue } from 'react-native';
import { SettingsProvider } from '../lib/settings';
import { colors } from '../lib/theme';

// Simple text icons for now; proper icons come with the polish milestone.
const icon = (glyph: string) => ({ color }: { color: ColorValue }) => <Text style={{ color, fontSize: 20 }}>{glyph}</Text>;

export default function Layout() {
  return (
    <SettingsProvider>
      <StatusBar style="dark" />
      <Tabs
        screenOptions={{
          tabBarActiveTintColor: colors.accent,
          tabBarInactiveTintColor: colors.muted,
          headerTitleStyle: { color: colors.text },
        }}
      >
        <Tabs.Screen name="index" options={{ title: 'Library', tabBarIcon: icon('📚') }} />
        <Tabs.Screen name="search" options={{ title: 'Add a book', tabBarLabel: 'Search', tabBarIcon: icon('🔍') }} />
        <Tabs.Screen name="settings" options={{ title: 'Settings', tabBarIcon: icon('⚙︎') }} />
      </Tabs>
    </SettingsProvider>
  );
}
