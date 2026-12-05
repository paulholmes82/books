// A book's page: status, rating, reading dates, tags and notes.
// Every change is saved on the phone straight away and synced in the background.
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Chip, IconButton, Surface, Text, TextInput, TouchableRipple } from 'react-native-paper';
import { Cover } from '../../components/Cover';
import { EmptyState, Section, StatusPicker, Stars } from '../../components/ui';
import type { Read, Status } from '../../lib/api';
import { useData, useQuery } from '../../lib/data';
import { localToday } from '../../lib/store';
import { useAppTheme } from '../../lib/theme';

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
  const { colors } = useAppTheme();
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
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.background }}>
        <EmptyState icon="book-remove-outline" title="This book is no longer in your library." />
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

  const muted = { color: colors.onSurfaceVariant };
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: '' }} />
      <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.head}>
          <Cover url={book.coverUrl} title={book.title} width={112} large />
          <View style={styles.headText}>
            <Text variant="headlineSmall">{book.title}</Text>
            {book.subtitle ? <Text variant="bodyMedium" style={muted}>{book.subtitle}</Text> : null}
            <Text variant="titleMedium">{book.authors.join(', ')}</Text>
            <Text variant="bodyMedium" style={muted}>{[book.year, book.pages && `${book.pages} pages`].filter(Boolean).join(' · ')}</Text>
          </View>
        </View>

        <Section title="Status">
          <StatusPicker value={book.status} onChange={(s: Status) => save(() => store.setStatus(id, s))} />
        </Section>

        <Section title="Your rating">
          <Stars value={book.rating} onChange={(v) => save(() => store.updateBook(id, { rating: v }))} />
        </Section>

        <Section title="Reading dates" right={
          <Button compact icon="plus" onPress={() => save(() => store.addRead(id, localToday(), null))}>Add a reading</Button>
        }>
          {reads.length === 0 ? <Text variant="bodyMedium" style={muted}>No dates yet. They're added when you mark the book Reading or Read.</Text> : null}
          {reads.map((r, i) => (
            <Surface key={r.id} mode="flat" elevation={1} style={styles.readCard}>
              <Text variant="labelLarge" style={[styles.readLabel, muted]}>{reads.length > 1 ? `#${reads.length - i}` : ''}</Text>
              <DateBox label="Started" value={prettyDate(r.startedOn)} onPress={() => setReadDate(r, 'startedOn')} />
              <DateBox label="Finished" value={prettyDate(r.finishedOn)} onPress={() => setReadDate(r, 'finishedOn')} />
              <IconButton icon="close" size={18} onPress={() => confirmDeleteRead(r)} accessibilityLabel="Remove this reading" />
            </Surface>
          ))}
        </Section>

        <Section title="Tags">
          {book.tags.length ? (
            <View style={styles.tags}>
              {book.tags.map((t) => (
                <Chip key={t} icon="pound" onClose={() => save(() => store.updateBook(id, { tags: book.tags.filter((x) => x !== t) }))}
                  closeIcon="close">{t}</Chip>
              ))}
            </View>
          ) : null}
          <TextInput mode="outlined" dense label="Add a tag" placeholder="e.g. sci-fi" value={tagDraft} onChangeText={setTagDraft}
            onSubmitEditing={() => addTag(tagDraft)} autoCapitalize="none" autoCorrect={false} returnKeyType="done" submitBehavior="submit"
            right={tagDraft.trim() ? <TextInput.Icon icon="plus" onPress={() => addTag(tagDraft)} /> : undefined} />
          {suggestions.length ? (
            <View style={styles.tags}>{suggestions.map((t) => <Chip key={t} mode="outlined" icon="plus" compact onPress={() => addTag(t)}>{t}</Chip>)}</View>
          ) : null}
        </Section>

        <Section title="Notes">
          <TextInput mode="outlined" value={notes ?? ''} onChangeText={saveNotesSoon} onBlur={flushNotes}
            placeholder="Your thoughts, favourite quotes…" multiline style={styles.notes} />
        </Section>

        <Button icon="delete-outline" textColor={colors.error} onPress={confirmDelete}>Remove from library</Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function DateBox({ label, value, onPress }: { label: string; value: string; onPress: () => void }) {
  const { colors } = useAppTheme();
  return (
    <TouchableRipple onPress={onPress} style={styles.dateBox} borderless accessibilityLabel={`${label}: ${value || 'not set'}`}>
      <View>
        <Text variant="labelSmall" style={{ color: colors.onSurfaceVariant }}>{label}</Text>
        <Text variant="bodyLarge" style={!value ? { color: colors.primary } : undefined}>{value || 'Set date'}</Text>
      </View>
    </TouchableRipple>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 28, paddingBottom: 48 },
  head: { flexDirection: 'row', gap: 16 },
  headText: { flex: 1, gap: 4 },
  readCard: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, paddingLeft: 12 },
  readLabel: { width: 24 },
  dateBox: { flex: 1, paddingVertical: 8, paddingHorizontal: 8, borderRadius: 8 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  notes: { minHeight: 120 },
});
