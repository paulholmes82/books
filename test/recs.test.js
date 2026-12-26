// Recommendations: preferences, filtering, feedback. Claude and Open Library
// are stand-ins here, so no network or API key is needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');
const { looseKey } = require('../src/names');

const found = (title, author, extra = {}) => ({
  title, subtitle: null, authors: [author], year: 2000, isbn13: null, pages: null, subjects: [],
  coverUrl: `https://covers.example/${encodeURIComponent(title)}-M.jpg`, olWorkKey: `/works/${title.replace(/\W/g, '')}`, googleId: null, source: 'openlibrary', ...extra,
});

async function start({ suggestions = [], recommend } = {}) {
  const db = openDb(':memory:');
  const calls = [];
  const lookup = {
    search: async (q) => {
      if (/unfindable/i.test(q)) return [];
      if (/lookup down/i.test(q)) throw new Error('Open Library is down');
      const s = suggestions.find((x) => q.startsWith(x.title));
      return s ? [found(`${s.title}: A Novel`, s.author)] : [];
    },
  };
  const rec = recommend === undefined ? async (input) => { calls.push(input); return suggestions; } : recommend;
  const server = http.createServer(createApp({ db, lookup, recommend: rec, log: { info() {}, error() {} } }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body) => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  return { call, db, calls, close: () => new Promise((r) => server.close(r)) };
}

test('looseKey matches editions and subtitles', () => {
  assert.equal(looseKey('The Martian: A Novel', ['Andy Weir']), looseKey('Martian', ['A. Weir']));
  assert.notEqual(looseKey('Dune', ['Frank Herbert']), looseKey('Dune Messiah', ['Frank Herbert']));
  assert.equal(looseKey('Crónica', ['Gabriel García Márquez']), looseKey('Cronica', ['G. Marquez']), 'accents don\'t matter');
  assert.notEqual(looseKey('Идиот', ['Фёдор Достоевский']), looseKey('Бесы', ['Фёдор Достоевский']), 'other alphabets count');
});

test('preferences are saved and tidied', async (t) => {
  const s = await start(); t.after(s.close);
  assert.deepEqual((await s.call('GET', '/api/prefs')).body.prefs, { genres: [], authors: [], notes: '' });
  const saved = await s.call('PUT', '/api/prefs', { genres: [' Sci-fi ', 'Sci-fi', '', 'Crime'], authors: ['Ursula K. Le Guin'], notes: ' no horror ' });
  assert.deepEqual(saved.body.prefs, { genres: ['Sci-fi', 'Crime'], authors: ['Ursula K. Le Guin'], notes: 'no horror' });
  assert.deepEqual((await s.call('GET', '/api/prefs')).body.prefs, saved.body.prefs);
});

test('without an API key, Discover says so', async (t) => {
  const s = await start({ recommend: null }); t.after(s.close);
  assert.deepEqual((await s.call('GET', '/api/recs')).body, { recs: [], generatedAt: null, available: false });
  const r = await s.call('POST', '/api/recs/refresh', {});
  assert.equal(r.status, 503);
  assert.match(r.body.error, /ANTHROPIC_API_KEY/);
});

test('refresh: sends the library, drops books you have, looks up covers', async (t) => {
  const suggestions = [
    { title: 'Dune', author: 'Frank Herbert', year: 1965, reason: 'already owned' },
    { title: 'The Left Hand of Darkness', author: 'Ursula K. Le Guin', year: 1969, reason: 'Because you loved Dune.' },
    { title: 'Unfindable Book', author: 'Nobody Known', year: null, reason: 'Odd one.' },
    { title: 'The Left Hand of Darkness', author: 'Ursula Le Guin', year: 1969, reason: 'duplicate' },
    { title: '', author: 'x', reason: 'bad' },
  ];
  const s = await start({ suggestions }); t.after(s.close);
  await s.call('POST', '/api/books', { title: 'Dune', authors: ['Frank Herbert'], status: 'read', rating: 5, notes: 'Loved the politics', tags: ['sci-fi'] });
  await s.call('PUT', '/api/prefs', { genres: ['Sci-fi'] });

  const r = await s.call('POST', '/api/recs/refresh', { hint: 'something short' });
  assert.equal(r.status, 200);
  assert.equal(s.calls.length, 1);
  assert.deepEqual(s.calls[0].library, [{ title: 'Dune', author: 'Frank Herbert', status: 'read', rating: 5, tags: ['sci-fi'], notes: 'Loved the politics' }]);
  assert.deepEqual(s.calls[0].prefs.genres, ['Sci-fi']);
  assert.equal(s.calls[0].hint, 'something short');

  assert.deepEqual(r.body.recs.map((x) => x.book.title), ['The Left Hand of Darkness: A Novel', 'Unfindable Book']);
  assert.match(r.body.recs[0].book.coverUrl, /^https:\/\/covers/);
  assert.equal(r.body.recs[0].reason, 'Because you loved Dune.');
  assert.equal(r.body.recs[1].book.coverUrl, null); // kept, without a cover
  assert.equal(r.body.available, true);
  assert.ok(r.body.generatedAt);

  // The batch is kept: listing again doesn't call Claude.
  assert.deepEqual((await s.call('GET', '/api/recs')).body.recs.map((x) => x.id), r.body.recs.map((x) => x.id));
  assert.equal(s.calls.length, 1);
});

test('adding a suggestion to the library removes it from the list', async (t) => {
  const s = await start({ suggestions: [{ title: 'Piranesi', author: 'Susanna Clarke', year: 2020, reason: 'r' }] }); t.after(s.close);
  const { body } = await s.call('POST', '/api/recs/refresh', {});
  assert.equal(body.recs.length, 1);
  await s.call('POST', '/api/books', body.recs[0].book);
  assert.deepEqual((await s.call('GET', '/api/recs')).body.recs, []);
});

test('feedback hides a suggestion and is sent to Claude next time', async (t) => {
  const suggestions = [
    { title: 'Piranesi', author: 'Susanna Clarke', year: 2020, reason: 'r1' },
    { title: 'Circe', author: 'Madeline Miller', year: 2018, reason: 'r2' },
  ];
  const s = await start({ suggestions }); t.after(s.close);
  const first = (await s.call('POST', '/api/recs/refresh', {})).body.recs;
  assert.equal((await s.call('POST', `/api/recs/${first[0].id}/feedback`, { kind: 'not_interested' })).status, 200);
  assert.equal((await s.call('POST', `/api/recs/${first[1].id}/feedback`, { kind: 'bogus' })).status, 400);
  assert.equal((await s.call('POST', '/api/recs/nope/feedback', { kind: 'already_read' })).status, 404);
  assert.deepEqual((await s.call('GET', '/api/recs')).body.recs.map((x) => x.book.authors[0]), ['Madeline Miller']);

  // Next batch: Claude is told, and the same book is filtered even if suggested again.
  const next = await s.call('POST', '/api/recs/refresh', {});
  assert.deepEqual(s.calls[1].avoid, [{ title: 'Piranesi: A Novel', author: 'Susanna Clarke', why: 'not_interested' }]);
  assert.deepEqual(next.body.recs.map((x) => x.book.authors[0]), ['Madeline Miller']);
});

test('Claude failures come back as readable errors', async (t) => {
  const s = await start({ recommend: async () => { throw Object.assign(new Error('Claude is busy (rate limited), try again in a minute'), { status: 503 }); } });
  t.after(s.close);
  const r = await s.call('POST', '/api/recs/refresh', {});
  assert.equal(r.status, 503);
  assert.match(r.body.error, /rate limited/);

  const empty = await start({ recommend: async () => [] }); t.after(empty.close);
  assert.equal((await empty.call('POST', '/api/recs/refresh', {})).status, 502);
});

test('a null body is an ordinary request with nothing in it, not a server error', async (t) => {
  const s = await start({ suggestions: [{ title: 'Solaris', author: 'Stanislaw Lem', year: 1961, reason: 'Because.' }] }); t.after(s.close);
  const r = await s.call('POST', '/api/recs/refresh', null);
  assert.equal(r.status, 200);
  assert.equal((await s.call('POST', `/api/recs/${r.body.recs[0].id}/feedback`, null)).status, 400);
});
