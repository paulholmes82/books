const test = require('node:test');
const assert = require('node:assert/strict');
const { toIsbn13 } = require('../src/isbn');

test('valid ISBN-13 passes through, hyphens and spaces removed', () => {
  assert.equal(toIsbn13('978-0-441-01359-3'), '9780441013593');
  assert.equal(toIsbn13(' 9780441013593 '), '9780441013593');
});

test('ISBN-10 converts to ISBN-13', () => {
  assert.equal(toIsbn13('0441013597'), '9780441013593');
  assert.equal(toIsbn13('080442957X'), '9780804429573'); // check digit X
});

test('bad checksums, non-book EANs and junk are rejected', () => {
  assert.equal(toIsbn13('9780441013594'), null);
  assert.equal(toIsbn13('0441013598'), null);
  assert.equal(toIsbn13('5012345678900'), null); // valid EAN-13 but not a book
  assert.equal(toIsbn13('hello'), null);
  assert.equal(toIsbn13(null), null);
  assert.equal(toIsbn13('X441013597'), null);
});
