// Library: your books from the phone's own database (works offline).
// Filter by status or tag, search, sort; tap a book to open its page.
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { BookRow } from '../../components/BookRow';
import { Chip, STATUSES, SyncBanner } from '../../components/ui';
import { STATUS_LABELS, type Status } from '../../lib/api';
import { useData, useQuery } from '../../lib/data';
import { useSettings } from '../../lib/settings';
import type { Sort } from '../../lib/store';
import { colors } from '../../lib/theme';

const SORTS: { key: Sort; label: string }[] = [
  { key: 'updated', label: 'Recently changed' },
  { key: 'added', label: 'Recently added' },
  { key: 'finished', label: 'Recently finished' },
  { key: 'title', label: 'Title' },
  { key: 'author', label: 'Author' },
  { key: 'rating', label: 'Rating' },
];

export default function Library() {
  const { configured } = useSettings();
  const { sync, syncNow } = useData();
  const router = useRouter();
  const [status, setStatus] = useState<Status | undefined>();
  const [tag, setTag] = useState<string | undefined>();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('updated');
  const [sortOpen, setSortOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const books = useQuery((s) => s.listBooks({ status, tag, query, sort }), [status, tag, query, sort]);
  const tags = useQuery((s) => s.allTags(), []) ?? [];
  const total = useQuery((s) => s.listBooks(), [])?.length ?? 0;

  if (!configured && total === 0) {
    return (
      <View style={[styles.screen, styles.centered]}>
        <Text style={styles.empty}>Welcome to Reads.</Text>
        <Text style={styles.hint}>First, connect to your server.</Text>
        <Pressable style={styles.button} onPress={() => router.navigate('/settings')}>
          <Text style={styles.buttonText}>Open Settings</Text>
        </Pressable>
      </View>
    );
  }

  const filtered = !!(status || tag || query.trim());
  return (
    <View style={styles.screen}>
      <SyncBanner sync={sync} onPress={syncNow} />
      <View style={styles.top}>
        <TextInput style={styles.search} value={query} onChangeText={setQuery} placeholder="Search your library"
          placeholderTextColor={colors.muted} autoCorrect={false} clearButtonMode="while-editing" returnKeyType="search" />
        <Pressable onPress={() => setSortOpen(true)} style={styles.sortButton} accessibilityLabel="Sort">
          <Text style={styles.sortText}>⇅ {SORTS.find((s) => s.key === sort)?.label}</Text>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={styles.chipBar}>
        <Chip label="All" on={!status} onPress={() => setStatus(undefined)} />
        {STATUSES.map((s) => <Chip key={s} label={STATUS_LABELS[s]} on={status === s} onPress={() => setStatus(status === s ? undefined : s)} />)}
      </ScrollView>
      {tags.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={styles.chipBar}>
          {tags.map((t) => <Chip key={t} label={`#${t}`} on={tag === t} onPress={() => setTag(tag === t ? undefined : t)} />)}
        </ScrollView>
      ) : null}

      <FlatList
        data={books ?? []}
        keyExtractor={(b) => b.id}
        renderItem={({ item }) => (
          <Pressable onPress={() => router.push(`/book/${item.id}`)} android_ripple={{ color: colors.surface }}>
            <BookRow book={item} extra={
              <Text style={styles.status}>
                {STATUS_LABELS[item.status]}
                {item.rating ? ` · ${'★'.repeat(item.rating)}` : ''}
                {item.lastFinishedOn && item.status === 'read' ? ` · ${item.lastFinishedOn}` : ''}
              </Text>
            } />
          </Pressable>
        )}
        ItemSeparatorComponent={() => <View style={styles.sep} />}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await syncNow(); setRefreshing(false); }} />}
        ListEmptyComponent={books ? (
          <View style={styles.emptyBox}>
            <Text style={styles.empty}>{filtered ? 'No matching books.' : 'No books yet.'}</Text>
            <Text style={styles.hint}>{filtered ? 'Try another filter or search.' : 'Use the Search tab to add one.'}</Text>
          </View>
        ) : undefined}
        ListFooterComponent={books?.length ? <Text style={styles.count}>{books.length} of {total} book{total === 1 ? '' : 's'}</Text> : undefined}
      />

      <Modal visible={sortOpen} transparent animationType="fade" onRequestClose={() => setSortOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setSortOpen(false)}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Sort by</Text>
            {SORTS.map((s) => (
              <Pressable key={s.key} style={styles.sheetRow} onPress={() => { setSort(s.key); setSortOpen(false); }}>
                <Text style={[styles.sheetText, s.key === sort && { color: colors.accent, fontWeight: '700' }]}>{s.key === sort ? '✓ ' : ''}{s.label}</Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  centered: { alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  top: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingTop: 12, alignItems: 'center' },
  search: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, fontSize: 15, color: colors.text },
  sortButton: { paddingVertical: 8, paddingHorizontal: 4 },
  sortText: { color: colors.accent, fontWeight: '600', fontSize: 13 },
  chipBar: { flexGrow: 0 },
  chips: { gap: 8, paddingHorizontal: 12, paddingTop: 10 },
  status: { fontSize: 12, color: colors.accent, marginTop: 2 },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: 76 },
  emptyBox: { alignItems: 'center', marginTop: 60, gap: 6 },
  empty: { fontSize: 17, fontWeight: '600', color: colors.text },
  hint: { color: colors.muted },
  count: { textAlign: 'center', color: colors.muted, fontSize: 12, padding: 16 },
  button: { marginTop: 12, backgroundColor: colors.accent, paddingHorizontal: 20, paddingVertical: 10, borderRadius: 8 },
  buttonText: { color: colors.accentText, fontWeight: '600' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.3)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.background, paddingVertical: 12, borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  sheetTitle: { fontWeight: '700', color: colors.muted, paddingHorizontal: 20, paddingVertical: 8 },
  sheetRow: { paddingHorizontal: 20, paddingVertical: 14 },
  sheetText: { fontSize: 16, color: colors.text },
});
