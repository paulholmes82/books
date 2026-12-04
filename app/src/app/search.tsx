// Search: find a book by title or author and add it to Want to Read with one tap.
import { useState } from 'react';
import { ActivityIndicator, FlatList, Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { BookRow } from '../components/BookRow';
import { bookKey, type FoundBook } from '../lib/api';
import { useSettings } from '../lib/settings';
import { colors } from '../lib/theme';

type AddState = 'adding' | 'added' | 'already' | 'failed';

export default function Search() {
  const { api, configured } = useSettings();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<FoundBook[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<Record<string, AddState>>({});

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
      setResults(null);
    } finally {
      setBusy(false);
    }
  }

  async function add(book: FoundBook) {
    const key = bookKey(book);
    setAdded((a) => ({ ...a, [key]: 'adding' }));
    try {
      const r = await api.addBook(book, 'want_to_read');
      setAdded((a) => ({ ...a, [key]: r.existed ? 'already' : 'added' }));
    } catch (e: any) {
      setAdded((a) => ({ ...a, [key]: 'failed' }));
      setError(e.message);
    }
  }

  return (
    <View style={styles.screen}>
      <View style={styles.bar}>
        <TextInput
          style={styles.input}
          value={q}
          onChangeText={setQ}
          onSubmitEditing={run}
          placeholder="Title or author"
          placeholderTextColor={colors.muted}
          returnKeyType="search"
          autoCorrect={false}
          editable={configured}
        />
        <Pressable style={[styles.go, (!configured || busy) && styles.disabled]} onPress={run} disabled={!configured || busy}>
          <Text style={styles.goText}>Search</Text>
        </Pressable>
      </View>
      {!configured ? <Text style={styles.hint}>Connect to your server in Settings first.</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {busy ? <ActivityIndicator style={{ marginTop: 24 }} color={colors.accent} /> : (
        <FlatList
          data={results ?? []}
          keyExtractor={(b, i) => bookKey(b) + i}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => <BookRow book={item} right={<AddButton state={added[bookKey(item)]} onPress={() => add(item)} />} />}
          ItemSeparatorComponent={() => <View style={styles.sep} />}
          ListEmptyComponent={results ? <Text style={styles.hint}>No books found. Try fewer words, or the author's surname.</Text> : undefined}
        />
      )}
    </View>
  );
}

function AddButton({ state, onPress }: { state?: AddState; onPress: () => void }) {
  if (state === 'adding') return <ActivityIndicator color={colors.accent} />;
  if (state === 'added') return <Text style={styles.done}>✓ Added</Text>;
  if (state === 'already') return <Text style={styles.done}>In library</Text>;
  return (
    <Pressable style={styles.add} onPress={onPress} accessibilityLabel="Add to Want to read">
      <Text style={styles.addText}>{state === 'failed' ? 'Retry' : '+ Want'}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  bar: { flexDirection: 'row', gap: 8, padding: 12 },
  input: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: colors.text },
  go: { backgroundColor: colors.accent, borderRadius: 8, paddingHorizontal: 16, justifyContent: 'center' },
  goText: { color: colors.accentText, fontWeight: '600' },
  disabled: { opacity: 0.5 },
  add: { borderWidth: 1, borderColor: colors.accent, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 5 },
  addText: { color: colors.accent, fontWeight: '600', fontSize: 13 },
  done: { color: colors.success, fontWeight: '600', fontSize: 13 },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: 76 },
  hint: { color: colors.muted, padding: 16, textAlign: 'center' },
  error: { color: colors.error, paddingHorizontal: 16, paddingBottom: 8 },
});
