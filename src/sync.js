// Two-way sync with the phone.
//
// The phone sends every row it changed (while offline or not) plus `since`, the
// last revision it has seen. In one transaction we:
//   1. apply its books, then its reads: newest updatedAt wins ("last write wins")
//   2. send back every row whose revision is newer than `since`, and the new cursor
//
// Rules:
//  - If our copy is newer than the phone's, we keep ours and give it a fresh
//    revision so the phone receives it in this same reply.
//  - If the phone added a book we already have under another id (same ISBN or
//    Open Library work, e.g. added offline twice), we keep ours, store the
//    phone's copy as deleted, and move its reads onto our copy.
const { validateSyncBook, validateRead } = require('./validate');
const { prefix } = require('./db');

const MAX_ROWS = 2000;

class SyncError extends Error {
  constructor(message) { super(message); this.status = 400; }
}

const BOOK_COLS = {
  id: 'id', title: 'title', subtitle: 'subtitle', authors: 'authors', year: 'year', isbn13: 'isbn13',
  pages: 'pages', subjects: 'subjects', coverUrl: 'cover_url', olWorkKey: 'ol_work_key', googleId: 'google_id',
  status: 'status', rating: 'rating', notes: 'notes', tags: 'tags',
  createdAt: 'created_at', updatedAt: 'updated_at', deletedAt: 'deleted_at',
};
const JSON_COLS = ['authors', 'subjects', 'tags'];

function rowToRead(r) {
  return {
    id: r.id, bookId: r.book_id, startedOn: r.started_on, finishedOn: r.finished_on,
    createdAt: r.created_at, updatedAt: r.updated_at, deletedAt: r.deleted_at,
  };
}

function createSync(store) {
  const db = store.raw;
  const q = {
    book: db.prepare('SELECT * FROM books WHERE id = ?'),
    read: db.prepare('SELECT * FROM reads WHERE id = ?'),
    dupe: db.prepare(`SELECT * FROM books WHERE deleted_at IS NULL AND id != ?
                        AND ((isbn13 IS NOT NULL AND isbn13 = ?) OR (ol_work_key IS NOT NULL AND ol_work_key = ?)) LIMIT 1`),
    bumpBook: db.prepare('UPDATE books SET rev = ? WHERE id = ?'),
    bumpRead: db.prepare('UPDATE reads SET rev = ? WHERE id = ?'),
    moveReads: db.prepare('UPDATE reads SET book_id = ?, rev = ? WHERE id = ?'),
    readsOf: db.prepare('SELECT id FROM reads WHERE book_id = ?'),
    booksSince: db.prepare('SELECT * FROM books WHERE rev > ? ORDER BY rev'),
    readsSince: db.prepare('SELECT * FROM reads WHERE rev > ? ORDER BY rev'),
    cursor: db.prepare("SELECT value FROM meta WHERE key = 'rev'"),
  };

  function upsertBook(b, rev) {
    const cols = { rev };
    for (const [field, col] of Object.entries(BOOK_COLS)) {
      const v = b[field];
      cols[col] = JSON_COLS.includes(col) ? JSON.stringify(v ?? []) : v ?? null;
    }
    const names = Object.keys(cols);
    db.prepare(
      `INSERT INTO books (${names.join(',')}) VALUES (${names.map((n) => '@' + n).join(',')})
       ON CONFLICT(id) DO UPDATE SET ${names.filter((n) => n !== 'id').map((n) => `${n} = excluded.${n}`).join(', ')}`
    ).run(prefix(cols));
  }

  function upsertRead(r, rev) {
    db.prepare(
      `INSERT INTO reads (id, book_id, started_on, finished_on, created_at, updated_at, deleted_at, rev)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET book_id = excluded.book_id, started_on = excluded.started_on,
         finished_on = excluded.finished_on, created_at = excluded.created_at,
         updated_at = excluded.updated_at, deleted_at = excluded.deleted_at, rev = excluded.rev`
    ).run(r.id, r.bookId, r.startedOn, r.finishedOn, r.createdAt, r.updatedAt, r.deletedAt, rev);
  }

  function applyBook(b, merged) {
    const ours = q.book.get(b.id);
    if (ours && ours.updated_at > b.updatedAt) {
      q.bumpBook.run(store.nextRev(), b.id); // ours is newer: send it back
      return;
    }
    if (ours && ours.updated_at === b.updatedAt) return; // already have this exact change
    if (!b.deletedAt) {
      const dupe = q.dupe.get(b.id, b.isbn13 ?? null, b.olWorkKey ?? null);
      if (dupe) {
        upsertBook({ ...b, deletedAt: b.updatedAt }, store.nextRev());
        q.bumpBook.run(store.nextRev(), dupe.id);
        merged[b.id] = dupe.id;
        for (const r of q.readsOf.all(b.id)) q.moveReads.run(dupe.id, store.nextRev(), r.id);
        return;
      }
    }
    upsertBook(b, store.nextRev());
  }

  function applyRead(r, merged) {
    if (merged[r.bookId]) r = { ...r, bookId: merged[r.bookId] };
    if (!q.book.get(r.bookId)) throw new SyncError(`read ${r.id}: book ${r.bookId} is not on the server`);
    const ours = q.read.get(r.id);
    if (ours && ours.updated_at > r.updatedAt) {
      q.bumpRead.run(store.nextRev(), r.id);
      return;
    }
    if (ours && ours.updated_at === r.updatedAt && ours.book_id === r.bookId) return;
    upsertRead(r, store.nextRev());
  }

  return function sync(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new SyncError('body must be a JSON object');
    const since = body.since ?? 0;
    if (!Number.isInteger(since) || since < 0) throw new SyncError('since must be a whole number');
    const books = body.books ?? [];
    const reads = body.reads ?? [];
    if (!Array.isArray(books) || !Array.isArray(reads)) throw new SyncError('books and reads must be lists');
    if (books.length + reads.length > MAX_ROWS) throw new SyncError(`send at most ${MAX_ROWS} rows at a time`);

    // Check everything before writing anything.
    const goodBooks = books.map((b) => {
      const { value, error } = validateSyncBook(b);
      if (error) throw new SyncError(error);
      return value;
    });
    const goodReads = reads.map((r) => {
      const { value, error } = validateRead(r);
      if (error) throw new SyncError(error);
      return value;
    });

    const merged = {};
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const b of goodBooks) applyBook(b, merged);
      for (const r of goodReads) applyRead(r, merged);
      const out = {
        cursor: q.cursor.get().value,
        books: q.booksSince.all(since).map(store.rowToBook),
        reads: q.readsSince.all(since).map(rowToRead),
        merged,
      };
      db.exec('COMMIT');
      return out;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };
}

module.exports = { createSync, rowToRead };
