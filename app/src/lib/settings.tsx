// Server address and Cloudflare service token, kept in the phone's encrypted
// storage (Android Keystore via expo-secure-store). Never in the code or git.
import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { cleanTokenPart, createApi, type Api, type ServerConfig } from './api';

const KEY = 'reads.server-config';
const EMPTY: ServerConfig = { baseUrl: '', clientId: '', clientSecret: '' };
const SUGGESTED_URL = 'https://reads.paulholmes.xyz';

interface SettingsValue {
  loaded: boolean;
  config: ServerConfig;
  /** True once there is a server address (the token is only needed through Cloudflare). */
  configured: boolean;
  save: (c: ServerConfig) => Promise<void>;
  api: Api;
}

const Ctx = createContext<SettingsValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<ServerConfig>(EMPTY);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    SecureStore.getItemAsync(KEY)
      .then((raw) => { if (raw) setConfig({ ...EMPTY, ...JSON.parse(raw) }); })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  const save = useCallback(async (c: ServerConfig) => {
    const clean = { baseUrl: c.baseUrl.trim(), clientId: cleanTokenPart(c.clientId), clientSecret: cleanTokenPart(c.clientSecret) };
    await SecureStore.setItemAsync(KEY, JSON.stringify(clean));
    setConfig(clean);
  }, []);

  const value = useMemo<SettingsValue>(() => ({
    loaded,
    config,
    configured: !!config.baseUrl,
    save,
    api: createApi(config),
  }), [loaded, config, save]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export { SUGGESTED_URL };

export function useSettings(): SettingsValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSettings must be used inside SettingsProvider');
  return v;
}
