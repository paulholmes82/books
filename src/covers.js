// Fills in covers for library books that don't have one (e.g. Open Library
// had no picture), using Apple Books. Runs at start-up and after the phone
// syncs; a found cover syncs back to the phone like any other change.
// Books with no cover anywhere are tried again only after a restart.
function createCoverFiller({ db, lookup, log = console }) {
  const tried = new Set();
  let running = null;

  const missing = () => db.raw.prepare('SELECT id FROM books WHERE deleted_at IS NULL AND cover_url IS NULL').all()
    .filter((r) => !tried.has(r.id)).map((r) => db.getBook(r.id));

  async function fill() {
    let found = 0;
    let looked = 0;
    // Until none are left: books can arrive (from a sync) while we look.
    for (let books = missing(); books.length; books = missing()) {
      for (const b of books) {
        tried.add(b.id);
        looked++;
        const url = await lookup.cover(b.title, b.authors[0]);
        if (url && db.setFoundCover(b.id, url)) found++;
      }
    }
    if (found) log.info?.(`covers: found ${found} of ${looked} missing`);
    return found;
  }

  /** Start a fill unless one is already running. Never throws. */
  return function fillSoon() {
    if (!running) running = fill().catch((e) => { log.error?.(`covers: ${e.message}`); return 0; }).finally(() => { running = null; });
    return running;
  };
}

module.exports = { createCoverFiller };
