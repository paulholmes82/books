// SQLite storage using Node's built-in node:sqlite (no packages to install).
//
// Designed for offline sync from the phone later (milestone 3):
//  - ids are UUIDs, so the phone can create a book while offline
//  - every row has updated_at (ms since epoch) so we can ask "what changed since X?"
//  - deletes are soft (deleted_at), so a delete can sync to the other side too
const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const STATUSES = ['want_to_read', 'reading', 'read', 'abandoned'];

// Each entry runs once, in order; PRAGMA user_version records how many have run.
const MIGRATIONS = [
  `CREATE TABLE books (
     id           TEXT PRIMARY KEY,
     title        TEXT NOT NULL,
     subtitle     TEXT,
     authors      TEXT NOT NULL DEFAULT '[]',   -- JSON array
     year         INTEGER,
     isbn13       TEXT,
     pages        INTEGER,
     subjects     TEXT NOT NULL DEFAULT '[]',   -- JSON array
     cover_url    TEXT,
     ol_work_key  TEXT,
     google_id    TEXT,
     status       TEXT NOT NULL DEFAULT 'want_to_read'
                  CHECK (status IN ('want_to_read','reading','read','abandoned')),
     rating       INTEGER CHECK (rating BETWEEN 1 AND 5),
     notes        TEXT,
     tags         TEXT NOT NULL DEFAULT '[]',   -- JSON array
     created_at   INTEGER NOT NULL,
     updated_at   INTEGER NOT NULL,
     deleted_at   INTEGER
   );
   CREATE INDEX books_updated ON books(updated_at);
   CREATE UNIQUE INDEX books_isbn ON books(isbn13) WHERE isbn13 IS NOT NULL AND deleted_at IS NULL;
   CREATE UNIQUE INDEX books_work ON books(ol_work_key) WHERE ol_work_key IS NOT NULL AND deleted_at IS NULL;

   -- One row per time you read a book (re-reads get another row).
   CREATE TABLE reads (
     id           TEXT PRIMARY KEY,
     book_id      TEXT NOT NULL REFERENCES books(id),
     started_on   TEXT,   -- YYYY-MM-DD
     finished_on  TEXT,   -- YYYY-MM-DD
     created_at   INTEGER NOT NULL,
     updated_at   INTEGER NOT NULL,
     deleted_at   INTEGER
   );
   CREATE INDEX reads_book ON reads(book_id);`,

  // Revision numbers for sync: every write takes the next number from one
  // counter, so the phone can ask "what changed since revision N?" without
  // relying on the phone's and server's clocks agreeing.
  `ALTER TABLE books ADD COLUMN rev INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE reads ADD COLUMN rev INTEGER NOT NULL DEFAULT 0;
   CREATE TABLE meta (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
   UPDATE books SET rev = rowid;
   UPDATE reads SET rev = (SELECT COALESCE(MAX(rev), 0) FROM books) + rowid;
   INSERT INTO meta (key, value) VALUES ('rev',
     (SELECT MAX(r) FROM (SELECT COALESCE(MAX(rev), 0) AS r FROM books UNION ALL SELECT COALESCE(MAX(rev), 0) FROM reads)));
   CREATE INDEX books_rev ON books(rev);
   CREATE INDEX reads_rev ON reads(rev);`,

  // Recommendations (milestone 5): your tastes, the latest suggestions, and
  // "not interested" / "already read" feedback so a book is never suggested twice.
  `CREATE TABLE prefs (
     id INTEGER PRIMARY KEY CHECK (id = 1),
     genres TEXT NOT NULL DEFAULT '[]',
     authors TEXT NOT NULL DEFAULT '[]',
     notes TEXT,
     updated_at INTEGER NOT NULL
   );
   CREATE TABLE recs (
     id TEXT PRIMARY KEY,
     batch INTEGER NOT NULL,
     position INTEGER NOT NULL,
     book TEXT NOT NULL,
     reason TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     dismissed_at INTEGER
   );
   CREATE INDEX recs_batch ON recs(batch);
   CREATE TABLE feedback (
     key TEXT PRIMARY KEY,
     title TEXT NOT NULL,
     authors TEXT NOT NULL,
     kind TEXT NOT NULL CHECK (kind IN ('not_interested', 'already_read')),
     created_at INTEGER NOT NULL
   );`,
];

function openDb(file, { now = () => Date.now() } = {}) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

  const version = db.prepare('PRAGMA user_version').get().user_version;
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }

  const JSON_COLS = ['authors', 'subjects', 'tags'];
  // Map API field names (camelCase) to columns (snake_case).
  const FIELDS = {
    title: 'title', subtitle: 'subtitle', authors: 'authors', year: 'year', isbn13: 'isbn13',
    pages: 'pages', subjects: 'subjects', coverUrl: 'cover_url', olWorkKey: 'ol_work_key',
    googleId: 'google_id', status: 'status', rating: 'rating', notes: 'notes', tags: 'tags',
  };

  function rowToBook(r) {
    if (!r) return null;
    const out = { id: r.id };
    for (const [field, col] of Object.entries(FIELDS)) {
      out[field] = JSON_COLS.includes(col) ? JSON.parse(r[col]) : r[col];
    }
    out.createdAt = r.created_at;
    out.updatedAt = r.updated_at;
    out.deletedAt = r.deleted_at;
    return out;
  }

  function toParams(fields) {
    const cols = {};
    for (const [field, value] of Object.entries(fields)) {
      const col = FIELDS[field];
      if (!col) continue;
      cols[col] = JSON_COLS.includes(col) ? JSON.stringify(value ?? []) : value ?? null;
    }
    return cols;
  }

  const getStmt = db.prepare('SELECT * FROM books WHERE id = ?');
  const revStmt = db.prepare("UPDATE meta SET value = value + 1 WHERE key = 'rev' RETURNING value");
  const nextRev = () => revStmt.get().value;

  return {
    raw: db,
    nextRev,
    rowToBook,

    getBook(id) {
      return rowToBook(getStmt.get(id));
    },

    /** Find a live book that is the same as this one (same ISBN or same Open Library work). */
    findDuplicate({ isbn13, olWorkKey }) {
      const r = db.prepare(
        `SELECT * FROM books WHERE deleted_at IS NULL
           AND ((isbn13 IS NOT NULL AND isbn13 = ?) OR (ol_work_key IS NOT NULL AND ol_work_key = ?))
         LIMIT 1`
      ).get(isbn13 ?? null, olWorkKey ?? null);
      return rowToBook(r);
    },

    createBook(fields) {
      const t = now();
      const id = fields.id || crypto.randomUUID();
      const cols = { ...toParams(fields), id, created_at: t, updated_at: t, rev: nextRev() };
      const names = Object.keys(cols);
      db.prepare(`INSERT INTO books (${names.join(',')}) VALUES (${names.map((n) => '@' + n).join(',')})`).run(prefix(cols));
      return this.getBook(id);
    },

    updateBook(id, fields) {
      const cols = toParams(fields);
      if (!Object.keys(cols).length) return this.getBook(id);
      cols.updated_at = now();
      cols.rev = nextRev();
      const sets = Object.keys(cols).map((c) => `${c} = @${c}`).join(', ');
      const res = db.prepare(`UPDATE books SET ${sets} WHERE id = @id AND deleted_at IS NULL`).run(prefix({ ...cols, id }));
      return res.changes ? this.getBook(id) : null;
    },

    deleteBook(id) {
      const t = now();
      const res = db.prepare('UPDATE books SET deleted_at = ?, updated_at = ?, rev = ? WHERE id = ? AND deleted_at IS NULL').run(t, t, nextRev(), id);
      return res.changes > 0;
    },

    /** List live books. Filters: status, tag. Sort: updated (default), title, rating, added. */
    listBooks({ status, tag, sort = 'updated' } = {}) {
      const where = ['deleted_at IS NULL'];
      const params = [];
      if (status) { where.push('status = ?'); params.push(status); }
      if (tag) { where.push('EXISTS (SELECT 1 FROM json_each(books.tags) WHERE value = ?)'); params.push(tag); }
      const order = {
        updated: 'updated_at DESC',
        added: 'created_at DESC',
        title: 'title COLLATE NOCASE ASC',
        rating: 'rating IS NULL, rating DESC, title COLLATE NOCASE ASC',
      }[sort] || 'updated_at DESC';
      return db.prepare(`SELECT * FROM books WHERE ${where.join(' AND ')} ORDER BY ${order}`).all(...params).map(rowToBook);
    },

    close() { db.close(); },
  };
}

// node:sqlite named parameters need their prefix in the object keys.
function prefix(obj) {
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => ['@' + k, v]));
}

module.exports = { openDb, STATUSES, prefix };
