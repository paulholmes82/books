// Library: your books from the phone's own database (works offline), as a
// cover grid or a list. Filter by status or tag, search, sort; tap a book to
// open its page, or scan a barcode to add one.
import { useRouter } from 'expo-router';
import { Tabs } from 'expo-router/tabs';
import { useState } from 'react';
import { FlatList, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Button, Chip, FAB, Icon, IconButton, Menu, Searchbar, Text, TouchableRipple } from 'react-native-paper';
import { BookRow } from '../../components/BookRow';
import { Cover } from '../../components/Cover';
import { EmptyState, STATUS_ICONS, STATUSES, ScansBanner, SyncBanner } from '../../components/ui';
import { STATUS_LABELS, type Status } from '../../lib/api';
import { useData, useQuery } from '../../lib/data';
import { usePhonePref } from '../../lib/prefs';
import { useSettings } from '../../lib/settings';
import type { BookListItem, Sort } from '../../lib/store';
import { useAppTheme } from '../../lib/theme';

const SORTS: { key: Sort; label: string }[] = [
  { key: 'updated', label: 'Recently changed' },
  { key: 'added', label: 'Recently added' },
  { key: 'finished', label: 'Recently finished' },
  { key: 'title', label: 'Title' },
  { key: 'author', label: 'Author' },
  { key: 'rating', label: 'Rating' },
];

const GRID_GAP = 12;
const GRID_PAD = 16;

export default function Library() {
  const { configured } = useSettings();
  const { sync, syncNow } = useData();
  const { colors } = useAppTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const [status, setStatus] = useState<Status | undefined>();
  const [tag, setTag] = useState<string | undefined>();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('updated');
  const [sortOpen, setSortOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [view, setView] = usePhonePref<'grid' | 'list'>('library-view', 'grid');

  const books = useQuery((s) => s.listBooks({ status, tag, query, sort }), [status, tag, query, sort]);
  const tags = useQuery((s) => s.allTags(), []) ?? [];
  const scans = useQuery((s) => s.listScans(), []) ?? [];
  const total = useQuery((s) => s.listBooks(), [])?.length ?? 0;

  const header = (
    <Tabs.Screen options={{
      headerRight: () => (
        <View style={styles.actions}>
          <IconButton icon="chart-bar" onPress={() => router.push('/stats')} accessibilityLabel="Your reading stats" />
          <Menu visible={sortOpen} onDismiss={() => setSortOpen(false)}
            anchor={<IconButton icon="sort" onPress={() => setSortOpen(true)} accessibilityLabel="Sort" />}>
            {SORTS.map((s) => (
              <Menu.Item key={s.key} title={s.label} leadingIcon={s.key === sort ? 'check' : undefined}
                onPress={() => { setSort(s.key); setSortOpen(false); }} />
            ))}
          </Menu>
          <IconButton icon={view === 'grid' ? 'view-list-outline' : 'view-grid-outline'} onPress={() => setView(view === 'grid' ? 'list' : 'grid')}
            accessibilityLabel={view === 'grid' ? 'Show as a list' : 'Show as a grid'} />
        </View>
      ),
    }} />
  );

  if (!configured && total === 0 && !scans.length) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background, justifyContent: 'center' }]}>
        {header}
        <EmptyState icon="bookshelf" title="Welcome to Reads" hint="First, connect to your server.">
          <Button mode="contained" style={{ marginTop: 12 }} onPress={() => router.navigate('/settings')}>Open Settings</Button>
        </EmptyState>
      </View>
    );
  }

  const filtered = !!(status || tag || query.trim());
  const cell = Math.floor((width - GRID_PAD * 2 - GRID_GAP * 2) / 3);
  const open = (b: BookListItem) => router.push(`/book/${b.id}`);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      {header}
      <SyncBanner sync={sync} onPress={syncNow} />
      <ScansBanner scans={scans} onPress={() => router.push('/scans')} />
      <Searchbar value={query} onChangeText={setQuery} placeholder="Search your library" style={styles.search}
        autoCorrect={false} returnKeyType="search" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={styles.chipBar}>
        {STATUSES.map((s) => (
          <Chip key={s} mode="outlined" selected={status === s} showSelectedOverlay icon={STATUS_ICONS[s]}
            onPress={() => setStatus(status === s ? undefined : s)}>{STATUS_LABELS[s]}</Chip>
        ))}
        {tags.map((t) => (
          <Chip key={t} mode="outlined" selected={tag === t} showSelectedOverlay icon="pound"
            onPress={() => setTag(tag === t ? undefined : t)}>{t}</Chip>
        ))}
      </ScrollView>

      <FlatList
        key={view}
        data={books ?? []}
        keyExtractor={(b) => b.id}
        numColumns={view === 'grid' ? 3 : 1}
        columnWrapperStyle={view === 'grid' ? { gap: GRID_GAP, paddingHorizontal: GRID_PAD } : undefined}
        contentContainerStyle={{ paddingBottom: 96, gap: view === 'grid' ? 16 : 0, paddingTop: 4 }}
        renderItem={({ item }) => view === 'grid' ? (
          <GridCell book={item} width={cell} onPress={() => open(item)} />
        ) : (
          <BookRow book={item} onPress={() => open(item)} extra={<StatusLine book={item} />} />
        )}
        refreshControl={<RefreshControl refreshing={refreshing} colors={[colors.primary]} progressBackgroundColor={colors.elevation.level3}
          onRefresh={async () => { setRefreshing(true); await syncNow(); setRefreshing(false); }} />}
        ListEmptyComponent={books ? (
          <EmptyState icon={filtered ? 'filter-remove-outline' : 'book-plus-outline'}
            title={filtered ? 'No matching books' : 'No books yet'}
            hint={filtered ? 'Try another filter or search.' : 'Search for a book, or scan its barcode.'} />
        ) : undefined}
        ListFooterComponent={books?.length ? (
          <Text variant="labelMedium" style={[styles.count, { color: colors.onSurfaceVariant }]}>
            {books.length === total ? `${total} book${total === 1 ? '' : 's'}` : `${books.length} of ${total} books`}
          </Text>
        ) : undefined}
      />

      <FAB icon="barcode-scan" label="Scan" style={styles.fab} onPress={() => router.push('/scan')} />
    </View>
  );
}

function StatusLine({ book }: { book: BookListItem }) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.statusLine}>
      <Icon source={STATUS_ICONS[book.status]} size={14} color={colors.primary} />
      <Text variant="labelMedium" style={{ color: colors.primary }}>
        {STATUS_LABELS[book.status]}
        {book.rating ? ` · ${'★'.repeat(book.rating)}` : ''}
        {book.lastFinishedOn && book.status === 'read' ? ` · ${book.lastFinishedOn}` : ''}
      </Text>
    </View>
  );
}

function GridCell({ book, width, onPress }: { book: BookListItem; width: number; onPress: () => void }) {
  const { colors } = useAppTheme();
  return (
    <TouchableRipple onPress={onPress} borderless style={{ width, borderRadius: 8 }} accessibilityLabel={book.title}>
      <View style={{ gap: 6 }}>
        <View>
          <Cover url={book.coverUrl} title={book.title} width={width} />
          {book.status !== 'read' ? (
            <View style={[styles.badge, { backgroundColor: colors.primaryContainer }]}>
              <Icon source={STATUS_ICONS[book.status]} size={14} color={colors.onPrimaryContainer} />
            </View>
          ) : null}
        </View>
        <Text variant="labelLarge" numberOfLines={2}>{book.title}</Text>
        {book.rating ? (
          <Text variant="labelSmall" style={{ color: colors.primary }}>{'★'.repeat(book.rating)}</Text>
        ) : (
          <Text variant="labelSmall" numberOfLines={1} style={{ color: colors.onSurfaceVariant }}>{book.authors[0] ?? ''}</Text>
        )}
      </View>
    </TouchableRipple>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  actions: { flexDirection: 'row' },
  search: { marginHorizontal: 16, marginTop: 8 },
  chipBar: { flexGrow: 0, flexShrink: 0 }, // never let the list below squash the chips
  chips: { gap: 8, paddingHorizontal: 16, paddingVertical: 12, alignItems: 'center' },
  statusLine: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  badge: { position: 'absolute', top: 6, right: 6, borderRadius: 12, padding: 4 },
  count: { textAlign: 'center', padding: 16 },
  fab: { position: 'absolute', right: 16, bottom: 16 },
});
