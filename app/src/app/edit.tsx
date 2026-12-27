// Type a book's details in by hand, for one the search can't find, or correct
// the details of one you have (opened from its page).
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { Button, HelperText, TextInput } from 'react-native-paper';
import { Section, StatusPicker } from '../components/ui';
import type { Status } from '../lib/api';
import { EMPTY_FORM, readForm, toForm, type BookFields, type BookForm, type FormErrors } from '../lib/bookForm';
import { useData, useQuery } from '../lib/data';
import { useAppTheme } from '../lib/theme';

export default function EditBook() {
  const params = useLocalSearchParams<{ id?: string; isbn?: string; title?: string }>();
  const { store, changed } = useData();
  const { colors } = useAppTheme();
  const router = useRouter();
  const existing = useQuery((s) => (params.id ? s.getBook(params.id) : Promise.resolve(null)), [params.id]);
  const [form, setForm] = useState<BookForm | null>(params.id ? null : { ...EMPTY_FORM, title: params.title ?? '', isbn: params.isbn ?? '' });
  const [errors, setErrors] = useState<FormErrors>({});
  const [status, setStatus] = useState<Status>('want_to_read');
  const [saving, setSaving] = useState(false);

  // Fill the form once, when the book loads.
  useEffect(() => { if (existing && !form) setForm(toForm(existing)); }, [existing, form]);
  if (!form) return null;

  const set = (key: keyof BookForm) => (v: string) => {
    setForm({ ...form, [key]: v });
    if (errors[key]) setErrors({ ...errors, [key]: undefined });
  };

  async function add(fields: BookFields) {
    const { book, existed } = await store.addBook({ ...fields, subtitle: null, subjects: [], coverUrl: null, olWorkKey: null, googleId: null, source: 'manual' }, status);
    if (params.isbn) await store.removeScan(params.isbn); // typed in instead of looked up
    changed();
    if (existed) Alert.alert('Already in your library', `“${book.title}” has that ISBN.`);
    router.replace(`/book/${book.id}`);
  }

  async function save() {
    const read = readForm(form!);
    if (read.errors) return setErrors(read.errors);
    setSaving(true);
    try {
      if (params.id) {
        await store.editBook(params.id, read.fields);
        changed();
        router.back();
        return;
      }
      const same = await store.findSimilar(read.fields.title, read.fields.authors);
      if (!same) return await add(read.fields);
      Alert.alert('You may have this already', `“${same.title}” by ${same.authors[0] ?? 'an unknown author'} is in your library.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Open it', onPress: () => router.replace(`/book/${same.id}`) },
        { text: 'Add anyway', onPress: () => { add(read.fields).catch((e) => Alert.alert('Not saved', e.message)); } },
      ]);
    } catch (e: any) {
      Alert.alert('Not saved', e.message);
    } finally {
      setSaving(false);
    }
  }

  const field = (key: keyof BookForm, label: string, hint?: string, props = {}) => (
    <View style={{ flexGrow: 1, flexBasis: 0 }}>
      <TextInput mode="outlined" label={label} value={form[key]} onChangeText={set(key)} error={!!errors[key]} {...props} />
      {errors[key] ? <HelperText type="error">{errors[key]}</HelperText> : hint ? <HelperText type="info">{hint}</HelperText> : null}
    </View>
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="height">
      <Stack.Screen options={{ title: params.id ? 'Book details' : 'Add by hand' }} />
      <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View>{field('title', 'Title', undefined, { autoFocus: !params.id && !form.title })}</View>
        <View>{field('authors', 'Author', 'More than one? Separate them with commas.', { autoCapitalize: 'words' })}</View>
        <View style={styles.pair}>
          {field('year', 'Year', undefined, { keyboardType: 'numbers-and-punctuation' })}
          {field('pages', 'Pages', undefined, { keyboardType: 'number-pad' })}
        </View>
        <View>{field('isbn', 'ISBN', 'Optional. The number by the barcode.', { autoCapitalize: 'characters', autoCorrect: false })}</View>
        {!params.id ? (
          <Section title="Add it as"><StatusPicker value={status} onChange={setStatus} /></Section>
        ) : null}
        <Button mode="contained" onPress={save} loading={saving} disabled={saving} contentStyle={{ paddingVertical: 6 }}>
          {params.id ? 'Save' : 'Add to library'}
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16, paddingBottom: 48 },
  pair: { flexDirection: 'row', gap: 12 },
});
