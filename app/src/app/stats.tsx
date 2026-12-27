// Your reading: every year at a glance, and each year in books. All worked out
// on the phone from your books and reading dates, so it works offline.
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Chip, Surface, Text, TouchableRipple } from 'react-native-paper';
import { Cover } from '../components/Cover';
import { EmptyState, Section } from '../components/ui';
import type { Book } from '../lib/api';
import { useQuery } from '../lib/data';
import { MONTHS, prettyDate } from '../lib/dates';
import { buildStats, samePointLastYear, statsFor } from '../lib/stats';
import { localToday } from '../lib/store';
import { useAppTheme } from '../lib/theme';

const plural = (n: number, one: string) => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;

export default function StatsScreen() {
  const { colors } = useAppTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const data = useQuery((s) => s.statsData(), []);
  const [picked, setPicked] = useState<number | 'all' | null>(null);
  if (!data) return null;

  const stats = buildStats(data);
  if (!stats.years.length) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.background }}>
        <EmptyState icon="chart-bar" title="Nothing to count yet"
          hint={stats.undated
            ? `${plural(stats.undated, 'book')} marked Read, but with no finish date. Add dates on a book's page and your years fill in here.`
            : 'Finish a book, or add finish dates to books you\'ve read, and your year appears here.'} />
      </View>
    );
  }

  const today = localToday();
  const thisYear = Number(today.slice(0, 4));
  const chosen = picked ?? stats.years[0].year;
  const year = chosen === 'all' ? null : chosen;
  const s = statsFor(stats, year);
  const lastYear = year === thisYear ? samePointLastYear(stats, today) : 0;
  const muted = { color: colors.onSurfaceVariant };
  const cover = Math.floor((width - 32 - 8 * 4) / 5);
  const open = (b: Book) => router.push(`/book/${b.id}`);

  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.content}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} style={{ flexGrow: 0 }}>
        {stats.years.map((y) => <Chip key={y.year} mode="outlined" selected={chosen === y.year} showSelectedOverlay onPress={() => setPicked(y.year)}>{String(y.year)}</Chip>)}
        <Chip mode="outlined" selected={chosen === 'all'} showSelectedOverlay onPress={() => setPicked('all')}>All years</Chip>
      </ScrollView>

      <View>
        <Text variant="displayMedium">{s.count}</Text>
        <Text variant="titleMedium">{year ? `book${s.count === 1 ? '' : 's'} finished in ${year}` : `book${s.count === 1 ? '' : 's'} finished`}</Text>
        {year === thisYear && lastYear ? <Text variant="bodyMedium" style={muted}>{plural(lastYear, 'book')} by this day last year</Text> : null}
        {s.rereads ? <Text variant="bodyMedium" style={muted}>Including {plural(s.rereads, 're-read')}</Text> : null}
      </View>

      <View style={styles.tiles}>
        <Tile value={s.pages ? s.pages.toLocaleString() : '–'} label="pages"
          note={s.withPages < s.count ? `page count known for ${s.withPages} of ${s.count}` : undefined} />
        <Tile value={s.averageRating ? s.averageRating.toFixed(1) : '–'} label="average rating" note={s.averageRating ? 'out of 5' : 'none rated yet'} />
      </View>

      {year ? (
        <Section title="Month by month">
          <Columns items={s.byMonth.map((n, i) => ({ label: MONTHS[i][0], name: MONTHS[i], value: n }))} />
        </Section>
      ) : (
        <Section title="Books each year">
          <Bars items={stats.years.map((y) => ({ name: String(y.year), count: y.count, onPress: () => setPicked(y.year) }))} />
        </Section>
      )}

      {s.averageRating ? (
        <Section title="Your ratings">
          <Bars items={[5, 4, 3, 2, 1].map((n) => ({ name: '★'.repeat(n), said: plural(n, 'star'), count: s.ratings[n - 1] }))} />
        </Section>
      ) : null}

      {s.genres.length ? (
        <Section title="Genres">
          <Bars items={s.genres.slice(0, 6)} />
          <Text variant="bodySmall" style={muted}>A book can count in more than one.</Text>
        </Section>
      ) : null}

      {s.authors.some((a) => a.count > 1) ? (
        <Section title="Authors you came back to"><Bars items={s.authors.filter((a) => a.count > 1).slice(0, 5)} /></Section>
      ) : null}

      {s.longest || s.quickest ? (
        <Section title="Standouts">
          {s.longest ? <Fact label="Longest" book={s.longest} value={`${s.longest.pages!.toLocaleString()} pages`} onPress={open} /> : null}
          {s.shortest ? <Fact label="Shortest" book={s.shortest} value={`${s.shortest.pages} pages`} onPress={open} /> : null}
          {s.quickest ? <Fact label="Quickest" book={s.quickest.book} value={plural(s.quickest.days, 'day')} onPress={open} /> : null}
        </Section>
      ) : null}

      {s.topBooks.length ? (
        <Section title="Five stars"><Covers books={s.topBooks} width={cover} onPress={open} /></Section>
      ) : null}

      {year ? (
        <Section title={`Your ${year} in books`}>
          <Covers books={s.finishes.map((f) => f.book)} notes={s.finishes.map((f) => prettyDate(f.on).replace(/ \d{4}$/, ''))} width={cover} onPress={open} />
        </Section>
      ) : null}

      {stats.undated ? (
        <Text variant="bodySmall" style={muted}>
          {plural(stats.undated, 'more book')} marked Read with no finish date, so not counted in any year.
        </Text>
      ) : null}
    </ScrollView>
  );
}

function Tile({ value, label, note }: { value: string; label: string; note?: string }) {
  const { colors } = useAppTheme();
  return (
    <Surface mode="flat" elevation={1} style={styles.tile}>
      <Text variant="headlineMedium">{value}</Text>
      <Text variant="labelLarge">{label}</Text>
      {note ? <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>{note}</Text> : null}
    </Surface>
  );
}

/** Twelve upright bars, each with its number above. */
function Columns({ items }: { items: { label: string; name: string; value: number }[] }) {
  const { colors } = useAppTheme();
  const most = Math.max(1, ...items.map((i) => i.value));
  return (
    <View style={styles.columns}>
      {items.map((i, n) => (
        <View key={n} style={styles.column} accessible accessibilityLabel={`${i.name}: ${i.value}`}>
          <Text variant="labelMedium">{i.value || ''}</Text>
          <View style={{ width: '64%', height: i.value ? Math.max(4, (i.value / most) * 96) : 2, borderTopLeftRadius: i.value ? 4 : 0, borderTopRightRadius: i.value ? 4 : 0,
            backgroundColor: i.value ? colors.primary : colors.outlineVariant }} />
          <Text variant="labelSmall" style={{ color: colors.onSurfaceVariant }}>{i.label}</Text>
        </View>
      ))}
    </View>
  );
}

/** Sideways bars with a name on the left and the number on the right. */
function Bars({ items }: { items: { name: string; said?: string; count: number; onPress?: () => void }[] }) {
  const { colors } = useAppTheme();
  const most = Math.max(1, ...items.map((i) => i.count));
  const row = (i: (typeof items)[number]): ReactNode => (
    <View style={styles.bar} accessible accessibilityLabel={`${i.said ?? i.name}: ${i.count}`}>
      <Text variant="bodyMedium" numberOfLines={1} style={styles.barName}>{i.name}</Text>
      <View style={{ flex: 1 }}>
        <View style={{ width: `${(i.count / most) * 100}%`, height: 12, borderTopRightRadius: 4, borderBottomRightRadius: 4, backgroundColor: colors.primary }} />
      </View>
      <Text variant="labelLarge" style={styles.barCount}>{i.count}</Text>
    </View>
  );
  return (
    <View>
      {items.map((i) => (i.onPress ? <TouchableRipple key={i.name} onPress={i.onPress}>{row(i)}</TouchableRipple> : <View key={i.name}>{row(i)}</View>))}
    </View>
  );
}

function Fact({ label, book, value, onPress }: { label: string; book: Book; value: string; onPress: (b: Book) => void }) {
  const { colors } = useAppTheme();
  return (
    <TouchableRipple onPress={() => onPress(book)}>
      <View style={styles.fact}>
        <Cover url={book.coverUrl} title={book.title} width={36} />
        <View style={{ flex: 1 }}>
          <Text variant="labelMedium" style={{ color: colors.onSurfaceVariant }}>{label} · {value}</Text>
          <Text variant="titleSmall" numberOfLines={1}>{book.title}</Text>
        </View>
      </View>
    </TouchableRipple>
  );
}

function Covers({ books, notes, width, onPress }: { books: Book[]; notes?: string[]; width: number; onPress: (b: Book) => void }) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.covers}>
      {books.map((b, i) => (
        <TouchableRipple key={i} onPress={() => onPress(b)} borderless style={{ width, borderRadius: 6 }} accessibilityLabel={b.title}>
          <View style={{ gap: 4 }}>
            <Cover url={b.coverUrl} title={b.title} width={width} />
            {notes ? <Text variant="labelSmall" style={{ color: colors.onSurfaceVariant, textAlign: 'center' }}>{notes[i]}</Text> : null}
          </View>
        </TouchableRipple>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 24, paddingBottom: 48 },
  tiles: { flexDirection: 'row', gap: 12 },
  tile: { flex: 1, borderRadius: 12, padding: 16 },
  columns: { flexDirection: 'row', alignItems: 'flex-end' },
  column: { flex: 1, alignItems: 'center', gap: 4 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 36 },
  barName: { width: 124 },
  barCount: { minWidth: 24, textAlign: 'right' },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  covers: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
