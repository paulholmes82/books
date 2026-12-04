// Settings: where the server is, and the Cloudflare service token that lets the
// app through Cloudflare Access. Stored encrypted on the phone only.
import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { createApi, normaliseBaseUrl } from '../../lib/api';
import { useData } from '../../lib/data';
import { SUGGESTED_URL, useSettings } from '../../lib/settings';
import { colors } from '../../lib/theme';

type Check = { state: 'idle' | 'checking' | 'ok' | 'failed'; message?: string };

export default function Settings() {
  const { config, save, loaded } = useSettings();
  const { sync, syncNow } = useData();
  const [baseUrl, setBaseUrl] = useState(config.baseUrl);
  const [clientId, setClientId] = useState(config.clientId);
  const [clientSecret, setClientSecret] = useState(config.clientSecret);
  const [showSecret, setShowSecret] = useState(false);
  const [check, setCheck] = useState<Check>({ state: 'idle' });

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

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="height">
      <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Field label="Server address" hint="https://reads.paulholmes.xyz, or http://<Mac Mini IP>:8430 on home Wi-Fi">
          <TextInput style={styles.input} value={baseUrl} onChangeText={setBaseUrl} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
        </Field>
        <Field label="Service token Client ID" hint="From Cloudflare: Access → Service Auth → Reads Android app. Ends in .access. Not needed for a home Wi-Fi address.">
          <TextInput style={styles.input} value={clientId} onChangeText={setClientId} autoCapitalize="none" autoCorrect={false} />
        </Field>
        <Field label="Service token Client Secret" hint="Paste from your password manager">
          <View style={styles.secretRow}>
            <TextInput style={[styles.input, { flex: 1 }]} value={clientSecret} onChangeText={setClientSecret}
              autoCapitalize="none" autoCorrect={false} secureTextEntry={!showSecret} />
            <Pressable onPress={() => setShowSecret((s) => !s)} style={styles.show}>
              <Text style={styles.showText}>{showSecret ? 'Hide' : 'Show'}</Text>
            </Pressable>
          </View>
        </Field>

        <Pressable style={[styles.button, check.state === 'checking' && styles.disabled]} onPress={testAndSave} disabled={check.state === 'checking'}>
          {check.state === 'checking' ? <ActivityIndicator color={colors.accentText} /> : <Text style={styles.buttonText}>Test connection and save</Text>}
        </Pressable>
        {check.message ? (
          <Text style={[styles.result, { color: check.state === 'ok' ? colors.success : colors.error }]}>{check.message}</Text>
        ) : null}
        <Text style={styles.note}>These are stored encrypted on this phone only.</Text>

        <View style={styles.syncBox}>
          <Text style={styles.label}>Sync</Text>
          <Text style={styles.hint}>
            {sync.kind === 'syncing' ? 'Syncing…'
              : sync.kind === 'offline' ? `Not synced: ${sync.message}`
              : sync.lastSyncedAt ? `Synced at ${new Date(sync.lastSyncedAt).toLocaleTimeString()}` : 'Not synced yet'}
            {sync.pending ? ` · ${sync.pending} change${sync.pending === 1 ? '' : 's'} waiting` : ''}
          </Text>
          <Pressable style={styles.secondary} onPress={syncNow} disabled={sync.kind === 'syncing'}>
            <Text style={styles.secondaryText}>Sync now</Text>
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {children}
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 16, gap: 18 },
  field: { gap: 6 },
  label: { fontWeight: '600', color: colors.text },
  hint: { fontSize: 12, color: colors.muted },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: colors.text },
  secretRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  show: { paddingHorizontal: 10, paddingVertical: 10 },
  showText: { color: colors.accent, fontWeight: '600' },
  button: { backgroundColor: colors.accent, borderRadius: 8, paddingVertical: 14, alignItems: 'center' },
  buttonText: { color: colors.accentText, fontWeight: '600', fontSize: 16 },
  disabled: { opacity: 0.6 },
  result: { fontSize: 14 },
  note: { fontSize: 12, color: colors.muted, textAlign: 'center' },
  syncBox: { gap: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 18 },
  secondary: { borderWidth: 1, borderColor: colors.accent, borderRadius: 8, paddingVertical: 10, alignItems: 'center', marginTop: 4 },
  secondaryText: { color: colors.accent, fontWeight: '600' },
});
