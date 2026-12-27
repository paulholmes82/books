// Entry point: reads settings from the environment and starts the server.
const http = require('node:http');
const path = require('node:path');
const { createBackups } = require('./backup');
const { openDb } = require('./db');
const { createLookup } = require('./lookup');
const { createApp } = require('./app');
const { createVerifier } = require('./access');
const { createRecommender, createConverser } = require('./claude');

const PORT = Number(process.env.PORT || 8430);
const DB_PATH = process.env.DB_PATH || '/app/data/books.db';
const { ACCESS_TEAM_DOMAIN, ACCESS_AUD, PUBLIC_HOST = '' } = process.env;

if (PUBLIC_HOST && !(ACCESS_TEAM_DOMAIN && ACCESS_AUD)) {
  // Fail closed: never serve the public hostname without the Access check.
  console.error('PUBLIC_HOST is set but ACCESS_TEAM_DOMAIN/ACCESS_AUD are not: refusing to start.');
  process.exit(1);
}

const db = openDb(DB_PATH);
const backups = createBackups({ db, dir: process.env.BACKUP_DIR || path.join(path.dirname(DB_PATH), 'backups') });
const app = createApp({
  db,
  backups,
  lookup: createLookup({ googleKey: process.env.GOOGLE_BOOKS_API_KEY || '' }),
  recommend: createRecommender({ apiKey: process.env.ANTHROPIC_API_KEY || '' }),
  converse: createConverser({ apiKey: process.env.ANTHROPIC_API_KEY || '' }),
  verifyAccess: ACCESS_TEAM_DOMAIN && ACCESS_AUD ? createVerifier({ teamDomain: ACCESS_TEAM_DOMAIN, aud: ACCESS_AUD }) : null,
  publicHost: PUBLIC_HOST.toLowerCase(),
});

const server = http.createServer(app);
server.listen(PORT, () => console.log(`reads server on :${PORT} (db ${DB_PATH}; recommendations ${process.env.ANTHROPIC_API_KEY ? 'on' : 'off: no ANTHROPIC_API_KEY'})`));

backups.start();

function shutdown() {
  backups.stop();
  server.close(() => { db.close(); process.exit(0); });
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
