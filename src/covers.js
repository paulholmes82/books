// Fills in covers for library books that don't have one (e.g. Open Library
// had no picture), using Apple Books. Runs at start-up and after the phone
// syncs; a found cover syncs back to the phone like any other change.
// Books with no cover anywhere are tried again only after a restart.
function createCoverFiller({ db, lookup, log = console }) {
  const tried = new Set();
  let running = null;

  async function fill() {
    const books = db.raw.prepare('SELECT id FROM books WHERE deleted_at IS NULL AND cover_url IS NULL').all()
      .map((r) => db.getBook(r.id)).filter((b) => b && !tried.has(b.id));
    let found = 0;
    for (const b of books) {
      tried.add(b.id);
      const url = await lookup.cover(b.title, b.authors[0]);
      // Check again: the book may have changed while we looked.
      const now = db.getBook(b.id);
      if (url && now && !now.deletedAt && !now.coverUrl) {
        db.updateBook(b.id, { coverUrl: url });
        found++;
      }
    }
    if (found) log.info?.(`covers: found ${found} of ${books.length} missing`);
    return found;
  }

  /** Start a fill unless one is already running. Never throws. */
  return function fillSoon() {
    if (!running) running = fill().catch((e) => { log.error?.(`covers: ${e.message}`); return 0; }).finally(() => { running = null; });
    return running;
  };
}

module.exports = { createCoverFiller };
