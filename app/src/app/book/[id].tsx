// A book's page: status, rating, reading dates, tags and notes.
// Every change is saved on the phone straight away and synced in the background.
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Chip, Section, StatusPicker, Stars } from '../../components/ui';
import type { Read, Status } from '../../lib/api';
import { useData, useQuery } from '../../lib/data';
import { localToday } from '../../lib/store';
import { colors } from '../../lib/theme';

/** "2026-12-04" → "4 Dec 2026" */
function prettyDate(d: string | null): string {
  if (!d) return '';
  const [y, m, day] = d.split('-').map(Number);
  return `${day} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`;
}

function pickDate(current: string | null, onPick: (d: string) => void) {
  const base = current ? new Date(current + 'T12:00:00') : new Date();
  DateTimePickerAndroid.open({
    value: base,
    mode: 'date',
    maximumDate: new Date(),
    onChange: (event, date) => { if (event.type === 'set' && date) onPick(localToday(date)); },
  });
}

export default function BookPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { store, changed } = useData();
  const router = useRouter();
  const book = useQuery((s) => s.getBook(id), [id]);
  const reads = useQuery((s) => s.readsFor(id), [id]) ?? [];
  const allTags = useQuery((s) => s.allTags(), []) ?? [];
  const [notes, setNotes] = useState<string | null>(null);
  const [tagDraft, setTagDraft] = useState('');
  const notesTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Fill the notes box once, when the book first loads.
  useEffect(() => { if (book && notes === null) setNotes(book.notes ?? ''); }, [book, notes]);

  async function save(fn: () => Promise<unknown>) {
    try {
      await fn();
      changed();
    } catch (e: any) {
      Alert.alert('Not saved', e.message);
    }
  }

  // Notes save 0.8 s after you stop typing, when the box loses focus, and
  // when you leave the page (whichever comes first).
  const latestNotes = useRef('');
  function flushNotes() {
    if (!notesTimer.current) return;
    clearTimeout(notesTimer.current);
    notesTimer.current = null;
    const text = latestNotes.current.trim() || null;
    save(() => store.updateBook(id, { notes: text }));
  }
  function saveNotesSoon(text: string) {
    setNotes(text);
    latestNotes.current = text;
    if (notesTimer.current) clearTimeout(notesTimer.current);
    notesTimer.current = setTimeout(flushNotes, 800);
  }
  const flushRef = useRef(flushNotes);
  flushRef.current = flushNotes;
  useEffect(() => () => flushRef.current(), []);

  if (book === undefined) return null;
  if (book === null) {
    return (
      <View style={[styles.screen, styles.gone]}>
        <Text style={styles.muted}>This book is no longer in your library.</Text>
      </View>
    );
  }

  const addTag = (raw: string) => {
    const t = raw.trim().replace(/^#/, '').toLowerCase();
    setTagDraft('');
    if (!t || book.tags.includes(t)) return;
    save(() => store.updateBook(id, { tags: [...book.tags, t] }));
  };
  const suggestions = allTags.filter((t) => !book.tags.includes(t) && (!tagDraft || t.startsWith(tagDraft.trim().toLowerCase()))).slice(0, 8);

  const confirmDelete = () => Alert.alert(`Remove “${book.title}”?`, 'It will be removed from your library, with its reading dates, rating and notes.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: () => save(async () => { await store.deleteBook(id); router.back(); }) },
  ]);

  const confirmDeleteRead = (r: Read) => Alert.alert('Remove this reading?', [r.startedOn && `Started ${prettyDate(r.startedOn)}`, r.finishedOn && `Finished ${prettyDate(r.finishedOn)}`].filter(Boolean).join(', ') || 'No dates set', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: () => save(() => store.deleteRead(r.id)) },
  ]);

  const setReadDate = (r: Read, field: 'startedOn' | 'finishedOn') => pickDate(r[field], (d) => {
    const other = field === 'startedOn' ? r.finishedOn : r.startedOn;
    if (other && (field === 'startedOn' ? d > other : d < other)) {
      Alert.alert('Check the dates', 'The finish date can\'t be before the start date.');
      return;
    }
    save(() => store.updateRead(r.id, { [field]: d }));
  });

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: book.title }} />
      <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.head}>
          {book.coverUrl ? <Image source={{ uri: book.coverUrl.replace('-M.jpg', '-L.jpg') }} style={styles.cover} /> : <View style={[styles.cover, styles.noCover]} />}
          <View style={styles.headText}>
            <Text style={styles.title}>{book.title}</Text>
            {book.subtitle ? <Text style={styles.subtitle}>{book.subtitle}</Text> : null}
            <Text style={styles.authors}>{book.authors.join(', ')}</Text>
            <Text style={styles.muted}>{[book.year, book.pages && `${book.pages} pages`].filter(Boolean).join(' · ')}</Text>
          </View>
        </View>

        <Section title="Status">
          <StatusPicker value={book.status} onChange={(s: Status) => save(() => store.setStatus(id, s))} />
        </Section>

        <Section title="Your rating">
          <Stars value={book.rating} onChange={(v) => save(() => store.updateBook(id, { rating: v }))} />
        </Section>

        <Section title="Reading dates" right={
          <Pressable onPress={() => save(() => store.addRead(id, localToday(), null))}><Text style={styles.link}>+ Add a reading</Text></Pressable>
        }>
          {reads.length === 0 ? <Text style={styles.muted}>No dates yet. They're added when you mark the book Reading or Read.</Text> : null}
          {reads.map((r, i) => (
            <View key={r.id} style={styles.readRow}>
              <Text style={styles.readLabel}>{reads.length > 1 ? `Reading ${reads.length - i}` : 'Reading'}</Text>
              <Pressable style={styles.dateBox} onPress={() => setReadDate(r, 'startedOn')}>
                <Text style={styles.dateSmall}>Started</Text>
                <Text style={styles.date}>{prettyDate(r.startedOn) || 'Set date'}</Text>
              </Pressable>
              <Pressable style={styles.dateBox} onPress={() => setReadDate(r, 'finishedOn')}>
                <Text style={styles.dateSmall}>Finished</Text>
                <Text style={styles.date}>{prettyDate(r.finishedOn) || 'Set date'}</Text>
              </Pressable>
              <Pressable onPress={() => confirmDeleteRead(r)} hitSlop={10} accessibilityLabel="Remove this reading">
                <Text style={styles.muted}>✕</Text>
              </Pressable>
            </View>
          ))}
        </Section>

        <Section title="Tags">
          <View style={styles.tags}>
            {book.tags.map((t) => <Chip key={t} label={`#${t}`} on onRemove={() => save(() => store.updateBook(id, { tags: book.tags.filter((x) => x !== t) }))} />)}
          </View>
          <TextInput style={styles.input} value={tagDraft} onChangeText={setTagDraft} onSubmitEditing={() => addTag(tagDraft)}
            placeholder="Add a tag, e.g. sci-fi" placeholderTextColor={colors.muted} autoCapitalize="none" autoCorrect={false}
            returnKeyType="done" blurOnSubmit={false} />
          {suggestions.length ? (
            <View style={styles.tags}>{suggestions.map((t) => <Chip key={t} label={`+ ${t}`} onPress={() => addTag(t)} />)}</View>
          ) : null}
        </Section>

        <Section title="Notes">
          <TextInput style={[styles.input, styles.notes]} value={notes ?? ''} onChangeText={saveNotesSoon} onBlur={flushNotes}
            placeholder="Your thoughts, favourite quotes…" placeholderTextColor={colors.muted} multiline textAlignVertical="top" />
        </Section>

        <Pressable onPress={confirmDelete} style={styles.delete}>
          <Text style={styles.deleteText}>Remove from library</Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 16, gap: 24, paddingBottom: 48 },
  gone: { alignItems: 'center', justifyContent: 'center' },
  head: { flexDirection: 'row', gap: 16 },
  cover: { width: 96, height: 144, borderRadius: 6, backgroundColor: colors.surface },
  noCover: { borderWidth: 1, borderColor: colors.border },
  headText: { flex: 1, gap: 4 },
  title: { fontSize: 22, fontWeight: '700', color: colors.text },
  subtitle: { fontSize: 15, color: colors.muted },
  authors: { fontSize: 16, color: colors.text },
  muted: { color: colors.muted },
  link: { color: colors.accent, fontWeight: '600' },
  readRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  readLabel: { width: 72, color: colors.muted, fontSize: 13 },
  dateBox: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingVertical: 6, paddingHorizontal: 10 },
  dateSmall: { fontSize: 11, color: colors.muted },
  date: { fontSize: 15, color: colors.text },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: colors.text },
  notes: { minHeight: 120 },
  delete: { alignItems: 'center', paddingVertical: 12 },
  deleteText: { color: colors.error, fontWeight: '600' },
});
