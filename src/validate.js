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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function timestamp(v, field, { optional = false } = {}) {
  if (v == null && optional) return null;
  if (!Number.isInteger(v) || v <= 0) throw new Error(`${field} must be a timestamp in milliseconds`);
  return v;
}

function day(v, field) {
  if (v == null || v === '') return null;
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error(`${field} must be a date like 2026-12-04`);
  const d = new Date(v + 'T00:00:00Z');
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw new Error(`${field} is not a real date`);
  return v;
}

/** A whole book row sent by the phone during sync: id and timestamps required. */
function validateSyncBook(body) {
  if (!body || typeof body !== 'object') return { error: 'book must be an object' };
  if (typeof body.id !== 'string' || !UUID.test(body.id)) return { error: 'book id must be a UUID' };
  const { value, error } = validateBook(body);
  if (error) return { error: `book ${body.id}: ${error}` };
  try {
    value.createdAt = timestamp(body.createdAt, 'createdAt');
    value.updatedAt = timestamp(body.updatedAt, 'updatedAt');
    value.deletedAt = timestamp(body.deletedAt, 'deletedAt', { optional: true });
    if (!value.status) value.status = 'want_to_read';
  } catch (e) {
    return { error: `book ${body.id}: ${e.message}` };
  }
  return { value };
}

/** One reading session (a read or re-read of a book). */
function validateRead(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'read must be an object' };
  const id = body.id;
  if (typeof id !== 'string' || !UUID.test(id)) return { error: 'read id must be a UUID' };
  if (typeof body.bookId !== 'string' || !UUID.test(body.bookId)) return { error: `read ${id}: bookId must be a UUID` };
  const allowed = ['id', 'bookId', 'startedOn', 'finishedOn', 'createdAt', 'updatedAt', 'deletedAt'];
  const unknown = Object.keys(body).find((k) => !allowed.includes(k));
  if (unknown) return { error: `read ${id}: unknown field: ${unknown}` };
  try {
    const value = {
      id: id.toLowerCase(),
      bookId: body.bookId.toLowerCase(),
      startedOn: day(body.startedOn, 'startedOn'),
      finishedOn: day(body.finishedOn, 'finishedOn'),
      createdAt: timestamp(body.createdAt, 'createdAt'),
      updatedAt: timestamp(body.updatedAt, 'updatedAt'),
      deletedAt: timestamp(body.deletedAt, 'deletedAt', { optional: true }),
    };
    if (value.startedOn && value.finishedOn && value.finishedOn < value.startedOn) throw new Error('finishedOn is before startedOn');
    return { value };
  } catch (e) {
    return { error: `read ${id}: ${e.message}` };
  }
}

module.exports = { validateBook, validateSyncBook, validateRead };
