// Your tastes: favourite genres and authors, and anything else Claude should
// know, used for recommendations. Kept on the server.
import { Stack, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Chip, HelperText, Text, TextInput } from 'react-native-paper';
import { Section } from '../components/ui';
import type { Prefs } from '../lib/api';
import { useQuery } from '../lib/data';
import { useSettings } from '../lib/settings';
import { useAppTheme } from '../lib/theme';

const GENRES = [
  'Literary fiction', 'Science fiction', 'Fantasy', 'Crime & mystery', 'Thriller', 'Historical fiction', 'Horror',
  'Romance', 'Humour', 'Short stories', 'Classics', 'Biography & memoir', 'History', 'Popular science',
  'Psychology', 'Philosophy', 'Politics & society', 'Business', 'Sport', 'Travel', 'Nature', 'Graphic novels',
];

function ChipEditor({ label, values, suggestions, onChange, placeholder }: {
  label: string; values: string[]; suggestions: string[]; onChange: (v: string[]) => void; placeholder: string;
}) {
  const [draft, setDraft] = useState('');
  const add = (raw: string) => {
    const v = raw.trim();
    setDraft('');
    if (v && !values.some((x) => x.toLowerCase() === v.toLowerCase())) onChange([...values, v]);
  };
  const rest = suggestions.filter((s) => !values.some((x) => x.toLowerCase() === s.toLowerCase()));
  return (
    <View style={{ gap: 12 }}>
      {values.length ? (
        <View style={styles.wrap}>
          {values.map((v) => <Chip key={v} selected showSelectedOverlay onClose={() => onChange(values.filter((x) => x !== v))}>{v}</Chip>)}
        </View>
      ) : null}
      <TextInput mode="outlined" dense label={label} placeholder={placeholder} value={draft} onChangeText={setDraft}
        onSubmitEditing={() => add(draft)} submitBehavior="submit" returnKeyType="done"
        right={draft.trim() ? <TextInput.Icon icon="plus" onPress={() => add(draft)} /> : undefined} />
      {rest.length ? (
        <View style={styles.wrap}>{rest.map((s) => <Chip key={s} mode="outlined" compact icon="plus" onPress={() => add(s)}>{s}</Chip>)}</View>
      ) : null}
    </View>
  );
}

export default function Preferences() {
  const { api } = useSettings();
  const { colors } = useAppTheme();
  const router = useRouter();
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Suggest authors you've rated highly.
  const books = useQuery((s) => s.listBooks({ sort: 'rating' }), []) ?? [];
  const lovedAuthors = [...new Set(books.filter((b) => (b.rating ?? 0) >= 4).flatMap((b) => b.authors.slice(0, 1)))].slice(0, 10);

  useEffect(() => {
    api.getPrefs().then(setPrefs).catch((e) => setError(e.message));
  }, [api]);

  async function save() {
    if (!prefs) return;
    setSaving(true);
    setError(null);
    try {
      await api.setPrefs(prefs);
      router.back();
    } catch (e: any) {
      setError(e.message);
      setSaving(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="height">
      <Stack.Screen options={{ headerRight: () => <Button onPress={save} loading={saving} disabled={!prefs || saving}>Save</Button> }} />
      {!prefs ? (
        <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.background }}>
          {error ? <HelperText type="error" style={{ textAlign: 'center' }}>{error}</HelperText> : <ActivityIndicator />}
        </View>
      ) : (
        <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text variant="bodyMedium" style={{ color: colors.onSurfaceVariant }}>
            Suggestions come from your ratings, notes and tags. These help Claude when your library is small, or to steer it.
          </Text>
          <Section title="Genres you enjoy">
            <ChipEditor label="Add a genre" placeholder="e.g. Cosy mysteries" values={prefs.genres} suggestions={GENRES}
              onChange={(genres) => setPrefs({ ...prefs, genres })} />
          </Section>
          <Section title="Favourite authors">
            <ChipEditor label="Add an author" placeholder="e.g. Terry Pratchett" values={prefs.authors} suggestions={lovedAuthors}
              onChange={(authors) => setPrefs({ ...prefs, authors })} />
          </Section>
          <Section title="Anything else">
            <TextInput mode="outlined" multiline value={prefs.notes} onChangeText={(notes) => setPrefs({ ...prefs, notes })}
              placeholder="e.g. No horror. I like books under 400 pages. Prefer recent books." style={{ minHeight: 100 }} />
          </Section>
          {error ? <HelperText type="error">{error}</HelperText> : null}
          <Button mode="contained" icon="check" onPress={save} loading={saving} disabled={saving} contentStyle={{ paddingVertical: 4 }}>Save</Button>
        </ScrollView>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 28, paddingBottom: 48 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
