// The form for adding a book by hand or correcting one. The limits match the
// server's (src/validate.js): a book it refuses would hold up every later sync.
import { toIsbn13 } from './isbn.ts';

export interface BookForm {
  title: string;
  /** Separated by commas */
  authors: string;
  year: string;
  pages: string;
  isbn: string;
}

export const EMPTY_FORM: BookForm = { title: '', authors: '', year: '', pages: '', isbn: '' };

export interface BookFields {
  title: string;
  authors: string[];
  year: number | null;
  pages: number | null;
  isbn13: string | null;
}

export type FormErrors = Partial<Record<keyof BookForm, string>>;

function whole(raw: string, lo: number, hi: number): number | null | undefined {
  const s = raw.trim();
  if (!s) return null;
  if (!/^-?\d+$/.test(s)) return undefined;
  const n = Number(s);
  return n >= lo && n <= hi ? n : undefined;
}

export function readForm(f: BookForm): { fields: BookFields; errors: null } | { fields: null; errors: FormErrors } {
  const errors: FormErrors = {};
  const title = f.title.trim();
  if (!title) errors.title = 'Give the book a title.';
  else if (title.length > 500) errors.title = 'That title is too long.';
  const authors = [...new Set(f.authors.split(',').map((a) => a.trim()).filter(Boolean))];
  if (authors.length > 20) errors.authors = 'At most 20 authors.';
  const year = whole(f.year, -3000, 3000);
  if (year === undefined) errors.year = 'A year, like 1965.';
  const pages = whole(f.pages, 1, 100000);
  if (pages === undefined) errors.pages = 'A number of pages.';
  const isbn13 = f.isbn.trim() ? toIsbn13(f.isbn) : null;
  if (f.isbn.trim() && !isbn13) errors.isbn = 'That isn\'t a valid ISBN. Check the digits, or leave it empty.';
  if (Object.keys(errors).length) return { fields: null, errors };
  return { fields: { title, authors, year: year ?? null, pages: pages ?? null, isbn13 }, errors: null };
}

export function toForm(b: BookFields): BookForm {
  return { title: b.title, authors: b.authors.join(', '), year: b.year?.toString() ?? '', pages: b.pages?.toString() ?? '', isbn: b.isbn13 ?? '' };
}
