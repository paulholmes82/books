const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { openDb } = require('../src/db');
const { createSync } = require('../src/sync');
const { createCoverFiller } = require('../src/covers');

const B1 = '11111111-1111-4111-8111-111111111111';
const B2 = '22222222-2222-4222-8222-222222222222';
const R1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const R2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const book = (over = {}) => ({
  id: B1, title: 'Dune', authors: ['Frank Herbert'], isbn13: '9780441013593', olWorkKey: '/works/OL893415W',
  status: 'reading', rating: null, notes: null, tags: [], createdAt: 1000, updatedAt: 1000, deletedAt: null, ...over,
});
const read = (over = {}) => ({ id: R1, bookId: B1, startedOn: '2026-12-01', finishedOn: null, createdAt: 1000, updatedAt: 1000, deletedAt: null, ...over });

function setup() {
  const db = openDb(':memory:');
  return { db, sync: createSync(db) };
}

test('first sync uploads the phone\'s rows and returns them with a cursor', () => {
  const { sync } = setup();
  const r = sync({ since: 0, books: [book()], reads: [read()] });
  assert.equal(r.books.length, 1);
  assert.equal(r.books[0].title, 'Dune');
  assert.equal(r.reads[0].startedOn, '2026-12-01');
  assert.ok(r.cursor > 0);
  assert.deepEqual(r.merged, {});
});

test('with nothing new, a sync since the cursor returns nothing', () => {
  const { sync } = setup();
  const { cursor } = sync({ since: 0, books: [book()] });
  const r = sync({ since: cursor });
  assert.deepEqual([r.books, r.reads, r.cursor], [[], [], cursor]);
});

test('changes made through the REST API are pulled by the phone', () => {
  const { db, sync } = setup();
  const { cursor } = sync({ books: [book()] });
  db.updateBook(B1, { rating: 5 });
  const r = sync({ since: cursor });
  assert.equal(r.books.length, 1);
  assert.equal(r.books[0].rating, 5);
});

test('newer edit wins; an older one is ignored and the server copy sent back', () => {
  const { sync } = setup();
  const { cursor } = sync({ books: [book({ updatedAt: 2000, rating: 4 })] });

  // The phone sends an edit made earlier than the server's copy.
  let r = sync({ since: cursor, books: [book({ updatedAt: 1500, rating: 2 })] });
  assert.equal(r.books.length, 1, 'server copy comes back');
  assert.equal(r.books[0].rating, 4);

  // A newer edit replaces it.
  r = sync({ since: r.cursor, books: [book({ updatedAt: 3000, rating: 5 })] });
  assert.equal(r.books[0].rating, 5);
});

test('resending the same change (e.g. after a lost reply) changes nothing', () => {
  const { sync } = setup();
  const first = sync({ books: [book()], reads: [read()] });
  const again = sync({ since: first.cursor, books: [book()], reads: [read()] });
  assert.deepEqual([again.books, again.reads, again.cursor], [[], [], first.cursor]);
});

test('deletes sync both ways', () => {
  const { db, sync } = setup();
  const { cursor } = sync({ books: [book()] });
  let r = sync({ since: cursor, books: [book({ updatedAt: 2000, deletedAt: 2000 })] });
  assert.equal(r.books[0].deletedAt, 2000);
  assert.equal(db.listBooks().length, 0);

  sync({ books: [book({ id: B2, isbn13: null, olWorkKey: null, title: 'Emma' })] });
  const c = sync({}).cursor;
  db.deleteBook(B2);
  r = sync({ since: c });
  assert.ok(r.books[0].deletedAt, 'phone learns of a delete made on the server');
});

test('the same book added twice is merged, and its reads move to the kept copy', () => {
  const { sync } = setup();
  sync({ books: [book()] });
  const r = sync({
    since: 0,
    books: [book({ id: B2, createdAt: 5000, updatedAt: 5000 })], // same ISBN, different id
    reads: [read({ id: R2, bookId: B2 })],
  });
  assert.deepEqual(r.merged, { [B2]: B1 });
  const phoneCopy = r.books.find((b) => b.id === B2);
  assert.ok(phoneCopy.deletedAt, 'the phone\'s copy is sent back as deleted');
  assert.equal(r.reads.find((x) => x.id === R2).bookId, B1);
});

test('a read for an unknown book is refused, and nothing is written', () => {
  const { db, sync } = setup();
  assert.throws(() => sync({ books: [book({ id: B2, isbn13: null, olWorkKey: null })], reads: [read()] }), /not on the server/);
  assert.equal(db.getBook(B2), null, 'the whole sync was rolled back');
});

test('bad rows are refused with a clear message', () => {
  const { sync } = setup();
  const cases = [
    [{ since: -1 }, /since/],
    [{ books: 'x' }, /lists/],
    [{ books: [book({ id: 'nope' })] }, /UUID/],
    [{ books: [book({ updatedAt: 'yesterday' })] }, /updatedAt must be a timestamp/],
    [{ books: [book({ rating: 9 })] }, /rating/],
    [{ reads: [read({ startedOn: '2026-02-30' })] }, /not a real date/],
    [{ reads: [read({ startedOn: '2026-12-05', finishedOn: '2026-12-01' })] }, /before/],
    [{ reads: [read({ pages: 3 })] }, /unknown field: pages/],
  ];
  for (const [body, msg] of cases) assert.throws(() => sync(body), msg, JSON.stringify(body));
});

test('a database from milestone 1 is upgraded and its books get revisions', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'reads-')), 'old.db');
  const old = new DatabaseSync(file);
  old.exec(`CREATE TABLE books (id TEXT PRIMARY KEY, title TEXT NOT NULL, subtitle TEXT, authors TEXT NOT NULL DEFAULT '[]', year INTEGER,
    isbn13 TEXT, pages INTEGER, subjects TEXT NOT NULL DEFAULT '[]', cover_url TEXT, ol_work_key TEXT, google_id TEXT,
    status TEXT NOT NULL DEFAULT 'want_to_read', rating INTEGER, notes TEXT, tags TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER);
    CREATE TABLE reads (id TEXT PRIMARY KEY, book_id TEXT NOT NULL, started_on TEXT, finished_on TEXT,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER);
    INSERT INTO books (id, title, created_at, updated_at) VALUES ('${B1}', 'Dune', 1, 1);
    PRAGMA user_version = 1;`);
  old.close();

  const db = openDb(file);
  const r = createSync(db)({ since: 0 });
  assert.equal(r.books.length, 1);
  assert.ok(r.cursor >= 1);
  db.createBook({ title: 'Emma' });
  assert.equal(createSync(db)({ since: r.cursor }).books[0].title, 'Emma', 'new writes get later revisions');
  db.close();
});

test('a cover the server found never beats an edit made on the phone before it', async () => {
  let clock = 5000;
  const db = openDb(':memory:', { now: () => clock });
  const sync = createSync(db);
  const added = book({ coverUrl: null, updatedAt: 1000 });
  const { cursor } = sync({ books: [added] });
  const fill = createCoverFiller({ db, lookup: { cover: async () => 'https://img/dune.jpg' }, log: {} });
  assert.equal(await fill(), 1);

  // You rated it on the phone (offline) before the cover was found; it syncs afterwards.
  const r = sync({ since: cursor, books: [{ ...added, rating: 5, updatedAt: 3000 }] });
  assert.equal(r.books.length, 1);
  assert.equal(r.books[0].rating, 5, 'the edit is kept');
  assert.equal(r.books[0].coverUrl, 'https://img/dune.jpg', 'and so is the cover');
});
