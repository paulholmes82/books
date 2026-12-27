// Ask for a book in your own words: "like Piranesi but shorter". Claude knows
// your library and tastes. The chat is kept on this phone until you start a new one.
import { Stack, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Card, Chip, HelperText, IconButton, Surface, Text, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Cover } from '../components/Cover';
import { EmptyState } from '../components/ui';
import type { ChatBook } from '../lib/api';
import { pack, toMessages, unpack, type ChatTurn } from '../lib/chatLog';
import { useData } from '../lib/data';
import { useSettings } from '../lib/settings';
import { useAppTheme } from '../lib/theme';

const IDEAS = ['What should I read next from my list?', 'Something short and funny', 'A novel like my favourites, but new to me', 'A gripping true story'];

export default function Chat() {
  const { api, configured } = useSettings();
  const { store } = useData();
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [turns, setTurns] = useState<ChatTurn[] | null>(null);
  const [draft, setDraft] = useState('');
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = useRef<FlatList<ChatTurn>>(null);
  // Goes up when a new chat starts, so an answer to the old one is dropped.
  const chatNo = useRef(0);

  useEffect(() => { store.getNote('chat').then((v) => setTurns(unpack(v))); }, [store]);

  async function ask(text: string) {
    const question = text.trim();
    if (!question || thinking || !turns) return;
    const mine = chatNo.current;
    const before = turns;
    const asked: ChatTurn[] = [...before, { role: 'user', text: question }];
    setTurns(asked);
    setDraft('');
    setError(null);
    setThinking(true);
    try {
      const { reply, books } = await api.chat(toMessages(asked));
      if (mine !== chatNo.current) return;
      const answered: ChatTurn[] = [...asked, { role: 'assistant', text: reply, books }];
      setTurns(answered);
      await store.setNote('chat', pack(answered));
    } catch (e: any) {
      if (mine !== chatNo.current) return;
      // Put the question back in the box, ready to send again.
      setTurns(before);
      setDraft(question);
      setError(e.message);
    } finally {
      if (mine === chatNo.current) setThinking(false);
    }
  }

  function startAgain() {
    Alert.alert('Start a new chat?', 'This one will be cleared.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'New chat', onPress: () => {
        chatNo.current++;
        setTurns([]);
        setThinking(false);
        setError(null);
        store.setNote('chat', null);
      } },
    ]);
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior="padding" keyboardVerticalOffset={insets.top + 56}>
      <Stack.Screen options={{
        headerRight: () => (turns?.length ? <IconButton icon="chat-plus-outline" onPress={startAgain} accessibilityLabel="New chat" /> : null),
      }} />
      <FlatList
        ref={list}
        style={{ flex: 1 }}
        data={turns ?? []}
        keyExtractor={(_, i) => String(i)}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.list}
        onContentSizeChange={() => { if (turns?.length) list.current?.scrollToEnd({ animated: true }); }}
        renderItem={({ item }) => (item.role === 'user' ? (
          <Surface mode="flat" elevation={0} style={[styles.mine, { backgroundColor: colors.primaryContainer }]}>
            <Text variant="bodyLarge" style={{ color: colors.onPrimaryContainer }}>{item.text}</Text>
          </Surface>
        ) : (
          <View style={{ gap: 12 }}>
            {item.text ? <Text variant="bodyLarge">{item.text}</Text> : null}
            {(item.books ?? []).map((b, i) => <ChatCard key={i} item={b} />)}
          </View>
        ))}
        ListEmptyComponent={turns ? (
          <EmptyState icon="chat-outline" title="What are you after?"
            hint={configured ? 'Ask in your own words, like “like Piranesi but shorter”. Claude knows your books and ratings.' : 'Connect to your server in Settings first.'}>
            {configured ? <View style={styles.ideas}>{IDEAS.map((t) => <Chip key={t} mode="outlined" onPress={() => ask(t)}>{t}</Chip>)}</View> : null}
          </EmptyState>
        ) : undefined}
        ListFooterComponent={thinking ? (
          <View style={styles.thinking}><ActivityIndicator size="small" /><Text variant="bodyMedium" style={{ color: colors.onSurfaceVariant }}>Thinking…</Text></View>
        ) : undefined}
      />
      {error ? <HelperText type="error">{error}</HelperText> : null}
      <View style={[styles.bar, { paddingBottom: insets.bottom + 8 }]}>
        <TextInput mode="outlined" dense placeholder="Ask about books" value={draft} onChangeText={setDraft} multiline maxLength={1000}
          style={styles.input} editable={configured} accessibilityLabel="Your question" />
        <IconButton mode="contained" icon="send" onPress={() => ask(draft)} disabled={!draft.trim() || thinking || !configured} accessibilityLabel="Send" />
      </View>
    </KeyboardAvoidingView>
  );
}

function ChatCard({ item }: { item: ChatBook }) {
  const { store, changed, version } = useData();
  const { colors } = useAppTheme();
  const router = useRouter();
  const b = item.book;
  // Your copy now: you may have added or removed it since Claude answered.
  const [mine, setMine] = useState<string | null>(item.inLibrary);
  useEffect(() => {
    let live = true;
    (async () => {
      const copy = (item.inLibrary && await store.getBook(item.inLibrary)) || await store.findCopy(b) || await store.findSimilar(b.title, b.authors);
      if (live) setMine(copy ? copy.id : null);
    })();
    return () => { live = false; };
  }, [store, version, item, b]);

  async function want() {
    try {
      const { book } = await store.addBook(b, 'want_to_read');
      setMine(book.id);
      changed();
    } catch (e: any) {
      Alert.alert('Not added', e.message);
    }
  }

  return (
    <Card mode="elevated">
      <Card.Content style={styles.card}>
        <Cover url={b.coverUrl} title={b.title} width={56} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="titleMedium">{b.title}</Text>
          <Text variant="bodyMedium" style={{ color: colors.onSurfaceVariant }}>
            {[b.authors.slice(0, 2).join(', '), b.year, b.pages && `${b.pages} pages`].filter(Boolean).join(' · ')}
          </Text>
          <Text variant="bodyMedium">{item.reason}</Text>
        </View>
      </Card.Content>
      <Card.Actions>
        {mine ? <Button icon="check" onPress={() => router.push(`/book/${mine}`)}>In your library</Button>
          : <Button mode="contained-tonal" icon="bookmark-plus-outline" onPress={want}>Want to read</Button>}
      </Card.Actions>
    </Card>
  );
}

const styles = StyleSheet.create({
  list: { padding: 16, gap: 16, flexGrow: 1 },
  mine: { alignSelf: 'flex-end', maxWidth: '85%', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20, borderBottomRightRadius: 4 },
  card: { flexDirection: 'row', gap: 16 },
  ideas: { gap: 8, marginTop: 16, alignItems: 'center' },
  thinking: { flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 8 },
  bar: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 12, paddingTop: 4, gap: 4 },
  input: { flex: 1, maxHeight: 120 },
});
