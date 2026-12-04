// ISBN helpers. Barcodes on books are EAN-13 (an ISBN-13); older books and
// some APIs still use ISBN-10, so we accept both and store ISBN-13.

/** Strip spaces/hyphens and upper-case a trailing X. Returns null if it isn't ISBN-shaped. */
function clean(raw) {
  if (raw == null) return null;
  const s = String(raw).replace(/[\s-]/g, '').toUpperCase();
  return /^\d{9}[\dX]$/.test(s) || /^\d{13}$/.test(s) ? s : null;
}

function validIsbn10(s) {
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const c = s[i];
    const v = c === 'X' ? (i === 9 ? 10 : NaN) : Number(c);
    if (Number.isNaN(v)) return false;
    sum += v * (10 - i);
  }
  return sum % 11 === 0;
}

function validIsbn13(s) {
  if (!/^97[89]/.test(s)) return false; // book barcodes only (978/979 "Bookland")
  let sum = 0;
  for (let i = 0; i < 13; i++) sum += Number(s[i]) * (i % 2 ? 3 : 1);
  return sum % 10 === 0;
}

function isbn10to13(s) {
  const core = '978' + s.slice(0, 9);
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(core[i]) * (i % 2 ? 3 : 1);
  return core + ((10 - (sum % 10)) % 10);
}

/** Any ISBN-10 or ISBN-13 → valid ISBN-13, or null if invalid. */
function toIsbn13(raw) {
  const s = clean(raw);
  if (!s) return null;
  if (s.length === 10) return validIsbn10(s) ? isbn10to13(s) : null;
  return validIsbn13(s) ? s : null;
}

module.exports = { toIsbn13 };
