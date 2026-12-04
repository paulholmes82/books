// Checks request bodies before they reach the database.
// Returns { value } with cleaned fields, or { error } with a message for the app.
const { STATUSES } = require('./db');
const { toIsbn13 } = require('./isbn');

const MAX_TEXT = 20000;

function str(v, max = 500) {
  if (v == null || v === '') return null;
  if (typeof v !== 'string') throw new Error('must be text');
  const s = v.trim();
  if (s.length > max) throw new Error(`must be at most ${max} characters`);
  return s || null;
}

function strList(v, max = 50) {
  if (v == null) return [];
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) throw new Error('must be a list of text');
  const out = [...new Set(v.map((x) => x.trim()).filter(Boolean))];
  if (out.length > max) throw new Error(`must have at most ${max} entries`);
  return out;
}

function int(v, lo, hi) {
  if (v == null || v === '') return null;
  if (!Number.isInteger(v) || v < lo || v > hi) throw new Error(`must be a whole number from ${lo} to ${hi}`);
  return v;
}

const RULES = {
  id: (v) => {
    if (v == null) return undefined;
    if (typeof v !== 'string' || !/^[0-9a-f-]{36}$/i.test(v)) throw new Error('must be a UUID');
    return v.toLowerCase();
  },
  title: (v) => { const s = str(v); if (!s) throw new Error('is required'); return s; },
  subtitle: (v) => str(v),
  authors: (v) => strList(v, 20),
  year: (v) => int(v, -3000, 3000),
  isbn13: (v) => {
    if (v == null || v === '') return null;
    const i = toIsbn13(v);
    if (!i) throw new Error('is not a valid ISBN');
    return i;
  },
  pages: (v) => int(v, 1, 100000),
  subjects: (v) => strList(v, 50),
  coverUrl: (v) => {
    const s = str(v, 2000);
    if (s && !/^https:\/\//.test(s)) throw new Error('must be an https URL');
    return s;
  },
  olWorkKey: (v) => str(v, 100),
  googleId: (v) => str(v, 100),
  status: (v) => {
    if (v == null) return undefined;
    if (!STATUSES.includes(v)) throw new Error(`must be one of ${STATUSES.join(', ')}`);
    return v;
  },
  rating: (v) => int(v, 1, 5),
  notes: (v) => str(v, MAX_TEXT),
  tags: (v) => strList(v, 50),
};

/** partial=true for PATCH: only the fields present are checked, title may be omitted. */
function validateBook(body, { partial = false } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'body must be a JSON object' };
  const value = {};
  for (const [field, rule] of Object.entries(RULES)) {
    if (partial && !(field in body)) continue;
    if (partial && field === 'id') continue;
    try {
      const v = rule(body[field]);
      if (v !== undefined) value[field] = v;
    } catch (e) {
      return { error: `${field} ${e.message}` };
    }
  }
  const unknown = Object.keys(body).filter((k) => !(k in RULES) && !['source', 'createdAt', 'updatedAt', 'deletedAt'].includes(k));
  if (unknown.length) return { error: `unknown field: ${unknown[0]}` };
  return { value };
}

module.exports = { validateBook };
