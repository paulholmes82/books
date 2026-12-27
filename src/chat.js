// Chat about books (milestone 6): "like Piranesi but shorter", "what should I
// read next from my list?". Claude sees your library and tastes, as it does for
// recommendations, and answers with a short reply and up to five books, each
// with a reason. Every book is looked up for its cover and details and marked if
// it's already in your library.
//
// The conversation lives on the phone, which sends it each time: nothing is
// stored here.
const { HttpError } = require('./errors');
const { looseKey } = require('./names');

const MAX_MESSAGES = 20;
const MAX_CHARS = 4000;
const MAX_BOOKS = 5;

/** The conversation, checked: alternate turns, starting and ending with yours. */
function cleanMessages(v) {
  if (!Array.isArray(v) || !v.length) throw new HttpError(400, 'messages must be a list');
  const out = v.map((m) => {
    if (!m || !['user', 'assistant'].includes(m.role) || typeof m.content !== 'string' || !m.content.trim()) {
      throw new HttpError(400, 'each message needs a role (user or assistant) and content');
    }
    return { role: m.role, content: m.content.trim().slice(0, MAX_CHARS) };
  }).slice(-MAX_MESSAGES);
  while (out.length && out[0].role !== 'user') out.shift();
  if (!out.length || out.at(-1).role !== 'user') throw new HttpError(400, 'the last message must be yours');
  return out;
}

function createChat({ db, recs, converse }) {
  async function chat(body) {
    if (!converse) throw new HttpError(503, 'Chat needs a Claude API key: add ANTHROPIC_API_KEY to the server\'s .env');
    const messages = cleanMessages(body?.messages);
    const answer = await converse({ ...recs.reader(), messages });

    const seen = new Set();
    const wanted = (Array.isArray(answer?.books) ? answer.books : []).filter((b) => {
      if (!b?.title || !b?.author) return false;
      const k = looseKey(b.title, [b.author]);
      return !seen.has(k) && seen.add(k);
    }).slice(0, MAX_BOOKS);

    const mine = new Map(db.listBooks().map((b) => [looseKey(b.title, b.authors), b]));
    const books = await Promise.all(wanted.map(async (b) => {
      const reason = String(b.reason ?? '').slice(0, 600);
      // One of yours: use your copy (your cover, your edition) and skip the lookup.
      const own = mine.get(looseKey(b.title, [b.author]));
      if (own) return { book: own, reason, inLibrary: own.id };
      const book = await recs.resolve(b);
      const copy = db.findDuplicate(book) ?? mine.get(looseKey(book.title, book.authors));
      return { book: copy ?? book, reason, inLibrary: copy?.id ?? null };
    }));

    const reply = String(answer?.reply ?? '').trim();
    if (!reply && !books.length) throw new HttpError(502, 'Claude gave an empty answer, try again');
    return { reply, books };
  }

  return { chat, available: !!converse };
}

module.exports = { createChat };
