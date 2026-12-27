// Discover: book suggestions from Claude, each with why it suits you.
// Add one to Want to read in a tap, or say "already read" / "not interested"
// so it's never suggested again. Needs the server (Claude runs there).
import { useRouter } from 'expo-router';
import { Tabs } from 'expo-router/tabs';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { Button, Card, HelperText, IconButton, Snackbar, Text, TextInput } from 'react-native-paper';
import { Cover } from '../../components/Cover';
import { EmptyState } from '../../components/ui';
import type { Rec, RecsResponse } from '../../lib/api';
import { useData } from '../../lib/data';
import { useSettings } from '../../lib/settings';
import { useAppTheme } from '../../lib/theme';

type Note = { text: string; bookId?: string };

function ago(t: number | null): string {
  if (!t) return '';
  const mins = Math.round((Date.now() - t) / 60000);
  if (mins < 2) return 'just now';
  if (mins < 60) return `${mins} minutes ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

export default function Discover() {
  const { api, configured } = useSettings();
  const { store, changed } = useData();
  const { colors } = useAppTheme();
  const router = useRouter();
  const [data, setData] = useState<RecsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [hint, setHint] = useState('');
  const [note, setNote] = useState<Note | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    if (!configured) return;
    setLoading(true);
    setError(null);
    try {
      setData(await api.recs());
      setHidden(new Set());
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [api, configured]);

  useEffect(() => { load(); }, [load]);

  async function refresh() {
    setThinking(true);
    setError(null);
    try {
      setData(await api.refreshRecs(hint.trim() || undefined));
      setHidden(new Set());
    } catch (e: any) {
      setError(e.message);
    } finally {
      setThinking(false);
    }
  }

  const hide = (id: string) => setHidden((h) => new Set(h).add(id));

  async function want(rec: Rec) {
    try {
      const { book, existed } = await store.addBook(rec.book, 'want_to_read');
      changed();
      hide(rec.id);
      setNote({ text: existed ? 'Already in your library' : 'Added to Want to read', bookId: book.id });
    } catch (e: any) {
      setNote({ text: e.message });
    }
  }

  async function alreadyRead(rec: Rec) {
    try {
      hide(rec.id);
      api.recFeedback(rec.id, 'already_read').catch(() => {});
      // Into the library as Read, without made-up dates: you can add them and a rating.
      const { book, existed } = await store.addBook(rec.book, 'read');
      if (!existed) for (const r of await store.readsFor(book.id)) await store.deleteRead(r.id);
      changed();
      setNote({ text: 'Marked as read. Rate it to improve suggestions', bookId: book.id });
    } catch (e: any) {
      setNote({ text: e.message });
    }
  }

  async function notInterested(rec: Rec) {
    hide(rec.id);
    try {
      await api.recFeedback(rec.id, 'not_interested');
      setNote({ text: 'Got it. It won\'t be suggested again' });
    } catch (e: any) {
      setHidden((h) => { const n = new Set(h); n.delete(rec.id); return n; });
      setNote({ text: e.message });
    }
  }

  const header = (
    <Tabs.Screen options={{
      headerRight: () => (
        <View style={{ flexDirection: 'row' }}>
          <IconButton icon="chat-outline" onPress={() => router.push('/chat')} accessibilityLabel="Ask about books" disabled={!configured} />
          <IconButton icon="tune-variant" onPress={() => router.push('/preferences')} accessibilityLabel="Your tastes" disabled={!configured} />
        </View>
      ),
    }} />
  );

  if (!configured) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background, justifyContent: 'center' }]}>
        {header}
        <EmptyState icon="star-four-points-outline" title="Recommendations" hint="Connect to your server in Settings first." />
      </View>
    );
  }

  if (data && !data.available) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background, justifyContent: 'center' }]}>
        {header}
        <EmptyState icon="key-outline" title="Recommendations are off"
          hint="The server needs a Claude API key. Add ANTHROPIC_API_KEY to ~/docker/reads/.env on the Mac Mini and restart it." />
      </View>
    );
  }

  const recs = (data?.recs ?? []).filter((r) => !hidden.has(r.id));

  const top = (
    <View style={styles.top}>
      <TextInput mode="outlined" dense label="In the mood for… (optional)" placeholder="e.g. something short and funny"
        value={hint} onChangeText={setHint} onSubmitEditing={refresh} returnKeyType="go" disabled={thinking}
        right={hint ? <TextInput.Icon icon="close" onPress={() => setHint('')} /> : undefined} />
      <Button mode="contained" icon="star-four-points" onPress={refresh} loading={thinking} disabled={thinking}
        contentStyle={{ paddingVertical: 4 }}>
        {thinking ? 'Thinking… up to a minute' : data?.generatedAt ? 'New suggestions' : 'Get suggestions'}
      </Button>
      <Button icon="chat-outline" onPress={() => router.push('/chat')}>Ask for something specific</Button>
      {error ? <HelperText type="error">{error}</HelperText> : null}
      {data?.generatedAt && recs.length ? (
        <Text variant="labelMedium" style={{ color: colors.onSurfaceVariant }}>Suggested {ago(data.generatedAt)}</Text>
      ) : null}
    </View>
  );

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      {header}
      <FlatList
        data={recs}
        keyExtractor={(r) => r.id}
        ListHeaderComponent={top}
        contentContainerStyle={{ paddingBottom: 32, gap: 12 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} colors={[colors.primary]} progressBackgroundColor={colors.elevation.level3} />}
        renderItem={({ item }) => (
          <RecCard rec={item} onWant={() => want(item)} onRead={() => alreadyRead(item)} onNo={() => notInterested(item)} />
        )}
        ListEmptyComponent={data && !thinking ? (
          <EmptyState icon="star-four-points-outline"
            title={data.generatedAt ? 'That\'s all of this batch' : 'No suggestions yet'}
            hint={data.generatedAt
              ? 'Ask for new suggestions: what you\'ve added, rated and turned down all count.'
              : 'Reads asks Claude to suggest books from your ratings, notes and tastes. Rate a few books and set your tastes first for the best results.'}>
            {!data.generatedAt ? <Button icon="tune-variant" onPress={() => router.push('/preferences')}>Set your tastes</Button> : null}
          </EmptyState>
        ) : undefined}
      />
      <Snackbar visible={!!note} onDismiss={() => setNote(null)} duration={4000}
        action={note?.bookId ? { label: 'Open', onPress: () => router.push(`/book/${note.bookId}`) } : undefined}>
        {note?.text ?? ''}
      </Snackbar>
    </View>
  );
}

function RecCard({ rec, onWant, onRead, onNo }: { rec: Rec; onWant: () => void; onRead: () => void; onNo: () => void }) {
  const { colors } = useAppTheme();
  const b = rec.book;
  return (
    <Card mode="elevated" style={styles.card}>
      <Card.Content style={styles.cardBody}>
        <Cover url={b.coverUrl} title={b.title} width={72} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="titleMedium">{b.title}</Text>
          <Text variant="bodyMedium" style={{ color: colors.onSurfaceVariant }}>{[b.authors.slice(0, 2).join(', '), b.year].filter(Boolean).join(' · ')}</Text>
          <Text variant="bodyMedium" style={{ marginTop: 4 }}>{rec.reason}</Text>
        </View>
      </Card.Content>
      <Card.Actions>
        <IconButton icon="thumb-down-outline" onPress={onNo} accessibilityLabel="Not interested" />
        <Button onPress={onRead}>Already read</Button>
        <Button mode="contained-tonal" icon="bookmark-plus-outline" onPress={onWant}>Want to read</Button>
      </Card.Actions>
    </Card>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  top: { padding: 16, gap: 12 },
  card: { marginHorizontal: 16 },
  cardBody: { flexDirection: 'row', gap: 16 },
});
