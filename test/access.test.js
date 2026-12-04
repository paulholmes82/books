// Signs real RS256 tokens with a throwaway key to check the Access verifier.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createVerifier } = require('../src/access');

const TEAM = 'team.cloudflareaccess.com';
const AUD = 'aud-123';
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1' };
const NOW = 1_800_000_000_000;

function sign(payload, { kid = 'k1', alg = 'RS256', key = privateKey } = {}) {
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = `${enc({ alg, kid })}.${enc(payload)}`;
  return `${head}.${crypto.sign('RSA-SHA256', Buffer.from(head), key).toString('base64url')}`;
}

const base = { aud: [AUD], iss: `https://${TEAM}`, exp: NOW / 1000 + 600 };
const verifier = () => createVerifier({ teamDomain: TEAM, aud: AUD, fetchCerts: async () => ({ keys: [jwk] }), now: () => NOW });

test('accepts a browser login and a service token', async () => {
  const v = verifier();
  assert.deepEqual(await v(sign({ ...base, email: 'me@example.com' })), { ok: true, who: 'me@example.com' });
  assert.deepEqual(await v(sign({ ...base, common_name: 'abc.access' })), { ok: true, who: 'abc.access' });
});

test('rejects bad tokens', async () => {
  const v = verifier();
  const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  const cases = [
    [undefined, 'no token'],
    ['a.b', 'malformed'],
    [sign(base, { alg: 'HS256' }), 'bad alg'],
    [sign(base, { kid: 'nope' }), 'unknown key'],
    [sign(base, { key: other }), 'bad signature'],
    [sign({ ...base, aud: ['other'] }), 'wrong audience'],
    [sign({ ...base, iss: 'https://evil.example' }), 'wrong issuer'],
    [sign({ ...base, exp: NOW / 1000 - 1 }), 'expired'],
  ];
  for (const [tok, why] of cases) assert.equal((await v(tok)).why, why);
});
