// Book details from public APIs. Open Library first (free, no key), then
// Google Books as a fallback when Open Library has nothing.
// Every result is normalised to the same shape so the app never cares
// which source it came from.
const { toIsbn13 } = require('./isbn');

const UA = 'reads-app/0.1 (personal reading tracker)';
const OL_FIELDS = 'key,title,subtitle,author_name,first_publish_year,isbn,cover_i,number_of_pages_median,subject';

// Results that aren't the book itself: summaries, study guides, box sets...
const CLUTTER = /\b(summary|summaries|study guide|sparknotes|cliffs ?notes|workbook|analysis of|book review|review and analysis|box(ed)? set|boxset|collection set|books? \d+\s*[-–]\s*\d+)\b|\s\/\s/i;

/** Drop clutter (unless the search asked for it) and repeated works/ISBNs. */
function tidy(results, q) {
  const wantsClutter = CLUTTER.test(q);
  const seen = new Set();
  return results.filter((b) => {
    if (!wantsClutter && (CLUTTER.test(b.title) || CLUTTER.test(b.subtitle || '') || b.authors.some((a) => /summary/i.test(a)))) return false;
    const key = b.olWorkKey || b.isbn13 || `${b.title}|${b.authors[0] || ''}`.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function createLookup({ fetch = globalThis.fetch, googleKey = '', timeoutMs = 8000 } = {}) {
  async function getJSON(url) {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
    return r.json();
  }

  function fromOpenLibrary(doc) {
    const isbns = (doc.isbn || []).map(toIsbn13).filter(Boolean);
    return {
      title: doc.title || '',
      subtitle: doc.subtitle || null,
      authors: doc.author_name || [],
      year: doc.first_publish_year || null,
      isbn13: isbns[0] || null,
      pages: doc.number_of_pages_median || null,
      subjects: (doc.subject || []).slice(0, 10),
      coverUrl: doc.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg` : null,
      olWorkKey: doc.key || null,
      googleId: null,
      source: 'openlibrary',
    };
  }

  function fromGoogle(item) {
    const v = item.volumeInfo || {};
    const ids = v.industryIdentifiers || [];
    const isbn13 = toIsbn13((ids.find((i) => i.type === 'ISBN_13') || ids.find((i) => i.type === 'ISBN_10') || {}).identifier);
    const year = Number.parseInt(String(v.publishedDate || '').slice(0, 4), 10);
    return {
      title: v.title || '',
      subtitle: v.subtitle || null,
      authors: v.authors || [],
      year: Number.isFinite(year) ? year : null,
      isbn13,
      pages: v.pageCount || null,
      subjects: (v.categories || []).slice(0, 10),
      coverUrl: v.imageLinks?.thumbnail?.replace(/^http:/, 'https:') || null,
      olWorkKey: null,
      googleId: item.id || null,
      source: 'google',
    };
  }

  async function openLibrary(params, limit) {
    const qs = new URLSearchParams({ ...params, fields: OL_FIELDS, limit: String(limit) });
    const data = await getJSON(`https://openlibrary.org/search.json?${qs}`);
    return (data.docs || []).map(fromOpenLibrary).filter((b) => b.title);
  }

  async function google(q, limit) {
    const qs = new URLSearchParams({ q, maxResults: String(Math.min(limit, 40)), printType: 'books' });
    if (googleKey) qs.set('key', googleKey);
    const data = await getJSON(`https://www.googleapis.com/books/v1/volumes?${qs}`);
    return (data.items || []).map(fromGoogle).filter((b) => b.title);
  }

  // Try Open Library; on error or no results, fall back to Google Books.
  async function withFallback(olCall, googleCall) {
    let firstErr = null;
    try {
      const r = await olCall();
      if (r.length) return r;
    } catch (e) { firstErr = e; }
    try {
      return await googleCall();
    } catch (e) {
      throw firstErr || e;
    }
  }

  return {
    /** Free-text search by title and/or author. */
    async search(q, limit = 20) {
      // Ask for extra so there are still enough after tidying.
      const raw = await withFallback(() => openLibrary({ q }, Math.min(limit * 2, 40)), () => google(q, Math.min(limit * 2, 40)));
      return tidy(raw, q).slice(0, limit);
    },
    /** Look up one book by barcode/ISBN. Returns a book or null. */
    async byIsbn(raw) {
      const isbn = toIsbn13(raw);
      if (!isbn) throw Object.assign(new Error('not a valid ISBN'), { status: 400 });
      const found = await withFallback(() => openLibrary({ isbn }, 1), () => google(`isbn:${isbn}`, 1));
      // Keep the scanned ISBN: a work's first listed ISBN may be another edition.
      return found[0] ? { ...found[0], isbn13: isbn } : null;
    },
  };
}

module.exports = { createLookup, tidy };
