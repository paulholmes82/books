// Book barcodes are EAN-13 numbers starting 978 or 979 (the ISBN-13).
// Other EAN-13s (a price code, a cereal box) are ignored by the scanner.
export function bookIsbnFromBarcode(data: string): string | null {
  const digits = data.replace(/\D/g, '');
  if (digits.length !== 13 || !/^97[89]/.test(digits)) return null;
  return check13(digits.slice(0, 12)) === digits[12] ? digits : null;
}

function check13(first12: string): string {
  const sum = [...first12].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
  return String((10 - (sum % 10)) % 10);
}

/** A typed ISBN (10 or 13 digits, any spacing) as an ISBN-13, or null if it isn't one. Same rule as the server's. */
export function toIsbn13(raw: string): string | null {
  const s = raw.replace(/[\s-]/g, '').toUpperCase();
  if (/^\d{13}$/.test(s)) return bookIsbnFromBarcode(s);
  if (!/^\d{9}[\dX]$/.test(s)) return null;
  const sum = [...s].reduce((t, d, i) => t + (d === 'X' ? 10 : Number(d)) * (10 - i), 0);
  if (sum % 11) return null;
  const first12 = '978' + s.slice(0, 9);
  return first12 + check13(first12);
}
