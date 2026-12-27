// Looks up the barcodes you scanned without a connection, once there is one.
// No React Native imports, so it's tested with Node (test/scans.test.mjs).
import type { FoundBook } from './api';
import type { Store } from './store';

/** The server answered, and it isn't a book it can find: trying again later won't help. */
export const isNotFound = (e: any) => e?.status === 404 || e?.status === 400;

export function createScanResolver({ store, byIsbn }: {
  store: Store;
  /** Calls GET /api/isbn; null when no server is set up yet. */
  byIsbn: () => ((isbn: string) => Promise<{ book: FoundBook }>) | null;
}) {
  let running: Promise<number> | null = null;

  async function once(): Promise<number> {
    let added = 0;
    for (const scan of await store.listScans()) {
      const find = byIsbn();
      if (!find) break;
      if (scan.state !== 'waiting') continue;
      let found: FoundBook;
      try {
        found = (await find(scan.isbn)).book;
      } catch (e) {
        if (!isNotFound(e)) break; // still no connection: the rest can wait too
        await store.setScanState(scan.isbn, 'not_found');
        continue;
      }
      const done = await store.finishScan(scan.isbn, found);
      if (done && !done.existed) added++;
    }
    return added;
  }

  return {
    /** Look up everything waiting. Resolves to how many books were added. One run at a time. */
    run(): Promise<number> {
      running ??= once().finally(() => { running = null; });
      return running;
    },
  };
}

export type ScanResolver = ReturnType<typeof createScanResolver>;
