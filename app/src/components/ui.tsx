// Small Material 3 building blocks shared by several screens.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Chip, Icon, Text, TouchableRipple } from 'react-native-paper';
import { STATUS_LABELS, type Status } from '../lib/api';
import type { Scan } from '../lib/store';
import type { SyncState } from '../lib/sync';
import { useAppTheme } from '../lib/theme';

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

export const STATUSES: Status[] = ['want_to_read', 'reading', 'read', 'abandoned'];

export const STATUS_ICONS: Record<Status, IconName> = {
  want_to_read: 'bookmark-outline',
  reading: 'book-open-page-variant-outline',
  read: 'check-circle-outline',
  abandoned: 'close-circle-outline',
};

/** Four filter chips; the chosen one is ticked. */
export function StatusPicker({ value, onChange }: { value: Status; onChange: (s: Status) => void }) {
  return (
    <View style={styles.wrap}>
      {STATUSES.map((s) => (
        <Chip key={s} mode="outlined" selected={s === value} showSelectedCheck showSelectedOverlay
          icon={s === value ? undefined : STATUS_ICONS[s]} onPress={() => s !== value && onChange(s)}>
          {STATUS_LABELS[s]}
        </Chip>
      ))}
    </View>
  );
}

/** Tap a star to rate; tap the same star again to clear. */
export function Stars({ value, onChange, size = 32 }: { value: number | null; onChange?: (v: number | null) => void; size?: number }) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.stars} accessibilityRole="adjustable" accessibilityValue={{ min: 0, max: 5, now: value ?? 0 }}>
      {[1, 2, 3, 4, 5].map((n) => {
        const on = !!value && n <= value;
        return (
          <Pressable key={n} disabled={!onChange} onPress={() => onChange?.(value === n ? null : n)} hitSlop={4}
            accessibilityLabel={`${n} star${n > 1 ? 's' : ''}`}>
            <Icon source={on ? 'star' : 'star-outline'} size={size} color={on ? colors.primary : colors.outline} />
          </Pressable>
        );
      })}
    </View>
  );
}

/** A thin strip under the top bar when changes are waiting or the server can't be reached. */
export function SyncBanner({ sync, onPress }: { sync: SyncState; onPress: () => void }) {
  const { colors } = useAppTheme();
  let text: string | null = null;
  let icon: IconName = 'cloud-sync-outline';
  let offline = false;
  const waiting = sync.pending ? `${sync.pending} change${sync.pending === 1 ? '' : 's'} waiting` : '';
  if (sync.kind === 'syncing') text = 'Syncing…';
  else if (sync.kind === 'offline') { text = `Offline${waiting ? ' · ' + waiting : ''} · tap to retry`; icon = 'cloud-off-outline'; offline = true; }
  else if (sync.pending) text = waiting;
  if (!text) return null;
  const fg = offline ? colors.onErrorContainer : colors.onSecondaryContainer;
  return (
    <TouchableRipple onPress={onPress} accessibilityRole="button"
      style={[styles.banner, { backgroundColor: offline ? colors.errorContainer : colors.secondaryContainer }]}>
      <View style={styles.bannerRow}>
        <Icon source={icon} size={16} color={fg} />
        <Text variant="labelMedium" style={{ color: fg }}>{text}</Text>
      </View>
    </TouchableRipple>
  );
}

/** Barcodes scanned offline that aren't books yet. */
export function ScansBanner({ scans, onPress }: { scans: Scan[]; onPress: () => void }) {
  const { colors } = useAppTheme();
  if (!scans.length) return null;
  const missing = scans.filter((s) => s.state === 'not_found').length;
  const text = missing ? `${missing} scanned book${missing === 1 ? '' : 's'} not found · tap to fix`
    : `${scans.length} scanned book${scans.length === 1 ? '' : 's'} waiting to be looked up`;
  return (
    <TouchableRipple onPress={onPress} accessibilityRole="button" style={[styles.banner, { backgroundColor: colors.tertiaryContainer }]}>
      <View style={styles.bannerRow}>
        <Icon source="barcode" size={16} color={colors.onTertiaryContainer} />
        <Text variant="labelMedium" style={{ color: colors.onTertiaryContainer }}>{text}</Text>
      </View>
    </TouchableRipple>
  );
}

export function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Text variant="titleSmall" style={{ color: colors.primary }}>{title}</Text>
        {right}
      </View>
      {children}
    </View>
  );
}

/** A centred message with an icon, for empty lists and first-run screens. */
export function EmptyState({ icon, title, hint, children }: { icon: IconName; title: string; hint?: string; children?: ReactNode }) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.empty}>
      <Icon source={icon} size={48} color={colors.outline} />
      <Text variant="titleMedium" style={{ textAlign: 'center' }}>{title}</Text>
      {hint ? <Text variant="bodyMedium" style={{ color: colors.onSurfaceVariant, textAlign: 'center' }}>{hint}</Text> : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stars: { flexDirection: 'row', gap: 4 },
  banner: { paddingVertical: 6, paddingHorizontal: 16 },
  bannerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  section: { gap: 12 },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 24 },
  empty: { alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 32, paddingVertical: 48 },
});
