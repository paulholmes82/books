// Barcodes scanned offline, adding and correcting books by hand, and the chat's
// memory: the parts that decide what goes into your library.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createStore } from '../src/lib/store.ts';
import { createSyncEngine } from '../src/lib/sync.ts';
import { createScanResolver } from '../src/lib/scans.ts';
import { readForm, toForm, EMPTY_FORM } from '../src/lib/bookForm.ts';
import { toIsbn13 } from '../src/lib/isbn.ts';
import { pack, toMessages, unpack } from '../src/lib/chatLog.ts';

const require = createRequire(import.meta.url);
const { openDb } = require('../../src/db.js');
const { createSync } = require('../../src/sync.js');
const serverIsbn = require('../../src/isbn.js').toIsbn13;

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
let day = '2026-12-04';
async function phone() {
  const store = createStore(nodeDb(), { uuid: randomUUID, now: () => ++clock, today: () => day });
  await store.init();
  return store;
}
const book = (title, isbn13, extra = {}) => ({ title, subtitle: null, authors: ['A Writer'], year: 2000, isbn13, pages: 100, subjects: [], coverUrl: null, olWorkKey: null, googleId: null, ...extra });
const A = '9780441013593', B = '9780141439587', C = '9780007477159';
const fail = (status) => Object.assign(new Error('x'), { status });

test('scans wait while offline, then become books dated the day they were scanned', async () => {
  day = '2026-12-04';
  const s = await phone();
  await s.addScan(A, 'read');
  await s.addScan(B, 'want_to_read');
  let online = false;
  const r = createScanResolver({ store: s, byIsbn: () => async (isbn) => { if (!online) throw fail(0); return { book: book(isbn === A ? 'Dune' : 'Emma', isbn) }; } });
  assert.equal(await r.run(), 0);
  assert.equal((await s.listScans()).length, 2, 'nothing lost while offline');

  day = '2026-12-09'; // five days later
  online = true;
  assert.equal(await r.run(), 2);
  assert.deepEqual(await s.listScans(), []);
  const dune = (await s.listBooks()).find((b) => b.title === 'Dune');
  assert.equal(dune.status, 'read');
  assert.equal((await s.readsFor(dune.id))[0].finishedOn, '2026-12-04');
});

test('one that is not found is set aside; the others still go in; it is not asked for again', async () => {
  const s = await phone();
  for (const i of [A, B, C]) await s.addScan(i, 'want_to_read');
  const asked = [];
  const r = createScanResolver({ store: s, byIsbn: () => async (isbn) => { asked.push(isbn); if (isbn === B) throw fail(404); return { book: book(`Book ${isbn}`, isbn) }; } });
  assert.equal(await r.run(), 2);
  assert.deepEqual((await s.listScans()).map((x) => [x.isbn, x.state]), [[B, 'not_found']]);
  asked.length = 0;
  await r.run();
  assert.deepEqual(asked, []);
});

test('a server error (Open Library down) keeps scans waiting', async () => {
  const s = await phone();
  await s.addScan(A, 'want_to_read');
  await createScanResolver({ store: s, byIsbn: () => async () => { throw fail(502); } }).run();
  assert.equal((await s.listScans())[0].state, 'waiting');
  assert.equal(await createScanResolver({ store: s, byIsbn: () => null }).run(), 0, 'no server set up');
});

test('scanning something twice, or a book you have, makes no copies; two runs at once are one', async () => {
  const s = await phone();
  await s.addBook(book('Dune', A));
  await s.addScan(A, 'reading');
  await s.addScan(A, 'want_to_read');
  assert.equal((await s.listScans()).length, 1);
  let calls = 0;
  const r = createScanResolver({ store: s, byIsbn: () => async () => { calls++; return { book: book('Dune', A) }; } });
  const [x, y] = await Promise.all([r.run(), r.run()]);
  assert.deepEqual([x, y, calls], [0, 0, 1]);
  assert.equal((await s.listBooks()).length, 1);
});

test('a scan removed while it is being looked up is not added', async () => {
  const s = await phone();
  await s.addScan(A, 'want_to_read');
  await createScanResolver({ store: s, byIsbn: () => async () => { await s.removeScan(A); return { book: book('Dune', A) }; } }).run();
  assert.equal((await s.listBooks()).length, 0);
});

test('the form: what is accepted, and what is explained', () => {
  const ok = readForm({ title: ' Dune ', authors: 'Frank Herbert, , Someone Else', year: '1965', pages: '612', isbn: '0-441-01359-7' });
  assert.deepEqual(ok.fields, { title: 'Dune', authors: ['Frank Herbert', 'Someone Else'], year: 1965, pages: 612, isbn13: '9780441013593' });
  assert.deepEqual(readForm({ ...EMPTY_FORM, title: 'X' }).fields, { title: 'X', authors: [], year: null, pages: null, isbn13: null });
  assert.equal(readForm({ ...EMPTY_FORM, title: 'Odyssey', year: '-700' }).fields.year, -700);
  assert.deepEqual(readForm(toForm(ok.fields)).fields, ok.fields, 'opening and saving changes nothing');
  assert.deepEqual(Object.keys(readForm({ title: ' ', authors: '', year: '19x', pages: '0', isbn: '123' }).errors), ['title', 'year', 'pages', 'isbn']);
});

test('ISBNs are read the same way as on the server', () => {
  for (const i of [A, '978-0-441-01359-3', '0441013597', '080442957X', '0-8044-2957-x', '0441013598', '9780441013594', '5012345678900', 'abc', '', '12345678901234']) {
    assert.equal(toIsbn13(i), serverIsbn(i), i);
  }
});

test('a hand-typed book, and corrections, reach the server', async () => {
  const s = await phone();
  const db = openDb(':memory:');
  const sync = createSync(db);
  const engine = createSyncEngine({ store: s, send: () => async (body) => JSON.parse(JSON.stringify(sync(JSON.parse(JSON.stringify(body))))) });
  const { fields } = readForm({ title: 'Village History', authors: 'J. Local', year: '', pages: '', isbn: '' });
  const { book: made } = await s.addBook({ ...book('', null), ...fields, source: 'manual' }, 'reading');
  assert.equal(await engine.sync(), true);
  assert.equal(db.getBook(made.id).title, 'Village History');
  await s.editBook(made.id, { title: 'A Village History', pages: 88 });
  assert.equal(await engine.sync(), true);
  assert.equal(db.getBook(made.id).title, 'A Village History');
  assert.equal(db.getBook(made.id).pages, 88);
  assert.equal((await s.getBook(made.id)).status, 'reading', 'only the details change');
});

test('an ISBN another book has is refused, and a likely repeat is spotted', async () => {
  const s = await phone();
  const { book: a } = await s.addBook(book('Dune', A, { authors: ['Frank Herbert'] }));
  const { book: b } = await s.addBook(book('Emma', null));
  await assert.rejects(s.editBook(b.id, { isbn13: A }), /Dune.*already has that ISBN/);
  await s.editBook(a.id, { isbn13: A, title: 'Dune (1965)' }); // its own ISBN is fine
  assert.equal((await s.findSimilar(' dune (1965)', ['FRANK HERBERT'])).id, a.id);
  assert.equal(await s.findSimilar('Dune (1965)', ['Someone Else']), null);
});

test('the chat is kept, and tells Claude which books it showed', async () => {
  const s = await phone();
  const turns = [{ role: 'user', text: 'like Dune' }, { role: 'assistant', text: 'Try these', books: [{ book: book('Hyperion', null), reason: 'r', inLibrary: null }] }, { role: 'user', text: 'the first, but shorter' }];
  await s.setNote('chat', pack(turns));
  assert.deepEqual(unpack(await s.getNote('chat')), turns);
  const m = toMessages(turns);
  assert.deepEqual(m.map((x) => x.role), ['user', 'assistant', 'user']);
  assert.match(m[1].content, /1\. Hyperion by A Writer/);
  await s.setNote('chat', null);
  assert.deepEqual(unpack(await s.getNote('chat')), []);
  assert.deepEqual(unpack('not json'), []);
});
