// The nightly copies: complete (including changes still in the -wal file),
// once a day, old ones cleared, and never a half-written one.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { openDb } = require('../src/db');
const { createBackups } = require('../src/backup');

const quiet = { info() {}, error() {} };
const at = (d) => new Date(`${d}T00:05:00`).getTime(); // just after midnight where the server is

function setup(t, start = '2026-12-27', extra = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'reads-backup-'));
  const db = openDb(path.join(root, 'books.db'));
  const clock = { t: at(start) };
  const dir = path.join(root, 'backups');
  const backups = createBackups({ db, dir, now: () => clock.t, log: quiet, ...extra });
  t.after(() => { db.close(); fs.rmSync(root, { recursive: true, force: true }); });
  return { root, db, clock, dir, backups };
}

test('a copy holds everything, even changes the main file does not have yet', (t) => {
  const { root, db, backups } = setup(t);
  db.raw.exec('PRAGMA wal_autocheckpoint = 0'); // keep new rows in the -wal file, as on a quiet day
  db.createBook({ title: 'Dune', authors: ['Frank Herbert'] });

  // Why this exists: copying the main file alone, as the Mac's local backup does, loses that book.
  const naive = path.join(root, 'naive.db');
  fs.copyFileSync(path.join(root, 'books.db'), naive);
  const lost = new DatabaseSync(naive);
  assert.throws(() => assert.equal(lost.prepare('SELECT COUNT(*) AS n FROM books').get().n, 1));
  lost.close();

  const file = backups.run();
  assert.equal(path.basename(file), 'books-2026-12-27.db');
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['books-2026-12-27.db'], 'one self-contained file');

  const restored = openDb(file); // restoring is just using the file as the database
  assert.equal(restored.listBooks()[0].title, 'Dune');
  restored.close();
});

test('one copy a day; the newest 14 are kept; other files are left alone', (t) => {
  const { clock, dir, backups } = setup(t, '2026-12-01');
  assert.ok(backups.run());
  assert.equal(backups.run(), null, 'already done today');
  fs.writeFileSync(path.join(dir, 'my-own-copy.db'), 'keep me');
  for (let d = 2; d <= 20; d++) {
    clock.t = at(`2026-12-${String(d).padStart(2, '0')}`);
    assert.ok(backups.run());
  }
  const kept = fs.readdirSync(dir).filter((f) => f.startsWith('books-')).sort();
  assert.equal(kept.length, 14);
  assert.equal(kept[0], 'books-2026-12-07.db');
  assert.equal(kept.at(-1), 'books-2026-12-20.db');
  assert.ok(fs.existsSync(path.join(dir, 'my-own-copy.db')));
  assert.deepEqual(backups.status(), { last: '2026-12-20', count: 14, error: null });
});

test('a copy that was cut short is replaced, not trusted', (t) => {
  const { dir, backups } = setup(t);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'books-2026-12-27.db.part'), 'half a file');
  assert.equal(backups.status().last, null);
  assert.ok(backups.run());
  assert.deepEqual(fs.readdirSync(dir), ['books-2026-12-27.db']);
});

test('a failure is reported, keeps the older copies, and is tried again', (t) => {
  const { root, clock, dir, backups } = setup(t);
  assert.ok(backups.run());
  clock.t = at('2026-12-28');
  fs.renameSync(dir, `${dir}-away`);
  fs.writeFileSync(dir, 'a file where the folder should be');
  assert.equal(backups.run(), null);
  assert.ok(backups.status().error);
  fs.rmSync(dir);
  fs.renameSync(path.join(root, 'backups-away'), dir);
  assert.ok(backups.run(), 'works once the problem is gone');
  assert.deepEqual(backups.status(), { last: '2026-12-28', count: 2, error: null });
});
