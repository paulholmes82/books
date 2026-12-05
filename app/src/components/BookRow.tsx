// One book in a Material 3 list: cover, title, author and year, an optional
// third line, and an optional button on the right.
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text, TouchableRipple } from 'react-native-paper';
import type { FoundBook } from '../lib/api';
import { useAppTheme } from '../lib/theme';
import { Cover } from './Cover';

export function BookRow({ book, right, extra, onPress }: { book: FoundBook; right?: ReactNode; extra?: ReactNode; onPress?: () => void }) {
  const { colors } = useAppTheme();
  const meta = [book.authors.slice(0, 2).join(', '), book.year].filter(Boolean).join(' · ');
  return (
    <TouchableRipple onPress={onPress} disabled={!onPress}>
      <View style={styles.row}>
        <Cover url={book.coverUrl} title={book.title} width={48} />
        <View style={styles.text}>
          <Text variant="titleMedium" numberOfLines={2}>{book.title}</Text>
          {book.subtitle ? <Text variant="bodySmall" numberOfLines={1} style={{ color: colors.onSurfaceVariant }}>{book.subtitle}</Text> : null}
          {meta ? <Text variant="bodyMedium" numberOfLines={1} style={{ color: colors.onSurfaceVariant }}>{meta}</Text> : null}
          {extra}
        </View>
        {right ? <View>{right}</View> : null}
      </View>
    </TouchableRipple>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, gap: 16 },
  text: { flex: 1, gap: 2 },
});
