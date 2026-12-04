// Small building blocks shared by several screens.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { STATUS_LABELS, type Status } from '../lib/api';
import type { SyncState } from '../lib/sync';
import { colors } from '../lib/theme';

export function Chip({ label, on, onPress, onRemove }: { label: string; on?: boolean; onPress?: () => void; onRemove?: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, on && styles.chipOn]} accessibilityRole="button" accessibilityState={{ selected: !!on }}>
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
      {onRemove ? (
        <Pressable onPress={onRemove} hitSlop={10} accessibilityLabel={`Remove ${label}`}>
          <Text style={[styles.chipText, on && styles.chipTextOn, styles.remove]}>✕</Text>
        </Pressable>
      ) : null}
    </Pressable>
  );
}

export const STATUSES: Status[] = ['want_to_read', 'reading', 'read', 'abandoned'];

export function StatusPicker({ value, onChange }: { value: Status; onChange: (s: Status) => void }) {
  return (
    <View style={styles.row}>
      {STATUSES.map((s) => <Chip key={s} label={STATUS_LABELS[s]} on={s === value} onPress={() => s !== value && onChange(s)} />)}
    </View>
  );
}

/** Tap a star to rate; tap the same star again to clear. */
export function Stars({ value, onChange, size = 30 }: { value: number | null; onChange?: (v: number | null) => void; size?: number }) {
  return (
    <View style={styles.stars} accessibilityRole="adjustable" accessibilityValue={{ min: 0, max: 5, now: value ?? 0 }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Pressable key={n} disabled={!onChange} onPress={() => onChange?.(value === n ? null : n)} hitSlop={4} accessibilityLabel={`${n} star${n > 1 ? 's' : ''}`}>
          <Text style={{ fontSize: size, color: value && n <= value ? colors.accent : colors.border }}>★</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function SyncBanner({ sync, onPress }: { sync: SyncState; onPress: () => void }) {
  let text: string | null = null;
  let tone = colors.muted;
  const waiting = sync.pending ? `${sync.pending} change${sync.pending === 1 ? '' : 's'} waiting` : '';
  if (sync.kind === 'syncing') text = 'Syncing…';
  else if (sync.kind === 'offline') { text = `Offline${waiting ? ' · ' + waiting : ''} · tap to retry`; tone = colors.error; }
  else if (sync.pending) text = waiting;
  if (!text) return null;
  return (
    <Pressable onPress={onPress} style={styles.banner} accessibilityRole="button">
      <Text style={[styles.bannerText, { color: tone }]}>{text}</Text>
    </Pressable>
  );
}

export function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {right}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.accent },
  chipText: { color: colors.text, fontSize: 13 },
  chipTextOn: { color: colors.accentText },
  remove: { fontSize: 11, opacity: 0.8 },
  stars: { flexDirection: 'row', gap: 4 },
  banner: { backgroundColor: colors.surface, paddingVertical: 6, paddingHorizontal: 16 },
  bannerText: { fontSize: 13, textAlign: 'center' },
  section: { gap: 10 },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
});
