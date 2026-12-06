// Recommendations (milestone 5).
//
// Claude sees your whole library (status, rating, tags, notes), your chosen
// genres and authors, and everything you've said "not interested" or "already
// read" to, and suggests books with a reason each. Every suggestion is then
// looked up on Open Library for its cover and details, and anything already in
// your library or turned down before is dropped.
//
// The latest batch is kept, so opening Discover costs nothing; a new batch is
// made only when you ask for one.
const crypto = require('node:crypto');

const COUNT = 10;
const KINDS = ['not_interested', 'already_read'];

/** "The Martian" by "Andy Weir" → "the martian|weir": matches across editions and subtitles. */
function looseKey(title, authors) {
  const t = String(title).toLowerCase().split(/[:(]/)[0].replace(/^(the|a|an) /, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const last = String(authors?.[0] || '').toLowerCase().trim().split(/\s+/).pop() || '';
  return `${t}|${last.replace(/[^a-z0-9]/g, '')}`;
}

function cleanList(v, max = 30) {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.map((x) => String(x).trim()).filter(Boolean).map((x) => x.slice(0, 80)))].slice(0, max);
}

function createRecs({ db, lookup, recommend, now = () => Date.now(), uuid = () => crypto.randomUUID() }) {
  const raw = db.raw;

  function getPrefs() {
    const r = raw.prepare('SELECT * FROM prefs WHERE id = 1').get();
    return r ? { genres: JSON.parse(r.genres), authors: JSON.parse(r.authors), notes: r.notes ?? '' } : { genres: [], authors: [], notes: '' };
  }

  function setPrefs(body) {
    const prefs = {
      genres: cleanList(body?.genres),
      authors: cleanList(body?.authors),
      notes: typeof body?.notes === 'string' ? body.notes.trim().slice(0, 1000) : '',
    };
    raw.prepare(`INSERT INTO prefs (id, genres, authors, notes, updated_at) VALUES (1, ?, ?, ?, ?)
                 ON CONFLICT (id) DO UPDATE SET genres = excluded.genres, authors = excluded.authors, notes = excluded.notes, updated_at = excluded.updated_at`)
      .run(JSON.stringify(prefs.genres), JSON.stringify(prefs.authors), prefs.notes || null, now());
    return prefs;
  }

  /** Keys of every book you have or turned down, for filtering suggestions. */
  function taken() {
    const keys = new Set();
    for (const b of raw.prepare('SELECT title, authors FROM books WHERE deleted_at IS NULL').all()) keys.add(looseKey(b.title, JSON.parse(b.authors)));
    for (const f of raw.prepare('SELECT key FROM feedback').all()) keys.add(f.key);
    return keys;
  }

  /** The latest batch, minus anything since added to the library or turned down. */
  function list() {
    const batch = raw.prepare('SELECT MAX(batch) AS b FROM recs').get().b;
    if (batch == null) return { recs: [], generatedAt: null };
    const rows = raw.prepare('SELECT * FROM recs WHERE batch = ? ORDER BY position').all(batch);
    const keys = taken();
    const recs = rows
      .filter((r) => r.dismissed_at == null)
      .map((r) => ({ id: r.id, book: JSON.parse(r.book), reason: r.reason }))
      .filter((r) => !keys.has(looseKey(r.book.title, r.book.authors)) && !db.findDuplicate(r.book));
    return { recs, generatedAt: rows[0]?.created_at ?? null };
  }

  /** Find the suggested book on Open Library; fall back to Claude's own details. */
  async function resolve(s) {
    const wanted = looseKey(s.title, [s.author]);
    try {
      const found = await lookup.search(`${s.title} ${s.author}`, 5);
      const match = found.find((b) => looseKey(b.title, b.authors) === wanted)
        || found.find((b) => looseKey(b.title, b.authors).split('|')[1] === wanted.split('|')[1]);
      if (match) return match;
    } catch {
      // Lookup is a nice-to-have here: keep the suggestion without a cover.
    }
    const coverUrl = lookup.cover ? await lookup.cover(s.title, s.author) : null;
    return { title: s.title, subtitle: null, authors: [s.author], year: s.year ?? null, isbn13: null, pages: null, subjects: [], coverUrl, olWorkKey: null, googleId: null, source: 'claude' };
  }

  async function refresh({ hint } = {}) {
    if (!recommend) {
      throw Object.assign(new Error('Recommendations need a Claude API key: add ANTHROPIC_API_KEY to the server\'s .env'), { status: 503 });
    }
    const books = db.listBooks();
    const reads = raw.prepare(`SELECT book_id, MAX(finished_on) AS finished FROM reads WHERE deleted_at IS NULL GROUP BY book_id`).all();
    const finished = new Map(reads.map((r) => [r.book_id, r.finished]));
    const library = books.map((b) => ({
      title: b.title,
      author: b.authors.slice(0, 2).join(', '),
      status: b.status,
      ...(b.rating ? { rating: b.rating } : {}),
      ...(b.tags.length ? { tags: b.tags } : {}),
      ...(b.notes ? { notes: b.notes.slice(0, 300) } : {}),
      ...(finished.get(b.id) ? { finished: finished.get(b.id) } : {}),
    }));
    const avoid = raw.prepare('SELECT title, authors, kind FROM feedback ORDER BY created_at DESC LIMIT 300').all()
      .map((f) => ({ title: f.title, author: JSON.parse(f.authors)[0] ?? '', why: f.kind }));
    const cleanHint = typeof hint === 'string' ? hint.trim().slice(0, 300) : '';

    // Ask for a few spare in case some turn out to be books you already have.
    const suggestions = await recommend({ library, prefs: getPrefs(), avoid, count: COUNT + 4, hint: cleanHint });

    const keys = taken();
    const seen = new Set();
    const fresh = (Array.isArray(suggestions) ? suggestions : []).filter((s) => {
      if (!s?.title || !s?.author || !s?.reason) return false;
      const k = looseKey(s.title, [s.author]);
      if (keys.has(k) || seen.has(k)) return false;
      seen.add(k);
      return true;
    }).slice(0, COUNT + 2);

    const resolved = await Promise.all(fresh.map(async (s) => ({ book: await resolve(s), reason: String(s.reason).slice(0, 600) })));
    const kept = resolved.filter((r) => !db.findDuplicate(r.book) && !keys.has(looseKey(r.book.title, r.book.authors))).slice(0, COUNT);
    if (!kept.length) throw Object.assign(new Error('No new suggestions this time, try again'), { status: 502 });

    const batch = (raw.prepare('SELECT MAX(batch) AS b FROM recs').get().b ?? 0) + 1;
    const t = now();
    const insert = raw.prepare('INSERT INTO recs (id, batch, position, book, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)');
    raw.exec('BEGIN');
    try {
      raw.prepare('DELETE FROM recs WHERE batch < ?').run(batch - 1); // keep the previous batch only
      kept.forEach((r, i) => insert.run(uuid(), batch, i, JSON.stringify(r.book), r.reason, t));
      raw.exec('COMMIT');
    } catch (e) {
      raw.exec('ROLLBACK');
      throw e;
    }
    return list();
  }

  /** "Not interested" or "Already read": never suggest it again. */
  function feedback(id, kind) {
    if (!KINDS.includes(kind)) throw Object.assign(new Error(`kind must be one of ${KINDS.join(', ')}`), { status: 400 });
    const r = raw.prepare('SELECT * FROM recs WHERE id = ?').get(id);
    if (!r) throw Object.assign(new Error('suggestion not found'), { status: 404 });
    const book = JSON.parse(r.book);
    const t = now();
    raw.prepare('UPDATE recs SET dismissed_at = ? WHERE id = ?').run(t, id);
    raw.prepare(`INSERT INTO feedback (key, title, authors, kind, created_at) VALUES (?, ?, ?, ?, ?)
                 ON CONFLICT (key) DO UPDATE SET kind = excluded.kind, created_at = excluded.created_at`)
      .run(looseKey(book.title, book.authors), book.title, JSON.stringify(book.authors), kind, t);
    return { ok: true };
  }

  return { getPrefs, setPrefs, list, refresh, feedback, available: !!recommend };
}

module.exports = { createRecs, looseKey, COUNT };
