// Three tabs along the bottom: Library, Search, Settings.
import { Tabs } from 'expo-router/tabs';
import { Text, type ColorValue } from 'react-native';
import { colors } from '../../lib/theme';

// Simple text icons for now; proper icons come with the polish milestone.
const icon = (glyph: string) => ({ color }: { color: ColorValue }) => <Text style={{ color, fontSize: 20 }}>{glyph}</Text>;

export default function TabsLayout() {
  return (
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
  );
}
