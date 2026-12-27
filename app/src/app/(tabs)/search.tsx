// Search: find a book online (title or author) and add it to your library, or
// scan its barcode, or type its details in if it can't be found. Adding works even if the connection drops afterwards: it's
// saved on the phone and synced later.
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Keyboard, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, FAB, HelperText, Searchbar } from 'react-native-paper';
import { BookRow } from '../../components/BookRow';
import { EmptyState } from '../../components/ui';
import { bookKey, type FoundBook } from '../../lib/api';
import { useData } from '../../lib/data';
import { useSettings } from '../../lib/settings';
import { useAppTheme } from '../../lib/theme';

export default function Search() {
  const { api, configured } = useSettings();
  const { store, changed, version } = useData();
  const { colors } = useAppTheme();
  const router = useRouter();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<FoundBook[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Which results are already in the library: result key → library book id.
  const [inLibrary, setInLibrary] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!results) return;
    let live = true;
    (async () => {
      const found: Record<string, string> = {};
      for (const r of results) {
        const copy = await store.findCopy(r);
        if (copy) found[bookKey(r)] = copy.id;
      }
      if (live) setInLibrary(found);
    })();
    return () => { live = false; };
  }, [results, store, version]);

  async function run() {
    const term = q.trim();
    if (term.length < 2) return;
    Keyboard.dismiss();
    setBusy(true);
    setError(null);
    try {
      setResults(await api.search(term));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function add(book: FoundBook) {
    try {
      const { book: saved } = await store.addBook(book, 'want_to_read');
      setInLibrary((m) => ({ ...m, [bookKey(book)]: saved.id }));
      changed();
    } catch (e: any) {
      setError(e.message);
    }
  }

  const byHand = (
    <Button icon="pencil-plus-outline" onPress={() => router.push({ pathname: '/edit', params: results ? { title: q.trim() } : {} })}>
      {results?.length ? 'Not here? Add it by hand' : 'Add a book by hand'}
    </Button>
  );

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Searchbar value={q} onChangeText={setQ} onSubmitEditing={run} onIconPress={run} placeholder="Title or author"
        style={styles.search} returnKeyType="search" autoCorrect={false} editable={configured} />
      {!configured ? <HelperText type="info" style={styles.helper}>Connect to your server in Settings first.</HelperText> : null}
      {error ? <HelperText type="error" style={styles.helper}>{error}</HelperText> : null}
      {busy ? <ActivityIndicator style={{ marginTop: 32 }} /> : (
        <FlatList
          data={results ?? []}
          keyExtractor={(b, i) => bookKey(b) + i}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: 96 }}
          renderItem={({ item }) => {
            const id = inLibrary[bookKey(item)];
            return (
              <BookRow book={item} onPress={id ? () => router.push(`/book/${id}`) : undefined} right={id ? (
                <Button compact icon="check" textColor={colors.success} onPress={() => router.push(`/book/${id}`)}>In library</Button>
              ) : (
                <Button compact mode="contained-tonal" icon="bookmark-plus-outline" onPress={() => add(item)}
                  accessibilityLabel={`Add ${item.title} to Want to read`}>Want</Button>
              )} />
            );
          }}
          ListFooterComponent={results?.length ? <View style={styles.footer}>{byHand}</View> : undefined}
          ListEmptyComponent={results ? (
            <EmptyState icon="book-search-outline" title="No books found" hint="Try fewer words, or the author's surname.">{byHand}</EmptyState>
          ) : (
            <EmptyState icon="magnify" title="Find a book" hint="Search by title or author, or scan the barcode on the back.">{byHand}</EmptyState>
          )}
        />
      )}
      <FAB icon="barcode-scan" label="Scan" style={styles.fab} onPress={() => router.push('/scan')} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  search: { margin: 16, marginBottom: 8 },
  footer: { alignItems: 'center', paddingVertical: 16 },
  helper: { paddingHorizontal: 16 },
  fab: { position: 'absolute', right: 16, bottom: 16 },
});
