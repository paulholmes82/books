// Second lock behind Cloudflare Access (adapted from The Long Run's lib/access.js).
// Requests that arrive through the tunnel (Host = PUBLIC_HOST, or any Cloudflare
// header) must carry a valid Cf-Access-Jwt-Assertion for our Access app. If the
// Access app were ever removed, the API stays closed rather than going public.
// LAN requests are not affected.
//
// The Android app authenticates with an Access *service token*: it sends the
// CF-Access-Client-Id / CF-Access-Client-Secret headers, Cloudflare checks them
// at the edge and passes us a JWT whose identity is in `common_name` (a person
// logging in through a browser gets `email` instead).
const crypto = require('node:crypto');

const CERT_TTL_MS = 60 * 60 * 1000;

function b64urlJSON(part) {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
}

function createVerifier({ teamDomain, aud, fetchCerts = defaultFetchCerts, now = () => Date.now() }) {
  let certs = null; let certsAt = 0;
  async function keys(force) {
    if (force || !certs || now() - certsAt > CERT_TTL_MS) {
      const doc = await fetchCerts(`https://${teamDomain}/cdn-cgi/access/certs`);
      certs = new Map((doc.keys || []).map((k) => [k.kid, crypto.createPublicKey({ key: k, format: 'jwk' })]));
      certsAt = now();
    }
    return certs;
  }
  return async function verify(token) {
    if (!token || typeof token !== 'string') return { ok: false, why: 'no token' };
    const parts = token.split('.');
    if (parts.length !== 3) return { ok: false, why: 'malformed' };
    let header, payload;
    try { header = b64urlJSON(parts[0]); payload = b64urlJSON(parts[1]); } catch (e) { return { ok: false, why: 'malformed' }; }
    if (header.alg !== 'RS256') return { ok: false, why: 'bad alg' };
    let key = (await keys(false)).get(header.kid);
    if (!key) key = (await keys(true)).get(header.kid); // keys rotate
    if (!key) return { ok: false, why: 'unknown key' };
    const good = crypto.verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], 'base64url'));
    if (!good) return { ok: false, why: 'bad signature' };
    const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!auds.includes(aud)) return { ok: false, why: 'wrong audience' };
    if (payload.iss !== `https://${teamDomain}`) return { ok: false, why: 'wrong issuer' };
    const t = Math.floor(now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp < t) return { ok: false, why: 'expired' };
    if (typeof payload.nbf === 'number' && payload.nbf > t + 60) return { ok: false, why: 'not yet valid' };
    return { ok: true, who: payload.email || payload.common_name || 'unknown' };
  };
}

async function defaultFetchCerts(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`certs ${r.status}`);
  return r.json();
}

/** Did this request come through Cloudflare (the tunnel) rather than the LAN? */
function viaTunnel(req, publicHost) {
  const host = String(req.headers.host || '').toLowerCase().split(':')[0];
  return host === publicHost || !!req.headers['cf-ray'] || !!req.headers['cf-connecting-ip'];
}

function tokenFrom(req) {
  if (req.headers['cf-access-jwt-assertion']) return String(req.headers['cf-access-jwt-assertion']);
  const m = String(req.headers.cookie || '').match(/(?:^|;\s*)CF_Authorization=([^;]+)/);
  return m ? m[1] : null;
}

module.exports = { createVerifier, viaTunnel, tokenFrom };
