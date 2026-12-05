// Scan a book's barcode to add it. Checks the phone's own library first (so a
// book you already have is recognised even offline), then asks the server.
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Card, IconButton, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Cover } from '../components/Cover';
import { EmptyState } from '../components/ui';
import type { Book, FoundBook, Status } from '../lib/api';
import { useData } from '../lib/data';
import { bookIsbnFromBarcode } from '../lib/isbn';
import { useSettings } from '../lib/settings';
import { useAppTheme } from '../lib/theme';

type Result =
  | { kind: 'looking'; isbn: string }
  | { kind: 'found'; book: FoundBook }
  | { kind: 'owned'; book: Book }
  | { kind: 'added'; book: Book; status: Status }
  | { kind: 'failed'; isbn: string; message: string };

const ADDED: Record<Status, string> = {
  want_to_read: 'Added to Want to read',
  reading: 'Added as Reading, started today',
  read: 'Added as Read, finished today',
  abandoned: 'Added as Abandoned',
};

export default function Scan() {
  const [permission, requestPermission] = useCameraPermissions();
  const { api } = useSettings();
  const { store, changed, syncNow } = useData();
  const { colors } = useAppTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [torch, setTorch] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const busy = useRef(false);

  async function onScan(data: string) {
    if (busy.current) return;
    const isbn = bookIsbnFromBarcode(data);
    if (!isbn) return; // not a book barcode: keep looking
    busy.current = true;
    setResult({ kind: 'looking', isbn });
    try {
      const mine = await store.findCopy({ isbn13: isbn, olWorkKey: null });
      if (mine) return setResult({ kind: 'owned', book: mine });
      const { book, inLibrary } = await api.byIsbn(isbn);
      const copy = (await store.findCopy(book)) ?? null;
      if (copy) return setResult({ kind: 'owned', book: copy });
      if (inLibrary) {
        // On the server but not on this phone yet: fetch it.
        await syncNow();
        const synced = await store.findCopy(book);
        if (synced) return setResult({ kind: 'owned', book: synced });
      }
      setResult({ kind: 'found', book });
    } catch (e: any) {
      setResult({ kind: 'failed', isbn, message: e.status === 404 ? `No book found for ISBN ${isbn}.` : e.message });
    }
  }

  async function add(book: FoundBook, status: Status) {
    try {
      const { book: saved, existed } = await store.addBook(book, status);
      changed();
      setResult(existed ? { kind: 'owned', book: saved } : { kind: 'added', book: saved, status });
    } catch (e: any) {
      setResult({ kind: 'failed', isbn: book.isbn13 ?? '', message: e.message });
    }
  }

  function again() {
    setResult(null);
    busy.current = false;
  }

  if (!permission) return <View style={[styles.screen, { backgroundColor: colors.background }]} />;
  if (!permission.granted) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background, justifyContent: 'center', paddingTop: insets.top }]}>
        <EmptyState icon="camera-outline" title="Camera needed" hint="Reads uses the camera only to read the barcode on the back of a book.">
          {permission.canAskAgain ? (
            <Button mode="contained" style={{ marginTop: 12 }} onPress={requestPermission}>Allow camera</Button>
          ) : (
            <Button mode="contained" style={{ marginTop: 12 }} onPress={() => Linking.openSettings()}>Open phone settings</Button>
          )}
          <Button onPress={() => router.back()}>Not now</Button>
        </EmptyState>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: '#000' }]}>
      <CameraView style={StyleSheet.absoluteFill} facing="back" enableTorch={torch}
        barcodeScannerSettings={{ barcodeTypes: ['ean13'] }}
        onBarcodeScanned={result ? undefined : ({ data }) => onScan(data)} />

      <View style={[styles.top, { paddingTop: insets.top + 4 }]}>
        <IconButton icon="close" iconColor="#fff" onPress={() => router.back()} accessibilityLabel="Close" />
        <Text variant="titleMedium" style={{ color: '#fff' }}>Scan a barcode</Text>
        <IconButton icon={torch ? 'flashlight-off' : 'flashlight'} iconColor="#fff" onPress={() => setTorch((t) => !t)}
          accessibilityLabel={torch ? 'Torch off' : 'Torch on'} />
      </View>

      {!result ? (
        <View style={styles.middle} pointerEvents="none">
          <View style={[styles.frame, { borderColor: colors.primary }]} />
          <Text variant="bodyMedium" style={styles.tip}>Point at the barcode on the back of the book</Text>
        </View>
      ) : null}

      {result ? (
        <Card mode="elevated" style={[styles.sheet, { marginBottom: insets.bottom + 16 }]}>
          <Card.Content style={{ gap: 16 }}>
            {result.kind === 'looking' ? (
              <View style={styles.row}>
                <ActivityIndicator />
                <Text variant="bodyLarge">Looking up {result.isbn}…</Text>
              </View>
            ) : result.kind === 'failed' ? (
              <>
                <Text variant="titleMedium">Couldn't add that one</Text>
                <Text variant="bodyMedium" style={{ color: colors.onSurfaceVariant }}>{result.message}</Text>
                <View style={styles.buttons}>
                  <Button onPress={() => router.navigate('/search')}>Search instead</Button>
                  <Button mode="contained" icon="barcode-scan" onPress={again}>Scan again</Button>
                </View>
              </>
            ) : (
              <>
                <View style={styles.row}>
                  <Cover url={result.book.coverUrl} title={result.book.title} width={56} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="titleMedium" numberOfLines={2}>{result.book.title}</Text>
                    <Text variant="bodyMedium" numberOfLines={1} style={{ color: colors.onSurfaceVariant }}>
                      {[result.book.authors.slice(0, 2).join(', '), result.book.year].filter(Boolean).join(' · ')}
                    </Text>
                    {result.kind === 'owned' ? <Text variant="labelLarge" style={{ color: colors.success }}>Already in your library</Text> : null}
                    {result.kind === 'added' ? <Text variant="labelLarge" style={{ color: colors.success }}>{ADDED[result.status]}</Text> : null}
                  </View>
                </View>
                {result.kind === 'found' ? (
                  <View style={styles.addRow}>
                    <Button mode="contained" icon="bookmark-plus-outline" onPress={() => add(result.book, 'want_to_read')} style={styles.flex}>Want to read</Button>
                    <Button mode="contained-tonal" onPress={() => add(result.book, 'reading')}>Reading</Button>
                    <Button mode="contained-tonal" onPress={() => add(result.book, 'read')}>Read</Button>
                  </View>
                ) : null}
                <View style={styles.buttons}>
                  {result.kind === 'found' ? <Button onPress={again}>Not this</Button> : (
                    <Button icon="open-in-new" onPress={() => router.replace(`/book/${(result.book as Book).id}`)}>Open</Button>
                  )}
                  <Button mode={result.kind === 'found' ? 'text' : 'contained'} icon="barcode-scan" onPress={again}>Scan another</Button>
                </View>
              </>
            )}
          </Card.Content>
        </Card>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  top: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'rgba(0,0,0,0.35)' },
  middle: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 16 },
  frame: { width: '78%', height: 150, borderWidth: 3, borderRadius: 16 },
  tip: { color: '#fff', backgroundColor: 'rgba(0,0,0,0.5)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16 },
  sheet: { position: 'absolute', left: 16, right: 16, bottom: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  addRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  flex: { flexGrow: 1 },
  buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
});
