// The reading stats, on a small library where every number can be checked by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStats, genresOf, samePointLastYear, statsFor } from '../src/lib/stats.ts';

let n = 0;
const book = (id, extra = {}) => ({ id, title: id, authors: ['Writer'], pages: 100, rating: null, subjects: [], tags: [], status: 'read', ...extra });
const read = (bookId, startedOn, finishedOn) => ({ id: `r${++n}`, bookId, startedOn, finishedOn, createdAt: n, updatedAt: n, deletedAt: null });

const books = [
  book('dune', { pages: 600, rating: 5, authors: ['Frank Herbert'], subjects: ['Science fiction'] }),
  book('emma', { pages: 450, rating: 3, subjects: ['Classics'] }),
  book('short', { pages: 90, rating: 5, tags: ['sci-fi'], authors: ['Frank Herbert'] }),
  book('nopages', { pages: null }),
  book('undated'),
  book('now', { status: 'reading' }),
];
const reads = [
  read('dune', '2025-01-01', '2025-01-20'),
  read('emma', null, '2025-12-31'),
  read('dune', '2026-03-01', '2026-03-10'), // a re-read
  read('short', '2026-03-12', '2026-03-12'),
  read('nopages', '2026-05-02', '2026-05-01'), // dates the wrong way round
  read('now', '2026-12-01', null),
  read('deleted-book', null, '2026-01-01'),
];
const stats = buildStats({ books, reads });

test('years count finishes, re-reads included, and leave out unfinished and undated', () => {
  assert.deepEqual(stats.years, [{ year: 2026, count: 3, pages: 690 }, { year: 2025, count: 2, pages: 1050 }]);
  assert.equal(stats.undated, 1);
});

test('one year', () => {
  const y = statsFor(stats, 2026);
  assert.equal(y.count, 3);
  assert.equal(y.rereads, 1);
  assert.equal(y.pages, 690);
  assert.equal(y.withPages, 2);
  assert.deepEqual(y.byMonth, [0, 0, 2, 0, 1, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(y.averageRating, 5);
  assert.deepEqual(y.topBooks.map((b) => b.id), ['dune', 'short']);
  assert.equal(y.longest.id, 'dune');
  assert.equal(y.shortest.id, 'short');
  assert.deepEqual([y.quickest.book.id, y.quickest.days], ['short', 1]);
  assert.deepEqual(y.authors[0], { name: 'Frank Herbert', count: 2 });
  assert.deepEqual(y.genres, [{ name: 'Science fiction', count: 2 }]);
});

test('all years count a re-read twice, but its rating once', () => {
  const all = statsFor(stats, null);
  assert.equal(all.count, 5);
  assert.deepEqual(all.ratings, [0, 0, 1, 0, 2]);
  assert.equal(all.averageRating.toFixed(2), '4.33');
});

test('the same point last year, and an empty year', () => {
  assert.equal(samePointLastYear(stats, '2026-12-27'), 1);
  assert.equal(samePointLastYear(stats, '2026-12-31'), 2);
  const none = statsFor(stats, 2020);
  assert.deepEqual([none.count, none.averageRating, none.longest, none.quickest], [0, null, null, null]);
  assert.deepEqual(buildStats({ books: [], reads: [] }).years, []);
});

test('genres from Open Library\'s jumble', () => {
  const g = (...subjects) => genresOf({ subjects, tags: [] });
  assert.deepEqual(g('Fiction, science fiction, general'), ['Science fiction']);
  assert.deepEqual(g('Detective and mystery stories', 'Fiction, thrillers'), ['Crime & mystery', 'Thriller']);
  assert.deepEqual(g('History and criticism', 'English literature, history and criticism'), []);
  assert.deepEqual(g('World War, 1939-1945', 'History'), ['History']);
  assert.deepEqual(g('nyt:trade-fiction=2020', 'Open Library Staff Picks'), []);
});
