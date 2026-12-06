const test = require('node:test');
const assert = require('node:assert/strict');
const { createLookup } = require('../src/lookup');

const OL_DUNE = {
  docs: [{
    key: '/works/OL893415W', title: 'Dune', author_name: ['Frank Herbert'], first_publish_year: 1965,
    isbn: ['0441013597', 'junk', '9780441172719'], cover_i: 11481354, number_of_pages_median: 612,
    subject: ['Science fiction', 'Dune (Imaginary place)'],
  }],
};
const GOOGLE_DUNE = {
  items: [{
    id: 'B1hSG45JCX4C',
    volumeInfo: {
      title: 'Dune', authors: ['Frank Herbert'], publishedDate: '2005-08-02', pageCount: 528,
      categories: ['Fiction'], industryIdentifiers: [{ type: 'ISBN_10', identifier: '0441013597' }],
      imageLinks: { thumbnail: 'http://books.google.com/books/content?id=B1hSG45JCX4C' },
    },
  }],
};

function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, opts) => {
    calls.push(url);
    const host = new URL(url).host;
    const r = routes[host];
    if (r instanceof Error) throw r;
    if (typeof r === 'number') return { ok: false, status: r, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => r };
  };
  fn.calls = calls;
  return fn;
}

test('search normalises Open Library results', async () => {
  const fetch = fakeFetch({ 'openlibrary.org': OL_DUNE });
  const [b] = await createLookup({ fetch }).search('dune');
  assert.deepEqual(b, {
    title: 'Dune', subtitle: null, authors: ['Frank Herbert'], year: 1965, isbn13: '9780441013593',
    pages: 612, subjects: ['Science fiction', 'Dune (Imaginary place)'],
    coverUrl: 'https://covers.openlibrary.org/b/id/11481354-M.jpg', olWorkKey: '/works/OL893415W',
    googleId: null, source: 'openlibrary',
  });
  assert.equal(fetch.calls.length, 1);
  assert.match(fetch.calls[0], /q=dune/);
});

test('falls back to Google Books when Open Library fails or is empty', async () => {
  for (const ol of [new Error('network down'), 503, { docs: [] }]) {
    const fetch = fakeFetch({ 'openlibrary.org': ol, 'www.googleapis.com': GOOGLE_DUNE });
    const [b] = await createLookup({ fetch }).search('dune');
    assert.equal(b.source, 'google');
    assert.equal(b.isbn13, '9780441013593');
    assert.equal(b.year, 2005);
    assert.match(b.coverUrl, /^https:/);
  }
});

test('when both sources fail, the first error is reported', async () => {
  const fetch = fakeFetch({ 'openlibrary.org': new Error('ol down'), 'www.googleapis.com': 500 });
  await assert.rejects(createLookup({ fetch }).search('dune'), /ol down/);
});

test('byIsbn keeps the scanned ISBN and rejects invalid ones', async () => {
  const fetch = fakeFetch({ 'openlibrary.org': OL_DUNE });
  const lookup = createLookup({ fetch });
  const b = await lookup.byIsbn('978-0-441-17271-9');
  assert.equal(b.isbn13, '9780441172719');
  assert.match(fetch.calls[0], /isbn=9780441172719/);
  await assert.rejects(lookup.byIsbn('123'), (e) => e.status === 400);
});

test('byIsbn returns null when nobody knows the book', async () => {
  const fetch = fakeFetch({ 'openlibrary.org': { docs: [] }, 'www.googleapis.com': {} });
  assert.equal(await createLookup({ fetch }).byIsbn('9780441013593'), null);
});

test('search drops summaries, study guides, box sets and repeats', () => {
  const { tidy } = require('../src/lookup');
  const b = (title, extra = {}) => ({ title, subtitle: null, authors: ['Andy Weir'], isbn13: null, olWorkKey: '/works/' + title, ...extra });
  const results = [
    b('Project Hail Mary'),
    b('The Martian / Artemis / Project Hail Mary'),
    b('SUMMARY and REVIEW : PROJECT HAIL MARY', { authors: ['Unique Summary'] }),
    b('Project Hail Mary', { subtitle: 'A Study Guide' }),
    b('The Expanse Books 1-3'),
    b('Project Hail Mary'), // same work again
    b('The Martian'),
  ];
  assert.deepEqual(tidy(results, 'project hail mary').map((x) => x.title), ['Project Hail Mary', 'The Martian']);
  assert.equal(tidy(results, 'project hail mary summary').length, 5, 'clutter kept when asked for (repeats still removed)');
});

const APPLE = {
  results: [
    { trackName: 'Street-Level Superstar: A Novel', artistName: 'Someone Else', artworkUrl100: 'https://img.example/wrong/100x100bb.jpg' },
    { trackName: 'Street-Level Superstar', artistName: 'Will Hodgkinson', artworkUrl100: 'https://img.example/9781785120213.jpg/100x100bb.jpg' },
  ],
};

test('cover: Apple Books, matched on title and author, at a larger size', async () => {
  const lookup = createLookup({ fetch: fakeFetch({ 'itunes.apple.com': APPLE }) });
  assert.equal(await lookup.cover('Street-Level Superstar', 'Will Hodgkinson'), 'https://img.example/9781785120213.jpg/600x600bb.jpg');
  assert.equal(await lookup.cover('Another Book', 'Will Hodgkinson'), null);
  const down = createLookup({ fetch: fakeFetch({ 'itunes.apple.com': new Error('down') }) });
  assert.equal(await down.cover('Street-Level Superstar', 'Will Hodgkinson'), null); // never throws
});

test('search and ISBN lookups fill a missing cover from Apple Books', async () => {
  const doc = { key: '/works/OL38128691W', title: 'Street-Level Superstar', author_name: ['Will Hodgkinson'], isbn: ['9781785120220'] };
  const fetch = fakeFetch({ 'openlibrary.org': { docs: [doc] }, 'itunes.apple.com': APPLE });
  const lookup = createLookup({ fetch });
  const [found] = await lookup.search('street-level superstar');
  assert.equal(found.coverUrl, 'https://img.example/9781785120213.jpg/600x600bb.jpg');
  assert.equal((await lookup.byIsbn('9781785120220')).coverUrl, 'https://img.example/9781785120213.jpg/600x600bb.jpg');
  // A book that already has a cover doesn't ask Apple.
  const fetch2 = fakeFetch({ 'openlibrary.org': OL_DUNE });
  await createLookup({ fetch: fetch2 }).search('dune');
  assert.ok(!fetch2.calls.some((u) => u.includes('itunes')));
});
