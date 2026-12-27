// Nightly safety copies of the database.
//
// The Mac's backup jobs copy this folder every night, but copying a database
// file while the server is using it can miss the newest changes (they sit in a
// separate -wal file) or catch it half-written. So the server writes its own
// complete copy, checks it opens, and leaves it for those jobs to pick up:
//   data/backups/books-2026-12-27.db
//
// One copy a day, made at the first check after midnight, so it's ready before
// the backup jobs run (from 1:30 am). Older copies are cleared out.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const KEEP = 14; // days
const CHECK_MS = 10 * 60_000;
const NAME = /^books-(\d{4}-\d{2}-\d{2})\.db$/;

/** The date where the server is, as YYYY-MM-DD. */
function day(ms) {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function createBackups({ db, dir, keep = KEEP, now = () => Date.now(), log = console }) {
  let error = null;
  let timer = null;

  const files = () => {
    let names;
    try { names = fs.readdirSync(dir); } catch { return []; }
    return names.filter((n) => NAME.test(n)).sort(); // the date sorts as text
  };

  /** Throws unless the copy opens, is undamaged, and has every book and reading. */
  function check(file) {
    const copy = new DatabaseSync(file, { readOnly: true });
    try {
      const ok = copy.prepare('PRAGMA integrity_check').get().integrity_check;
      if (ok !== 'ok') throw new Error(`the copy is damaged: ${ok}`);
      for (const table of ['books', 'reads']) {
        const count = (d) => d.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
        if (count(copy) !== count(db.raw)) throw new Error(`the copy is missing ${table}`);
      }
    } finally {
      copy.close();
    }
  }

  /** Makes today's copy if there isn't one. Returns its path, or null if there was nothing to do or it failed. */
  function run() {
    const name = `books-${day(now())}.db`;
    if (files().includes(name)) return null;
    const file = path.join(dir, name);
    const part = `${file}.part`;
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.rmSync(part, { force: true }); // left by a copy that was cut short
      db.raw.prepare('VACUUM INTO ?').run(part);
      check(part);
      fs.renameSync(part, file); // a file with the final name is always complete
      for (const old of files().slice(0, -keep)) fs.rmSync(path.join(dir, old), { force: true });
      error = null;
      log.info?.(`backup: ${file}`);
      return file;
    } catch (e) {
      error = e.message;
      log.error(`backup failed: ${e.message}`);
      try { fs.rmSync(part, { force: true }); } catch { /* the next run tries again */ }
      return null;
    }
  }

  return {
    run,
    start() {
      run();
      timer = setInterval(run, CHECK_MS);
      timer.unref();
    },
    stop() { clearInterval(timer); },
    status() {
      const all = files();
      return { last: all.length ? NAME.exec(all.at(-1))[1] : null, count: all.length, error };
    },
  };
}

module.exports = { createBackups };
