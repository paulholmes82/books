// The phone's own copy of your library, in SQLite on the phone. Every screen
// reads and writes here, so the app works the same with or without signal.
// Changed rows are marked `dirty` until the server has them (see sync.ts).
//
// No React Native imports: the tests run this against Node's built-in SQLite.
import type { Book, FoundBook, Read, Status, SyncResponse } from './api';

/** A value SQLite can store. */
export type Bind = string | number | null | boolean;

/** The parts of expo-sqlite's database we use (Node's SQLite is adapted to this in tests). */
export interface Db {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params: Bind[]): Promise<{ changes: number }>;
  getAllAsync<T>(sql: string, params: Bind[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, params: Bind[]): Promise<T | null>;
}

export interface StoreOptions {
  uuid: () => string;
  now?: () => number;
  /** Today's date on the phone, as YYYY-MM-DD. */
  today?: () => string;
}

export type Sort = 'updated' | 'added' | 'title' | 'author' | 'rating' | 'finished';

export interface BookListItem extends Book {
  /** Most recent finish date, if any. */
  lastFinishedOn: string | null;
}

/** A barcode scanned without a connection, waiting to be looked up. Only on this phone. */
export interface Scan {
  isbn: string;
  status: Status;
  /** The day it was scanned: the reading dates use this, not the day it's found. */
  scannedOn: string;
  state: 'waiting' | 'not_found';
}

export function localToday(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS books (
     id TEXT PRIMARY KEY, title TEXT NOT NULL, subtitle TEXT, authors TEXT NOT NULL DEFAULT '[]',
     year INTEGER, isbn13 TEXT, pages INTEGER, subjects TEXT NOT NULL DEFAULT '[]', cover_url TEXT,
     ol_work_key TEXT, google_id TEXT, status TEXT NOT NULL DEFAULT 'want_to_read', rating INTEGER,
     notes TEXT, tags TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
     deleted_at INTEGER, dirty INTEGER NOT NULL DEFAULT 0
   );
   CREATE INDEX IF NOT EXISTS books_dirty ON books(dirty);
   CREATE TABLE IF NOT EXISTS reads (
     id TEXT PRIMARY KEY, book_id TEXT NOT NULL, started_on TEXT, finished_on TEXT,
     created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER, dirty INTEGER NOT NULL DEFAULT 0
   );
   CREATE INDEX IF NOT EXISTS reads_book ON reads(book_id);
   CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);`,
  `CREATE TABLE IF NOT EXISTS scans (
     isbn TEXT PRIMARY KEY, status TEXT NOT NULL, scanned_on TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'waiting',
     created_at INTEGER NOT NULL
   );`,
];

const JSON_COLS = ['authors', 'subjects', 'tags'] as const;
const BOOK_COLS: Record<string, string> = {
  id: 'id', title: 'title', subtitle: 'subtitle', authors: 'authors', year: 'year', isbn13: 'isbn13',
  pages: 'pages', subjects: 'subjects', coverUrl: 'cover_url', olWorkKey: 'ol_work_key', googleId: 'google_id',
  status: 'status', rating: 'rating', notes: 'notes', tags: 'tags',
  createdAt: 'created_at', updatedAt: 'updated_at', deletedAt: 'deleted_at',
};

type Row = Record<string, any>;

function rowToBook(r: Row): Book {
  const b: any = {};
  for (const [field, col] of Object.entries(BOOK_COLS)) {
    b[field] = (JSON_COLS as readonly string[]).includes(col) ? JSON.parse(r[col] ?? '[]') : r[col] ?? null;
  }
  return b as Book;
}

function rowToRead(r: Row): Read {
  return {
    id: r.id, bookId: r.book_id, startedOn: r.started_on ?? null, finishedOn: r.finished_on ?? null,
    createdAt: r.created_at, updatedAt: r.updated_at, deletedAt: r.deleted_at ?? null,
  };
}

export function createStore(db: Db, opts: StoreOptions) {
  const now = opts.now ?? (() => Date.now());
  const today = opts.today ?? (() => localToday());

  // One write at a time, so a sync never interleaves with an edit.
  let queue: Promise<unknown> = Promise.resolve();
  function serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = queue.then(fn, fn);
    queue = run.catch(() => {});
    return run;
  }
  async function tx<T>(fn: () => Promise<T>): Promise<T> {
    await db.execAsync('BEGIN');
    try {
      const out = await fn();
      await db.execAsync('COMMIT');
      return out;
    } catch (e) {
      await db.execAsync('ROLLBACK');
      throw e;
    }
  }
  const write = <T>(fn: () => Promise<T>) => serial(() => tx(fn));

  // Writes a whole book row. A newer timestamp than the last one for this row
  // is guaranteed, so two quick edits never share an updatedAt.
  async function putBook(b: Book, dirty: 0 | 1) {
    const cols: Row = { dirty };
    for (const [field, col] of Object.entries(BOOK_COLS)) {
      const v = (b as any)[field];
      cols[col] = (JSON_COLS as readonly string[]).includes(col) ? JSON.stringify(v ?? []) : v ?? null;
    }
    const names = Object.keys(cols);
    await db.runAsync(
      `INSERT OR REPLACE INTO books (${names.join(',')}) VALUES (${names.map(() => '?').join(',')})`,
      names.map((n) => cols[n]),
    );
  }

  async function putRead(r: Read, dirty: 0 | 1) {
    await db.runAsync(
      `INSERT OR REPLACE INTO reads (id, book_id, started_on, finished_on, created_at, updated_at, deleted_at, dirty)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [r.id, r.bookId, r.startedOn, r.finishedOn, r.createdAt, r.updatedAt, r.deletedAt, dirty],
    );
  }

  async function getBookRow(id: string) {
    const r = await db.getFirstAsync<Row>('SELECT * FROM books WHERE id = ?', [id]);
    return r ? rowToBook(r) : null;
  }

  async function openRead(bookId: string) {
    const r = await db.getFirstAsync<Row>(
      `SELECT * FROM reads WHERE book_id = ? AND deleted_at IS NULL AND finished_on IS NULL
       ORDER BY COALESCE(started_on, '') DESC, created_at DESC LIMIT 1`, [bookId]);
    return r ? rowToRead(r) : null;
  }

  function stamp(prev?: number) {
    const t = now();
    return prev && t <= prev ? prev + 1 : t;
  }

  async function changeBook(id: string, fields: Partial<Book>) {
    const b = await getBookRow(id);
    if (!b || b.deletedAt) throw new Error('That book is no longer in your library.');
    const next = { ...b, ...fields, id, updatedAt: stamp(b.updatedAt) };
    await putBook(next, 1);
    return next;
  }

  async function newRead(bookId: string, startedOn: string | null, finishedOn: string | null) {
    const t = now();
    const r: Read = { id: opts.uuid(), bookId, startedOn, finishedOn, createdAt: t, updatedAt: t, deletedAt: null };
    await putRead(r, 1);
    return r;
  }

  async function changeRead(r: Read, fields: Partial<Read>) {
    const next = { ...r, ...fields, updatedAt: stamp(r.updatedAt) };
    await putRead(next, 1);
    return next;
  }

  /** Status changes also keep the reading dates right. */
  async function applyStatus(bookId: string, status: Status, on = today()) {
    const open = await openRead(bookId);
    if (status === 'reading' && !open) await newRead(bookId, on, null);
    if (status === 'read') {
      if (open) await changeRead(open, { finishedOn: on });
      else await newRead(bookId, null, on);
    }
  }

  async function findCopy(found: Pick<FoundBook, 'isbn13' | 'olWorkKey'>): Promise<Book | null> {
    if (!found.isbn13 && !found.olWorkKey) return null;
    const r = await db.getFirstAsync<Row>(
      `SELECT * FROM books WHERE deleted_at IS NULL AND ((isbn13 IS NOT NULL AND isbn13 = ?) OR (ol_work_key IS NOT NULL AND ol_work_key = ?)) LIMIT 1`,
      [found.isbn13 ?? null, found.olWorkKey ?? null]);
    return r ? rowToBook(r) : null;
  }

  async function insertBook(found: FoundBook, status: Status, on?: string): Promise<{ book: Book; existed: boolean }> {
    const existing = await findCopy(found);
    if (existing) return { book: existing, existed: true };
    const t = now();
    const { source, ...fields } = found as FoundBook & { source?: string };
    const book: Book = {
      ...fields, id: opts.uuid(), status, rating: null, notes: null, tags: [],
      createdAt: t, updatedAt: t, deletedAt: null,
    };
    await putBook(book, 1);
    await applyStatus(book.id, status, on);
    return { book, existed: false };
  }

  return {
    async init() {
      for (const sql of SCHEMA) await db.execAsync(sql);
    },

    async listBooks(f: { status?: Status; tag?: string; query?: string; sort?: Sort } = {}): Promise<BookListItem[]> {
      const where = ['b.deleted_at IS NULL'];
      const params: Bind[] = [];
      if (f.status) { where.push('b.status = ?'); params.push(f.status); }
      if (f.tag) { where.push('EXISTS (SELECT 1 FROM json_each(b.tags) WHERE value = ?)'); params.push(f.tag); }
      const q = f.query?.trim().toLowerCase();
      if (q) {
        const cols = ['b.title', 'b.authors', "COALESCE(b.notes, '')", 'b.tags'];
        where.push(`(${cols.map((c) => `lower(${c}) LIKE ? ESCAPE '\\'`).join(' OR ')})`);
        const like = `%${q.replace(/[\\%_]/g, (m) => '\\' + m)}%`;
        params.push(like, like, like, like);
      }
      const order: Record<Sort, string> = {
        updated: 'b.updated_at DESC',
        added: 'b.created_at DESC',
        title: 'b.title COLLATE NOCASE',
        author: "json_extract(b.authors, '$[0]') COLLATE NOCASE, b.title COLLATE NOCASE",
        rating: 'b.rating IS NULL, b.rating DESC, b.title COLLATE NOCASE',
        finished: 'last_finished IS NULL, last_finished DESC, b.updated_at DESC',
      };
      const rows = await db.getAllAsync<Row>(
        `SELECT b.*, (SELECT MAX(finished_on) FROM reads r WHERE r.book_id = b.id AND r.deleted_at IS NULL) AS last_finished
         FROM books b WHERE ${where.join(' AND ')} ORDER BY ${order[f.sort ?? 'updated']}`, params);
      return rows.map((r) => ({ ...rowToBook(r), lastFinishedOn: r.last_finished ?? null }));
    },

    async getBook(id: string): Promise<Book | null> {
      const b = await getBookRow(id);
      return b && !b.deletedAt ? b : null;
    },

    async readsFor(bookId: string): Promise<Read[]> {
      const rows = await db.getAllAsync<Row>(
        `SELECT * FROM reads WHERE book_id = ? AND deleted_at IS NULL
         ORDER BY COALESCE(finished_on, started_on, '9999') DESC, created_at DESC`, [bookId]);
      return rows.map(rowToRead);
    },

    async allTags(): Promise<string[]> {
      const rows = await db.getAllAsync<Row>(
        `SELECT DISTINCT j.value AS tag FROM books b, json_each(b.tags) j WHERE b.deleted_at IS NULL ORDER BY j.value COLLATE NOCASE`, []);
      return rows.map((r) => r.tag);
    },

    /** The library copy of a search result, if you already have it. */
    findCopy,

    /** A book of yours with this title and first author, for warning before adding it again by hand. */
    async findSimilar(title: string, authors: string[]): Promise<Book | null> {
      const plain = (v: string) => v.trim().toLowerCase();
      const rows = await db.getAllAsync<Row>('SELECT * FROM books WHERE deleted_at IS NULL', []);
      return rows.map(rowToBook).find((b) => plain(b.title) === plain(title) && plain(b.authors[0] ?? '') === plain(authors[0] ?? '')) ?? null;
    },

    addBook(found: FoundBook, status: Status = 'want_to_read'): Promise<{ book: Book; existed: boolean }> {
      return write(() => insertBook(found, status));
    },

    /** Correct a book's own details (title, authors, year, pages, ISBN). */
    editBook(id: string, fields: Partial<Pick<Book, 'title' | 'authors' | 'year' | 'pages' | 'isbn13'>>): Promise<Book> {
      return write(async () => {
        // The server allows one book per ISBN and would merge the two: refuse here, where you can see why.
        const other = fields.isbn13 ? await findCopy({ isbn13: fields.isbn13, olWorkKey: null }) : null;
        if (other && other.id !== id) throw new Error(`“${other.title}” already has that ISBN.`);
        return changeBook(id, fields);
      });
    },

    updateBook(id: string, fields: Partial<Pick<Book, 'rating' | 'notes' | 'tags'>>): Promise<Book> {
      return write(() => changeBook(id, fields));
    },

    setStatus(id: string, status: Status): Promise<Book> {
      return write(async () => {
        const b = await changeBook(id, { status });
        await applyStatus(id, status);
        return b;
      });
    },

    deleteBook(id: string): Promise<void> {
      return write(async () => {
        const t = now();
        await changeBook(id, { deletedAt: t });
        for (const r of await db.getAllAsync<Row>('SELECT * FROM reads WHERE book_id = ? AND deleted_at IS NULL', [id])) {
          await changeRead(rowToRead(r), { deletedAt: t });
        }
      });
    },

    addRead(bookId: string, startedOn: string | null, finishedOn: string | null): Promise<Read> {
      return write(() => newRead(bookId, startedOn, finishedOn));
    },

    updateRead(id: string, fields: Partial<Pick<Read, 'startedOn' | 'finishedOn'>>): Promise<Read> {
      return write(async () => {
        const r = await db.getFirstAsync<Row>('SELECT * FROM reads WHERE id = ?', [id]);
        if (!r) throw new Error('That reading date no longer exists.');
        return changeRead(rowToRead(r), fields);
      });
    },

    deleteRead(id: string): Promise<void> {
      return write(async () => {
        const r = await db.getFirstAsync<Row>('SELECT * FROM reads WHERE id = ?', [id]);
        if (r) await changeRead(rowToRead(r), { deletedAt: now() });
      });
    },

    // ---- barcodes scanned offline (see scans.ts) ----

    async listScans(): Promise<Scan[]> {
      const rows = await db.getAllAsync<Row>('SELECT * FROM scans ORDER BY created_at DESC', []);
      return rows.map((r) => ({ isbn: r.isbn, status: r.status, scannedOn: r.scanned_on, state: r.state }));
    },

    addScan(isbn: string, status: Status): Promise<void> {
      return write(async () => {
        await db.runAsync("INSERT OR REPLACE INTO scans (isbn, status, scanned_on, state, created_at) VALUES (?, ?, ?, 'waiting', ?)",
          [isbn, status, today(), now()]);
      });
    },

    setScanState(isbn: string, state: Scan['state']): Promise<void> {
      return write(async () => { await db.runAsync('UPDATE scans SET state = ? WHERE isbn = ?', [state, isbn]); });
    },

    removeScan(isbn: string): Promise<void> {
      return write(async () => { await db.runAsync('DELETE FROM scans WHERE isbn = ?', [isbn]); });
    },

    /** The book was found: into the library, and off the waiting list. Null if you removed the scan meanwhile. */
    finishScan(isbn: string, found: FoundBook): Promise<{ book: Book; existed: boolean } | null> {
      return write(async () => {
        const scan = await db.getFirstAsync<Row>('SELECT * FROM scans WHERE isbn = ?', [isbn]);
        if (!scan) return null;
        const out = await insertBook(found, scan.status, scan.scanned_on);
        await db.runAsync('DELETE FROM scans WHERE isbn = ?', [isbn]);
        return out;
      });
    },

    // ---- small things kept on this phone (the chat) ----

    async getNote(key: string): Promise<string | null> {
      const r = await db.getFirstAsync<Row>('SELECT value FROM meta WHERE key = ?', [`note:${key}`]);
      return r?.value ?? null;
    },

    setNote(key: string, value: string | null): Promise<void> {
      return write(async () => {
        if (value === null) await db.runAsync('DELETE FROM meta WHERE key = ?', [`note:${key}`]);
        else await db.runAsync('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', [`note:${key}`, value]);
      });
    },

    /** Everything the stats need (see stats.ts). */
    async statsData(): Promise<{ books: Book[]; reads: Read[] }> {
      const books = (await db.getAllAsync<Row>('SELECT * FROM books WHERE deleted_at IS NULL', [])).map(rowToBook);
      const reads = (await db.getAllAsync<Row>('SELECT * FROM reads WHERE deleted_at IS NULL', [])).map(rowToRead);
      return { books, reads };
    },

    // ---- for sync.ts ----

    async pendingCount(): Promise<number> {
      const r = await db.getFirstAsync<Row>(
        'SELECT (SELECT COUNT(*) FROM books WHERE dirty = 1) + (SELECT COUNT(*) FROM reads WHERE dirty = 1) AS n', []);
      return r?.n ?? 0;
    },

    /** Everything not yet on the server, plus where we left off. */
    outbox(): Promise<{ since: number; books: Book[]; reads: Read[] }> {
      return serial(async () => {
        const m = await db.getFirstAsync<Row>("SELECT value FROM meta WHERE key = 'cursor'", []);
        const books = (await db.getAllAsync<Row>('SELECT * FROM books WHERE dirty = 1', [])).map(rowToBook);
        const reads = (await db.getAllAsync<Row>('SELECT * FROM reads WHERE dirty = 1', [])).map(rowToRead);
        return { since: Number(m?.value ?? 0), books, reads };
      });
    },

    /** Take in the server's reply to a sync that sent `sent`. */
    applySync(sent: { books: Book[]; reads: Read[] }, res: SyncResponse): Promise<void> {
      return write(async () => {
        // 1. What we sent is on the server now, unless it was edited again meanwhile.
        for (const b of sent.books) await db.runAsync('UPDATE books SET dirty = 0 WHERE id = ? AND updated_at = ?', [b.id, b.updatedAt]);
        for (const r of sent.reads) await db.runAsync('UPDATE reads SET dirty = 0 WHERE id = ? AND updated_at = ?', [r.id, r.updatedAt]);

        // 2. Take the server's rows, except where we have a newer unsent edit.
        for (const b of res.books) {
          const mine = await db.getFirstAsync<Row>('SELECT updated_at, dirty FROM books WHERE id = ?', [b.id]);
          if (mine && mine.dirty && mine.updated_at > b.updatedAt) continue;
          await putBook(b, 0);
        }
        for (const r of res.reads) {
          const mine = await db.getFirstAsync<Row>('SELECT updated_at, dirty FROM reads WHERE id = ?', [r.id]);
          if (mine && mine.dirty && mine.updated_at > r.updatedAt) continue;
          await putRead(r, 0);
        }
        // 3. Reads still waiting to be sent for a book the server merged into another.
        for (const [from, to] of Object.entries(res.merged ?? {})) {
          await db.runAsync('UPDATE reads SET book_id = ? WHERE book_id = ? AND dirty = 1', [to, from]);
        }
        await db.runAsync("INSERT OR REPLACE INTO meta (key, value) VALUES ('cursor', ?)", [String(res.cursor)]);
      });
    },
  };
}

export type Store = ReturnType<typeof createStore>;
