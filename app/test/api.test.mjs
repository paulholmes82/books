// Tests for src/lib/api.ts, run with plain Node (it strips the TypeScript types).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi, normaliseBaseUrl, bookKey, ApiError } from '../src/lib/api.ts';

const json = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: new Headers({ 'content-type': 'application/json; charset=utf-8' }),
  json: async () => body,
});
const html = (status) => ({ ok: status < 300, status, headers: new Headers({ 'content-type': 'text/html' }), json: async () => { throw new Error('not json'); } });

function fake(responder) {
  const calls = [];
  const fn = async (url, init) => { calls.push({ url, ...init }); return responder(url, init); };
  fn.calls = calls;
  return fn;
}

const CONFIG = { baseUrl: 'https://reads.example.com', clientId: 'id.access', clientSecret: 's3cret' };

test('normaliseBaseUrl adds the right scheme and trims slashes', () => {
  assert.equal(normaliseBaseUrl(' reads.paulholmes.xyz/ '), 'https://reads.paulholmes.xyz');
  assert.equal(normaliseBaseUrl('192.168.68.129:8430'), 'http://192.168.68.129:8430');
  assert.equal(normaliseBaseUrl('http://192.168.68.129:8430/'), 'http://192.168.68.129:8430');
  assert.equal(normaliseBaseUrl(''), '');
});

test('every request sends the Cloudflare service token', async () => {
  const f = fake(() => json(200, { books: [] }));
  await createApi(CONFIG, f).listBooks({ status: 'read' });
  assert.equal(f.calls[0].url, 'https://reads.example.com/api/books?status=read');
  assert.equal(f.calls[0].headers['CF-Access-Client-Id'], 'id.access');
  assert.equal(f.calls[0].headers['CF-Access-Client-Secret'], 's3cret');
});

test('no token headers when the token is not set (home Wi-Fi)', async () => {
  const f = fake(() => json(200, { ok: true }));
  await createApi({ baseUrl: '192.168.1.5:8430', clientId: '', clientSecret: '' }, f).health();
  assert.equal(f.calls[0].url, 'http://192.168.1.5:8430/api/health');
  assert.equal(f.calls[0].headers['CF-Access-Client-Id'], undefined);
});

test('Cloudflare login page (token rejected) gives a clear message', async () => {
  for (const status of [200, 403]) {
    const api = createApi(CONFIG, fake(() => html(status)));
    await assert.rejects(api.health(), (e) => e instanceof ApiError && /service token/.test(e.message));
  }
});

test('server errors pass their message through', async () => {
  const api = createApi(CONFIG, fake(() => json(400, { error: 'q must be at least 2 characters' })));
  await assert.rejects(api.search('d'), /q must be at least 2 characters/);
});

test('network failures and missing address are explained', async () => {
  const api = createApi(CONFIG, fake(() => { throw new TypeError('Network request failed'); }));
  await assert.rejects(api.health(), /could not connect/);
  await assert.rejects(createApi({ ...CONFIG, baseUrl: '' }, fake(() => json(200, {}))).health(), /Settings/);
});

test('timeouts are reported', async () => {
  const slow = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
  await assert.rejects(createApi(CONFIG, slow, 20).health(), /timed out/);
});

test('addBook posts the book as Want to read, without the source field', async () => {
  const f = fake((url, init) => json(201, { book: { id: 'x', ...JSON.parse(init.body) } }));
  const r = await createApi(CONFIG, f).addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'openlibrary' });
  assert.equal(r.existed, false);
  const sent = JSON.parse(f.calls[0].body);
  assert.equal(f.calls[0].method, 'POST');
  assert.equal(sent.status, 'want_to_read');
  assert.equal(sent.source, undefined);
});

test('addBook of a book already in the library returns that copy', async () => {
  const existing = { id: 'old', title: 'Dune', status: 'read' };
  const r = await createApi(CONFIG, fake(() => json(409, { error: 'already in your library', book: existing }))).addBook({ title: 'Dune', authors: [] });
  assert.deepEqual(r, { book: existing, existed: true });
});

test('bookKey prefers the Open Library work, then ISBN', () => {
  assert.equal(bookKey({ olWorkKey: '/works/OL1W', isbn13: '978', title: 'A', authors: [] }), '/works/OL1W');
  assert.equal(bookKey({ olWorkKey: null, isbn13: '978', title: 'A', authors: [] }), '978');
  assert.equal(bookKey({ olWorkKey: null, isbn13: null, title: 'Dune', authors: ['Frank Herbert'] }), 'dune|frank herbert');
});

test('a pasted "CF-Access-Client-Id:" label is ignored', async () => {
  const { cleanTokenPart } = await import('../src/lib/api.ts');
  assert.equal(cleanTokenPart(' CF-Access-Client-Id: abc.access '), 'abc.access');
  assert.equal(cleanTokenPart('cf-access-client-secret:xyz'), 'xyz');
  assert.equal(cleanTokenPart('abc.access'), 'abc.access');
  const f = fake(() => json(200, { ok: true }));
  await createApi({ ...CONFIG, clientId: 'CF-Access-Client-Id: id.access' }, f).health();
  assert.equal(f.calls[0].headers['CF-Access-Client-Id'], 'id.access');
});
