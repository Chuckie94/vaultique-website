/* =====================================================================
   Vaultique Boutique Point — the one-press links to stop emails (build 93)
   ---------------------------------------------------------------------
   Every email the website sends that is not about an order (the welcome
   to the newsletter, back-in-stock and price-drop alerts) carries a link
   that stops them in one press, without signing in, and the header that
   makes Gmail, Outlook and the rest show their own Unsubscribe button
   (RFC 8058: List-Unsubscribe and List-Unsubscribe-Post).

   THE LINK. It names what it stops and for whom, and is signed by the
   website, so it cannot be made for anybody else's address:

       n.<address>.<signature>     the newsletter, for that address
       a.<account>.<signature>     product alerts, for that account

   The signature is HMAC-SHA256 with a key made from the service key that
   is already in Netlify (SUPABASE_SERVICE_ROLE_KEY): nothing new to set
   up, and the key never leaves the server. A link has no expiry: an
   email read a year later must still be able to stop the next one. If
   the service key is ever changed, old links stop proving themselves and
   the page asks for the address instead, which works just as well.

   BUILD 95 (D12): a link is checked against every database secret Netlify
   holds (_seo-data.js, serviceKeys), so while the legacy service key is
   still there beside Supabase's newer secret key (SUPABASE_SECRET_KEY),
   links sent before the change still prove themselves. New links are
   signed with the key in use.
   ===================================================================== */
'use strict';
const crypto = require('crypto');
const P = require('./_pay');
const { serviceKeys } = require('./_seo-data');

const KINDS = { n: 'newsletter', a: 'alerts' };
const b64u = (s) => Buffer.from(String(s), 'utf8').toString('base64url');
const unb64u = (s) => { try { return Buffer.from(String(s), 'base64url').toString('utf8'); } catch (e) { return ''; } };

function keyOf(serviceKey) {
  const k = serviceKey === undefined ? P.serviceKey() : serviceKey;
  if (!k) return null;
  return crypto.createHmac('sha256', 'vaultique-unsubscribe-v1').update(String(k)).digest();
}
function sig(key, kind, subject) {
  return crypto.createHmac('sha256', key).update(kind + '|' + subject).digest('base64url').slice(0, 32);
}
function subjectOf(kind, subject) {
  const s = String(subject || '').trim();
  return kind === 'n' ? s.toLowerCase() : s;
}

/* A link's token, or '' when the website has no service key to sign with. */
function token(kind, subject, serviceKey) {
  if (!KINDS[kind]) throw new Error('unknown kind ' + kind);
  const key = keyOf(serviceKey);
  const s = subjectOf(kind, subject);
  if (!key || !s) return '';
  return kind + '.' + b64u(s) + '.' + sig(key, kind, s);
}

/* What a token stops, or null when it does not prove itself. Asked with a
   key, that key alone; otherwise each one Netlify holds (build 95). */
function read(tok, serviceKey) {
  if (serviceKey !== undefined) return readWith(tok, serviceKey);
  for (const k of serviceKeys()) {
    const got = readWith(tok, k);
    if (got) return got;
  }
  return null;
}
function readWith(tok, serviceKey) {
  const m = /^([na])\.([A-Za-z0-9_-]{2,400})\.([A-Za-z0-9_-]{32})$/.exec(String(tok || '').trim());
  if (!m) return null;
  const key = keyOf(serviceKey);
  if (!key) return null;
  const kind = m[1];
  const subject = unb64u(m[2]);
  if (!subject || subject !== subjectOf(kind, subject)) return null;
  if (kind === 'n' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(subject)) return null;
  if (kind === 'a' && !/^[0-9a-f-]{36}$/i.test(subject)) return null;
  const want = Buffer.from(sig(key, kind, subject));
  const got = Buffer.from(m[3]);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  return { kind, what: KINDS[kind], subject };
}

/* The page's address for a token (opened from the email: a page with one
   button) and the header values for the mail clients' own button (pressed
   there: one POST, done). */
function link(kind, subject, origin, serviceKey) {
  const t = token(kind, subject, serviceKey);
  const o = String(origin || P.siteOrigin() || '').replace(/\/+$/, '');
  if (!t || !o) return null;
  const url = o + '/.netlify/functions/unsubscribe?t=' + t;
  return { url, header: '<' + url + '>', post: 'List-Unsubscribe=One-Click' };
}

/* j••••@gmail.com: enough for somebody to know it is theirs. */
function masked(email) {
  const m = /^([^@]+)@(.+)$/.exec(String(email || ''));
  if (!m) return '';
  return m[1].slice(0, 1) + '••••@' + m[2];
}

module.exports = { token, read, link, masked, KINDS };
