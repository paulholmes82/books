// Talks to the Reads server. Plain TypeScript with no React Native imports,
// so it can be tested with Node (see test/api.test.ts).
//
// Through the internet (https://reads.paulholmes.xyz) every request carries the
// Cloudflare Access service token headers; on home Wi-Fi (http://192.168.x.x:8430)
// they are simply ignored by the server.

export type Status = 'want_to_read' | 'reading' | 'read' | 'abandoned';

export const STATUS_LABELS: Record<Status, string> = {
  want_to_read: 'Want to read',
  reading: 'Reading',
  read: 'Read',
  abandoned: 'Abandoned',
};

/** A book as the search/ISBN endpoints return it (not yet in the library). */
export interface FoundBook {
  title: string;
  subtitle: string | null;
  authors: string[];
  year: number | null;
  isbn13: string | null;
  pages: number | null;
  subjects: string[];
  coverUrl: string | null;
  olWorkKey: string | null;
  googleId: string | null;
  source?: string;
}

/** A book in your library. */
export interface Book extends FoundBook {
  id: string;
  status: Status;
  rating: number | null;
  notes: string | null;
  tags: string[];
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

/** One reading of a book (a re-read is another one). Dates are YYYY-MM-DD. */
export interface Read {
  id: string;
  bookId: string;
  startedOn: string | null;
  finishedOn: string | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface SyncRequest {
  since: number;
  books: Book[];
  reads: Read[];
}

export interface SyncResponse {
  cursor: number;
  books: Book[];
  reads: Read[];
  /** Phone book id → server book id, when the same book had been added twice. */
  merged: Record<string, string>;
}

export interface Prefs {
  genres: string[];
  authors: string[];
  notes: string;
}

export interface Rec {
  id: string;
  book: FoundBook;
  reason: string;
}

export interface RecsResponse {
  recs: Rec[];
  generatedAt: number | null;
  /** false when the server has no Claude API key */
  available: boolean;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

/** A book Claude recommended in the chat. */
export interface ChatBook {
  book: FoundBook;
  reason: string;
  /** Your copy's id, when you already have it. */
  inLibrary: string | null;
}

export interface ChatReply {
  reply: string;
  books: ChatBook[];
}

export interface BackupStatus {
  /** The day of the newest copy (YYYY-MM-DD) */
  last: string | null;
  count: number;
  error: string | null;
}

export interface ServerConfig {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
}

export class ApiError extends Error {
  status: number;
  body: any;
  constructor(status: number, message: string, body?: any) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

/** "reads.paulholmes.xyz/" → "https://reads.paulholmes.xyz". Local IPs default to http. */
export function normaliseBaseUrl(raw: string): string {
  let s = raw.trim().replace(/\/+$/, '');
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) {
    const local = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(s);
    s = (local ? 'http://' : 'https://') + s;
  }
  return s;
}

/** Accepts "CF-Access-Client-Id: abc.access" as well as just "abc.access". */
export function cleanTokenPart(raw: string): string {
  return raw.trim().replace(/^CF-Access-Client-(Id|Secret)\s*:\s*/i, '').trim();
}

type FetchFn = typeof fetch;

export function createApi(config: ServerConfig, fetchFn: FetchFn = fetch, timeoutMs = 15000) {
  const base = normaliseBaseUrl(config.baseUrl);

  async function request<T>(method: string, path: string, body?: unknown, timeout = timeoutMs): Promise<T> {
    if (!base) throw new ApiError(0, 'Set the server address in Settings first.');
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const clientId = cleanTokenPart(config.clientId);
    const clientSecret = cleanTokenPart(config.clientSecret);
    if (clientId && clientSecret) {
      headers['CF-Access-Client-Id'] = clientId;
      headers['CF-Access-Client-Secret'] = clientSecret;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    let res: Response;
    try {
      res = await fetchFn(base + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (e: any) {
      const why = e?.name === 'AbortError' ? 'timed out' : 'could not connect';
      throw new ApiError(0, `Server ${why}. Check your connection and the address in Settings.`);
    } finally {
      clearTimeout(timer);
    }

    // When Cloudflare Access rejects the token it answers with its login page
    // (HTML, often after a redirect), not with our JSON.
    const type = res.headers.get('content-type') || '';
    if (!type.includes('application/json')) {
      throw new ApiError(res.status === 200 ? 401 : res.status,
        'Cloudflare did not accept the service token. Check the Client ID and Secret in Settings.');
    }
    const data = await res.json();
    if (!res.ok) throw new ApiError(res.status, data?.error || `Server error ${res.status}`, data);
    return data as T;
  }

  return {
    health: () => request<{ ok: boolean }>('GET', '/api/health'),
    search: (q: string) => request<{ results: FoundBook[] }>('GET', `/api/search?q=${encodeURIComponent(q)}`).then((r) => r.results),
    byIsbn: (isbn: string) => request<{ book: FoundBook; inLibrary: Book | null }>('GET', `/api/isbn/${encodeURIComponent(isbn)}`),
    listBooks: (opts: { status?: Status; sort?: string } = {}) => {
      const qs = new URLSearchParams();
      if (opts.status) qs.set('status', opts.status);
      if (opts.sort) qs.set('sort', opts.sort);
      const q = qs.toString();
      return request<{ books: Book[] }>('GET', `/api/books${q ? '?' + q : ''}`).then((r) => r.books);
    },
    /** Adds a found book. If it's already in the library, returns that copy with existed=true. */
    addBook: async (book: FoundBook, status: Status = 'want_to_read'): Promise<{ book: Book; existed: boolean }> => {
      const { source, ...fields } = book;
      try {
        const r = await request<{ book: Book }>('POST', '/api/books', { ...fields, status });
        return { book: r.book, existed: false };
      } catch (e) {
        if (e instanceof ApiError && e.status === 409 && e.body?.book) return { book: e.body.book, existed: true };
        throw e;
      }
    },
    sync: (body: SyncRequest) => request<SyncResponse>('POST', '/api/sync', body),
    getPrefs: () => request<{ prefs: Prefs }>('GET', '/api/prefs').then((r) => r.prefs),
    setPrefs: (prefs: Prefs) => request<{ prefs: Prefs }>('PUT', '/api/prefs', prefs).then((r) => r.prefs),
    recs: () => request<RecsResponse>('GET', '/api/recs'),
    /** Claude takes a while to think: allow up to 100 s (Cloudflare's own limit). */
    refreshRecs: (hint?: string) => request<RecsResponse>('POST', '/api/recs/refresh', { hint }, 100_000),
    recFeedback: (id: string, kind: 'not_interested' | 'already_read') =>
      request<{ ok: boolean }>('POST', `/api/recs/${encodeURIComponent(id)}/feedback`, { kind }),
    chat: (messages: ChatMessage[]) => request<ChatReply>('POST', '/api/chat', { messages }, 100_000),
    backups: () => request<{ backups: BackupStatus | null }>('GET', '/api/backups').then((r) => r.backups),
    updateBook: (id: string, fields: Partial<Pick<Book, 'status' | 'rating' | 'notes' | 'tags'>>) =>
      request<{ book: Book }>('PATCH', `/api/books/${id}`, fields).then((r) => r.book),
  };
}

export type Api = ReturnType<typeof createApi>;

/** A stable key for matching search results to library books. */
export function bookKey(b: Pick<FoundBook, 'isbn13' | 'olWorkKey' | 'title' | 'authors'>): string {
  return b.olWorkKey || b.isbn13 || `${b.title}|${b.authors.join(',')}`.toLowerCase();
}
