# Reads

A personal book tracker and recommender: an Android app backed by a small
server that runs in Docker on the Mac Mini.

```
Android app (Expo / React Native, in app/)
   │  HTTPS via Cloudflare Tunnel + Access (service token)
   ▼
reads.paulholmes.xyz → Mac Mini, Docker
   └─ this server (Node 22, no dependencies)
        ├─ SQLite database (./data/books.db)
        ├─ Open Library → Google Books: book details, covers, ISBN lookup
        └─ Claude (recommendations, chat) + Groq (small jobs)   ← milestones 5–6
```

## Requirements (agreed)

Personal use only, Android, data on the Mac Mini, AI budget of a few $/month.

**Must have (v1)**
1. Add a book by searching title/author, or by scanning its barcode
2. Status: want to read / reading / read / abandoned
3. Whole-star rating (1–5), start/finish dates (re-reads allowed), notes, tags
4. Library: filter by status or tag, sort, search
5. Log books offline on the phone; sync when back online
6. Recommendations from ratings, history and chosen genres/authors, never repeating a book already logged
7. AI chat recommendations ("like X but shorter"), each saying *why it suits me*
8. One tap to add a recommendation to Want to Read
9. "Not interested" / "already read" feedback that improves later suggestions

**Should have (v1.1):** reading stats (books per year, ratings, genres, pages).

**Not now:** sharing/social, iPhone, Goodreads import, goals, reminders,
buy/library links, Audiobookshelf/Calibre-Web/Readarr integrations.

## Milestones

| # | Milestone | State |
|---|-----------|-------|
| 1 | Server: Docker, database, book search, ISBN lookup, library API, Access check | **done** |
| 2 | Android app skeleton: talks to the server, search and add | **done** (app/) |
| 3 | Library screens: status, ratings, dates, notes, tags, filters; offline + sync | **done** |
| 4 | Barcode scanning | next |
| 5 | Preferences + recommendations with reasons and feedback (Claude) | |
| 6 | AI chat | |
| 7 | Polish, nightly database backup, install the APK | |
| 8 | Reading stats (v1.1) | |

## API

| Method | Path | What it does |
|--------|------|--------------|
| GET | `/api/health` | Is the server up? |
| GET | `/api/search?q=dune&limit=20` | Find books by title/author |
| GET | `/api/isbn/9780441013593` | Look up a barcode; also says if it's already in your library |
| GET | `/api/books?status=read&tag=sci-fi&sort=rating` | Your library (`sort`: updated, added, title, rating) |
| POST | `/api/books` | Add a book (409 with the existing book if it's already there) |
| GET | `/api/books/:id` | One book |
| PATCH | `/api/books/:id` | Change any fields, e.g. `{"status":"read","rating":5}` |
| DELETE | `/api/books/:id` | Remove a book |
| POST | `/api/sync` | The phone's two-way sync (below) |

A book looks like:

```json
{
  "id": "uuid", "title": "Dune", "subtitle": null, "authors": ["Frank Herbert"],
  "year": 1965, "isbn13": "9780441013593", "pages": 612, "subjects": ["Science fiction"],
  "coverUrl": "https://covers.openlibrary.org/b/id/11481354-M.jpg",
  "olWorkKey": "/works/OL893415W", "googleId": null,
  "status": "read", "rating": 5, "notes": "...", "tags": ["sci-fi"],
  "createdAt": 1764849600000, "updatedAt": 1764849600000, "deletedAt": null
}
```

The phone may send its own `id` (a UUID) when adding a book, so books created
offline keep the same id after syncing.

## Offline and sync

The phone keeps its own copy of the library (SQLite) and every screen works
from it, so adding, rating and editing work without signal. Changed rows are
marked *dirty* and sent with `POST /api/sync`:

```json
{ "since": 41, "books": [ ...changed books... ], "reads": [ ...changed readings... ] }
```

The server applies them (the newest `updatedAt` wins), then returns every row
with a revision above `since`, plus the new `cursor`. Each server write takes
the next number from one counter, so nothing depends on the phone's clock
matching the server's. If the same book was added twice (same ISBN or Open
Library work), the server keeps one, returns the other as deleted, moves its
readings across and reports it in `merged`.

The phone syncs on start, when it comes back to the screen, 1.5 s after an
edit, every minute while changes are waiting, and on pull-to-refresh.

## Running it

```sh
npm test                 # 21 tests, no network needed
npm run dev              # local server on :8430 with ./data/dev.db

cp .env.example .env     # on the Mac Mini (~/docker/reads), then edit
docker compose up -d --build
curl http://localhost:8430/api/health
```

## Cloudflare setup (reads.paulholmes.xyz)

The same pattern as The Long Run:

1. **Tunnel:** in Cloudflare Zero Trust → Networks → Tunnels, add a public
   hostname `reads.paulholmes.xyz` → `http://host.docker.internal:8430`
   (or whatever address your other services use).
2. **Access app:** Access → Applications → add a self-hosted app for
   `reads.paulholmes.xyz`. Copy its *Application Audience (AUD) tag* into
   `ACCESS_AUD`, and your team domain into `ACCESS_TEAM_DOMAIN`.
3. **Service token for the phone:** Access → Service Auth → create a service
   token, and add a policy to the app with action **Service Auth** that allows
   it. The Android app sends it as `CF-Access-Client-Id` /
   `CF-Access-Client-Secret` headers. Keep the secret out of git.

The server checks the Access token itself as a second lock: if the Access app
were ever removed, requests through the tunnel are refused rather than served.
Requests on the home network (e.g. `http://192.168.x.x:8430`) are not checked.

## The Android app (app/)

Expo SDK 58 (React Native, TypeScript), with Expo Router: every file in
`app/src/app/` is a screen. The phone keeps the server address and the
Cloudflare service token in encrypted storage (Settings tab), never in git.

```sh
cd app
npm install
npm test            # connection tests (plain Node, no phone needed)
npm run typecheck

```

**APKs are built by GitHub Actions** (`.github/workflows/android.yml`) on every
push to `main` that touches the app or server code, or by hand from the Actions
tab. Each build runs all tests, checks the APK is signed with the Reads key, and
publishes it on the repo's **Releases** page: open that on the phone and tap the
`.apk` to install or update. (The Mac Mini's 8 GB is too tight to build while
the media stack is running.)

To build locally instead (needs plenty of free memory):

```sh
export JAVA_HOME=/opt/homebrew/opt/openjdk@17
export ANDROID_HOME=/opt/homebrew/share/android-commandlinetools
npm run build:apk   # → android/app/build/outputs/apk/release/app-release.apk
```

Release builds are signed with the key named in `~/.gradle/gradle.properties`
(`READS_KEYSTORE`, `READS_KEYSTORE_PASSWORD`, `READS_KEY_ALIAS`,
`READS_KEY_PASSWORD`); see `app/plugins/with-reads-android.js`. **Back up the
keystore file and its passwords**: an update signed with a different key won't
install over the app. Builds are 64-bit ARM only. GitHub Actions gets the same
key from the repo secrets `READS_KEYSTORE_BASE64`, `READS_KEYSTORE_PASSWORD`
and `READS_KEY_PASSWORD`.

The `android/` folder is generated by `expo prebuild` and not committed: change
native settings in `app.json` instead.
