// The HTTP API. Plain node:http (no framework), like The Long Run.
//
//   GET    /api/health                 is the server up?
//   GET    /api/search?q=dune          find books by title/author (Open Library → Google Books)
//   GET    /api/isbn/9780441013593     look up a scanned barcode
//   GET    /api/books?status=&tag=&sort=   your library
//   POST   /api/books                  add a book (409 + the existing one if already there)
//   GET    /api/books/:id
//   PATCH  /api/books/:id              change status, rating, notes, tags...
//   DELETE /api/books/:id
//   POST   /api/sync                   the phone's two-way sync (see sync.js)
//   GET    /api/prefs                  your genres, authors and notes for recommendations
//   PUT    /api/prefs
//   GET    /api/recs                   the latest recommendations (see recs.js)
//   POST   /api/recs/refresh           ask Claude for a new batch ({ hint } optional)
//   POST   /api/recs/:id/feedback      { kind: not_interested | already_read }
//   POST   /api/chat                   { messages: [{ role, content }] } → { reply, books } (see chat.js)
//   GET    /api/backups                when the last nightly copy was made (see backup.js)
const { HttpError } = require('./errors');
const { validateBook } = require('./validate');
const { viaTunnel, tokenFrom } = require('./access');
const { STATUSES } = require('./db');
const { createSync } = require('./sync');
const { createRecs } = require('./recs');
const { createChat } = require('./chat');
const { createCoverFiller } = require('./covers');

const MAX_BODY = 8 * 1024 * 1024; // a first sync can carry the whole library

function send(res, status, body) {
  const json = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(json);
}

async function readJSON(req) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) throw new HttpError(413, 'body too large');
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400, 'body is not valid JSON'); }
}

// Calls to Open Library / Google Books: a failure there is a 502, not our bug.
async function upstream(fn) {
  try {
    return await fn();
  } catch (e) {
    if (e.status) throw e;
    throw new HttpError(502, 'book lookup failed, try again', { detail: e.message });
  }
}

function createApp({ db, lookup, recommend = null, converse = null, backups = null, verifyAccess = null, publicHost = '', log = console }) {
  // [method, pattern, handler]; :params become named groups.
  const sync = createSync(db);
  const recs = createRecs({ db, lookup, recommend });
  const chat = createChat({ db, recs, converse });
  const fillCovers = lookup.cover ? createCoverFiller({ db, lookup, log }) : () => Promise.resolve(0);
  fillCovers();
  let refreshing = null; // one Claude call at a time
  const routes = [];
  const route = (method, pattern, handler) => {
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$');
    routes.push({ method, re, handler });
  };

  route('GET', '/api/health', () => [200, { ok: true }]);

  route('GET', '/api/search', async ({ query }) => {
    const q = (query.get('q') || '').trim();
    if (q.length < 2) throw new HttpError(400, 'q must be at least 2 characters');
    const limit = Math.min(Math.max(Number.parseInt(query.get('limit') || '20', 10) || 20, 1), 40);
    return [200, { results: await upstream(() => lookup.search(q, limit)) }];
  });

  route('GET', '/api/isbn/:isbn', async ({ params }) => {
    const book = await upstream(() => lookup.byIsbn(params.isbn));
    if (!book) throw new HttpError(404, 'no book found for that ISBN');
    return [200, { book, inLibrary: db.findDuplicate(book) }];
  });

  route('GET', '/api/books', ({ query }) => {
    const status = query.get('status') || undefined;
    if (status && !STATUSES.includes(status)) throw new HttpError(400, `status must be one of ${STATUSES.join(', ')}`);
    return [200, { books: db.listBooks({ status, tag: query.get('tag') || undefined, sort: query.get('sort') || undefined }) }];
  });

  route('POST', '/api/books', async ({ req }) => {
    const { value, error } = validateBook(await readJSON(req));
    if (error) throw new HttpError(400, error);
    const existing = (value.id && db.getBook(value.id)) || db.findDuplicate(value);
    if (existing && !existing.deletedAt) throw new HttpError(409, 'already in your library', { book: existing });
    try {
      return [201, { book: db.createBook(value) }];
    } catch (e) {
      if (/UNIQUE|PRIMARY KEY/.test(e.message)) throw new HttpError(409, 'already in your library');
      throw e;
    }
  });

  route('GET', '/api/books/:id', ({ params }) => {
    const book = db.getBook(params.id);
    if (!book || book.deletedAt) throw new HttpError(404, 'book not found');
    return [200, { book }];
  });

  route('PATCH', '/api/books/:id', async ({ req, params }) => {
    const { value, error } = validateBook(await readJSON(req), { partial: true });
    if (error) throw new HttpError(400, error);
    let book;
    try {
      book = db.updateBook(params.id, value);
    } catch (e) {
      if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'another book in your library has that ISBN');
      throw e;
    }
    if (!book) throw new HttpError(404, 'book not found');
    return [200, { book }];
  });

  route('DELETE', '/api/books/:id', ({ params }) => {
    if (!db.deleteBook(params.id)) throw new HttpError(404, 'book not found');
    return [200, { ok: true }];
  });

  route('POST', '/api/sync', async ({ req }) => {
    const body = await readJSON(req);
    const result = sync(body);
    if (body.books?.length) fillCovers(); // new books may need a cover; picked up by the next sync
    return [200, result];
  });

  route('GET', '/api/prefs', () => [200, { prefs: recs.getPrefs() }]);

  route('PUT', '/api/prefs', async ({ req }) => [200, { prefs: recs.setPrefs(await readJSON(req)) }]);

  route('GET', '/api/recs', () => [200, { ...recs.list(), available: recs.available }]);

  route('POST', '/api/recs/refresh', async ({ req }) => {
    const body = await readJSON(req);
    if (!refreshing) refreshing = recs.refresh({ hint: body?.hint }).finally(() => { refreshing = null; });
    return [200, { ...(await refreshing), available: recs.available }];
  });

  route('POST', '/api/recs/:id/feedback', async ({ req, params }) => {
    const body = await readJSON(req);
    return [200, recs.feedback(params.id, body?.kind)];
  });

  route('POST', '/api/chat', async ({ req }) => [200, await chat.chat(await readJSON(req))]);

  route('GET', '/api/backups', () => [200, { backups: backups ? backups.status() : null }]);

  return async function handle(req, res) {
    const started = Date.now();
    const url = new URL(req.url, 'http://local');
    try {
      // Fail closed: tunnel traffic with no Access check configured is refused too.
      if (viaTunnel(req, publicHost)) {
        const v = verifyAccess ? await verifyAccess(tokenFrom(req)) : { ok: false };
        if (!v.ok) throw new HttpError(403, 'forbidden');
      }
      const path = url.pathname.replace(/\/+$/, '') || '/';
      const matches = routes.filter((r) => r.re.test(path));
      if (!matches.length) throw new HttpError(404, 'not found');
      const r = matches.find((m) => m.method === req.method);
      if (!r) throw new HttpError(405, 'method not allowed');
      let params;
      try {
        params = Object.fromEntries(Object.entries(path.match(r.re).groups || {}).map(([k, v]) => [k, decodeURIComponent(v)]));
      } catch {
        throw new HttpError(400, 'bad URL');
      }
      const [status, body] = await r.handler({ req, params, query: url.searchParams });
      send(res, status, body);
    } catch (e) {
      const known = !!e.status; // made to be shown (errors.js); anything else is a bug and stays private
      const status = known ? e.status : 500;
      if (status >= 500) log.error(`${req.method} ${url.pathname}: ${e.extra?.detail || e.message}`);
      const extra = { ...(e.extra || {}) };
      delete extra.detail;
      send(res, status, { error: known ? e.message : 'server error', ...extra });
    } finally {
      if (url.pathname !== '/api/health') log.info?.(`${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - started}ms`);
    }
  };
}

module.exports = { createApp };
