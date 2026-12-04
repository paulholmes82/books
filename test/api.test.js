// End-to-end tests of the HTTP API against an in-memory database.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');

const DUNE = { title: 'Dune', authors: ['Frank Herbert'], year: 1965, isbn13: '9780441013593', olWorkKey: '/works/OL893415W', source: 'openlibrary' };

async function start({ lookup = {}, verifyAccess = null, publicHost = '' } = {}) {
  const db = openDb(':memory:');
  const quiet = { info() {}, error() {} };
  const server = http.createServer(createApp({ db, lookup, verifyAccess, publicHost, log: quiet }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, headers = {}) => {
    const r = await fetch(base + path, {
      method, headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    return { status: r.status, body: await r.json() };
  };
  return { call, db, close: () => new Promise((r) => server.close(r)) };
}

test('health', async (t) => {
  const s = await start(); t.after(s.close);
  assert.deepEqual(await s.call('GET', '/api/health'), { status: 200, body: { ok: true } });
});

test('add, list, update, delete a book', async (t) => {
  const s = await start(); t.after(s.close);

  const created = await s.call('POST', '/api/books', DUNE);
  assert.equal(created.status, 201);
  const id = created.body.book.id;
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.equal(created.body.book.status, 'want_to_read');
  assert.deepEqual(created.body.book.tags, []);

  const upd = await s.call('PATCH', `/api/books/${id}`, { status: 'read', rating: 5, tags: ['sci-fi', 'classic', 'sci-fi'], notes: 'Spice!' });
  assert.equal(upd.status, 200);
  assert.equal(upd.body.book.rating, 5);
  assert.deepEqual(upd.body.book.tags, ['sci-fi', 'classic']);
  assert.equal(upd.body.book.title, 'Dune'); // untouched fields stay

  await s.call('POST', '/api/books', { title: 'Emma', authors: ['Jane Austen'], status: 'reading' });
  assert.equal((await s.call('GET', '/api/books')).body.books.length, 2);
  assert.deepEqual((await s.call('GET', '/api/books?status=read')).body.books.map((b) => b.title), ['Dune']);
  assert.deepEqual((await s.call('GET', '/api/books?tag=classic')).body.books.map((b) => b.title), ['Dune']);
  assert.deepEqual((await s.call('GET', '/api/books?sort=title')).body.books.map((b) => b.title), ['Dune', 'Emma']);

  assert.equal((await s.call('DELETE', `/api/books/${id}`)).status, 200);
  assert.equal((await s.call('GET', `/api/books/${id}`)).status, 404);
  assert.equal((await s.call('DELETE', `/api/books/${id}`)).status, 404);
  assert.equal((await s.call('GET', '/api/books')).body.books.length, 1);

  // A deleted book can be added again.
  assert.equal((await s.call('POST', '/api/books', DUNE)).status, 201);
});

test('the same book cannot be added twice', async (t) => {
  const s = await start(); t.after(s.close);
  const first = await s.call('POST', '/api/books', DUNE);
  const byIsbn = await s.call('POST', '/api/books', { title: 'Dune (another edition)', isbn13: '0441013597' });
  assert.equal(byIsbn.status, 409);
  assert.equal(byIsbn.body.book.id, first.body.book.id);
  const byWork = await s.call('POST', '/api/books', { title: 'Dune', olWorkKey: '/works/OL893415W' });
  assert.equal(byWork.status, 409);
});

test('a phone-generated id is kept (for offline sync)', async (t) => {
  const s = await start(); t.after(s.close);
  const id = '1b4e28ba-2fa1-11d2-883f-0016d3cca427';
  const r = await s.call('POST', '/api/books', { ...DUNE, id });
  assert.equal(r.body.book.id, id);
  assert.equal((await s.call('POST', '/api/books', { title: 'Other', id })).status, 409);
});

test('bad input is rejected with a clear message', async (t) => {
  const s = await start(); t.after(s.close);
  const cases = [
    [{ authors: ['x'] }, /title is required/],
    [{ title: 'X', rating: 6 }, /rating must be a whole number from 1 to 5/],
    [{ title: 'X', rating: 3.5 }, /rating/],
    [{ title: 'X', status: 'finished' }, /status must be one of/],
    [{ title: 'X', isbn13: '123' }, /isbn13 is not a valid ISBN/],
    [{ title: 'X', tags: 'sci-fi' }, /tags must be a list/],
    [{ title: 'X', coverUrl: 'javascript:alert(1)' }, /coverUrl must be an https URL/],
    [{ title: 'X', colour: 'red' }, /unknown field: colour/],
    [[1, 2], /JSON object/],
  ];
  for (const [body, msg] of cases) {
    const r = await s.call('POST', '/api/books', body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.match(r.body.error, msg);
  }
  assert.equal((await s.call('POST', '/api/books', '{not json')).status, 400);
  assert.equal((await s.call('GET', '/api/books?status=nope')).status, 400);
  assert.equal((await s.call('PATCH', '/api/books/nope', { rating: 4 })).status, 404);
});

test('search and ISBN lookup', async (t) => {
  const lookup = {
    search: async (q) => [{ ...DUNE, q }],
    byIsbn: async (i) => (i === '9780441013593' ? DUNE : null),
  };
  const s = await start({ lookup }); t.after(s.close);

  assert.equal((await s.call('GET', '/api/search?q=dune')).body.results[0].q, 'dune');
  assert.equal((await s.call('GET', '/api/search?q=d')).status, 400);

  let r = await s.call('GET', '/api/isbn/9780441013593');
  assert.equal(r.status, 200);
  assert.equal(r.body.inLibrary, null);
  await s.call('POST', '/api/books', DUNE);
  r = await s.call('GET', '/api/isbn/9780441013593');
  assert.equal(r.body.inLibrary.title, 'Dune'); // the app can show "already in your library"

  assert.equal((await s.call('GET', '/api/isbn/9780000000002')).status, 404);
});

test('book API outages are 502s; other surprises are 500s', async (t) => {
  const lookup = {
    search: async () => { throw new Error('ECONNRESET'); },
    byIsbn: async () => { throw Object.assign(new Error('not a valid ISBN'), { status: 400 }); },
  };
  const s = await start({ lookup }); t.after(s.close);
  const r = await s.call('GET', '/api/search?q=dune');
  assert.deepEqual(r, { status: 502, body: { error: 'book lookup failed, try again' } });
  assert.equal((await s.call('GET', '/api/isbn/xyz')).status, 400);
  s.db.raw.exec('DROP TABLE reads; DROP TABLE books');
  assert.deepEqual(await s.call('GET', '/api/books'), { status: 500, body: { error: 'server error' } });
});

test('unknown routes and methods', async (t) => {
  const s = await start(); t.after(s.close);
  assert.equal((await s.call('GET', '/api/nope')).status, 404);
  assert.equal((await s.call('PUT', '/api/books')).status, 405);
  assert.equal((await s.call('GET', '/api/books/%E0%A4%A')).status, 400);
});

test('requests through the tunnel need Cloudflare Access; LAN requests do not', async (t) => {
  const verifyAccess = async (tok) => (tok === 'good' ? { ok: true, who: 'phone' } : { ok: false, why: 'bad' });
  const s = await start({ verifyAccess, publicHost: 'books.example.com' }); t.after(s.close);
  assert.equal((await s.call('GET', '/api/books')).status, 200); // LAN
  assert.equal((await s.call('GET', '/api/books', undefined, { 'cf-ray': 'abc' })).status, 403);
  assert.equal((await s.call('GET', '/api/books', undefined, { 'cf-ray': 'abc', 'cf-access-jwt-assertion': 'bad' })).status, 403);
  assert.equal((await s.call('GET', '/api/books', undefined, { 'cf-ray': 'abc', 'cf-access-jwt-assertion': 'good' })).status, 200);
});

test('the public hostname alone counts as tunnel traffic', () => {
  const { viaTunnel } = require('../src/access');
  assert.equal(viaTunnel({ headers: { host: 'Books.Example.com:443' } }, 'books.example.com'), true);
  assert.equal(viaTunnel({ headers: { host: '192.168.68.129:8430' } }, 'books.example.com'), false);
});

test('with no Access check configured, tunnel traffic is refused', async (t) => {
  const s = await start(); t.after(s.close);
  assert.equal((await s.call('GET', '/api/books')).status, 200);
  assert.equal((await s.call('GET', '/api/books', undefined, { 'cf-connecting-ip': '1.2.3.4' })).status, 403);
});

test('POST /api/sync works over HTTP and reports bad input as 400', async (t) => {
  const s = await start(); t.after(s.close);
  const id = '1b4e28ba-2fa1-41d2-883f-0016d3cca427';
  const r = await s.call('POST', '/api/sync', { since: 0, books: [{ id, title: 'Dune', createdAt: 1, updatedAt: 1 }] });
  assert.equal(r.status, 200);
  assert.equal(r.body.books[0].id, id);
  assert.equal((await s.call('GET', `/api/books/${id}`)).body.book.title, 'Dune');
  const bad = await s.call('POST', '/api/sync', { books: [{ id: 'x' }] });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /UUID/);
});
