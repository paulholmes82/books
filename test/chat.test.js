// The book chat. Claude is a stand-in for the routes; the request itself is
// checked against a stand-in for Anthropic's client.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');
const { createConverser } = require('../src/claude');

const found = (title, author, extra = {}) => ({
  title, subtitle: null, authors: [author], year: 2000, isbn13: null, pages: 200, subjects: [],
  coverUrl: 'https://covers.example/x-M.jpg', olWorkKey: `/works/${title.replace(/\W/g, '')}`, googleId: null, source: 'openlibrary', ...extra,
});

async function start(t, converse) {
  const db = openDb(':memory:');
  const searches = [];
  const lookup = { search: async (q) => { searches.push(q); return q.startsWith('Piranesi') ? [found('Piranesi: A Novel', 'Susanna Clarke')] : []; } };
  const server = http.createServer(createApp({ db, lookup, converse, log: { info() {}, error() {} } }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => server.close(r)));
  const call = async (method, path, body) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  return { call, db, searches };
}
const ask = (content) => ({ messages: [{ role: 'user', content }] });

test('a question gets a reply and books with covers and reasons', async (t) => {
  const seen = [];
  const s = await start(t, async (input) => {
    seen.push(input);
    return { reply: 'Try this.', books: [{ title: 'Piranesi', author: 'Susanna Clarke', year: 2020, reason: 'You loved Dune.' }] };
  });
  s.db.createBook({ title: 'Dune', authors: ['Frank Herbert'], pages: 612, rating: 5, status: 'read' });
  const r = await s.call('POST', '/api/chat', ask('Like Dune but shorter'));
  assert.equal(r.status, 200);
  assert.equal(r.body.reply, 'Try this.');
  assert.equal(r.body.books.length, 1);
  assert.equal(r.body.books[0].book.coverUrl, 'https://covers.example/x-M.jpg');
  assert.equal(r.body.books[0].reason, 'You loved Dune.');
  assert.equal(r.body.books[0].inLibrary, null);
  assert.deepEqual(seen[0].library, [{ title: 'Dune', author: 'Frank Herbert', status: 'read', pages: 612, rating: 5 }], 'page counts are sent: "shorter" needs them');
});

test('a book from your own list is your copy, marked as yours, and not looked up', async (t) => {
  const s = await start(t, async () => ({ reply: 'From your list:', books: [{ title: 'Emma', author: 'Jane Austen', year: 1815, reason: 'Short.' }] }));
  const mine = s.db.createBook({ title: 'Emma', authors: ['Jane Austen'], notes: 'from Mum' });
  const { body } = await s.call('POST', '/api/chat', ask('What next from my list?'));
  assert.equal(body.books[0].inLibrary, mine.id);
  assert.equal(body.books[0].book.id, mine.id);
  assert.deepEqual(s.searches, []);
});

test('repeats are dropped and at most five books come back', async (t) => {
  const books = ['A', 'A', 'B', 'C', 'D', 'E', 'F'].map((x) => ({ title: `Book ${x}`, author: `Writer ${x}`, year: null, reason: 'r' }));
  const s = await start(t, async () => ({ reply: 'Here', books: [...books, { title: '', author: 'x', reason: '' }] }));
  const { body } = await s.call('POST', '/api/chat', ask('lots please'));
  assert.deepEqual(body.books.map((b) => b.book.title), ['Book A', 'Book B', 'Book C', 'Book D', 'Book E']);
});

test('long chats are trimmed to the latest messages, starting with yours', async (t) => {
  let sent;
  const s = await start(t, async (i) => { sent = i.messages; return { reply: 'ok', books: [] }; });
  const messages = Array.from({ length: 41 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i} ` + 'x'.repeat(5000) }));
  assert.equal((await s.call('POST', '/api/chat', { messages })).status, 200);
  assert.ok(sent.length <= 20);
  assert.equal(sent[0].role, 'user');
  assert.match(sent.at(-1).content, /^m40 /);
  assert.ok(sent.every((m) => m.content.length <= 4000));
});

test('bad requests, no key, and failures are explained', async (t) => {
  const off = await start(t, null);
  const r = await off.call('POST', '/api/chat', ask('hi'));
  assert.equal(r.status, 503);
  assert.match(r.body.error, /ANTHROPIC_API_KEY/);

  const s = await start(t, async () => ({ reply: '', books: [] }));
  for (const body of [{}, { messages: [] }, { messages: 'hi' }, { messages: [{ role: 'system', content: 'x' }] }, { messages: [{ role: 'user', content: ' ' }] },
    { messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }] }]) {
    assert.equal((await s.call('POST', '/api/chat', body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await s.call('POST', '/api/chat', ask('hi'))).status, 502, 'an empty answer');
  assert.equal((await s.call('GET', '/api/backups')).body.backups, null, 'no backups set up in tests');
});

test('what Claude is sent: the library is cached and the chat follows it', async () => {
  let req;
  const reply = (over) => ({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"reply":"Hi","books":[]}' }], ...over });
  let answer = reply();
  const client = { beta: { messages: { create: async (r) => { req = r; return answer; } } } };
  const converse = createConverser({ apiKey: 'test', client });
  const input = { library: [{ title: 'Dune' }], prefs: { genres: ['Crime'] }, avoid: [], messages: [{ role: 'user', content: 'hello' }] };
  assert.deepEqual(await converse(input), { reply: 'Hi', books: [] });
  assert.deepEqual(req.messages, input.messages);
  assert.match(req.system[1].text, /Dune/);
  assert.deepEqual(req.system[1].cache_control, { type: 'ephemeral' });
  assert.deepEqual(req.output_config.format.schema.required, ['reply', 'books']);

  answer = reply({ stop_reason: 'refusal', content: [] });
  await assert.rejects(converse(input), /declined/);
  answer = reply({ content: [{ type: 'text', text: '{"reply":' }] });
  await assert.rejects(converse(input), /unreadable/);
  assert.equal(createConverser({ apiKey: '' }), null);
});
