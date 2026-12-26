const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../src/db');
const { createCoverFiller } = require('../src/covers');

test('fills missing covers once, and the change gets a new revision for sync', async () => {
  const db = openDb(':memory:');
  const a = db.createBook({ title: 'Street-Level Superstar', authors: ['Will Hodgkinson'] });
  const b = db.createBook({ title: 'Nowhere Book', authors: ['Nobody'] });
  const c = db.createBook({ title: 'Dune', authors: ['Frank Herbert'], coverUrl: 'https://covers/dune.jpg' });
  const asked = [];
  const lookup = { cover: async (title) => { asked.push(title); return title === 'Street-Level Superstar' ? 'https://img/ssl.jpg' : null; } };
  const revBefore = db.raw.prepare('SELECT rev FROM books WHERE id = ?').get(a.id).rev;
  const fill = createCoverFiller({ db, lookup, log: {} });

  assert.equal(await fill(), 1);
  assert.equal(db.getBook(a.id).coverUrl, 'https://img/ssl.jpg');
  assert.equal(db.getBook(b.id).coverUrl, null);
  assert.equal(db.getBook(c.id).coverUrl, 'https://covers/dune.jpg');
  assert.ok(db.raw.prepare('SELECT rev FROM books WHERE id = ?').get(a.id).rev > revBefore);
  assert.deepEqual(asked.sort(), ['Nowhere Book', 'Street-Level Superstar']);

  await fill(); // books already tried aren't asked again
  assert.equal(asked.length, 2);
});

test('a book added while covers are being looked up gets its turn too', async () => {
  const db = openDb(':memory:');
  db.createBook({ title: 'First', authors: ['A'] });
  let fill;
  const lookup = {
    cover: async (title) => {
      await null; // the network takes a moment
      if (title === 'First') { db.createBook({ title: 'Second', authors: ['B'] }); fill(); } // a sync arrives meanwhile
      return `https://img/${title}.jpg`;
    },
  };
  fill = createCoverFiller({ db, lookup, log: {} });
  assert.equal(await fill(), 2);
  assert.deepEqual(db.listBooks({ sort: 'title' }).map((b) => b.coverUrl), ['https://img/First.jpg', 'https://img/Second.jpg']);
});
