// One book in a list: cover, title, author and year, with an optional button on the right.
import type { ReactNode } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import type { FoundBook } from '../lib/api';
import { colors } from '../lib/theme';

export function BookRow({ book, right, extra }: { book: FoundBook; right?: ReactNode; extra?: ReactNode }) {
  const meta = [book.authors.slice(0, 2).join(', '), book.year].filter(Boolean).join(' · ');
  return (
    <View style={styles.row}>
      {book.coverUrl ? (
        <Image source={{ uri: book.coverUrl }} style={styles.cover} accessibilityIgnoresInvertColors />
      ) : (
        <View style={[styles.cover, styles.noCover]}>
          <Text style={styles.noCoverText} numberOfLines={3}>{book.title}</Text>
        </View>
      )}
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={2}>{book.title}</Text>
        {book.subtitle ? <Text style={styles.subtitle} numberOfLines={1}>{book.subtitle}</Text> : null}
        {meta ? <Text style={styles.meta} numberOfLines={1}>{meta}</Text> : null}
        {extra}
      </View>
      {right ? <View style={styles.right}>{right}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, gap: 12 },
  cover: { width: 48, height: 72, borderRadius: 4, backgroundColor: colors.surface },
  noCover: { alignItems: 'center', justifyContent: 'center', padding: 4 },
  noCoverText: { fontSize: 8, color: colors.muted, textAlign: 'center' },
  text: { flex: 1, gap: 2 },
  title: { fontSize: 16, fontWeight: '600', color: colors.text },
  subtitle: { fontSize: 13, color: colors.muted },
  meta: { fontSize: 13, color: colors.muted },
  right: { marginLeft: 4 },
});
