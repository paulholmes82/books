// Settings: where the server is, and the Cloudflare service token that lets the
// app through Cloudflare Access (stored encrypted on the phone only); your
// tastes for recommendations; and sync.
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, HelperText, List, Text, TextInput } from 'react-native-paper';
import { createApi, normaliseBaseUrl, type BackupStatus } from '../../lib/api';
import { useData } from '../../lib/data';
import { SUGGESTED_URL, useSettings } from '../../lib/settings';
import { prettyDate } from '../../lib/dates';
import { useAppTheme } from '../../lib/theme';

type Check = { state: 'idle' | 'checking' | 'ok' | 'failed'; message?: string };

export default function Settings() {
  const { api, config, save, loaded, configured } = useSettings();
  const { sync, syncNow } = useData();
  const { colors } = useAppTheme();
  const router = useRouter();
  const [backups, setBackups] = useState<BackupStatus | null>(null);
  const [baseUrl, setBaseUrl] = useState(config.baseUrl);
  const [clientId, setClientId] = useState(config.clientId);
  const [clientSecret, setClientSecret] = useState(config.clientSecret);
  const [showSecret, setShowSecret] = useState(false);
  const [check, setCheck] = useState<Check>({ state: 'idle' });

  // An older server, or no connection: the row just isn't shown.
  useEffect(() => {
    if (configured) api.backups().then(setBackups).catch(() => setBackups(null));
  }, [api, configured, sync.lastSyncedAt]);

  // Fill the form once the saved settings have loaded.
  useEffect(() => {
    if (loaded) { setBaseUrl(config.baseUrl || SUGGESTED_URL); setClientId(config.clientId); setClientSecret(config.clientSecret); }
  }, [loaded, config]);

  async function testAndSave() {
    const draft = { baseUrl: normaliseBaseUrl(baseUrl), clientId, clientSecret };
    setCheck({ state: 'checking' });
    try {
      // Health is open to anyone who gets past Cloudflare, so also list books:
      // that proves the server itself accepted us.
      const api = createApi(draft);
      await api.health();
      const books = await api.listBooks();
      await save(draft);
      setBaseUrl(draft.baseUrl);
      setCheck({ state: 'ok', message: `Connected and saved. ${books.length} book${books.length === 1 ? '' : 's'} on the server.` });
    } catch (e: any) {
      setCheck({ state: 'failed', message: e.message });
    }
  }

  const syncText = sync.kind === 'syncing' ? 'Syncing…'
    : sync.kind === 'offline' ? `Not synced: ${sync.message}`
    : sync.lastSyncedAt ? `Synced at ${new Date(sync.lastSyncedAt).toLocaleTimeString()}` : 'Not synced yet';

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="height">
      <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Card mode="contained">
          <List.Item title="Your tastes" description="Favourite genres and authors, for recommendations"
            left={(p) => <List.Icon {...p} icon="heart-outline" />} right={(p) => <List.Icon {...p} icon="chevron-right" />}
            onPress={() => router.push('/preferences')} disabled={!configured} />
          <List.Item title="Sync" description={`${syncText}${sync.pending ? ` · ${sync.pending} change${sync.pending === 1 ? '' : 's'} waiting` : ''}`}
            left={(p) => <List.Icon {...p} icon={sync.kind === 'offline' ? 'cloud-off-outline' : 'cloud-check-outline'} />}
            right={() => <Button onPress={syncNow} disabled={sync.kind === 'syncing' || !configured}>Sync now</Button>} />
          {backups ? (
            <List.Item title="Nightly backup" descriptionNumberOfLines={4}
              description={backups.error ? `The last one failed: ${backups.error}` : backups.last ? `Last copy ${prettyDate(backups.last)} · ${backups.count} kept on the server` : 'No copy yet'}
              descriptionStyle={backups.error ? { color: colors.error } : undefined}
              left={(p) => <List.Icon {...p} icon={backups.error ? 'database-alert-outline' : 'database-check-outline'} />} />
          ) : null}
        </Card>

        <Text variant="titleSmall" style={{ color: colors.primary, marginTop: 8 }}>Server</Text>
        <View>
          <TextInput mode="outlined" label="Server address" value={baseUrl} onChangeText={setBaseUrl}
            autoCapitalize="none" autoCorrect={false} keyboardType="url" left={<TextInput.Icon icon="server" />} />
          <HelperText type="info">https://reads.paulholmes.xyz, or http://&lt;Mac Mini IP&gt;:8430 on home Wi-Fi</HelperText>
        </View>
        <View>
          <TextInput mode="outlined" label="Service token Client ID" value={clientId} onChangeText={setClientId}
            autoCapitalize="none" autoCorrect={false} left={<TextInput.Icon icon="card-account-details-outline" />} />
          <HelperText type="info">From Cloudflare: Access → Service Auth → Reads Android app. Ends in .access. Not needed on home Wi-Fi.</HelperText>
        </View>
        <View>
          <TextInput mode="outlined" label="Service token Client Secret" value={clientSecret} onChangeText={setClientSecret}
            autoCapitalize="none" autoCorrect={false} secureTextEntry={!showSecret} left={<TextInput.Icon icon="key-outline" />}
            right={<TextInput.Icon icon={showSecret ? 'eye-off-outline' : 'eye-outline'} onPress={() => setShowSecret((s) => !s)}
              accessibilityLabel={showSecret ? 'Hide' : 'Show'} />} />
          <HelperText type="info">Paste from your password manager. Stored encrypted on this phone only.</HelperText>
        </View>

        <Button mode="contained" icon="lan-connect" onPress={testAndSave} loading={check.state === 'checking'}
          disabled={check.state === 'checking'} contentStyle={{ paddingVertical: 6 }}>
          Test connection and save
        </Button>
        {check.message ? (
          <HelperText type={check.state === 'ok' ? 'info' : 'error'} style={check.state === 'ok' ? { color: colors.success } : undefined}>
            {check.message}
          </HelperText>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12, paddingBottom: 48 },
});
