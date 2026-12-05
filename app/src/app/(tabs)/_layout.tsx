// The Material 3 navigation bar: Library, Discover, Search, Settings.
import { Tabs } from 'expo-router/tabs';
import { BottomNavigation } from 'react-native-paper';
import type { IconName } from '../../components/ui';
import { useAppTheme } from '../../lib/theme';

const TABS: Record<string, { title: string; label: string; icon: IconName; focused: IconName }> = {
  index: { title: 'Library', label: 'Library', icon: 'bookshelf', focused: 'bookshelf' },
  discover: { title: 'Discover', label: 'Discover', icon: 'star-four-points-outline', focused: 'star-four-points' },
  search: { title: 'Add a book', label: 'Search', icon: 'magnify', focused: 'magnify' },
  settings: { title: 'Settings', label: 'Settings', icon: 'cog-outline', focused: 'cog' },
};

export default function TabsLayout() {
  const theme = useAppTheme();
  return (
    <Tabs
      screenOptions={{
        headerShadowVisible: false,
        headerStyle: { backgroundColor: theme.colors.surface },
        headerTintColor: theme.colors.onSurface,
        headerTitleStyle: { fontSize: 22 },
      }}
      tabBar={({ state, emitter, navigateToTab, insets }) => (
        <BottomNavigation.Bar
          navigationState={{
            index: state.index,
            routes: state.routes.map((r) => ({
              key: r.key,
              title: TABS[r.name]?.label ?? r.name,
              focusedIcon: TABS[r.name]?.focused,
              unfocusedIcon: TABS[r.name]?.icon,
            })),
          }}
          safeAreaInsets={insets}
          onTabPress={({ route, preventDefault }) => {
            const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (event.defaultPrevented) preventDefault();
            else if (state.routes[state.index]?.key !== route.key) navigateToTab(route.key);
          }}
        />
      )}
    >
      {Object.entries(TABS).map(([name, t]) => <Tabs.Screen key={name} name={name} options={{ title: t.title }} />)}
    </Tabs>
  );
}
