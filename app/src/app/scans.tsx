// Barcodes scanned without a connection: waiting to be looked up, or looked up
// and not found (type those in by hand).
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, View } from 'react-native';
import { Button, HelperText, IconButton, List } from 'react-native-paper';
import { EmptyState } from '../components/ui';
import { STATUS_LABELS } from '../lib/api';
import { useData, useQuery } from '../lib/data';
import { prettyDate } from '../lib/dates';
import { useSettings } from '../lib/settings';
import { useAppTheme } from '../lib/theme';

export default function Scans() {
  const { store, syncNow, changed, sync } = useData();
  const { configured } = useSettings();
  const { colors } = useAppTheme();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const scans = useQuery((s) => s.listScans(), []);

  async function lookUp() {
    setBusy(true);
    // Asking is a fresh start: try the ones that weren't found too.
    for (const s of scans ?? []) if (s.state === 'not_found') await store.setScanState(s.isbn, 'waiting');
    await syncNow();
    setBusy(false);
  }

  const byHand = (isbn: string) => router.push({ pathname: '/edit', params: { isbn } });

  return (
    <FlatList
      style={{ backgroundColor: colors.background }}
      data={scans ?? []}
      keyExtractor={(s) => s.isbn}
      ListHeaderComponent={scans?.length ? (
        <View style={{ padding: 16 }}>
          <Button mode="contained-tonal" icon="magnify" onPress={lookUp} loading={busy} disabled={busy || !configured}>Look them up now</Button>
          {!busy && sync.kind === 'offline' ? <HelperText type="error">{sync.message}</HelperText> : null}
          {!configured ? <HelperText type="info">Connect to your server in Settings first.</HelperText> : null}
        </View>
      ) : undefined}
      renderItem={({ item }) => (
        <List.Item
          title={item.isbn}
          onPress={() => byHand(item.isbn)}
          description={`${item.state === 'waiting' ? 'Waiting for a connection' : 'Not found online'}\n${STATUS_LABELS[item.status]} · ${prettyDate(item.scannedOn)}`}
          descriptionNumberOfLines={3}
          descriptionStyle={item.state === 'not_found' ? { color: colors.error } : undefined}
          left={(p) => <List.Icon {...p} icon={item.state === 'waiting' ? 'barcode' : 'barcode-off'} />}
          right={() => (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Button compact onPress={() => byHand(item.isbn)}>By hand</Button>
              <IconButton icon="close" accessibilityLabel={`Forget ${item.isbn}`}
                onPress={async () => { await store.removeScan(item.isbn); changed(); }} />
            </View>
          )}
        />
      )}
      ListEmptyComponent={scans ? (
        <EmptyState icon="barcode" title="Nothing waiting" hint="Barcodes you scan without a connection wait here until Reads can look them up." />
      ) : undefined}
    />
  );
}
