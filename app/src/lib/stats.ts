// Reading stats, worked out from your books and reading dates.
//
// A finished reading counts in the year it was finished, so a re-read counts
// again (and its pages do too). Books marked Read with no finish date can't be
// put in a year: they're counted apart. No React Native imports (tested with Node).
import type { Book, Read } from './api';

export interface Finish {
  book: Book;
  on: string;
  startedOn: string | null;
  /** Not the first time you finished it */
  reread: boolean;
}

export interface YearStats {
  finishes: Finish[];
  count: number;
  rereads: number;
  pages: number;
  /** How many of the finishes have a page count: `pages` covers only these */
  withPages: number;
  byMonth: number[];
  averageRating: number | null;
  /** How many different books got 1, 2, 3, 4 and 5 stars */
  ratings: number[];
  topBooks: Book[];
  genres: { name: string; count: number }[];
  authors: { name: string; count: number }[];
  longest: Book | null;
  shortest: Book | null;
  quickest: { book: Book; days: number } | null;
}

export interface Stats {
  /** Years with a finished book, newest first */
  years: { year: number; count: number; pages: number }[];
  undated: number;
  finishes: Finish[];
}

// Open Library's subjects are a jumble ("Fiction, science fiction, general",
// "nyt:trade-fiction"), so look for the genres people actually use.
const GENRES: [string, RegExp][] = [
  ['Science fiction', /\bscience[- ]fiction\b|\bsci-?fi\b|\bdystopia|\bspace opera\b/],
  ['Fantasy', /\bfantasy\b|\bmagic\b|\bwizards?\b/],
  ['Crime & mystery', /\bcrime\b|\bmystery\b|\bdetectives?\b|\bmurder\b/],
  ['Thriller', /\bthrillers?\b|\bsuspense\b|\bespionage\b|\bspy\b/],
  ['Horror', /\bhorror\b|\bghost stories\b/],
  ['Romance', /\bromance\b|\blove stories\b/],
  ['Historical fiction', /\bhistorical fiction\b|\bfiction, historical\b/],
  ['Classics', /\bclassics?\b|\bclassic literature\b/],
  ['Humour', /\bhumou?r(ous)?\b|\bcomedy\b/],
  ['Short stories', /\bshort stories\b/],
  ['Biography & memoir', /\bbiograph(y|ies)\b|\bautobiograph|\bmemoirs?\b/],
  ['History', /(?<!literary )\bhistory\b(?!,? and criticism)/],
  ['Science & nature', /\bscience\b(?![- ]fiction)|\bnature\b|\bphysics\b|\bbiology\b|\bnatural history\b/],
  ['Psychology', /\bpsychology\b/],
  ['Philosophy', /\bphilosophy\b/],
  ['Politics & society', /\bpolitic(s|al science)\b|\bsociology\b|\bsocial science\b/],
  ['Business', /\bbusiness\b|\beconomics\b|\bmanagement\b/],
  ['Sport', /\bsports?\b|\brunning\b|\bfootball\b|\bcycling\b/],
  ['Travel', /\btravel\b/],
  ['Graphic novels', /\bgraphic novels?\b|\bcomic books\b/],
];

/** A book's genres, from its subjects and your own tags. */
export function genresOf(b: Pick<Book, 'subjects' | 'tags'>): string[] {
  const words = [...b.subjects, ...b.tags].map((s) => s.toLowerCase());
  return GENRES.filter(([, re]) => words.some((w) => re.test(w))).map(([name]) => name);
}

export function buildStats({ books, reads }: { books: Book[]; reads: Read[] }): Stats {
  const byId = new Map(books.map((b) => [b.id, b]));
  const done = reads
    .filter((r) => r.finishedOn && byId.has(r.bookId))
    .sort((a, b) => a.finishedOn!.localeCompare(b.finishedOn!) || a.createdAt - b.createdAt);
  const seen = new Set<string>();
  const finishes = done.map((r): Finish => {
    const reread = seen.has(r.bookId);
    seen.add(r.bookId);
    return { book: byId.get(r.bookId)!, on: r.finishedOn!, startedOn: r.startedOn, reread };
  });
  const years = new Map<number, { year: number; count: number; pages: number }>();
  for (const f of finishes) {
    const year = Number(f.on.slice(0, 4));
    const y = years.get(year) ?? { year, count: 0, pages: 0 };
    y.count++;
    y.pages += f.book.pages ?? 0;
    years.set(year, y);
  }
  return {
    finishes,
    years: [...years.values()].sort((a, b) => b.year - a.year),
    undated: books.filter((b) => b.status === 'read' && !seen.has(b.id)).length,
  };
}

function top(names: string[]): { name: string; count: number }[] {
  const n = new Map<string, number>();
  for (const x of names) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** Days from start to finish, counting both. */
function daysToRead(f: Finish): number | null {
  if (!f.startedOn || f.startedOn > f.on) return null;
  return Math.round((Date.parse(f.on) - Date.parse(f.startedOn)) / 864e5) + 1;
}

/** One year, or all time when `year` is null. */
export function statsFor(stats: Stats, year: number | null): YearStats {
  const finishes = year === null ? stats.finishes : stats.finishes.filter((f) => f.on.startsWith(`${year}-`));
  const books = [...new Map(finishes.map((f) => [f.book.id, f.book])).values()];
  const paged = books.filter((b) => b.pages).sort((a, b) => b.pages! - a.pages!);
  const rated = books.filter((b) => b.rating);
  const timed = finishes.flatMap((f) => { const days = daysToRead(f); return days ? [{ book: f.book, days }] : []; })
    .sort((a, b) => a.days - b.days || (b.book.pages ?? 0) - (a.book.pages ?? 0));
  const byMonth = Array(12).fill(0);
  for (const f of finishes) byMonth[Number(f.on.slice(5, 7)) - 1]++;
  return {
    finishes,
    count: finishes.length,
    rereads: finishes.filter((f) => f.reread).length,
    pages: finishes.reduce((t, f) => t + (f.book.pages ?? 0), 0),
    withPages: finishes.filter((f) => f.book.pages).length,
    byMonth,
    averageRating: rated.length ? rated.reduce((t, b) => t + b.rating!, 0) / rated.length : null,
    ratings: [1, 2, 3, 4, 5].map((n) => rated.filter((b) => b.rating === n).length),
    topBooks: rated.filter((b) => b.rating === 5),
    genres: top(books.flatMap(genresOf)),
    authors: top(books.flatMap((b) => b.authors.slice(0, 1))),
    longest: paged[0] ?? null,
    shortest: paged.length > 1 ? paged[paged.length - 1] : null,
    quickest: timed[0] ?? null,
  };
}

/** How many books you'd finished by the same day last year, for comparing a year still going. */
export function samePointLastYear(stats: Stats, today: string): number {
  const last = Number(today.slice(0, 4)) - 1;
  return stats.finishes.filter((f) => f.on.startsWith(`${last}-`) && f.on.slice(5) <= today.slice(5)).length;
}
