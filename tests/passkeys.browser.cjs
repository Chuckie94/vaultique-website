/* ===========================================================================
   PASSKEYS, IN THE BROWSER -- website 102 (PLAN-CUSTOMER-APP-6.md, section 7)

   The plan the owner agreed: "Account > Security: Sign in with this phone's
   fingerprint, face or screen lock", each passkey named for its device,
   listed, renamed and removed; "Continue with passkey" or "Continue with
   email and password"; the password stays; a fresh check before closing the
   account, changing the password, and adding or removing a passkey; not on
   the admin; and these tests: "success, unsupported browser, cancelled,
   expired and invalid; duplicate, deleted and wrong account; password
   fallback, the fresh check, and the session kept".

   A real passkey exchange. The real index.html, app.js, account.js and the
   shop's own copy of supabase-js run in Chromium, and Chromium's own test
   authenticator (WebAuthn.addVirtualAuthenticator) makes and uses real
   passkeys: P-256 keys, kept in the "phone", signing each challenge. It
   runs on http://localhost, the one address a browser lets passkeys be
   tried on without https.

   Supabase's passkey service is a stand-in here, doing what a passkey
   service must: each challenge is issued once, for five minutes, and every
   answer is checked (the challenge, the address it was made on, the
   passkeys' own domain, the "a person was there, and was verified" flags,
   and the signature, with the passkey's own public key), so a passkey opens
   only the account it was made for. Closing the account goes to the real
   netlify/functions/account-delete.js.

     1. Off (the default), or on another address: not a passkey anywhere.
     2. The first passkey: the fresh check first (the password, as there is
        no passkey yet), then a second press makes it; named for the device.
     3. Duplicate: a second passkey on the same phone is refused.
     4. Success: Continue with passkey, no email typed; the session kept
        through a reload; Last used.
     5. Renamed; and a name longer than 60 letters, from the service, cut.
     6. Cancelled, expired and invalid.
     7. Wrong account: somebody else's passkey passes no check here.
     8. The password changed with a passkey as the check.
     9. Unsupported browser, and the password fallback.
    10. Download my personal data names the passkeys.
    11. Deleted: the last passkey removed (the password itself confirms
        it); that passkey no longer opens the account; the password does.
    12. Closing the account with a passkey as the check (the real function).
    13. Settings > Customer Accounts: the switch, off by default; the
        address, checked.

   Not claimed here: a real phone. Chromium's test authenticator is not a
   fingerprint. The owner's check on the live site is (WEBSITE-102).
   =========================================================================== */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '..');

let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x ? '\n      ' + String(x).slice(0, 900) : '')); } };
const J = o => JSON.stringify(o);

const LIB = path.join(ROOT, 'assets', 'vendor', 'supabase-js-2.120.0.js');
if (!fs.existsSync(LIB)) {
  console.log('  passkeys in the browser: skipped (the shop\'s supabase-js is not here: assets/vendor/supabase-js-2.120.0.js)');
  process.exit(0);
}
const SUPABASE_JS = fs.readFileSync(LIB, 'utf8');

/* =================== the stand-in for Supabase's passkey service ========== */
const b64u = b => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const unb64u = s => Buffer.from(String(s || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const sha256 = b => crypto.createHash('sha256').update(b).digest();
const RP_ID = 'localhost';
const RP_NAME = 'Vaultique Boutique';

/* CBOR, as much of it as an authenticator's answers use. */
function cbor(buf) {
  let i = 0;
  const len = (ai) => {
    if (ai < 24) return ai;
    if (ai === 24) return buf[i++];
    if (ai === 25) { const v = buf.readUInt16BE(i); i += 2; return v; }
    if (ai === 26) { const v = buf.readUInt32BE(i); i += 4; return v; }
    if (ai === 27) { const v = Number(buf.readBigUInt64BE(i)); i += 8; return v; }
    throw new Error('CBOR: an indefinite length');
  };
  const item = () => {
    const b = buf[i++], mt = b >> 5, ai = b & 31;
    if (mt === 0) return len(ai);
    if (mt === 1) return -1 - len(ai);
    if (mt === 2) { const n = len(ai); const v = Buffer.from(buf.subarray(i, i + n)); i += n; return v; }
    if (mt === 3) { const n = len(ai); const v = buf.toString('utf8', i, i + n); i += n; return v; }
    if (mt === 4) { const n = len(ai); const a = []; for (let k = 0; k < n; k++) a.push(item()); return a; }
    if (mt === 5) { const n = len(ai); const m = new Map(); for (let k = 0; k < n; k++) { const key = item(); m.set(key, item()); } return m; }
    if (mt === 7 && ai === 20) return false;
    if (mt === 7 && ai === 21) return true;
    if (mt === 7 && ai === 22) return null;
    throw new Error('CBOR: type ' + mt + '/' + ai);
  };
  const value = item();
  return { value, used: i };
}
function authData(ad) {
  if (ad.length < 37) throw new Error('authenticator data too short');
  const out = { rpIdHash: ad.subarray(0, 32), flags: ad[32], signCount: ad.readUInt32BE(33) };
  if (out.flags & 0x40) {
    let p = 37 + 16;
    const n = ad.readUInt16BE(p); p += 2;
    out.credId = Buffer.from(ad.subarray(p, p + n)); p += n;
    const c = cbor(ad.subarray(p));
    out.cose = c.value;
  }
  return out;
}
/* A passkey's public key, from its COSE form: ES256 (P-256) only, which is
   all the stand-in asks for. */
function coseKey(m) {
  if (!(m instanceof Map) || m.get(1) !== 2 || m.get(3) !== -7 || m.get(-1) !== 1) throw new Error('not an ES256 key');
  return crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(m.get(-2)), y: b64u(m.get(-3)) }, format: 'jwk' });
}

let ORIGIN = '';                       // http://localhost:<port>, set once listening
let LIFE_MS = 5 * 60000;               // a challenge's life: five minutes, as Supabase's default
let UV = 'preferred';
const CHALLENGES = new Map();          // id -> { kind, challenge, userId, expires, used }
let PASSKEYS = [];                     // { id, userId, credId, key, signCount, name, createdAt, lastUsedAt }
let PK = [];                           // what the service was asked, and what it said
function pkLog(what, extra) { PK.push(Object.assign({ what }, extra || {})); }

function challenge(kind, userId) {
  const id = crypto.randomUUID(), c = b64u(crypto.randomBytes(32));
  CHALLENGES.set(id, { kind, challenge: c, userId: userId || null, expires: Date.now() + LIFE_MS, used: false });
  return { id, c };
}
/* The checks every answer gets. Throws { status, code, msg } on any. */
function take(body, kind) {
  const ch = CHALLENGES.get(String(body && body.challenge_id || ''));
  if (!ch || ch.kind !== kind) throw { status: 400, code: 'validation_failed', msg: 'Unknown or invalid challenge' };
  if (ch.used) throw { status: 400, code: 'validation_failed', msg: 'This challenge has already been used' };
  ch.used = true;
  if (Date.now() > ch.expires) throw { status: 400, code: 'webauthn_challenge_expired', msg: 'The WebAuthn challenge has expired' };
  const cred = body.credential || {};
  const r = cred.response || {};
  const cdRaw = unb64u(r.clientDataJSON);
  let cd = null;
  try { cd = JSON.parse(cdRaw.toString('utf8')); } catch (e) { cd = null; }
  if (!cd || cd.type !== kind) throw { status: 400, code: 'validation_failed', msg: 'Wrong ceremony type' };
  if (cd.challenge !== ch.challenge) throw { status: 400, code: 'validation_failed', msg: 'Challenge mismatch' };
  if (cd.origin !== ORIGIN) throw { status: 400, code: 'validation_failed', msg: 'Origin not allowed: ' + cd.origin };
  return { ch, cred, r, cdRaw };
}
function checkFlags(ad) {
  if (!ad.rpIdHash.equals(sha256(RP_ID))) throw { status: 400, code: 'validation_failed', msg: 'RP ID mismatch' };
  if (!(ad.flags & 0x01)) throw { status: 400, code: 'validation_failed', msg: 'User not present' };
  if (UV === 'required' && !(ad.flags & 0x04)) throw { status: 400, code: 'validation_failed', msg: 'User not verified' };
}
function registerVerify(body, user) {
  const { ch, cred, r } = take(body, 'webauthn.create');
  if (ch.userId !== user.id) throw { status: 400, code: 'validation_failed', msg: 'This challenge is for another user' };
  const att = cbor(unb64u(r.attestationObject)).value;
  if (!(att instanceof Map) || att.get('fmt') !== 'none') throw { status: 400, code: 'validation_failed', msg: 'Unexpected attestation' };
  const ad = authData(att.get('authData'));
  checkFlags(ad);
  if (!(ad.flags & 0x40) || !ad.credId) throw { status: 400, code: 'validation_failed', msg: 'No credential in the answer' };
  if (b64u(ad.credId) !== cred.id) throw { status: 400, code: 'validation_failed', msg: 'Credential id mismatch' };
  const key = coseKey(ad.cose);
  if (PASSKEYS.some(k => k.credId === cred.id)) throw { status: 409, code: 'conflict', msg: 'This passkey is already registered' };
  const k = { id: crypto.randomUUID(), userId: user.id, credId: cred.id, key, signCount: ad.signCount, name: 'Passkey',
              createdAt: new Date().toISOString(), lastUsedAt: null };
  PASSKEYS.push(k);
  return k;
}
function authVerify(body) {
  const { cred, r, cdRaw } = take(body, 'webauthn.get');
  const k = PASSKEYS.find(x => x.credId === cred.id);
  if (!k) throw { status: 400, code: 'invalid_credentials', msg: 'Passkey not found' };
  const adRaw = unb64u(r.authenticatorData);
  const ad = authData(adRaw);
  checkFlags(ad);
  const good = crypto.verify('sha256', Buffer.concat([adRaw, sha256(cdRaw)]), { key: k.key, dsaEncoding: 'der' }, unb64u(r.signature));
  if (!good) throw { status: 400, code: 'invalid_credentials', msg: 'Invalid passkey signature' };
  const owner = Object.values(USERS).find(u => u.id === k.userId && !u.gone);
  if (!owner) throw { status: 400, code: 'invalid_credentials', msg: 'Passkey not found' };
  if (r.userHandle && unb64u(r.userHandle).toString('hex') !== owner.id.replace(/-/g, '')) {
    throw { status: 400, code: 'invalid_credentials', msg: 'User handle mismatch' };
  }
  if (k.signCount > 0 && ad.signCount <= k.signCount) throw { status: 400, code: 'invalid_credentials', msg: 'Counter went back' };
  k.signCount = ad.signCount;
  k.lastUsedAt = new Date().toISOString();
  return owner;
}
const listItem = k => ({ id: k.id, friendly_name: k.name, created_at: k.createdAt, last_used_at: k.lastUsedAt || undefined });

/* =================== the rest of the website's Supabase ==================== */
const USERS = {
  'buyer@example.com': { id: '22222222-2222-4222-8222-222222222222', email: 'buyer@example.com', password: 'the-right-password-1' },
  'other@example.com': { id: '33333333-3333-4333-8333-333333333333', email: 'other@example.com', password: 'the-other-password-2' },
};
const BUYER = USERS['buyer@example.com'], OTHER = USERS['other@example.com'];
const TOKENS = {}, REFRESH = {};       // token -> { user, sid }
let AUTH = [];                          // every sign-in, sign-out and change, in order
let seq = 0;
function userBody(u) {
  return { id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: '2026-10-01T08:00:00Z',
           phone: '', app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, identities: [], factors: [],
           created_at: '2026-10-01T08:00:00Z', updated_at: '2026-10-01T08:00:00Z' };
}
function session(u, method) {
  const now = Math.floor(Date.now() / 1000), n = ++seq, sid = 'sess-' + n;
  const access = b64u(J({ alg: 'HS256', typ: 'JWT' })) + '.' + b64u(J({
    sub: u.id, email: u.email, role: 'authenticated', aud: 'authenticated', aal: 'aal1',
    amr: [{ method, timestamp: now }], session_id: sid, iat: now, exp: now + 3600
  })) + '.sig-' + n;
  const refresh = 'refresh-' + n;
  TOKENS[access] = { user: u, sid }; REFRESH[refresh] = { user: u, sid };
  return { access_token: access, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: refresh, user: userBody(u) };
}
const bearer = req => String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
const who = req => { const t = TOKENS[bearer(req)]; return t && !t.user.gone ? t : null; };
/* Supabase ends a session by its id: every token of it stops working. */
function endSession(sid) {
  for (const k of Object.keys(TOKENS)) if (TOKENS[k].sid === sid) delete TOKENS[k];
  for (const k of Object.keys(REFRESH)) if (REFRESH[k].sid === sid) delete REFRESH[k];
}
let ACCOUNTS = null;
function resetAccounts(extra) {
  ACCOUNTS = Object.assign({ accountsEnabled: true, orderHistory: true, guestCheckout: true, passkeys: true, passkeyDomain: 'localhost' }, extra || {});
}
resetAccounts();

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const CATALOGUE = [{ name: 'Linen Dress', sku: 'LD-9', price: 1400, category: 'Dresses', available: true, image_url: '/pic/a.png', gallery: [],
                     size: '', color: '', material: '', lowStock: false, wasPrice: 0, brand: '', description: 'A piece.', details: [], variantGroup: '', maxQty: 5 }];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png',
                '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
let CLOSE = null;          // the real account-delete handler, once the address is known
let CLOSES = [];

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname;
  let raw = '';
  req.on('data', c => { raw += c; });
  req.on('end', async () => {
    const send = (code, o) => {
      res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end(o === undefined ? '' : J(o));
    };
    const fail = e => send(e.status || 400, { code: e.status || 400, error_code: e.code, msg: e.msg });
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch (e) {}
    const service = bearer(req) === 'service-key';

    /* ---- the passkey service ---- */
    if (p === '/web/auth/v1/passkeys/registration/options' && req.method === 'POST') {
      const t = who(req);
      pkLog('register-options', { as: t && t.user.email, sid: t && t.sid });
      if (!t) return send(401, { code: 401, error_code: 'bad_jwt', msg: 'invalid JWT' });
      const { id, c } = challenge('webauthn.create', t.user.id);
      return send(200, { challenge_id: id, expires_at: Math.floor((Date.now() + LIFE_MS) / 1000), options: {
        rp: { name: RP_NAME, id: RP_ID },
        user: { id: b64u(Buffer.from(t.user.id.replace(/-/g, ''), 'hex')), name: t.user.email, displayName: t.user.email },
        challenge: c, pubKeyCredParams: [{ type: 'public-key', alg: -7 }], timeout: 60000,
        excludeCredentials: PASSKEYS.filter(k => k.userId === t.user.id).map(k => ({ type: 'public-key', id: k.credId })),
        authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: UV },
        attestation: 'none' } });
    }
    if (p === '/web/auth/v1/passkeys/registration/verify' && req.method === 'POST') {
      const t = who(req);
      if (!t) { pkLog('register-verify', { ok: false, why: 'no sign-in' }); return send(401, { code: 401, error_code: 'bad_jwt', msg: 'invalid JWT' }); }
      try {
        const k = registerVerify(body, t.user);
        pkLog('register-verify', { ok: true, as: t.user.email, sid: t.sid, id: k.id });
        return send(200, { id: k.id, friendly_name: k.name, created_at: k.createdAt });
      } catch (e) { pkLog('register-verify', { ok: false, why: e.msg || String(e) }); return fail(e.status ? e : { status: 400, code: 'validation_failed', msg: String(e.message || e) }); }
    }
    if (p === '/web/auth/v1/passkeys/authentication/options' && req.method === 'POST') {
      pkLog('auth-options');
      const { id, c } = challenge('webauthn.get');
      return send(200, { challenge_id: id, expires_at: Math.floor((Date.now() + LIFE_MS) / 1000),
                         options: { challenge: c, rpId: RP_ID, timeout: 60000, userVerification: UV, allowCredentials: [] } });
    }
    if (p === '/web/auth/v1/passkeys/authentication/verify' && req.method === 'POST') {
      try {
        const owner = authVerify(body);
        const s = session(owner, 'passkey');
        pkLog('auth-verify', { ok: true, as: owner.email, sid: TOKENS[s.access_token].sid });
        AUTH.push({ what: 'sign-in', how: 'passkey', as: owner.email, sid: TOKENS[s.access_token].sid });
        return send(200, s);
      } catch (e) { pkLog('auth-verify', { ok: false, why: e.msg || String(e) }); return fail(e.status ? e : { status: 400, code: 'validation_failed', msg: String(e.message || e) }); }
    }
    let m = /^\/web\/auth\/v1\/passkeys\/?([^/]*)$/.exec(p);
    if (m) {
      const t = who(req);
      if (!t) return send(401, { code: 401, error_code: 'bad_jwt', msg: 'invalid JWT' });
      if (!m[1] && req.method === 'GET') {
        pkLog('list', { as: t.user.email });
        return send(200, PASSKEYS.filter(k => k.userId === t.user.id).map(listItem));
      }
      const k = PASSKEYS.find(x => x.id === m[1] && x.userId === t.user.id);
      if (req.method === 'PATCH') {
        pkLog('rename', { as: t.user.email, sid: t.sid, id: m[1], name: body.friendly_name });
        if (!k) return send(404, { code: 404, error_code: 'not_found', msg: 'Passkey not found' });
        k.name = String(body.friendly_name || '');
        return send(200, listItem(k));
      }
      if (req.method === 'DELETE') {
        pkLog('delete', { as: t.user.email, sid: t.sid, id: m[1] });
        if (!k) return send(404, { code: 404, error_code: 'not_found', msg: 'Passkey not found' });
        PASSKEYS = PASSKEYS.filter(x => x !== k);
        return send(204);
      }
      return send(405, {});
    }

    /* ---- sign-ins, the user, sign-outs ---- */
    if (p === '/web/auth/v1/token') {
      const grant = u.searchParams.get('grant_type');
      if (grant === 'password') {
        const usr = USERS[body.email];
        if (!usr || usr.gone || body.password !== usr.password) {
          AUTH.push({ what: 'sign-in', how: 'password', as: body.email, ok: false });
          return send(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
        }
        const s = session(usr, 'password');
        AUTH.push({ what: 'sign-in', how: 'password', as: usr.email, ok: true, sid: TOKENS[s.access_token].sid });
        return send(200, s);
      }
      const r = REFRESH[body.refresh_token];
      if (!r || r.user.gone) return send(400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' });
      delete REFRESH[body.refresh_token];
      const s = session(r.user, 'password');
      const nt = TOKENS[s.access_token]; nt.sid = r.sid; REFRESH[s.refresh_token].sid = r.sid;   // the same session, refreshed
      return send(200, s);
    }
    if (p === '/web/auth/v1/user') {
      const t = who(req);
      if (!t) return send(403, { code: 403, error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' });
      if (req.method === 'PUT' && typeof body.password === 'string') {
        t.user.password = body.password;
        AUTH.push({ what: 'password-changed', as: t.user.email, sid: t.sid });
        /* As Supabase does: every OTHER session of the account ends. */
        const others = new Set(Object.values(TOKENS).filter(x => x.user === t.user && x.sid !== t.sid).map(x => x.sid));
        others.forEach(endSession);
      }
      return send(200, userBody(t.user));
    }
    if (p === '/web/auth/v1/logout') {
      const t = who(req);
      AUTH.push({ what: 'sign-out', scope: u.searchParams.get('scope'), as: t && t.user.email, sid: t && t.sid });
      if (t) endSession(t.sid);
      return send(204);
    }
    m = /^\/web\/auth\/v1\/admin\/users\/(.+)$/.exec(p);
    if (m && service && req.method === 'DELETE') {
      const usr = Object.values(USERS).find(x => x.id === decodeURIComponent(m[1]));
      if (usr) { usr.gone = true; PASSKEYS = PASSKEYS.filter(k => k.userId !== usr.id); }
      AUTH.push({ what: 'login-removed', as: usr && usr.email });
      return send(200, {});
    }
    if (p.startsWith('/web/auth/v1/')) return send(200, {});

    /* ---- the tables ---- */
    const t = who(req);
    if (p === '/web/rest/v1/site_settings') {
      const key = u.searchParams.get('key');
      if (key === 'eq.customer-accounts') return send(200, [{ data: ACCOUNTS }]);
      if (key === 'eq.general') return send(200, [{ data: { businessName: 'Vaultique Boutique Point', timezone: 'Africa/Lusaka' } }]);
      return send(200, []);
    }
    if (p === '/web/rest/v1/admins') return send(200, service ? [{ id: '11111111-1111-4111-8111-111111111111', email: 'owner@example.com' }] : []);
    if (p === '/web/rest/v1/customers') {
      if (req.method === 'GET') return send(200, t ? [{ id: t.user.id, name: 'Test Buyer', phone: '0977000001', wishlist: [] }] : []);
      if (service) return send(204);
      return send(t ? 201 : 401, t ? [{ id: t.user.id }] : {});
    }
    if (p.startsWith('/web/rest/v1/rpc/')) return send(200, null);
    if (p.startsWith('/web/rest/v1/')) return send(req.method === 'GET' ? 200 : 204, req.method === 'GET' ? [] : undefined);
    if (p.startsWith('/web/')) return send(200, {});
    if (p === '/api/products') return send(200, { products: CATALOGUE, count: CATALOGUE.length, version: 't' });

    /* ---- the website's own functions ---- */
    if (p === '/.netlify/functions/account-delete') {
      const r = await CLOSE({ httpMethod: req.method, headers: req.headers, body: raw });
      CLOSES.push({ code: r.statusCode, body: JSON.parse(r.body || '{}'), sent: body });
      res.writeHead(r.statusCode, { 'Content-Type': 'application/json' });
      return res.end(r.body);
    }
    if (p === '/.netlify/functions/account-portal' && req.method === 'POST') {
      if (!t) return send(401, { error: 'Please sign in again.' });
      if (body.action === 'data') return send(200, { account: { email: t.user.email, created_at: '2026-10-01T08:00:00Z' }, orders: [] });
      if (body.action === 'newsletter') return send(200, { state: 'off', email: t.user.email });
      return send(200, {});
    }
    if (p.startsWith('/.netlify/functions/')) return send(200, {});
    if (p.indexOf('/pic/') === 0) { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(PNG); }
    if (p === '/config.js') {
      res.writeHead(200, { 'Content-Type': TYPES['.js'] });
      return res.end('window.VBP_CONFIG={SUPABASE_URL:"' + ORIGIN + '/web",SUPABASE_ANON_KEY:"anon"};');
    }
    let file = path.join(ROOT, p === '/' ? 'index.html' : p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
});

/* =================== the browser ========================================== */
const errors = [];
let browser = null;
async function open(opts) {
  opts = opts || {};
  const dev = opts.computer ? { viewport: { width: 1280, height: 900 } } : devices['Pixel 7'];
  const ctx = await browser.newContext(Object.assign({}, dev, { acceptDownloads: true }));
  if (opts.noPasskeys) {
    /* A browser that cannot do passkeys (an old one, or one built into an app). */
    await ctx.addInitScript(() => { try { delete window.PublicKeyCredential; } catch (e) {} window.PublicKeyCredential = undefined; });
  }
  await ctx.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
  await ctx.route('**/fonts.googleapis.com/**', r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await ctx.route('**/fonts.gstatic.com/**', r => r.fulfill({ status: 200, body: '' }));
  await ctx.route('**/cdnjs.cloudflare.com/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(String(e.message || e)));
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('WebAuthn.enable', { enableUI: false });
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: {
    protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true,
    isUserVerified: true, automaticPresenceSimulation: true } });
  const phone = {
    ctx, page, cdp, id: authenticatorId,
    creds: async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials,
    verified: (v) => cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: v }),
    remove: (credentialId) => cdp.send('WebAuthn.removeCredential', { authenticatorId, credentialId }),
    add: (credential) => cdp.send('WebAuthn.addCredential', { authenticatorId, credential }),
  };
  return phone;
}
const ready = page => page.waitForFunction(() => !!(window.VBP_ACCOUNT && window.VBP_ACCOUNT.state.ready), null, { timeout: 15000 });
const until = (page, fn, arg, ms) => page.waitForFunction(fn, arg, { timeout: ms || 15000 }).then(() => true, () => false);
const text = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
const shown = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); return !!e && e.offsetParent !== null; }, sel);
const mainToken = page => page.evaluate(() => {
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (/^sb-.*-auth-token$/.test(k)) { try { return JSON.parse(localStorage.getItem(k)).access_token; } catch (e) { return null; } }
  }
  return null;
});
const sidOf = tok => (TOKENS[tok] || {}).sid || null;
async function goAccount(page, sec) {
  await page.goto(ORIGIN + '/account' + (sec ? '/' + sec : ''), { waitUntil: 'domcontentloaded' });
  await ready(page);
}
async function passwordSignIn(page, email, password) {
  await goAccount(page);
  await page.waitForSelector('#ac_email', { timeout: 15000 });
  await page.fill('#ac_email', email);
  await page.fill('#ac_pw', password);
  await page.click('.ac-body > .ac-actions .btn-gold');
  return until(page, () => !!document.querySelector('.pt-li'));
}
async function signOutHere(page) {
  await goAccount(page);
  await page.waitForSelector('.pt-out', { timeout: 15000 });
  await page.click('.pt-out');
  await until(page, () => !!document.querySelector('#ac_email'));
}
/* The fresh check, answered with the password or the passkey. */
async function confirmWith(page, how, password) {
  await page.waitForSelector('.ac-fresh #ac_fresh_pw', { timeout: 10000 });
  if (how === 'passkey') await page.click('.ac-fresh-pk');
  else { await page.fill('#ac_fresh_pw', password); await page.click('.ac-fresh-go'); }
}
const since = (list, n) => list.slice(n);
/* With SHOT_DIR set, pictures of the new screens, to look at. */
const shot = (page, name) => process.env.SHOT_DIR
  ? page.screenshot({ path: path.join(process.env.SHOT_DIR, name + '.png'), fullPage: true }).catch(() => {}) : Promise.resolve();

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  ORIGIN = 'http://localhost:' + server.address().port;
  Object.assign(process.env, { WEB_SUPABASE_URL: 'http://127.0.0.1:' + server.address().port + '/web', WEB_SUPABASE_ANON_KEY: 'anon',
                               SUPABASE_SERVICE_ROLE_KEY: 'service-key' });
  CLOSE = require(path.join(ROOT, 'netlify', 'functions', 'account-delete')).handler;
  browser = await chromium.launch();
  try {
    /* ------------------------------------------------------------------ 1 */
    console.log('\n1. Off, as delivered, or on another address: not a passkey anywhere');
    resetAccounts({ passkeys: false });
    let A = await open();
    await goAccount(A.page);
    await A.page.waitForSelector('#ac_email', { timeout: 15000 });
    is(!(await A.page.$('.pk-continue')) && !(await A.page.$('.ac-or')) && !!(await A.page.$('#ac_pw')),
       'switched off: the sign-in is the email and password alone, as before');
    is(await passwordSignIn(A.page, BUYER.email, BUYER.password), 'and signing in with them works');
    let safe = await A.page.evaluate(() => [...document.querySelectorAll('.pt-list .pt-li')].map(a => a.textContent));
    is(J(safe) === J(['Password and authentication', 'Active devices and sessions', 'Privacy and marketing preferences',
                      'Download my personal data', 'Close my account']),
       'Security and privacy lists what it listed in build 101, and no Passkeys', J(safe));
    await goAccount(A.page, 'passkeys');
    is(await until(A.page, () => !!document.querySelector('.pt-li')) && !(await A.page.$('.pk-card')),
       '/account/passkeys is the dashboard while passkeys are off');
    await goAccount(A.page, 'password');
    await A.page.waitForSelector('#ac_curpw', { timeout: 10000 });
    is(!(await A.page.$('.pk-pw-alt')), 'the password page asks for the password in use, with no passkey offered');
    await A.ctx.close();

    resetAccounts({ passkeys: true, passkeyDomain: 'vaultiqueboutique.com' });
    A = await open();
    await goAccount(A.page);
    await A.page.waitForSelector('#ac_email', { timeout: 15000 });
    const offHere = !(await A.page.$('.pk-continue'));
    await passwordSignIn(A.page, BUYER.email, BUYER.password);
    safe = await A.page.evaluate(() => [...document.querySelectorAll('.pt-list .pt-li')].map(a => a.textContent));
    is(offHere && safe.indexOf('Passkeys') < 0,
       'on, but this is not the address passkeys belong to (a Netlify preview): none offered, as none would work', J(safe));
    await A.ctx.close();

    /* ------------------------------------------------------------------ 2 */
    console.log('\n2. The first passkey: a fresh check first, then made, and named for the phone');
    resetAccounts();
    A = await open();
    await goAccount(A.page);
    await A.page.waitForSelector('.pk-continue', { timeout: 15000 });
    const signInWords = await A.page.evaluate(() => ({
      first: document.querySelector('.ac-body').firstElementChild.className,
      btn: document.querySelector('.pk-continue').textContent,
      note: document.querySelector('.pk-start-note').textContent,
      or: document.querySelector('.pk-or').textContent,
      email: !!document.querySelector('#ac_email'), pw: !!document.querySelector('#ac_pw'),
    }));
    is(signInWords.first === 'pk-start' && signInWords.btn === 'Continue with passkey' &&
       signInWords.note === 'With this phone\u2019s fingerprint, face or screen lock. No email or password to type.' &&
       signInWords.or === 'or continue with email and password' && signInWords.email && signInWords.pw,
       'the sign-in: Continue with passkey first, then "or continue with email and password" and the form as it was', J(signInWords));
    await shot(A.page, 'passkeys-sign-in-phone');
    is(await passwordSignIn(A.page, BUYER.email, BUYER.password), 'password fallback: the email and password still sign in, passkeys on');
    safe = await A.page.evaluate(() => [...document.querySelectorAll('.pt-list .pt-li')].map(a => a.textContent));
    is(J(safe.slice(0, 3)) === J(['Password and authentication', 'Passkeys', 'Active devices and sessions']),
       'Security and privacy: Passkeys, after the password', J(safe));
    const main0 = await mainToken(A.page);
    await goAccount(A.page, 'passkeys');
    await A.page.waitForSelector('.pk-none', { timeout: 15000 });
    const pg = await A.page.evaluate(() => ({ title: document.querySelector('.pt-title').textContent,
      card: document.querySelector('.pk-card h2').textContent, add: document.querySelector('.pk-add').textContent,
      none: document.querySelector('.pk-none').textContent }));
    is(pg.title === 'Passkeys' && pg.card === 'Sign in with this phone\u2019s fingerprint, face or screen lock' &&
       pg.add === 'Add a passkey on this phone' && pg.none === 'You have no passkeys yet, so you sign in with your email and password.',
       'My account › Passkeys: "Sign in with this phone\u2019s fingerprint, face or screen lock", promising no one of them', J(pg));
    let pk0 = PK.length, au0 = AUTH.length;
    await A.page.click('.pk-add');
    await A.page.waitForSelector('.ac-fresh #ac_fresh_pw', { timeout: 10000 });
    const fresh1 = await A.page.evaluate(() => ({ t: document.querySelector('.ac-fresh-t').textContent,
      why: document.querySelector('.ac-fresh-why').textContent, pk: !!document.querySelector('.ac-fresh-pk') }));
    is(fresh1.t === 'First, confirm it is you' && /: your password\.$/.test(fresh1.why) && !fresh1.pk &&
       !since(PK, pk0).some(x => /^register/.test(x.what)),
       'Add asks first who it is: the password, as there is no passkey yet; nothing asked of the passkey service', J(fresh1));
    await A.page.fill('#ac_fresh_pw', 'not-the-password');
    await A.page.click('.ac-fresh-go');
    await until(A.page, () => /That is not your password\./.test((document.querySelector('.ac-fresh-msg') || {}).textContent || ''));
    is(!since(PK, pk0).some(x => /^register/.test(x.what)) && !(await A.page.$('.pk-make')),
       'the wrong password: refused, and no passkey is begun');
    await A.page.fill('#ac_fresh_pw', BUYER.password);
    await A.page.click('.ac-fresh-go');
    await A.page.waitForSelector('.pk-make-go', { timeout: 10000 });
    const check1 = since(AUTH, au0).filter(x => x.what === 'sign-in' && x.ok);
    is(check1.length === 1 && check1[0].as === BUYER.email && check1[0].sid !== sidOf(main0) && (await mainToken(A.page)) === main0 &&
       !since(PK, pk0).some(x => /^register/.test(x.what)),
       'the right one: a sign-in of its own (not the page\'s, which is untouched), and still nothing made until the next press', J(check1));
    is(/^Confirmed ✓/.test(await text(A.page, '.pk-make')), 'it says so: Confirmed, now press the button');
    await shot(A.page, 'passkeys-confirmed-phone');
    await A.page.click('.pk-make-go');
    await until(A.page, () => /^Added ✓/.test((document.querySelector('.pk-msg') || {}).textContent || ''));
    const made = since(PK, pk0);
    const reg = made.filter(x => x.what === 'register-verify');
    const ren = made.filter(x => x.what === 'rename');
    is(reg.length === 1 && reg[0].ok && reg[0].sid === check1[0].sid && reg[0].as === BUYER.email,
       'made: the passkey service checked the phone\'s answer (challenge, address, domain, flags) and kept it, for this account, through the check\'s sign-in', J(made));
    is(ren.length === 1 && ren[0].name === 'Android phone (Chrome)' && ren[0].sid === check1[0].sid,
       'named for the device: "Android phone (Chrome)"', J(ren));
    is(since(AUTH, au0).some(x => x.what === 'sign-out' && x.sid === check1[0].sid) && !!TOKENS[main0],
       'the check\'s sign-in is ended when its work is done; the page\'s own is not', J(since(AUTH, au0)));
    await A.page.waitForSelector('.pk-item', { timeout: 10000 });
    const row1 = await A.page.evaluate(() => ({ name: document.querySelector('.pk-item .pk-name').textContent,
      when: document.querySelector('.pk-item .pk-when').textContent, msg: document.querySelector('.pk-msg').textContent }));
    is(row1.name === 'Android phone (Chrome)' && /^Added \d{1,2}\/\d{2}\/\d{4} · Not used to sign in yet$/.test(row1.when) &&
       row1.msg === 'Added ✓ \u201cAndroid phone (Chrome)\u201d. Next time, press Continue with passkey when you sign in.',
       'listed: its name, the day it was added, not used yet', J(row1));
    let creds = await A.creds();
    is(creds.length === 1 && creds[0].isResidentCredential && creds[0].rpId === 'localhost' &&
       Buffer.from(creds[0].userHandle, 'base64').toString('hex') === BUYER.id.replace(/-/g, '') &&
       PASSKEYS.length === 1 && b64u(Buffer.from(creds[0].credentialId, 'base64')) === PASSKEYS[0].credId,
       'the phone keeps the private half, for this shop and this account; the service the public half', J(creds.map(c => c.rpId)));

    /* ------------------------------------------------------------------ 3 */
    console.log('\n3. Duplicate: a second passkey on the same phone');
    pk0 = PK.length;
    await A.page.click('.pk-add');
    await A.page.waitForSelector('.ac-fresh-pk', { timeout: 10000 });
    await shot(A.page, 'passkeys-check-phone');
    is(/needs a fresh check that it is you\.$/.test(await text(A.page, '.ac-fresh-why')),
       'with a passkey on the account, the check may be a passkey too');
    await confirmWith(A.page, 'password', BUYER.password);
    await A.page.waitForSelector('.pk-make-go', { timeout: 10000 });
    await A.page.click('.pk-make-go');
    await until(A.page, () => /already has a passkey/.test((document.querySelector('.pk-make-msg') || {}).textContent || ''));
    is((await text(A.page, '.pk-make-msg')) === 'This phone already has a passkey for your account, so there was nothing to add. It is in the list below.' &&
       !since(PK, pk0).some(x => x.what === 'register-verify') && PASSKEYS.length === 1 && (await A.creds()).length === 1,
       'refused by the phone itself (the service named the passkey it already has): said plainly, nothing added', await text(A.page, '.pk-make-msg'));
    await A.page.click('.pk-make-cancel');

    /* ------------------------------------------------------------------ 4 */
    console.log('\n4. Success: Continue with passkey; the session kept');
    await signOutHere(A.page);
    pk0 = PK.length; au0 = AUTH.length;
    await A.page.click('.pk-continue');
    const inByPasskey = await until(A.page, () => !!document.querySelector('.pt-li'));
    const signedAs = await A.page.evaluate(() => window.VBP_ACCOUNT.state.user && window.VBP_ACCOUNT.state.user.email);
    const av = since(PK, pk0).filter(x => x.what === 'auth-verify');
    is(inByPasskey && signedAs === BUYER.email && av.length === 1 && av[0].ok && av[0].as === BUYER.email,
       'signed in by the passkey: the service checked its signature with the key it kept', J(av));
    is(!since(AUTH, au0).some(x => x.how === 'password'), 'no email and no password typed, or sent');
    const main1 = await mainToken(A.page);
    await A.page.reload({ waitUntil: 'domcontentloaded' });
    await ready(A.page);
    is(await until(A.page, () => !!document.querySelector('.pt-li')) && (await mainToken(A.page)) === main1 && !!TOKENS[main1],
       'the session is kept: still signed in after a reload, on the same sign-in');
    await goAccount(A.page, 'passkeys');
    await A.page.waitForSelector('.pk-item', { timeout: 10000 });
    is(/ · Last used \d{1,2}\/\d{2}\/\d{4}, \d\d:\d\d$/.test(await text(A.page, '.pk-item .pk-when')),
       'and the passkey now says when it was last used', await text(A.page, '.pk-item .pk-when'));

    /* ------------------------------------------------------------------ 5 */
    console.log('\n5. Renamed');
    await A.page.click('.pk-rename');
    await A.page.waitForSelector('.pk-name-in', { timeout: 5000 });
    await A.page.fill('.pk-name-in', '   ');
    await A.page.click('.pk-save');
    await until(A.page, () => /Give it a name/.test((document.querySelector('.pk-item-msg') || {}).textContent || ''));
    is(/^Give it a name/.test(await text(A.page, '.pk-item-msg')), 'an empty name: refused, asking for one');
    pk0 = PK.length;
    await A.page.fill('.pk-name-in', 'My \u202ework phone\u0007');
    await A.page.click('.pk-save');
    await until(A.page, () => /Renamed/.test((document.querySelector('.pk-lmsg') || {}).textContent || ''));
    const rn = since(PK, pk0).filter(x => x.what === 'rename');
    is(rn.length === 1 && rn[0].name === 'My work phone' && (await text(A.page, '.pk-item .pk-name')) === 'My work phone',
       'renamed, in plain letters (no invisible marks or control characters are kept)', J(rn));
    await A.page.reload({ waitUntil: 'domcontentloaded' });
    await A.page.waitForSelector('.pk-item', { timeout: 15000 });
    is((await text(A.page, '.pk-item .pk-name')) === 'My work phone', 'and kept: the list read again says so');
    await shot(A.page, 'passkeys-list-phone');
    /* A name longer than the shop's 60 letters, coming back from the passkey
       service (given somewhere else, say): shown cut to 60, never in full.
       (Added after drill B5, which took the cut away, was not caught.) */
    const ownKey = PASSKEYS.find(k => k.userId === BUYER.id);
    const keptName = ownKey.name;
    ownKey.name = 'My work phone ' + 'x'.repeat(200);
    await A.page.reload({ waitUntil: 'domcontentloaded' });
    await A.page.waitForSelector('.pk-item', { timeout: 15000 });
    const longShown = await text(A.page, '.pk-item .pk-name');
    is(longShown.length === 60 && longShown.indexOf('My work phone xxx') === 0,
       'a name of 214 letters from the passkey service: shown cut to 60', longShown.length + ': ' + longShown.slice(0, 80));
    ownKey.name = keptName;
    await A.page.reload({ waitUntil: 'domcontentloaded' });
    await A.page.waitForSelector('.pk-item', { timeout: 15000 });

    /* ------------------------------------------------------------------ 6 */
    console.log('\n6. Cancelled, expired and invalid');
    await signOutHere(A.page);
    await A.verified(false);                 // the phone's lock is not passed: the person cancelled, or failed it
    UV = 'required';
    pk0 = PK.length;
    await A.page.click('.pk-continue');
    await until(A.page, () => !!(document.querySelector('.pk-start-msg.err')));
    is((await text(A.page, '.pk-start-msg')) === 'The passkey was not used: the request was closed, or this phone has no passkey for this shop. ' +
       'Try again, or sign in with your email and password below.' && !since(PK, pk0).some(x => x.what === 'auth-verify') &&
       !(await A.page.$('.pt-li')) && !(await A.page.evaluate(() => document.querySelector('.pk-continue').disabled)),
       'cancelled: said plainly, nothing sent to be checked, still signed out, and the button ready again', await text(A.page, '.pk-start-msg'));
    await A.verified(true);
    UV = 'preferred';

    LIFE_MS = 1;                             // as if five minutes passed before the phone answered
    pk0 = PK.length;
    await A.page.click('.pk-continue');
    await until(A.page, () => /took too long/.test((document.querySelector('.pk-start-msg') || {}).textContent || ''));
    is((await text(A.page, '.pk-start-msg')) === 'That took too long, so it was not accepted. Please try again.' &&
       since(PK, pk0).some(x => x.what === 'auth-verify' && !x.ok && /expired/.test(x.why)) && !(await A.page.$('.pt-li')),
       'expired: the service refuses a challenge past its five minutes, and the page says to try again', J(since(PK, pk0)));
    LIFE_MS = 5 * 60000;

    const realKey = PASSKEYS[0].key;
    PASSKEYS[0].key = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey;   // not the key this passkey signs with
    pk0 = PK.length;
    await A.page.click('.pk-continue');
    await until(A.page, () => /not accepted/.test((document.querySelector('.pk-start-msg') || {}).textContent || ''));
    is(since(PK, pk0).some(x => x.what === 'auth-verify' && !x.ok && /signature/.test(x.why)) && !(await A.page.$('.pt-li')) &&
       (await text(A.page, '.pk-start-msg')) === 'That passkey was not accepted. If it was removed from your account, delete it from this ' +
       'phone\u2019s passkeys too, and sign in with your email and password below.',
       'invalid: a signature that does not check out signs nobody in', J(since(PK, pk0)));
    PASSKEYS[0].key = realKey;

    /* The stand-in's own checks, each with a real answer from the phone (a
       challenge of its own), altered. */
    const realAnswer = () => A.page.evaluate(async (origin) => {
      const c = window.supabase.createClient(origin + '/web', 'anon', { auth: { persistSession: false, storageKey: 'probe-' + Math.random() } });
      const o = await c.auth.passkey.startAuthentication();
      const cred = await navigator.credentials.get({ publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(o.data.options) });
      return { challenge_id: o.data.challenge_id, credential: cred.toJSON() };
    }, ORIGIN);
    const ask = (b) => fetch(ORIGIN.replace('localhost', '127.0.0.1') + '/web/auth/v1/passkeys/authentication/verify',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: J(b) }).then(r => r.json().then(j => ({ code: r.status, j })));
    const one = await realAnswer();
    const cd = JSON.parse(unb64u(one.credential.response.clientDataJSON).toString('utf8'));
    const forged = JSON.parse(J(one));
    forged.credential.response.clientDataJSON = b64u(J(Object.assign({}, cd, { origin: 'https://vaultiqueboutique.com.evil.example' })));
    const r1 = await ask(forged);
    const two = await realAnswer();
    const sig = unb64u(two.credential.response.signature); sig[sig.length - 6] ^= 1;
    const flipped = JSON.parse(J(two)); flipped.credential.response.signature = b64u(sig);
    const r2 = await ask(flipped);
    const r3 = await ask(one);               // the real answer, unaltered, but its challenge was spent on the forged try
    is(r1.code === 400 && /Origin/.test(r1.j.msg) && r2.code === 400 && /signature|asn1|decod|encoding/i.test(r2.j.msg) &&
       r3.code === 400 && /already been used/.test(r3.j.msg) && PASSKEYS[0].signCount > 0,
       'the stand-in really checks: another address, a signature one bit wrong, and a challenge used twice are all refused', J([r1, r2, r3]));

    /* The rest of what can go wrong, each in the customer's words. */
    const words = await A.page.evaluate(() => {
      const W = window.VBP_ACCOUNT.passkeyWords;
      const e = (o) => Object.assign(new Error(o.message || ''), o);
      return {
        off: W(e({ message: 'Passkeys are disabled', status: 422, code: 'passkey_disabled' }), 'in'),
        rate: W(e({ message: 'Request rate limit reached', status: 429, code: 'over_request_rate_limit' }), 'add'),
        net: W(e({ name: 'AuthRetryableFetchError', message: 'Failed to fetch' }), 'in'),
        domain: W(e({ name: 'SecurityError', code: 'ERROR_INVALID_RP_ID', message: 'The RP ID "x" is invalid for this domain' }), 'check'),
        gone: W(e({ message: 'Passkey not found', status: 404, code: 'not_found' }), 'remove'),
        odd: W(e({ message: 'Something unexpected', status: 500 }), 'add'),
        unsupported: W(e({ message: 'Browser does not support WebAuthn' }), 'in'),
      };
    });
    is(words.off === 'Passkeys are not available just now. Sign in with your email and password below.' &&
       words.rate === 'Too many attempts. Please wait a minute and try again.' &&
       words.net === 'We could not reach the server. Check your connection and try again.' &&
       words.domain === 'Passkeys for this shop work only at localhost. Open the shop there, or use your password instead.' &&
       words.gone === 'That passkey had already been removed.' &&
       words.odd === 'The passkey could not be added just now. Please try again.' &&
       words.unsupported === 'This browser cannot use passkeys. Sign in with your email and password below.',
       'and the rest: switched off in Supabase, too many tries, no connection, the wrong address, already gone, the unexpected', J(words));

    /* ------------------------------------------------------------------ 7 */
    console.log('\n7. Wrong account: somebody else\'s passkey on the same phone');
    is(await passwordSignIn(A.page, OTHER.email, OTHER.password), 'a second account signs in on the same phone');
    await goAccount(A.page, 'passkeys');
    await A.page.waitForSelector('.pk-none', { timeout: 15000 });
    await A.page.click('.pk-add');
    await confirmWith(A.page, 'password', OTHER.password);
    await A.page.waitForSelector('.pk-make-go', { timeout: 10000 });
    await A.page.click('.pk-make-go');
    await until(A.page, () => /^Added ✓/.test((document.querySelector('.pk-msg') || {}).textContent || ''));
    creds = await A.creds();
    const mine = creds.find(c => Buffer.from(c.userHandle, 'base64').toString('hex') === BUYER.id.replace(/-/g, ''));
    const theirs = creds.find(c => Buffer.from(c.userHandle, 'base64').toString('hex') === OTHER.id.replace(/-/g, ''));
    is(creds.length === 2 && !!mine && !!theirs, 'the phone now holds a passkey for each account');
    await signOutHere(A.page);
    await passwordSignIn(A.page, BUYER.email, BUYER.password);
    const mainB = await mainToken(A.page);
    await A.remove(mine.credentialId);       // so the phone can only offer the other account's
    await goAccount(A.page, 'passkeys');
    await A.page.waitForSelector('.pk-item', { timeout: 15000 });
    pk0 = PK.length; au0 = AUTH.length;
    await A.page.click('.pk-add');           // adding a second passkey: a check that may be a passkey
    await confirmWith(A.page, 'passkey');
    await until(A.page, () => /different account/.test((document.querySelector('.ac-fresh-msg') || {}).textContent || ''));
    const wrong = since(AUTH, au0);
    const theirSid = (wrong.find(x => x.how === 'passkey') || {}).sid;
    is((await text(A.page, '.ac-fresh-msg')) === 'That passkey is for a different account, so nothing was changed. Use a passkey for ' +
       'buyer@example.com, or your password.', 'a check passed by the other account\'s passkey: refused, and said', await text(A.page, '.ac-fresh-msg'));
    is(!!theirSid && wrong.some(x => x.what === 'sign-out' && x.sid === theirSid) && !since(PK, pk0).some(x => /^register/.test(x.what)),
       'that other sign-in is ended at once, and nothing is begun', J(wrong));
    is((await mainToken(A.page)) === mainB && !!TOKENS[mainB] &&
       (await A.page.evaluate(() => window.VBP_ACCOUNT.state.user.email)) === BUYER.email,
       'the page is still signed in as its own customer, on its own sign-in');
    await A.page.click('.ac-fresh-cancel');
    await A.add(mine);
    await A.remove(theirs.credentialId);     // from here on, the phone holds this account's passkey only

    /* ------------------------------------------------------------------ 8 */
    console.log('\n8. The password changed, with a passkey as the check');
    await goAccount(A.page, 'password');
    await A.page.waitForSelector('.pk-pw-alt', { timeout: 15000 });
    await A.page.click('.pk-pw-alt');
    is(!(await shown(A.page, '#ac_curpw')) && (await text(A.page, '.ac-card .btn-gold')) === 'Confirm with passkey and change',
       'Use a passkey instead of the password you use now: that box goes, and the button says what happens');
    await A.page.fill('#ac_newpw', 'a-new-password-3');
    await A.page.fill('#ac_newpw2', 'a-new-password-3');
    au0 = AUTH.length;
    const oldMain = await mainToken(A.page);
    await A.page.click('.ac-card .btn-gold');
    await until(A.page, () => /Your password is changed/.test(document.body.textContent));
    const ch = since(AUTH, au0);
    const pkIn = ch.find(x => x.how === 'passkey');
    const changed = ch.find(x => x.what === 'password-changed');
    const newMain = await mainToken(A.page);
    is(!!pkIn && pkIn.as === BUYER.email && !!changed && changed.sid === pkIn.sid && BUYER.password === 'a-new-password-3',
       'changed by the passkey check\'s own sign-in, for this account', J(ch));
    is(sidOf(newMain) === pkIn.sid && !TOKENS[oldMain] && (await A.page.evaluate(() => window.VBP_ACCOUNT.state.user.email)) === BUYER.email,
       'the page carries on signed in, on that sign-in; the one before it is ended, as Supabase ends every other on a new password', J({ old: !!TOKENS[oldMain] }));
    is(await signOutHere(A.page).then(() => passwordSignIn(A.page, BUYER.email, 'a-new-password-3')), 'and the new password signs in');
    BUYER.password = 'the-right-password-1';

    /* ------------------------------------------------------------------ 9 */
    console.log('\n9. Unsupported browser, and the password fallback');
    const N = await open({ noPasskeys: true });
    await goAccount(N.page);
    await N.page.waitForSelector('#ac_email', { timeout: 15000 });
    is(!(await N.page.$('.pk-continue')) && !(await N.page.$('.pk-or')), 'a browser that cannot do passkeys: no passkey button, the form as before');
    is(await passwordSignIn(N.page, BUYER.email, BUYER.password), 'the password signs in');
    await goAccount(N.page, 'passkeys');
    await N.page.waitForSelector('.pk-item', { timeout: 15000 });
    is(!(await N.page.$('.pk-add')) && /^This browser cannot make or use passkeys\./.test(await text(N.page, '.pk-unsupported')) &&
       (await N.page.$$('.pk-item')).length === 1,
       'Passkeys says this browser cannot make one, and still lists the account\'s own', await text(N.page, '.pk-unsupported'));
    await goAccount(N.page, 'close');
    await N.page.waitForSelector('.ac-danger', { timeout: 15000 });
    await N.page.click('.ac-danger');
    await until(N.page, () => /permanently/.test(document.querySelector('.ac-danger').textContent));
    await N.page.click('.ac-danger');
    await N.page.waitForSelector('#ac_fresh_pw', { timeout: 10000 });
    is(!(await N.page.$('.ac-fresh-pk')), 'and a fresh check there (closing the account) offers only the password');
    await N.page.click('.ac-fresh-cancel');
    await N.ctx.close();

    /* ----------------------------------------------------------------- 10 */
    console.log('\n10. Download my personal data names the passkeys');
    await goAccount(A.page, 'data');
    await A.page.waitForSelector('.pt-data-json', { timeout: 15000 });
    const [dl] = await Promise.all([A.page.waitForEvent('download', { timeout: 15000 }), A.page.click('.pt-data-json')]);
    const data = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
    is(Array.isArray(data.passkeys) && data.passkeys.length === 1 && data.passkeys[0].name === 'My work phone' &&
       !!data.passkeys[0].created_at && !!data.passkeys[0].last_used_at && J(data.passkeys).indexOf('credId') < 0,
       'the data file lists each passkey: its name and days, and nothing of its keys', J(data.passkeys));
    const [dl2] = await Promise.all([A.page.waitForEvent('download', { timeout: 15000 }), A.page.click('.pt-data')]);
    const pdf = fs.readFileSync(await dl2.path(), 'latin1');
    is(/\(Passkeys\) Tj/.test(pdf) && /\(My work phone: added \d{1,2}\/\d{2}\/\d{4},/.test(pdf),
       'and so does the PDF, under Your account');

    /* ----------------------------------------------------------------- 11 */
    console.log('\n11. Deleted: the last passkey removed; it no longer opens the account');
    await goAccount(A.page, 'passkeys');
    await A.page.waitForSelector('.pk-item', { timeout: 15000 });
    pk0 = PK.length; au0 = AUTH.length;
    await A.page.click('.pk-remove');
    await A.page.waitForSelector('#ac_fresh_pw', { timeout: 10000 });
    const lastWhy = await text(A.page, '.ac-fresh-why');
    is(!(await A.page.$('.ac-fresh-pk')) && /^This is your only passkey\. Removing it is fine: you then sign in with your email and password/.test(lastWhy) &&
       /it is your password itself that confirms it\.$/.test(lastWhy),
       'the last one: the screen says why that is fine, and only the password confirms it (so nobody is locked out)', lastWhy);
    await A.page.fill('#ac_fresh_pw', 'not-it');
    await A.page.click('.ac-fresh-go');
    await until(A.page, () => /Email me a link/.test((document.querySelector('.ac-fresh-msg') || {}).textContent || ''));
    is((await text(A.page, '.ac-fresh-msg')) === 'That is not your password. No password yet, or forgotten it? Set one first, with Email me a link ' +
       'on the Password page: this passkey stays until you have.' && !since(PK, pk0).some(x => x.what === 'delete'),
       'without a working password the last passkey stays, and the screen says how to set one');
    await A.page.fill('#ac_fresh_pw', BUYER.password);
    await A.page.click('.ac-fresh-go');
    await until(A.page, () => /^Removed ✓/.test((document.querySelector('.pk-lmsg') || {}).textContent || ''));
    const del = since(PK, pk0).filter(x => x.what === 'delete');
    const chk = since(AUTH, au0).find(x => x.what === 'sign-in' && x.ok);
    is(del.length === 1 && !!chk && del[0].sid === chk.sid && PASSKEYS.filter(k => k.userId === BUYER.id).length === 0 &&
       (await text(A.page, '.pk-lmsg')) === 'Removed ✓ You sign in with your email and password now.' && !!(await A.page.$('.pk-none')),
       'removed, through the check\'s own sign-in; the list is empty; it says how to sign in now', J(del));
    await signOutHere(A.page);
    pk0 = PK.length;
    await A.page.click('.pk-continue');
    await until(A.page, () => /not accepted/.test((document.querySelector('.pk-start-msg') || {}).textContent || ''));
    is(since(PK, pk0).some(x => x.what === 'auth-verify' && !x.ok && /not found/.test(x.why)) && !(await A.page.$('.pt-li')) &&
       /delete it from this phone’s passkeys too, and sign in with your email and password below\.$/.test(await text(A.page, '.pk-start-msg')),
       'the phone still offers it, but it opens nothing, and the page says what to do', await text(A.page, '.pk-start-msg'));
    is(await passwordSignIn(A.page, BUYER.email, BUYER.password), 'and the password still signs in');

    /* ----------------------------------------------------------------- 12 */
    console.log('\n12. Closing the account, with a passkey as the check (the real function)');
    await goAccount(A.page, 'passkeys');
    await A.page.waitForSelector('.pk-none', { timeout: 15000 });
    await A.page.click('.pk-add');
    await confirmWith(A.page, 'password', BUYER.password);
    await A.page.waitForSelector('.pk-make-go', { timeout: 10000 });
    await A.page.click('.pk-make-go');
    await until(A.page, () => /^Added ✓/.test((document.querySelector('.pk-msg') || {}).textContent || ''));
    await goAccount(A.page, 'close');
    await A.page.waitForSelector('.ac-danger', { timeout: 15000 });
    await A.page.click('.ac-danger');
    await until(A.page, () => /permanently/.test(document.querySelector('.ac-danger').textContent));
    let c0 = CLOSES.length;
    await A.page.click('.ac-danger');
    await A.page.waitForSelector('#ac_fresh_pw', { timeout: 10000 });
    is(CLOSES.length === c0 && !!(await A.page.$('.ac-fresh-pk')) &&
       (await text(A.page, '.ac-fresh-why')) === 'Closing your account needs a fresh check that it is you.',
       'after the two presses, the fresh check, and nothing sent yet');
    await A.page.click('.ac-fresh-cancel');
    is(CLOSES.length === c0 && !(await A.page.$('.ac-fresh')) && !(await A.page.evaluate(() => document.querySelector('.ac-danger').disabled)),
       'Cancel: nothing sent, and the button ready again');
    /* A page from before build 102 sends no check: the real function refuses it. */
    const oldPage = await A.page.evaluate(async () => {
      const r = await fetch('/.netlify/functions/account-delete', { method: 'POST', headers: { Authorization: 'Bearer ' + window.VBP_ACCOUNT.accessToken() } });
      return { code: r.status, body: await r.json() };
    });
    is(oldPage.code === 401 && oldPage.body.check === true && /Reload this page/.test(oldPage.body.error) && !BUYER.gone,
       'a request with no check (a page from before build 102): the real function closes nothing', J(oldPage));
    au0 = AUTH.length; c0 = CLOSES.length;
    await A.page.click('.ac-danger');
    await confirmWith(A.page, 'passkey');
    await until(A.page, () => !!document.querySelector('#ac_email'));
    const closed = since(CLOSES, c0);
    const pkCheck = since(AUTH, au0).find(x => x.how === 'passkey');
    is(closed.length === 1 && closed[0].code === 200 && !!pkCheck && sidOf(closed[0].sent.fresh) === pkCheck.sid && BUYER.gone === true,
       'closed by the real function, with the passkey check\'s own sign-in as the proof, and the page signed out', J({ closed, pkCheck }));
    is(PASSKEYS.every(k => k.userId !== BUYER.id), 'the account\'s passkeys went with it');
    await A.ctx.close();

    /* ----------------------------------------------------------------- 13 */
    console.log('\n13. Settings > Customer Accounts: the switch, off by default; the address, checked');
    await adminSettings();

    is(errors.length === 0, 'no script error on any page', errors.join(' | '));
  } catch (e) {
    is(false, 'the test itself broke', e && e.stack);
  }
  await browser.close();
  server.close();
  console.log('\n  ' + (failures ? failures + ' of ' + checks + ' checks FAILED'
                                : 'passkeys in the browser: all ' + checks + ' checks passed'));
  process.exit(failures ? 1 : 0);
})();

/* ---- 13: the admin's settings page, with the admin's own stand-in for
   supabase-js (as tests/emails-settings.browser.cjs) ---- */
const ADMIN_SUPA = `
(function () {
  var S = window.__SETUP || {};
  var DB = { site_settings: S.pub || {}, site_settings_private: {} };
  window.__writes = [];
  function answer(st) {
    if (st.table === 'admins') return { data: [{ id: 'u1' }], error: null };
    if (st.table === 'site_settings' || st.table === 'site_settings_private') {
      var rows = DB[st.table];
      if (st.op === 'upsert') { window.__writes.push({ table: st.table, row: JSON.parse(JSON.stringify(st.row)) }); rows[st.row.key] = st.row.data; return { data: null, error: null }; }
      if (st.key) return { data: rows[st.key] ? { data: rows[st.key] } : null, error: null };
      return { data: Object.keys(rows).map(function (k) { return { key: k, data: rows[k] }; }), error: null };
    }
    return { data: st.one ? null : [], error: null, count: 0 };
  }
  function from(table) {
    var st = { table: table, op: 'select', key: null, row: null, one: false };
    var b = {};
    ['select','neq','gt','gte','lt','lte','order','limit','range','in','is','or','not','ilike','like','match','filter','contains']
      .forEach(function (k) { b[k] = function () { return b; }; });
    b.eq = function (col, val) { if (col === 'key') st.key = val; return b; };
    b.single = b.maybeSingle = function () { st.one = true; return b; };
    b.upsert = function (row) { st.op = 'upsert'; st.row = row; return b; };
    b.insert = function (row) { st.op = 'insert'; st.row = row; return b; };
    b.update = function (row) { st.op = 'update'; st.row = row; return b; };
    b.delete = function () { st.op = 'delete'; return b; };
    b.then = function (ok, bad) { return Promise.resolve(answer(st)).then(ok, bad); };
    return b;
  }
  window.supabase = { createClient: function () {
    var session = { access_token: 'tok-owner', user: { id: 'u1', email: 'owner@example.com', email_confirmed_at: 'x' } };
    return {
      auth: {
        getSession: function () { return Promise.resolve({ data: { session: session } }); },
        getUser: function () { return Promise.resolve({ data: { user: session.user } }); },
        onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; },
        signOut: function () { return Promise.resolve({ error: null }); },
        mfa: {
          getAuthenticatorAssuranceLevel: function () { return Promise.resolve({ data: { currentLevel: 'aal1', nextLevel: 'aal1' }, error: null }); },
          listFactors: function () { return Promise.resolve({ data: { totp: [], all: [] }, error: null }); }
        }
      },
      from: from,
      rpc: function (n) {
        var r = n === 'my_access' ? { data: S.access, error: null } : { data: null, error: null };
        var t = from('rpc'); t.then = function (ok, bad) { return Promise.resolve(r).then(ok, bad); }; return t;
      },
      channel: function () { var ch = { on: function () { return ch; }, subscribe: function () { return ch; } }; return ch; },
      removeChannel: function () {},
      storage: { from: function () { return { list: function () { return Promise.resolve({ data: [] }); },
        getPublicUrl: function () { return { data: { publicUrl: '' } }; } }; } }
    };
  } };
})();`;

async function adminSettings() {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 1400 } });
  await ctx.addInitScript('window.__SETUP = ' + J({ access: { is_admin: true, is_owner: true, active: true, must_change_password: false },
    pub: { general: { businessName: 'Vaultique Boutique Point' }, 'customer-accounts': { accountsEnabled: true } } }) + ';');
  await ctx.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ status: 200, contentType: 'text/javascript',
    body: /supabase-js/.test(r.request().url()) ? ADMIN_SUPA : '' }));
  await ctx.route('**/fonts.googleapis.com/**', r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await ctx.route('**/cdnjs.cloudflare.com/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
  await ctx.route('**/assets/vendor/supabase-js-*', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: ADMIN_SUPA }));
  await ctx.route('**/assets/vendor/leaflet-*/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(String(e.message || e)));
  await page.goto(ORIGIN + '/admin.html#/settings/customer-accounts', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#f_passkeys', { state: 'attached', timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(800);
  const vis = id => page.evaluate(i => { const e = document.getElementById(i); const f = e && e.closest('.field'); return !!f && !f.classList.contains('hide') && f.offsetParent !== null; }, id);
  const st = await page.evaluate(() => ({ on: (document.getElementById('f_passkeys') || {}).checked,
    sign: !!document.querySelector('#f_passkeys') }));
  is(st.sign && st.on === false && !(await vis('f_passkeyDomain')), 'Passkeys: off by default, and the address hidden while off', J(st));
  const note = await page.evaluate(() => { const g = [...document.querySelectorAll('.note-field')].find(n => /Switch passkeys on in Supabase first/.test(n.textContent)); return g ? g.textContent : ''; });
  is(/Vaultique Boutique/.test(note) && /https:\/\/vaultiqueboutique\.com/.test(note) && /WEBSITE-102/.test(note),
     'a note first: switch them on in Supabase, with the name, the domain and the address, as the notes say', note);
  await page.evaluate(() => document.getElementById('f_passkeys').click());
  is(await vis('f_passkeyDomain') && (await page.evaluate(() => document.getElementById('f_passkeyDomain').value)) === 'vaultiqueboutique.com',
     'on: the address, already vaultiqueboutique.com');
  const tryDomain = async (v) => {
    await page.fill('#f_passkeyDomain', v);
    const n = await page.evaluate(() => window.__writes.length);
    await page.click('.save-bar .btn-gold');
    await page.waitForTimeout(500);
    return { err: await page.evaluate(() => (document.getElementById('f_passkeyDomain').closest('.field').querySelector('.err-txt') || {}).textContent || ''),
             wrote: (await page.evaluate(() => window.__writes.length)) > n };
  };
  const bad1 = await tryDomain('https://vaultiqueboutique.com/');
  const bad2 = await tryDomain('');
  const bad3 = await tryDomain('vaultique boutique.com');
  is(/^Just the address/.test(bad1.err) && !bad1.wrote && /^Passkeys need the address/.test(bad2.err) && !bad2.wrote &&
     /^Just the address/.test(bad3.err) && !bad3.wrote, 'an address with https://, an empty one, or one with a space: refused, nothing saved', J([bad1, bad2, bad3]));
  const good = await tryDomain('vaultiqueboutique.com');
  await page.waitForTimeout(400);
  const w = await page.evaluate(() => window.__writes.filter(x => x.row && x.row.key === 'customer-accounts').pop());
  is(good.wrote && !good.err && w && w.row.data.passkeys === true && w.row.data.passkeyDomain === 'vaultiqueboutique.com' &&
     w.row.data.accountsEnabled === true, 'saved: on, for vaultiqueboutique.com, and the rest of the section as it was', J(w && w.row.data));
  await ctx.close();
}
