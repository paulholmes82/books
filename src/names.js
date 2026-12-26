// Titles and authors reduced to what matters for matching the same book across
// sources and editions. Letters of any alphabet count; accents don't.
const fold = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** "The Martian: A Novel" → "martian" */
function plainTitle(title) {
  return fold(title).split(/[:(]/)[0].replace(/^(the|a|an) /, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** "Gabriel García Márquez" → "marquez" */
function surname(author) {
  return fold(author).split(/\s+/).pop().replace(/[^\p{L}\p{N}]/gu, '');
}

/** "The Martian" by "Andy Weir" → "martian|weir" */
function looseKey(title, authors) {
  return `${plainTitle(title)}|${surname(authors?.[0])}`;
}

module.exports = { plainTitle, surname, looseKey };
