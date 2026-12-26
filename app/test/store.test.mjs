// The phone's database and sync engine, tested with Node's SQLite standing in
// for the phone's, and the real server sync code (../src/sync.js) in memory.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createStore } from '../src/lib/store.ts';
import { createSyncEngine } from '../src/lib/sync.ts';

const require = createRequire(import.meta.url);
const server = { openDb: require('../../src/db.js').openDb, createSync: require('../../src/sync.js').createSync };

/** Node's SQLite wearing expo-sqlite's async methods. */
function nodeDb() {
  const db = new DatabaseSync(':memory:');
  return {
    execAsync: async (sql) => { db.exec(sql); },
    runAsync: async (sql, params) => db.prepare(sql).run(...params),
    getAllAsync: async (sql, params) => db.prepare(sql).all(...params),
    getFirstAsync: async (sql, params) => db.prepare(sql).get(...params) ?? null,
  };
}

let clock = 1_000_000;
const now = () => ++clock;
let day = '2026-12-04';

async function phone() {
  const store = createStore(nodeDb(), { uuid: randomUUID, now, today: () => day });
  await store.init();
  return store;
}

function serverSide() {
  const db = server.openDb(':memory:');
  const sync = server.createSync(db);
  let online = true;
  // JSON round trip, like the real network.
  const send = () => async (body) => {
    if (!online) throw new Error('Server could not connect.');
    return JSON.parse(JSON.stringify(sync(JSON.parse(JSON.stringify(body)))));
  };
  return { db, send, setOnline: (v) => { online = v; } };
}

const DUNE = { title: 'Dune', subtitle: null, authors: ['Frank Herbert'], year: 1965, isbn13: '9780441013593', pages: 612,
  subjects: ['Science fiction'], coverUrl: null, olWorkKey: '/works/OL893415W', googleId: null, source: 'openlibrary' };
const EMMA = { ...DUNE, title: 'Emma', authors: ['Jane Austen'], year: 1815, isbn13: null, olWorkKey: '/works/OL66554W', subjects: ['Classics'] };

test('adding a book works offline and is not duplicated', async () => {
  const s = await phone();
  const a = await s.addBook(DUNE);
  assert.equal(a.existed, false);
  assert.equal(a.book.status, 'want_to_read');
  assert.equal(a.book.source, undefined);
  const b = await s.addBook({ ...DUNE, isbn13: null }); // same work, another search result
  assert.equal(b.existed, true);
  assert.equal((await s.listBooks()).length, 1);
  assert.equal(await s.pendingCount(), 1);
});

test('status changes keep reading dates right', async () => {
  const s = await phone();
  const { book } = await s.addBook(DUNE);
  day = '2026-12-01';
  await s.setStatus(book.id, 'reading');
  let reads = await s.readsFor(book.id);
  assert.deepEqual(reads.map((r) => [r.startedOn, r.finishedOn]), [['2026-12-01', null]]);

  day = '2026-12-04';
  await s.setStatus(book.id, 'read');
  reads = await s.readsFor(book.id);
  assert.deepEqual(reads.map((r) => [r.startedOn, r.finishedOn]), [['2026-12-01', '2026-12-04']]);

  // A re-read starts a second reading; finishing it adds the date to that one.
  day = '2027-03-01';
  await s.setStatus(book.id, 'reading');
  day = '2027-03-09';
  await s.setStatus(book.id, 'read');
  reads = await s.readsFor(book.id);
  assert.deepEqual(reads.map((r) => [r.startedOn, r.finishedOn]), [['2027-03-01', '2027-03-09'], ['2026-12-01', '2026-12-04']]);

  // Marking read with no start date records just the finish.
  const { book: emma } = await s.addBook(EMMA, 'read');
  assert.deepEqual((await s.readsFor(emma.id)).map((r) => [r.startedOn, r.finishedOn]), [[null, '2027-03-09']]);
});

test('library filters, search and sorting', async () => {
  const s = await phone();
  const { book: dune } = await s.addBook(DUNE);
  const { book: emma } = await s.addBook(EMMA);
  await s.updateBook(dune.id, { rating: 5, tags: ['sci-fi', 'classic'] });
  await s.updateBook(emma.id, { rating: 3, tags: ['classic'], notes: 'Matchmaking goes wrong' });
  await s.setStatus(emma.id, 'read');

  assert.deepEqual((await s.listBooks({ tag: 'sci-fi' })).map((b) => b.title), ['Dune']);
  assert.deepEqual((await s.listBooks({ status: 'read' })).map((b) => b.title), ['Emma']);
  assert.deepEqual((await s.listBooks({ query: 'herbert' })).map((b) => b.title), ['Dune']);
  assert.deepEqual((await s.listBooks({ query: 'matchmaking' })).map((b) => b.title), ['Emma'], 'notes are searched');
  assert.deepEqual((await s.listBooks({ sort: 'rating' })).map((b) => b.title), ['Dune', 'Emma']);
  assert.deepEqual((await s.listBooks({ sort: 'author' })).map((b) => b.title), ['Dune', 'Emma']);
  assert.equal((await s.listBooks({ sort: 'finished' }))[0].title, 'Emma');
  assert.equal((await s.listBooks({ sort: 'finished' }))[0].lastFinishedOn, day);
  assert.deepEqual(await s.allTags(), ['classic', 'sci-fi']);
  assert.deepEqual(await s.listBooks({ query: '%' }), [], 'wildcards are literal');
});

test('deleting a book hides it and its reading dates', async () => {
  const s = await phone();
  const { book } = await s.addBook(DUNE, 'reading');
  await s.deleteBook(book.id);
  assert.equal(await s.getBook(book.id), null);
  assert.deepEqual(await s.listBooks(), []);
  assert.deepEqual(await s.readsFor(book.id), []);
  await assert.rejects(s.updateBook(book.id, { rating: 2 }), /no longer in your library/);
});

test('offline edits reach the server once back online', async () => {
  const srv = serverSide();
  const s = await phone();
  const engine = createSyncEngine({ store: s, send: srv.send });

  srv.setOnline(false);
  const { book } = await s.addBook(DUNE, 'reading');
  await s.updateBook(book.id, { rating: 4, tags: ['sci-fi'] });
  assert.equal(await engine.sync(), false);
  assert.equal(engine.getState().kind, 'offline');
  assert.equal(engine.getState().pending, 2, 'one book and one reading waiting');

  srv.setOnline(true);
  assert.equal(await engine.sync(), true);
  assert.equal(engine.getState().pending, 0);
  const onServer = srv.db.getBook(book.id);
  assert.equal(onServer.rating, 4);
  assert.deepEqual(onServer.tags, ['sci-fi']);
  assert.equal(srv.db.raw.prepare('SELECT COUNT(*) AS n FROM reads').get().n, 1);
});

test('changes made elsewhere reach the phone; newer edits win', async () => {
  const srv = serverSide();
  const s = await phone();
  const engine = createSyncEngine({ store: s, send: srv.send });
  const { book } = await s.addBook(DUNE);
  await engine.sync();

  // Changed on the server (e.g. a future web page), then on the phone later.
  srv.db.updateBook(book.id, { notes: 'from the server' });
  await engine.sync();
  assert.equal((await s.getBook(book.id)).notes, 'from the server');

  srv.setOnline(false);
  await s.updateBook(book.id, { notes: 'from the phone, later' });
  srv.setOnline(true);
  await engine.sync();
  assert.equal(srv.db.getBook(book.id).notes, 'from the phone, later');
  assert.equal((await s.getBook(book.id)).notes, 'from the phone, later');
});

test('a second phone (or a reinstall) gets the whole library', async () => {
  const srv = serverSide();
  const a = await phone();
  const { book } = await a.addBook(DUNE, 'read');
  await createSyncEngine({ store: a, send: srv.send }).sync();

  const b = await phone();
  await createSyncEngine({ store: b, send: srv.send }).sync();
  assert.equal((await b.listBooks()).length, 1);
  assert.equal((await b.readsFor(book.id)).length, 1);
  assert.equal(await b.pendingCount(), 0);
});

test('the same book added on two phones is merged into one', async () => {
  const srv = serverSide();
  const a = await phone();
  const b = await phone();
  const ea = createSyncEngine({ store: a, send: srv.send });
  const eb = createSyncEngine({ store: b, send: srv.send });
  await a.addBook(DUNE, 'reading');
  await ea.sync();
  const { book: copy } = await b.addBook(DUNE, 'read');
  await eb.sync();

  const left = await b.listBooks();
  assert.equal(left.length, 1, 'one Dune on the second phone');
  assert.notEqual(left[0].id, copy.id, 'it is the server\'s copy');
  assert.equal((await b.readsFor(left[0].id)).length, 2, 'both readings kept');
  await ea.sync();
  assert.equal((await a.listBooks()).length, 1);
});

test('an edit made while a sync is in flight is not lost', async () => {
  const srv = serverSide();
  const s = await phone();
  const { book } = await s.addBook(DUNE);
  let release;
  const gate = new Promise((r) => { release = r; });
  const slowSend = () => async (body) => { await gate; return srv.send()(body); };
  const engine = createSyncEngine({ store: s, send: slowSend });

  const first = engine.sync();
  await new Promise((r) => setTimeout(r, 5));
  await s.updateBook(book.id, { rating: 2 }); // edited mid-sync
  const second = engine.sync(); // queued to run after the first
  release();
  await first;
  await second;
  assert.equal(srv.db.getBook(book.id).rating, 2);
  assert.equal(await s.pendingCount(), 0);
});

test('a server error leaves changes waiting with the message shown', async () => {
  const s = await phone();
  await s.addBook(DUNE);
  const engine = createSyncEngine({ store: s, send: () => async () => { throw new Error('read x: book y is not on the server'); } });
  assert.equal(await engine.sync(), false);
  assert.match(engine.getState().message, /not on the server/);
  assert.equal(await s.pendingCount(), 1);
  const none = createSyncEngine({ store: s, send: () => null });
  await none.sync();
  assert.match(none.getState().message, /Not connected/);
});

test('searching finds % and _ in titles', async () => {
  const s = await phone();
  await s.addBook({ ...EMMA, title: 'The 100% Solution' });
  await s.addBook({ ...DUNE, title: 'snake_case' });
  assert.deepEqual((await s.listBooks({ query: '100%' })).map((b) => b.title), ['The 100% Solution']);
  assert.deepEqual((await s.listBooks({ query: 'e_c' })).map((b) => b.title), ['snake_case']);
});
