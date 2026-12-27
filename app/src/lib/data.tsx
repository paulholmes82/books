// Opens the phone's database, starts syncing, and gives every screen:
//   store     — read and change the library (works offline)
//   sync      — the sync state ("Synced", "3 changes waiting"...) and syncNow()
//   version   — goes up after any change, so screens know to reload
import * as Crypto from 'expo-crypto';
import { openDatabaseAsync } from 'expo-sqlite';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { useSettings } from './settings';
import { createScanResolver, type ScanResolver } from './scans';
import { createStore, type Store } from './store';
import { createSyncEngine, type SyncEngine, type SyncState } from './sync';

interface DataValue {
  store: Store;
  sync: SyncState;
  syncNow: () => Promise<boolean>;
  /** Call after changing the library: refreshes screens and syncs soon. */
  changed: () => void;
  version: number;
}

const Ctx = createContext<DataValue | null>(null);
const RETRY_MS = 60_000;
const AFTER_EDIT_MS = 1_500;

export function DataProvider({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  const { api, configured } = useSettings();
  const [ready, setReady] = useState<{ store: Store; engine: SyncEngine; scans: ScanResolver } | null>(null);
  const [sync, setSync] = useState<SyncState>({ kind: 'idle', lastSyncedAt: null, pending: 0 });
  const [version, setVersion] = useState(0);
  const apiRef = useRef({ api, configured });
  apiRef.current = { api, configured };
  const editTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Open the database once.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const db = await openDatabaseAsync('reads.db');
      const store = createStore(db, { uuid: () => Crypto.randomUUID() });
      await store.init();
      const engine = createSyncEngine({
        store,
        send: () => (apiRef.current.configured ? apiRef.current.api.sync : null),
      });
      const scans = createScanResolver({ store, byIsbn: () => (apiRef.current.configured ? apiRef.current.api.byIsbn : null) });
      if (!cancelled) setReady({ store, engine, scans });
    })();
    return () => { cancelled = true; };
  }, []);

  const syncNow = useCallback(async () => {
    if (!ready) return false;
    let ok = await ready.engine.sync();
    // Back in touch with the server: look up any barcodes scanned offline, and send what they found.
    if (ok && await ready.scans.run() > 0) ok = await ready.engine.sync();
    setVersion((v) => v + 1); // the server may have sent changes
    return ok;
  }, [ready]);

  // Follow the sync state; sync on start, when settings change, when the app
  // comes back to the screen, and every minute while changes or scans are waiting.
  useEffect(() => {
    if (!ready) return;
    const off = ready.engine.subscribe(setSync);
    if (configured) syncNow();
    const app = AppState.addEventListener('change', (s) => { if (s === 'active') syncNow(); });
    const timer = setInterval(async () => {
      if (AppState.currentState !== 'active') return;
      const waiting = ready.engine.getState().pending > 0 || (await ready.store.listScans()).some((s) => s.state === 'waiting');
      if (waiting) syncNow();
    }, RETRY_MS);
    return () => { off(); app.remove(); clearInterval(timer); };
  }, [ready, configured, api, syncNow]);

  const changed = useCallback(() => {
    setVersion((v) => v + 1);
    ready?.engine.refreshPending();
    if (editTimer.current) clearTimeout(editTimer.current);
    editTimer.current = setTimeout(() => { syncNow(); }, AFTER_EDIT_MS);
  }, [ready, syncNow]);

  if (!ready) return <>{fallback}</>;
  return <Ctx.Provider value={{ store: ready.store, sync, syncNow, changed, version }}>{children}</Ctx.Provider>;
}

export function useData(): DataValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useData must be used inside DataProvider');
  return v;
}

/** Load something from the store, and reload whenever the library changes. */
export function useQuery<T>(load: (store: Store) => Promise<T>, deps: unknown[]): T | undefined {
  const { store, version } = useData();
  const [value, setValue] = useState<T>();
  useEffect(() => {
    let live = true;
    load(store).then((v) => { if (live) setValue(v); }).catch(() => {});
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, version, ...deps]);
  return value;
}
