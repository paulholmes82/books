// Book barcodes are EAN-13 numbers starting 978 or 979 (the ISBN-13).
// Other EAN-13s (a price code, a cereal box) are ignored by the scanner.
export function bookIsbnFromBarcode(data: string): string | null {
  const digits = data.replace(/\D/g, '');
  if (digits.length !== 13 || !/^97[89]/.test(digits)) return null;
  const sum = [...digits.slice(0, 12)].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === Number(digits[12]) ? digits : null;
}
