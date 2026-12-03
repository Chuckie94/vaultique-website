/* ===========================================================================
   SUPABASE'S NEWER KEYS -- build 95 (D12)

   Supabase has two kinds of key. The legacy pair (the public anon key in
   config.js, the service_role key in Netlify) are tokens signed with one
   project secret, so neither can be replaced alone. The newer keys, a
   publishable key (sb_publishable_...) and a secret key (sb_secret_...),
   are made and ended one at a time. Both kinds work at once until the
   legacy pair is switched off in Supabase.

   THE STAND-IN. Supabase cannot be reached from here, so its gateway is
   played by this file, by the rules Supabase writes down and its own
   command-line tool follows (HttpProxy.ts, bearerValueFor):
     - the newer keys are read from the apikey header; from the address
       only for the live connection (WebSocket). A secret key is refused
       when the request says it comes from a browser;
     - a newer key with no Authorization, or with "Bearer" and the same
       key, runs as that key's role; a person's own token on Authorization
       is passed on as theirs; "Bearer" and a different sb_ key is refused;
     - a legacy key runs as the role in the token on Authorization; with
       none there the database falls back to anon, which is why a legacy
       service key has always gone on both headers;
     - once switched off, a legacy key is refused.
   Behind it, each place answers by role, as the database's row rules and
   the sign-in service do: the server's records and the staff accounts only
   for service_role.

   What this proves: with the legacy pair every request is exactly what it
   was before; with the newer keys the same work is done as the database's
   service role; the check on Infrastructure Health says which questions
   Supabase answers, and never shows a key; the unsubscribe links already
   sent keep working through the change. It does not prove Supabase's real
   gateway behaves like this stand-in: that is what the check is for, on
   the live shop, before the legacy pair is switched off (KEYS.md, part 3).
   =========================================================================== */
const http = require('http');
const crypto = require('crypto');
const path = require('path');

let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x ? '\n      ' + x : '')); } };
const ROOT = path.join(__dirname, '..');
const F = path.join(ROOT, 'netlify', 'functions');
const fn = (name) => require(path.join(F, name));
const freshAll = () => Object.keys(require.cache).forEach((k) => {
  if (k.indexOf(F) === 0 || k.indexOf(path.join(ROOT, 'tools')) === 0) delete require.cache[k];
});

const jwt = (payload) => [{ alg: 'HS256', typ: 'JWT' }, payload].map((o) => Buffer.from(JSON.stringify(o)).toString('base64url')).join('.') +
  '.c2lnbmF0dXJlLW9mLXRoZS10b2tlbg';
const LEGACY_ANON = jwt({ iss: 'supabase', ref: 'standin', role: 'anon', iat: 1700000000, exp: 2000000000 });
const LEGACY_SERVICE = jwt({ iss: 'supabase', ref: 'standin', role: 'service_role', iat: 1700000000, exp: 2000000000 });
const PUB = 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH';    // the shape Supabase's own tool uses
// The secret one is made up, and put together only when the test runs, so
// no file holds a key in a real one's shape. Build 95 was first sent with
// the example secret key Supabase's local tool prints for everybody here,
// and GitHub's push protection stopped the upload (secure-publish.test.cjs
// now checks every file for that shape).
const SECRET = ['sb', 'secret', 'StandInMadeUpForTests0', 'NotAKey0'].join('_');
const OWNER_ID = '11111111-2222-3333-4444-555555555555';
const OWNER = jwt({ role: 'authenticated', sub: OWNER_ID, aal: 'aal2', exp: 2000000000 });
const STAFF = jwt({ role: 'authenticated', sub: '99999999-2222-3333-4444-555555555555', aal: 'aal1', exp: 2000000000 });
const NAME = new Map([[LEGACY_ANON, 'legacy anon'], [LEGACY_SERVICE, 'legacy service_role'], [PUB, 'publishable'], [SECRET, 'secret'],
                      [OWNER, 'owner\'s token'], [STAFF, 'staff token']]);
const nameOf = (v) => (v === undefined ? 'none' : NAME.get(v) || 'other');
const KEYS = [LEGACY_ANON, LEGACY_SERVICE, PUB, SECRET];

/* ---- the stand-in gateway ---------------------------------------------- */
const G = { legacyOn: true, seen: [], counts: new Map(), row: null };
const roleOf = (t) => { try { return JSON.parse(Buffer.from(String(t).split('.')[1], 'base64url').toString('utf8')).role || null; } catch (e) { return null; } };

function gateway(req, url) {
  const live = url.pathname === '/realtime/v1/websocket';
  let apikey = req.headers.apikey;
  const inAddress = url.searchParams.get('apikey');
  if (apikey === undefined && inAddress) {
    if (live || !/^sb_/.test(inAddress)) apikey = inAddress;
    else return { refuse: 401, why: 'a newer key in the address' };
  }
  if (apikey === undefined) return { refuse: 401, why: 'No API key found in request' };
  const auth = req.headers.authorization;
  if (apikey === PUB || apikey === SECRET) {
    if (apikey === SECRET && /Mozilla\//.test(String(req.headers['user-agent'] || ''))) return { refuse: 401, why: 'a secret key from a browser' };
    const own = apikey === SECRET ? 'service_role' : 'anon';
    if (auth === undefined || live) return { role: own };
    if (/^Bearer sb_/.test(auth)) return auth === 'Bearer ' + apikey ? { role: own } : { refuse: 401, why: 'a different sb_ key on Authorization' };
    const r = roleOf(auth.replace(/^Bearer\s+/, ''));
    return r ? { role: r } : { refuse: 401, why: 'not a token' };
  }
  const legacy = roleOf(apikey);
  if (legacy === 'anon' || legacy === 'service_role') {
    if (!G.legacyOn) return { refuse: 401, why: 'Legacy API keys are disabled' };
    if (live) return { role: legacy };
    if (auth === undefined) return { role: 'anon' };
    const r = /^Bearer sb_/.test(auth) ? null : roleOf(auth.replace(/^Bearer\s+/, ''));
    return r ? { role: r } : { refuse: 401, why: 'not a token' };
  }
  return { refuse: 401, why: 'Invalid API key' };
}

function answer(req, url, g, body) {
  const p = url.pathname, m = req.method, svc = g.role === 'service_role';
  const auth = String(req.headers.authorization || '').replace(/^Bearer\s+/, '');
  let data = null;
  try { data = body ? JSON.parse(body) : null; } catch (e) { data = null; }
  if (p === '/rest/v1/rpc/may_monitor' || p === '/rest/v1/rpc/is_shop_owner') return [200, auth === OWNER];
  if (p === '/rest/v1/rpc/throttle') {
    if (!svc) return [401, { code: '42501', message: 'permission denied for function throttle' }];
    const k = data.p_bucket + '|' + data.p_key;
    const n = G.counts.get(k) || 0;
    if (n >= data.p_max) return [400, { code: 'P0001', message: 'Too many requests' }];
    G.counts.set(k, n + 1);
    return [204, null];
  }
  if (p === '/rest/v1/site_settings_private') {
    if (m === 'POST') {
      if (!svc) return [401, { code: '42501', message: 'new row violates row-level security policy for table "site_settings_private"' }];
      const rows = Array.isArray(data) ? data : [data];
      rows.forEach((r) => { if (r && r.key === 'key-check') G.row = r; });
      return [201, null];
    }
    if (!svc) return [200, []];
    const q = url.searchParams.get('key');
    if (q === 'eq.key-check') return [200, G.row ? [{ data: G.row.data }] : []];
    if (q === 'eq.chat_push') return [200, [{ data: { vapidPrivate: 'stand-in', vapidPublic: 'stand-in' } }]];
    return [200, []];
  }
  if (p === '/rest/v1/site_settings') return [200, [{ key: 'general' }]];
  if (p === '/rest/v1/admins') {
    if (m === 'POST') return svc ? [201, [data]] : [401, { code: '42501', message: 'new row violates row-level security policy' }];
    return [200, svc && url.searchParams.get('role') === 'eq.owner' ? [{ id: OWNER_ID }] : []];
  }
  if (p === '/rest/v1/site_events') return [200, svc ? [{ id: 1 }] : []];
  if (p === '/rest/v1/site_places') return svc ? [201, null] : [401, { code: '42501', message: 'new row violates row-level security policy' }];
  if (p === '/rest/v1/rpc/site_prune') return svc ? [200, 12] : [401, { code: '42501', message: 'permission denied for function site_prune' }];
  if (p === '/rest/v1/rpc/job_note') return svc ? [204, null] : [401, { code: '42501', message: 'permission denied' }];
  if (p.indexOf('/auth/v1/admin/') === 0) {
    if (!svc) return [403, { msg: 'User not allowed' }];
    if (m === 'POST') return [200, { id: '22222222-2222-3333-4444-555555555555', email: (data && data.email) || '' }];
    return [200, m === 'GET' ? { users: [] } : {}];
  }
  if (p === '/auth/v1/health') return [200, { name: 'GoTrue' }];
  if (p === '/auth/v1/user') return auth === OWNER ? [200, { id: OWNER_ID, email: 'owner@shop.test' }] : [401, { msg: 'invalid token' }];
  if (p === '/storage/v1/bucket') return [200, svc ? [{ id: 'product-images' }] : []];
  if (p.indexOf('/storage/v1/object/list/') === 0) return [200, []];
  return [200, []];
}

const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const url = new URL(req.url, 'http://x');
    const g = gateway(req, url);
    G.seen.push({ method: req.method, path: url.pathname, apikey: req.headers.apikey, auth: req.headers.authorization,
                  inAddress: url.searchParams.get('apikey'), role: g.role || null, refused: g.refuse || 0, why: g.why || '', body });
    if (g.refuse) { res.writeHead(g.refuse, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ message: g.why })); }
    const [status, out] = answer(req, url, g, body);
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(out === null || out === undefined || status === 204 ? '' : JSON.stringify(out));
  });
});
/* The live connection: the upgrade, then Phoenix's heartbeat answered. */
server.on('upgrade', (req, socket) => {
  const url = new URL(req.url, 'http://x');
  const g = gateway(req, url);
  G.seen.push({ method: 'WS', path: url.pathname, apikey: undefined, auth: undefined, inAddress: url.searchParams.get('apikey'),
                role: g.role || null, refused: g.refuse || 0, why: g.why || '' });
  socket.on('error', () => {});
  if (url.pathname !== '/realtime/v1/websocket' || g.refuse) {
    socket.end('HTTP/1.1 ' + (g.refuse || 404) + ' Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
    return;
  }
  const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  let buf = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const op = buf[0] & 0x0f, masked = (buf[1] & 0x80) !== 0;
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      const need = off + (masked ? 4 : 0) + len;
      if (buf.length < need) return;
      const mask = masked ? buf.slice(off, off + 4) : null;
      const data = Buffer.from(buf.slice(off + (masked ? 4 : 0), need));
      if (mask) for (let i = 0; i < data.length; i++) data[i] ^= mask[i % 4];
      buf = buf.slice(need);
      if (op === 8) { try { socket.end(Buffer.from([0x88, 0])); } catch (e) { /* gone */ } return; }
      if (op === 1) {
        let msg = null;
        try { msg = JSON.parse(data.toString('utf8')); } catch (e) { msg = null; }
        if (msg && msg.event === 'heartbeat') {
          const reply = Buffer.from(JSON.stringify({ topic: 'phoenix', event: 'phx_reply', payload: { status: 'ok', response: {} }, ref: msg.ref }));
          socket.write(Buffer.concat([Buffer.from([0x81, reply.length]), reply]));
        }
      }
    }
  });
});

/* ---- the shop's settings, as Netlify and config.js would hold them ----- */
function setKeys(o) {
  ['SUPABASE_SERVICE_ROLE_KEY', 'WEB_SUPABASE_SERVICE_KEY', 'SUPABASE_SECRET_KEY'].forEach((k) => { delete process.env[k]; });
  if (o.service) process.env.SUPABASE_SERVICE_ROLE_KEY = o.service;
  if (o.secret) process.env.SUPABASE_SECRET_KEY = o.secret;
  process.env.WEB_SUPABASE_ANON_KEY = o.public;
  freshAll();
}
const ev = (method, extra) => Object.assign({ httpMethod: method, headers: { 'x-nf-client-connection-ip': '102.68.0.9' } }, extra || {});
const quietly = async (f) => {
  const was = [console.error, console.log, console.warn];
  console.error = console.log = console.warn = () => {};
  try { return await f(); } finally { [console.error, console.log, console.warn] = was; }
};

/* The work the server does with its key, one piece of each kind: the
   database (orders, the limits, the nightly tidy-up and its record), the
   phone notifications, the visit's place, a new member of staff, a
   customer's login removed, and the backups' pictures. */
async function serverWork() {
  const out = {};
  const P = fn('_pay');
  out.orders = await P.svc('GET', 'orders?select=id&limit=1').then(() => true, (e) => e.message);
  out.limit = await fn('_limits').over(ev('GET'), 'places');
  const prune = await quietly(() => fn('site-prune').handler());
  out.prune = JSON.parse(prune.body || '{}').message;
  out.push = await fn('chat-push').toOwners({ title: 'x', body: 'y' });
  await quietly(() => fn('visit-where').handler(ev('POST', { headers: { 'x-nf-client-connection-ip': '102.68.0.9', 'x-country': 'ZM' },
    body: JSON.stringify({ session: 'abcdef0123456789' }) })));
  const made = await quietly(() => fn('admin-users').handler({ httpMethod: 'POST', headers: { authorization: 'Bearer ' + OWNER },
    body: JSON.stringify({ action: 'create', email: 'new.staff@shop.test', role: 'agent' }) }));
  out.staff = made.statusCode;
  out.removed = await quietly(() => fn('account-delete')._internals.removeLogin('33333333-2222-3333-4444-555555555555'));
  const B = require(path.join(ROOT, 'tools', 'backup', 'backup.cjs'));
  const cfg = B.config(Object.assign({}, process.env, { BACKUP_DB_URL: 'postgresql://x', BACKUP_S3_ENDPOINT: 'https://s3.test', BACKUP_S3_REGION: 'r',
    BACKUP_S3_BUCKET: 'b', BACKUP_S3_KEY_ID: 'k', BACKUP_S3_SECRET: 's' }));
  out.pictures = await B.listPictures(cfg).then((l) => Array.isArray(l), (e) => e.message);
  return out;
}
const workDone = (o) => o.orders === true && o.limit === false && o.prune === 'pruned' && /no device/.test((o.push && o.push.why) || '') &&
  o.staff === 200 && o.removed === true && o.pictures === true;
/* Only the requests made with the server's key: the person's own token
   (callerIsOwner, /auth/v1/user) goes with the pages' key, as always. */
const serverCalls = (list) => list.filter((s) => s.apikey !== undefined && s.apikey !== PUB && s.apikey !== LEGACY_ANON);

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.WEB_SUPABASE_URL = 'http://127.0.0.1:' + server.address().port;
  process.env.BACKUP_SUPABASE_URL = process.env.WEB_SUPABASE_URL;

  /* ---- 1 ---------------------------------------------------------------- */
  console.log('\n1. How each key travels (_seo-data.js, keyHeaders)');
  setKeys({ service: LEGACY_SERVICE, public: LEGACY_ANON });
  const S = fn('_seo-data');
  is(JSON.stringify(S.keyHeaders(LEGACY_SERVICE)) === JSON.stringify({ apikey: LEGACY_SERVICE, Authorization: 'Bearer ' + LEGACY_SERVICE }),
     'the legacy service key: on both headers, exactly as every request before build 95');
  is(JSON.stringify(S.keyHeaders(LEGACY_ANON)) === JSON.stringify({ apikey: LEGACY_ANON, Authorization: 'Bearer ' + LEGACY_ANON }),
     'the legacy anon key: the same');
  is(JSON.stringify(S.keyHeaders(SECRET)) === JSON.stringify({ apikey: SECRET }), 'Supabase\'s newer secret key: on apikey only, as Supabase asks');
  is(JSON.stringify(S.keyHeaders(PUB)) === JSON.stringify({ apikey: PUB }), 'and the publishable key, the same');
  is(JSON.stringify(S.keyHeaders(SECRET, OWNER)) === JSON.stringify({ apikey: SECRET, Authorization: 'Bearer ' + OWNER }),
     'a person\'s own token goes on Authorization whatever the key');
  is(S.keyKind(LEGACY_ANON) === 'legacy anon' && S.keyKind(LEGACY_SERVICE) === 'legacy service_role' && S.keyKind(PUB) === 'publishable' &&
     S.keyKind(SECRET) === 'secret' && S.keyKind('') === 'missing' && S.keyKind('nonsense') === 'unknown',
     'each kind is named in words, for the health check, never shown');

  /* ---- 2 ---------------------------------------------------------------- */
  console.log('\n2. Which key the server uses');
  is(S.serviceKey() === LEGACY_SERVICE && S.serviceKeyFrom() === 'SUPABASE_SERVICE_ROLE_KEY', 'with the legacy key alone: that one, as now');
  setKeys({ service: LEGACY_SERVICE, secret: SECRET, public: LEGACY_ANON });
  let S2 = fn('_seo-data');
  is(S2.serviceKey() === SECRET && S2.serviceKeyFrom() === 'SUPABASE_SECRET_KEY' && fn('_pay').serviceKey() === SECRET,
     'SUPABASE_SECRET_KEY set: the newer secret key is used, by every function');
  is(JSON.stringify(S2.serviceKeys()) === JSON.stringify([SECRET, LEGACY_SERVICE]), 'both are known (for links signed before the change), the one in use first');
  setKeys({ service: LEGACY_SERVICE, secret: PUB, public: LEGACY_ANON });
  S2 = fn('_seo-data');
  const held = S2.secretKeySetting();
  is(S2.serviceKey() === LEGACY_SERVICE && held.set && !held.used && held.kind === 'publishable',
     'a publishable key put in SUPABASE_SECRET_KEY by mistake is not used, and the health check is told what it is');
  setKeys({ service: LEGACY_SERVICE, public: LEGACY_ANON });
  is(fn('_seo-data').serviceKey() === LEGACY_SERVICE, 'SUPABASE_SECRET_KEY deleted again: back to the legacy key (the way back, while Supabase keeps it on)');
  /* The backups (GitHub) read the same two secrets and choose the same way. */
  const backupKey = (extra) => require(path.join(ROOT, 'tools', 'backup', 'backup.cjs')).config(Object.assign({
    BACKUP_DB_URL: 'postgresql://x', BACKUP_S3_ENDPOINT: 'https://s3.test', BACKUP_S3_REGION: 'r', BACKUP_S3_BUCKET: 'b',
    BACKUP_S3_KEY_ID: 'k', BACKUP_S3_SECRET: 's', SUPABASE_SERVICE_ROLE_KEY: LEGACY_SERVICE }, extra)).serviceKey;
  is(backupKey({}) === LEGACY_SERVICE && backupKey({ SUPABASE_SECRET_KEY: SECRET }) === SECRET &&
     backupKey({ SUPABASE_SECRET_KEY: ' ' + SECRET + '\n' }) === SECRET && backupKey({ SUPABASE_SECRET_KEY: PUB }) === LEGACY_SERVICE &&
     backupKey({ SUPABASE_SECRET_KEY: LEGACY_ANON }) === LEGACY_SERVICE,
     'the backups choose the same way: the secret key when GitHub\'s SUPABASE_SECRET_KEY holds one, the legacy key when it holds anything else or nothing');

  /* ---- 3 ---------------------------------------------------------------- */
  console.log('\n3. The legacy pair: every request as it was');
  G.seen = []; G.counts.clear(); G.legacyOn = true;
  setKeys({ service: LEGACY_SERVICE, public: LEGACY_ANON });
  let work = await serverWork();
  let mine = serverCalls(G.seen);
  is(workDone(work), 'the server\'s work is done: the database, the limits, the tidy-up, phone notifications, a new member of staff, a login removed, the backups\' pictures',
     JSON.stringify(work));
  is(mine.length >= 12 && mine.every((s) => s.apikey === LEGACY_SERVICE && s.auth === 'Bearer ' + LEGACY_SERVICE && s.role === 'service_role'),
     'every one of its ' + mine.length + ' requests carried the service key on both headers and ran as service_role',
     JSON.stringify(mine.filter((s) => !(s.apikey === LEGACY_SERVICE && s.auth === 'Bearer ' + LEGACY_SERVICE)).map((s) => s.path + ' ' + nameOf(s.auth))));

  /* ---- 4 ---------------------------------------------------------------- */
  console.log('\n4. Supabase\'s newer keys: the same work, as the database\'s service role');
  G.seen = []; G.counts.clear();
  setKeys({ service: LEGACY_SERVICE, secret: SECRET, public: PUB });
  work = await serverWork();
  mine = serverCalls(G.seen);
  is(workDone(work), 'the same work is done with the secret key', JSON.stringify(work));
  is(mine.length >= 12 && mine.every((s) => s.apikey === SECRET && s.auth === undefined && s.role === 'service_role'),
     'every one of its ' + mine.length + ' requests carried the secret key on apikey alone, and Supabase ran it as service_role',
     JSON.stringify(mine.filter((s) => !(s.apikey === SECRET && s.auth === undefined)).map((s) => s.path + ' ' + nameOf(s.apikey) + '/' + nameOf(s.auth))));
  is(!G.seen.some((s) => s.apikey === LEGACY_SERVICE || s.auth === 'Bearer ' + LEGACY_SERVICE), 'and the legacy service key was not sent at all');
  is(G.seen.some((s) => s.path === '/rest/v1/rpc/is_shop_owner' && s.apikey === PUB && s.auth === 'Bearer ' + OWNER && s.role === 'authenticated'),
     'the owner\'s own token still goes with the pages\' key, and is read as theirs');
  G.seen = []; G.counts.clear(); G.legacyOn = false;
  work = await serverWork();
  is(workDone(work) && !G.seen.some((s) => s.refused), 'with the legacy pair switched off in Supabase: the same work, nothing refused', JSON.stringify(work));
  G.legacyOn = true;

  /* The stand-in's own rules, so that the above means something. */
  G.seen = [];
  const raw = async (headers, p) => (await fetch(process.env.WEB_SUPABASE_URL + (p || '/auth/v1/admin/users'), { headers })).status;
  is(await raw({ apikey: LEGACY_SERVICE }) === 403, 'the stand-in keeps Supabase\'s trap: a legacy service key on apikey alone runs as anon (so it was never sent that way)');
  is(await raw({ apikey: SECRET, 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/141' }) === 401, 'and refuses a secret key from a browser');
  is(await raw({ apikey: SECRET, Authorization: 'Bearer ' + PUB }) === 401, 'and a different sb_ key on Authorization');

  /* ---- 5 ---------------------------------------------------------------- */
  console.log('\n5. "Check Supabase\'s keys" (supabase-keys.js)');
  const K = () => fn('supabase-keys');
  setKeys({ service: LEGACY_SERVICE, public: LEGACY_ANON });
  let r = await K().handler(ev('GET'));
  is(r.statusCode === 405, 'asked any way but POST: 405');
  r = await K().handler(ev('POST'));
  is(r.statusCode === 403, 'without a sign-in: refused');
  r = await K().handler(ev('POST', { headers: { 'x-nf-client-connection-ip': '102.68.0.9', authorization: 'Bearer ' + STAFF } }));
  is(r.statusCode === 403, 'a member of staff without Settings: refused');
  const asOwner = () => ev('POST', { headers: { 'x-nf-client-connection-ip': '102.68.0.9', authorization: 'Bearer ' + OWNER } });
  G.counts.clear(); G.row = null;
  r = await K().handler(asOwner());
  let b = JSON.parse(r.body);
  is(r.statusCode === 200 && b.passed === 6 && b.failed === 0 && b.checks.length === 6,
     'the legacy pair: all six questions answered (the server\'s records, staff sign-ins, the file store; the pages\' settings, signing in, the live connection)',
     JSON.stringify(b.checks));
  is(b.keys.public === 'legacy anon' && b.keys.service === 'legacy service_role' && b.keys.serviceFrom === 'SUPABASE_SERVICE_ROLE_KEY',
     'it names the kinds in use and where the server\'s came from', JSON.stringify(b.keys));
  is(KEYS.every((k) => r.body.indexOf(k) < 0) && KEYS.every((k) => JSON.stringify(G.row).indexOf(k) < 0),
     'no key is in its answer, or in the row it keeps');
  is(G.row && G.row.data && G.row.data.passed === 6 && G.row.data.at === b.at, 'the result is kept in its own row, for the page to show the last check');
  const liveAsked = G.seen.filter((s) => s.method === 'WS').pop();
  is(liveAsked && liveAsked.inAddress === LEGACY_ANON && liveAsked.role === 'anon', 'the live connection was opened with the pages\' key in its address, as the pages\' library does');

  setKeys({ service: LEGACY_SERVICE, secret: SECRET, public: PUB });
  G.counts.clear();
  r = await K().handler(asOwner());
  b = JSON.parse(r.body);
  is(b.passed === 6 && b.keys.public === 'publishable' && b.keys.service === 'secret' && b.keys.serviceFrom === 'SUPABASE_SECRET_KEY',
     'the newer keys: all six answered, and it says they are the ones in use', JSON.stringify(b));
  G.legacyOn = false;
  G.counts.clear();
  r = await K().handler(asOwner());
  is(JSON.parse(r.body).passed === 6, 'and still with the legacy pair switched off in Supabase');

  /* Switched off too early, config.js still holding the anon key: the
     admin itself could not sign anybody in, so the button could not even be
     pressed (that is why KEYS.md has config.js changed and checked first).
     What the check would say, asked directly: */
  setKeys({ service: LEGACY_SERVICE, secret: SECRET, public: LEGACY_ANON });
  r = await K().handler(asOwner());
  is(r.statusCode === 403, 'legacy pair switched off while config.js still has the anon key: even the owner\'s sign-in is refused');
  b = await K().check();
  const pages = b.checks.filter((c) => c.who === 'pages');
  is(pages.length === 3 && pages.every((c) => c.ok === false) && /refused the key \(401\)/.test(pages.map((c) => c.why).join(' ')) &&
     b.checks.filter((c) => c.who === 'server').every((c) => c.ok === true),
     'and the check says exactly that: the server\'s three questions answered, the pages\' three refused by Supabase',
     JSON.stringify(b.checks));
  G.legacyOn = true;

  setKeys({ service: LEGACY_ANON, public: LEGACY_ANON });
  G.counts.clear();
  r = await K().handler(asOwner());
  b = JSON.parse(r.body);
  is(b.keys.service === 'legacy anon' && b.checks[0].ok === false && b.checks[1].ok === false,
     'the public key put where the service key goes: the server\'s questions fail (its records, the staff accounts)', JSON.stringify(b.checks.slice(0, 2)));

  setKeys({ service: LEGACY_SERVICE, public: LEGACY_ANON });
  G.counts.clear();
  const ws = global.WebSocket;
  global.WebSocket = undefined;
  r = await K().handler(asOwner());
  global.WebSocket = ws;
  b = JSON.parse(r.body);
  is(b.notTried === 1 && b.passed === 5 && /not tried/.test(b.checks[5].why), 'a server with no WebSocket: the live connection is "not tried", not failed');

  G.counts.clear();
  G.counts.set('supabase_keys|102.68.0.9', fn('_limits').DOORS.supabase_keys.max);
  G.seen = [];
  r = await K().handler(asOwner());
  is(r.statusCode === 429 && r.headers['Retry-After'] && !G.seen.some((s) => s.path.indexOf('/auth/v1/admin') === 0 || s.method === 'WS'),
     'six an hour from one connection; the seventh is refused before Supabase is asked anything', r.statusCode + ' ' + JSON.stringify(r.headers));

  /* ---- 6 ---------------------------------------------------------------- */
  console.log('\n6. Unsubscribe links already sent keep working through the change');
  setKeys({ service: LEGACY_SERVICE, public: LEGACY_ANON });
  const before = fn('_unsubscribe').token('n', 'ann@mail.test');
  setKeys({ service: LEGACY_SERVICE, secret: SECRET, public: PUB });
  let U = fn('_unsubscribe');
  const after = U.token('n', 'ann@mail.test');
  is(after !== before && U.read(after) && U.read(after).subject === 'ann@mail.test', 'a new link is signed with the key in use');
  is(U.read(before) && U.read(before).subject === 'ann@mail.test', 'a link from before the change still proves itself while the legacy key is in Netlify');
  is(U.read(before, SECRET) === null, 'asked with one key, only that key (as the opt-out page\'s own checks expect)');
  setKeys({ secret: SECRET, public: PUB });
  U = fn('_unsubscribe');
  is(U.read(before) === null && U.read(after) && U.read(after).subject === 'ann@mail.test',
     'once the legacy key is deleted from Netlify, an older link no longer proves itself (the page then asks for the address); newer links work');

  /* ---- 7 ---------------------------------------------------------------- */
  console.log('\n7. The health check and the pages');
  setKeys({ service: LEGACY_SERVICE, secret: PUB, public: LEGACY_ANON });
  const src = require('fs').readFileSync(path.join(F, 'health.js'), 'utf8');
  is(/keys: keysInUse\(\)/.test(src) && /SUPABASE_SECRET_KEY holds/.test(src), 'the admin\'s health answer says which kinds are in use, and when SUPABASE_SECRET_KEY holds the wrong one');
  const an = require('fs').readFileSync(path.join(ROOT, 'assets', 'analytics.js'), 'utf8');
  is((an.match(/KEY_IN_ADDRESS/g) || []).length === 3 && /var KEY_IN_ADDRESS = !\/\^sb_publishable_\/\.test\(KEY\);/.test(an),
     'the visit counter keeps a publishable key out of addresses (Supabase reads it from the header)');

  server.close();
  console.log(failures ? '\n  ✗ ' + failures + ' of ' + checks + ' checks FAILED' : '\n  Supabase\'s newer keys: all ' + checks + ' checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.log('  ✗ the test itself failed: ' + (e && e.stack || e)); process.exit(1); });
