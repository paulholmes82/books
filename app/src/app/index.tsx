// Library: every book you've added, newest change first, filterable by status.
// (Full library features — ratings, dates, notes, tags, offline — are milestone 3.)
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { BookRow } from '../components/BookRow';
import { STATUS_LABELS, type Book, type Status } from '../lib/api';
import { useSettings } from '../lib/settings';
import { colors } from '../lib/theme';

const FILTERS: (Status | undefined)[] = [undefined, 'reading', 'want_to_read', 'read', 'abandoned'];

export default function Library() {
  const { api, configured, loaded } = useSettings();
  const router = useRouter();
  const [books, setBooks] = useState<Book[] | null>(null);
  const [filter, setFilter] = useState<Status | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!configured) return;
    try {
      setError(null);
      setBooks(await api.listBooks({ status: filter }));
    } catch (e: any) {
      setError(e.message);
    }
  }, [api, configured, filter]);

  // Reload whenever this tab is shown (e.g. after adding a book in Search).
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (!loaded) return <Centered><ActivityIndicator color={colors.accent} /></Centered>;
  if (!configured) {
    return (
      <Centered>
        <Text style={styles.empty}>Welcome to Reads.</Text>
        <Text style={styles.hint}>First, connect to your server.</Text>
        <Pressable style={styles.button} onPress={() => router.navigate('/settings')}>
          <Text style={styles.buttonText}>Open Settings</Text>
        </Pressable>
      </Centered>
    );
  }

  return (
    <View style={styles.screen}>
      <View style={styles.filters}>
        {FILTERS.map((f) => (
          <Pressable key={f ?? 'all'} onPress={() => setFilter(f)} style={[styles.chip, filter === f && styles.chipOn]}>
            <Text style={[styles.chipText, filter === f && styles.chipTextOn]}>{f ? STATUS_LABELS[f] : 'All'}</Text>
          </Pressable>
        ))}
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <FlatList
        data={books ?? []}
        keyExtractor={(b) => b.id}
        renderItem={({ item }) => (
          <BookRow book={item} extra={<Text style={styles.status}>{STATUS_LABELS[item.status]}{item.rating ? ` · ${'★'.repeat(item.rating)}` : ''}</Text>} />
        )}
        ItemSeparatorComponent={() => <View style={styles.sep} />}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
        ListEmptyComponent={
          books === null ? (error ? undefined : <ActivityIndicator style={{ marginTop: 40 }} color={colors.accent} />) : (
            <View style={styles.emptyBox}>
              <Text style={styles.empty}>{filter ? `Nothing in “${STATUS_LABELS[filter]}”.` : 'No books yet.'}</Text>
              <Text style={styles.hint}>Use the Search tab to add one.</Text>
            </View>
          )
        }
      />
    </View>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <View style={[styles.screen, styles.centered]}>{children}</View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  centered: { alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 12 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.accent },
  chipText: { color: colors.text, fontSize: 13 },
  chipTextOn: { color: colors.accentText },
  status: { fontSize: 12, color: colors.accent, marginTop: 2 },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: 76 },
  error: { color: colors.error, paddingHorizontal: 16, paddingBottom: 8 },
  emptyBox: { alignItems: 'center', marginTop: 60, gap: 6 },
  empty: { fontSize: 17, fontWeight: '600', color: colors.text },
  hint: { color: colors.muted },
  button: { marginTop: 12, backgroundColor: colors.accent, paddingHorizontal: 20, paddingVertical: 10, borderRadius: 8 },
  buttonText: { color: colors.accentText, fontWeight: '600' },
});
