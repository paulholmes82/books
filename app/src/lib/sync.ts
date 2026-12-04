// Sends the phone's unsent changes to the server and takes in the server's.
// No React Native imports, so it's tested with Node (test/store.test.mjs).
import type { SyncRequest, SyncResponse } from './api';
import type { Store } from './store';

export type SyncState =
  | { kind: 'idle'; lastSyncedAt: number | null; pending: number }
  | { kind: 'syncing'; lastSyncedAt: number | null; pending: number }
  | { kind: 'offline'; lastSyncedAt: number | null; pending: number; message: string };

export interface SyncDeps {
  store: Store;
  /** Calls POST /api/sync; null when no server is set up yet. */
  send: (() => ((body: SyncRequest) => Promise<SyncResponse>) | null);
  now?: () => number;
}

export function createSyncEngine({ store, send, now = () => Date.now() }: SyncDeps) {
  let state: SyncState = { kind: 'idle', lastSyncedAt: null, pending: 0 };
  const listeners = new Set<(s: SyncState) => void>();
  let running: Promise<boolean> | null = null;
  let again = false;

  function set(next: SyncState) {
    state = next;
    for (const l of listeners) l(state);
  }

  async function once(): Promise<boolean> {
    const call = send();
    const pending = await store.pendingCount();
    if (!call) {
      set({ kind: 'offline', lastSyncedAt: state.lastSyncedAt, pending, message: 'Not connected to a server yet.' });
      return false;
    }
    set({ kind: 'syncing', lastSyncedAt: state.lastSyncedAt, pending });
    try {
      const box = await store.outbox();
      const res = await call(box);
      await store.applySync(box, res);
      set({ kind: 'idle', lastSyncedAt: now(), pending: await store.pendingCount() });
      return true;
    } catch (e: any) {
      set({ kind: 'offline', lastSyncedAt: state.lastSyncedAt, pending: await store.pendingCount(), message: e?.message ?? String(e) });
      return false;
    }
  }

  return {
    getState: () => state,
    subscribe(fn: (s: SyncState) => void) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    /**
     * Sync now. If a sync is already running, one more runs straight after it
     * (so edits made during a sync are sent too). Resolves true on success.
     */
    sync(): Promise<boolean> {
      if (running) {
        again = true;
        return running;
      }
      running = (async () => {
        let ok: boolean;
        do {
          again = false;
          ok = await once();
        } while (again && ok);
        running = null;
        return ok;
      })();
      return running;
    },
    /** Refresh the "changes waiting" count after a local edit. */
    async refreshPending() {
      set({ ...state, pending: await store.pendingCount() } as SyncState);
    },
  };
}

export type SyncEngine = ReturnType<typeof createSyncEngine>;
