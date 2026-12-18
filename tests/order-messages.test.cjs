/* ===========================================================================
   TELLING CUSTOMERS EACH STEP OF A DELIVERY (website build 104)

   netlify/functions/order-progress.js run as Netlify runs it, with
   _order-messages.js, against a stand-in for this website's Supabase that
   keeps the record of messages the way supabase-tracking-messages.sql does
   (the same shape check, the same claim), a stand-in for the shop's email,
   and stand-ins for the push services (each phone a real key pair: what
   arrives is opened the way the phone's browser opens it).

     1. before the SQL: nothing is asked of the record, nothing is pushed;
     2. the emails the website always sent, as steps: each once, with its
        phone message, on the order's private page; the record says how;
     3. never twice: a run stopped mid-send is never sent again; the record
        unreadable or a claim refused: no customer email that run;
     4. who: a guest (email only), no phone (no row), the shop's switch
        off, no keys, a phone gone, a push service down (tried again,
        three times at most);
     5. each step of the history: what is told and what is not (before the
        file, too old, kept from before, cancelled, the order's own
        moments, moved past), the customer's choice, the shop's switches
        and names, parcels, corrections;
     6. in doubt, not sent: the switches or a customer's choice unreadable.
   =========================================================================== */
'use strict';
const http = require('http');
const path = require('path');
const crypto = require('crypto');

let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x ? '\n      ' + x : '')); } };
const J = (o) => JSON.stringify(o);
const H = 3600000, D = 24 * H, MIN = 60000;
const ago = (t) => new Date(Date.now() - t).toISOString();
const ahead = (t) => new Date(Date.now() + t).toISOString();
const TOKEN = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
const CUST = '11111111-2222-3333-4444-555555555555';
const CUST2 = '66666666-7777-8888-9999-000000000000';
let uid = 0;
const uuid = () => { uid++; return '00000000-0000-4000-8000-' + String(uid).padStart(12, '0'); };

/* The shop's notification keys, as Live Chats makes them. */
const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const jwk = privateKey.export({ format: 'jwk' });
const vapidPublic = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]).toString('base64url');
const KEYS = { vapidPrivate: jwk.d, vapidPublic, secret: 'hook', subject: 'mailto:shop@test' };

/* A phone: its browser's key pair and secret. */
const PHONE = {};
function phone(name, customer) {
  const ua = crypto.createECDH('prime256v1'); ua.generateKeys();
  const auth = crypto.randomBytes(16);
  PHONE[name] = { ua, auth };
  return { id: uuid(), customer_id: customer, endpoint: 'https://fcm.googleapis.com/fcm/send/' + name,
           p256dh: ua.getPublicKey().toString('base64url'), auth: auth.toString('base64url'),
           label: 'Chrome on Android', created_at: ago(D), last_ok_at: null, fails: 0 };
}

/* ------------------------------------------------------------- the stand-in */
let DB, SETTINGS, PRIV, MAIL, MAIL_DOWN, PUSHED, PUSH_STATUS, FAIL, FAIL_KEY, HOLD, CALLS;
function reset() {
  DB = { orders: [], order_tracking: [], order_messages: [], order_push: [], order_update_prefs: [] };
  SETTINGS = {
    general: { businessName: 'Vaultique' },
    notifications: { emailEnabled: true, smtpHost: 'smtp.example.com', senderEmail: 'shop@example.com', signature: 'Vaultique' },
    emails: {}
  };
  PRIV = { notifications: { smtpPassword: 'x' }, 'order-messages': { since: ago(3 * D) }, chat_push: KEYS };
  MAIL = []; MAIL_DOWN = false; PUSHED = []; PUSH_STATUS = {}; FAIL = {}; FAIL_KEY = {}; HOLD = null; CALLS = [];
}
reset();

const STEP_RE = /^((onway|details|reminder|delivered|collected):[0-9]{1,16}|ev:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
function shapeOk(r) {     // supabase-tracking-messages.sql, order_messages_shape
  return STEP_RE.test(r.step) && ['email', 'push'].includes(r.channel) && ['sending', 'sent', 'failed', 'skipped'].includes(r.state)
    && (r.why == null || /^[a-z_]{1,40}$/.test(r.why)) && (r.devices == null || (r.devices >= 0 && r.devices <= 50))
    && (r.devices_of == null || (r.devices_of >= 0 && r.devices_of <= 50)) && r.tries >= 1 && r.tries <= 1000;
}
function cmp(a, b) {
  const na = Number(a), nb = Number(b);
  if (a !== '' && b !== '' && isFinite(na) && isFinite(nb) && /^-?[0-9.]+$/.test(String(a)) && /^-?[0-9.]+$/.test(String(b))) return na - nb;
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}
function filters(u) {
  const out = [];
  for (const [k, v] of u.searchParams) {
    if (['select', 'order', 'limit', 'on_conflict'].includes(k)) continue;
    const m = /^(not\.)?(eq|neq|in|gt|lt|gte|lte|is|like)\.(.*)$/.exec(v);
    if (m) out.push([k, m[2], m[3], !!m[1]]);
  }
  return out;
}
function matches(row, fs) {
  return fs.every(([k, op, v, not]) => {
    const raw = row[k], x = raw == null ? '' : String(raw);
    let r;
    if (op === 'eq') r = x === v;
    else if (op === 'neq') r = raw != null && x !== v;
    else if (op === 'gt') r = raw != null && cmp(x, v) > 0;
    else if (op === 'lt') r = raw != null && cmp(x, v) < 0;
    else if (op === 'gte') r = raw != null && cmp(x, v) >= 0;
    else if (op === 'lte') r = raw != null && cmp(x, v) <= 0;
    else if (op === 'is') r = v === 'null' ? raw == null : x === v;
    else if (op === 'in') r = v.replace(/^\(|\)$/g, '').split(',').includes(x);
    else if (op === 'like') r = new RegExp('^' + v.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$').test(x);
    return not ? !r : r;
  });
}
function pick(u) {
  const sel = u.searchParams.get('select');
  return (r) => {
    if (!sel || sel === '*') return Object.assign({}, r);
    const o = {};
    sel.split(',').forEach((c) => { c = c.trim(); o[c] = r[c] === undefined ? null : r[c]; });
    return o;
  };
}
function ordered(u, rows) {
  const ord = (u.searchParams.get('order') || '').split(',')[0];
  if (ord) {
    const [col, dir] = ord.split('.');
    rows.sort((a, b) => cmp(a[col] == null ? '' : a[col], b[col] == null ? '' : b[col]) * (dir === 'desc' ? -1 : 1));
  }
  const lim = Number(u.searchParams.get('limit'));
  return lim ? rows.slice(0, lim) : rows;
}
const read = (req) => new Promise((r) => { const d = []; req.on('data', (c) => d.push(c)); req.on('end', () => r(Buffer.concat(d))); });
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;
  const raw = await read(req);
  const body = raw.toString('utf8');
  const send = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(o === undefined ? '' : JSON.stringify(o)); };
  const service = (req.headers.authorization || '') === 'Bearer service-key';
  const minimal = /return=minimal/.test(req.headers.prefer || '');
  CALLS.push(req.method + ' ' + p.replace('/web/rest/v1/', '') + u.search);

  if (p.startsWith('/push/')) {
    const name = p.slice(6);
    const st = PUSH_STATUS[name] || 201;
    PUSHED.push({ name, status: st, body: raw, headers: req.headers });
    res.writeHead(st); return res.end();
  }
  const t = p.replace('/web/rest/v1/', '');
  if (FAIL[t] && (FAIL[t] === true || FAIL[t] === req.method)) return send(500, { message: 'down' });
  if (t === 'site_settings') {
    const key = (u.searchParams.get('key') || '').replace('eq.', '');
    return send(200, SETTINGS[key] ? [{ data: SETTINGS[key] }] : []);
  }
  if (t === 'site_settings_private') {
    if (!service) return send(401, {});
    const key = (u.searchParams.get('key') || '').replace('eq.', '');
    if (FAIL_KEY[key]) return send(500, { message: 'down' });
    if (key.startsWith('in.')) {
      const keys = key.slice(4, -1).split(',');
      return send(200, keys.filter((k) => PRIV[k]).map((k) => ({ key: k, data: PRIV[k] })));
    }
    return send(200, PRIV[key] ? [{ data: PRIV[key] }] : []);
  }
  if (!service) return send(401, {});
  if (t === 'rpc/order_message_claim' && HOLD && HOLD.n > 0) {
    /* Two runs at once: the first claims wait until each run has asked,
       so both have read the record before either is answered. */
    HOLD.n--;
    await new Promise((resolve) => {
      HOLD.waiting.push(resolve);
      if (HOLD.n === 0) HOLD.waiting.splice(0).forEach((go) => go());
      else setTimeout(resolve, 3000);
    });
  }
  if (t === 'rpc/order_message_claim') {
    const a = JSON.parse(body);
    let r = DB.order_messages.find((m) => m.order_id === a.p_order && m.step === a.p_step && m.channel === a.p_channel);
    if (!r) {
      r = { id: uuid(), order_id: a.p_order, step: a.p_step, channel: a.p_channel, state: 'sending', why: null,
            devices: null, devices_of: null, tries: 1, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
      if (!shapeOk(r)) return send(400, { code: '23514', message: 'new row violates check constraint "order_messages_shape"' });
      DB.order_messages.push(r);
      return send(200, { take: true, tries: 1 });
    }
    const max = Math.min(Math.max(a.p_max == null ? 3 : a.p_max, 1), 1000);
    if (r.state === 'failed' && r.tries < max) {
      Object.assign(r, { state: 'sending', why: null, tries: r.tries + 1, updated_at: new Date().toISOString() });
      return send(200, { take: true, tries: r.tries });
    }
    return send(200, { take: false, state: r.state, tries: r.tries });
  }
  const table = DB[t];
  if (!table) return send(404, { code: 'PGRST205', message: 'no table ' + t });
  const fs = filters(u);
  if (req.method === 'GET') return send(200, ordered(u, table.filter((r) => matches(r, fs))).map(pick(u)));
  if (req.method === 'PATCH') {
    const patch = JSON.parse(body);
    const hit = table.filter((r) => matches(r, fs));
    for (const r of hit) {
      const next = Object.assign({}, r, patch);
      if (t === 'order_messages' && !shapeOk(next)) return send(400, { code: '23514', message: 'order_messages_shape', next });
    }
    hit.forEach((r) => Object.assign(r, patch));
    return minimal ? send(204) : send(200, hit);
  }
  if (req.method === 'DELETE') {
    if (t === 'order_messages') return send(403, { message: 'permission denied for table order_messages' });
    DB[t] = table.filter((r) => !matches(r, fs));
    return send(204);
  }
  if (req.method === 'POST' && t === 'order_messages') {
    const row = Object.assign({ id: uuid(), why: null, devices: null, devices_of: null, tries: 1,
                                created_at: new Date().toISOString(), updated_at: new Date().toISOString() }, JSON.parse(body));
    if (!shapeOk(row)) return send(400, { code: '23514', message: 'order_messages_shape', row });
    const dup = table.find((m) => m.order_id === row.order_id && m.step === row.step && m.channel === row.channel);
    if (dup) {
      if (/ignore-duplicates/.test(req.headers.prefer || '')) return send(201);
      return send(409, { code: '23505' });
    }
    table.push(row);
    return send(201);
  }
  send(404, { path: p });
});

/* ------------------------------------------------------------- the orders */
function order(o) {
  const row = Object.assign({
    id: uuid(), ref: 'VB-T' + String(uid).padStart(4, '0'), customer_id: CUST, name: 'Test Buyer', email: 'buyer@example.com',
    fulfilment: 'delivery', status: 'dispatched', total: 1530, ship_note: null,
    dispatched_at: ago(10 * MIN), delivered_at: null, delivered_by: null,
    auto_deliver_at: ahead(7 * D), extend_days: 3, extend_max: 2, extend_used: 0, remind_days: 2, reminded_at: null,
    progress_token: TOKEN, dispatch_mailed_at: ago(9 * MIN), delivered_mailed_at: null,
    refund_state: null, refund_amount: null, refund_ref: null, refund_note: null, refund_at: null, refund_mailed_at: null,
    ship_courier: null, ship_tracking: null, ship_tracking_url: null, ship_set_at: null, ship_mailed_at: null, tracking_hold_at: null
  }, o);
  DB.orders.push(row);
  return row;
}
function step(o, kind, e) {
  const row = Object.assign({ id: uuid(), order_id: o.id, shipment: 1, kind, happened_at: ago(5 * MIN), recorded_at: ago(5 * MIN),
                              note: null, courier: null, tracking: null, tracking_url: null, source: 'staff', corrects: null }, e);
  DB.order_tracking.push(row);
  return row;
}
const rows = (o, ch) => DB.order_messages.filter((m) => m.order_id === o.id && (!ch || m.channel === ch));
const row = (o, stepKey, ch) => DB.order_messages.find((m) => m.order_id === o.id && m.step === stepKey && m.channel === ch) || null;
const ms = (at) => String(Date.parse(at));

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const at = 'http://127.0.0.1:' + server.address().port;
  Object.assign(process.env, { WEB_SUPABASE_URL: at + '/web', WEB_SUPABASE_ANON_KEY: 'anon-key',
                               SUPABASE_SERVICE_ROLE_KEY: 'service-key', URL: 'https://vaultiqueboutique.com' });
  const realFetch = globalThis.fetch;
  const SERVICES = /^https:\/\/fcm\.googleapis\.com\/fcm\/send\//;
  const outside = [];
  globalThis.fetch = (url, opts) => {
    const s = String(url);
    if (SERVICES.test(s)) return realFetch(at + '/push/' + s.replace(SERVICES, ''), opts);
    if (!s.startsWith(at)) { outside.push(s); return Promise.reject(new Error('nothing else leaves this test: ' + s)); }
    return realFetch(url, opts);
  };
  const F = path.join(__dirname, '..', 'netlify', 'functions');
  require(path.join(F, 'send-email'))._internals.sendMail = async (m) => {
    if (MAIL_DOWN) throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
    MAIL.push(m);
  };
  const E = require(path.join(F, '_emails'));
  const fn = require(path.join(F, 'order-progress'));
  const { hkdf, label } = require(path.join(F, 'chat-push'))._internals;
  const run = () => { E.forget(); return fn._internals.run(); };
  const mails = (to) => MAIL.filter((m) => m.to === (to || 'buyer@example.com'));

  /* What the phone's browser does with what arrives (RFC 8291). */
  function opened(p) {
    const k = PHONE[p.name];
    const buf = p.body;
    const salt = buf.subarray(0, 16), idlen = buf.readUInt8(20);
    const asPublic = buf.subarray(21, 21 + idlen), data = buf.subarray(21 + idlen);
    const shared = k.ua.computeSecret(asPublic);
    const ikm = hkdf(k.auth, shared, Buffer.concat([label('WebPush: info'), k.ua.getPublicKey(), asPublic]), 32);
    const cek = hkdf(salt, ikm, label('Content-Encoding: aes128gcm'), 16);
    const nonce = hkdf(salt, ikm, label('Content-Encoding: nonce'), 12);
    const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
    d.setAuthTag(data.subarray(data.length - 16));
    const plain = Buffer.concat([d.update(data.subarray(0, data.length - 16)), d.final()]);
    return JSON.parse(plain.subarray(0, plain.lastIndexOf(2)).toString('utf8'));
  }
  const got = () => PUSHED.filter((p) => p.status < 300).map((p) => Object.assign({ to: p.name }, opened(p)));

  try {
    /* ------------------------------------------------------------------ 1 */
    console.log('\n1. Before supabase-tracking-messages.sql');
    delete PRIV['order-messages'];
    DB.order_push.push(phone('p1', CUST));
    let o = order({ dispatch_mailed_at: null });
    step(o, 'at_hub');
    let r = await run();
    is(r.onway === 1 && mails().length === 1 && PUSHED.length === 0, 'On its way is emailed as before, and no phone is told', J({ r, n: PUSHED.length }));
    is(!CALLS.some((c) => /order_messages|order_message_claim|order_push|order_tracking|order_update_prefs/.test(c)),
       'nothing is asked of the record, the phones or the history', J(CALLS.filter((c) => /order_/.test(c))));
    is(DB.order_messages.length === 0 && r.messages === undefined, 'and nothing is written down');

    /* ------------------------------------------------------------------ 2 */
    console.log('\n2. The emails the website always sent, as steps of the record');
    reset();
    DB.order_push.push(phone('p1', CUST));
    o = order({ dispatch_mailed_at: null, ship_note: 'Wrapped as a gift' });
    r = await run();
    const key1 = 'onway:' + ms(o.dispatched_at);
    is(r.onway === 1 && mails().length === 1 && mails()[0].subject === 'Your order ' + o.ref + ' is on its way',
       'On its way: emailed once, word for word as before', J({ r, s: MAIL.map((m) => m.subject) }));
    is(row(o, key1, 'email') && row(o, key1, 'email').state === 'sent' && row(o, key1, 'email').tries === 1,
       'the record: the email, sent (' + key1 + ')', J(rows(o)));
    let g = got();
    is(g.length === 1 && g[0].title === 'On its way' && g[0].body === 'Your order ' + o.ref + ' is on its way.',
       'the phone: "On its way", "Your order … is on its way."', J(g));
    is(g[0].url === '/order/' + o.ref + '?t=' + TOKEN && g[0].tag === 'order-' + o.ref && g[0].type === 'shipment-step',
       'it opens the order\'s own page (Confirm delivery, more time), one notification per order, the shop\'s side', J(g[0]));
    is(!/Test Buyer|buyer@example\.com|Wrapped/.test(J(g[0])), 'no name, no address, not even the shop\'s note on the lock screen', J(g[0]));
    const pr = row(o, key1, 'push');
    is(pr && pr.state === 'sent' && pr.devices === 1 && pr.devices_of === 1 && !pr.why, 'the record: the phone message, sent to 1 of 1 phone', J(pr));
    is(DB.order_push[0].last_ok_at && DB.order_push[0].fails === 0, 'the phone keeps when a message last reached it');
    is(o.dispatch_mailed_at != null, 'the order is marked as told, as always');
    is(PUSHED[0].headers.urgency === 'high' && PUSHED[0].headers.ttl === '86400' && /^vapid t=/.test(PUSHED[0].headers.authorization || ''),
       'sent the way the chat\'s are (high urgency, kept a day, signed with the shop\'s key)', J(PUSHED[0].headers));
    const callsBefore = CALLS.length;
    r = await run();
    is(MAIL.length === 1 && PUSHED.length === 1, 'the next run: nothing again', J({ m: MAIL.length, p: PUSHED.length }));
    is(!CALLS.slice(callsBefore).some((c) => /order_message_claim|order_push/.test(c)),
       'and it takes nothing and reads no phone: there is nothing to tell', J(CALLS.slice(callsBefore)));

    console.log('\n   the delivery details, the reminder, delivered, collected');
    reset();
    DB.order_push.push(phone('p1', CUST));
    const shipAt = ago(3 * MIN);
    o = order({ ship_courier: 'Yango', ship_tracking: 'YG123', ship_set_at: shipAt, ship_mailed_at: null });
    r = await run();
    is(r.tracking === 1 && row(o, 'details:' + ms(shipAt), 'email').state === 'sent' && row(o, 'details:' + ms(shipAt), 'push').state === 'sent',
       'the delivery details: emailed and on the phone, once (details:<when they were set>)', J({ r, rows: rows(o) }));
    g = got();
    is(g[0].title === 'Delivery details' && /The courier’s details for your order/.test(g[0].body), 'the phone: "Delivery details"', J(g));

    reset();
    DB.order_push.push(phone('p1', CUST));
    const due = ahead(D);
    o = order({ auto_deliver_at: due });
    r = await run();
    g = got();
    is(r.reminded === 1 && g.length === 1 && g[0].title === 'Has it arrived?' && g[0].body.indexOf(fn._internals.when(due)) > -1,
       'the reminder: "Has it arrived?", with the day it will be marked delivered', J({ r, g }));
    is(row(o, 'reminder:' + ms(due), 'email').state === 'sent', 'reminder:<the day> in the record');

    reset();
    DB.order_push.push(phone('p1', CUST));
    const a1 = order({ status: 'delivered', delivered_at: ago(MIN), delivered_by: 'shop' });
    const a2 = order({ status: 'delivered', delivered_at: ago(2 * MIN), delivered_by: 'auto' });
    const a3 = order({ status: 'delivered', fulfilment: 'collection', delivered_at: ago(3 * MIN), delivered_by: 'shop' });
    const a4 = order({ status: 'delivered', delivered_at: ago(4 * MIN), delivered_by: 'customer' });
    r = await run();
    g = got();
    const by = (ref) => g.find((x) => x.url.indexOf(ref) > -1) || {};
    is(by(a1.ref).title === 'Delivered' && /has been delivered/.test(by(a1.ref).body) && by(a2.ref).body === 'Your order ' + a2.ref + ' is now marked delivered.'
       && by(a3.ref).title === 'Collected', 'delivered, delivered by itself, collected: each its own words', J(g));
    is(row(a3, 'collected:' + ms(a3.delivered_at), 'push') && row(a1, 'delivered:' + ms(a1.delivered_at), 'email').state === 'sent',
       'collected:<when> and delivered:<when> in the record', J(DB.order_messages.map((m) => m.step)));
    is(!by(a4.ref).title && rows(a4).length === 0, 'confirmed by the customer: not told, as always, and nothing written');

    /* ------------------------------------------------------------------ 3 */
    console.log('\n3. Never twice');
    reset();
    DB.order_push.push(phone('p1', CUST));
    o = order({ dispatch_mailed_at: null });
    const k3 = 'onway:' + ms(o.dispatched_at);
    DB.order_messages.push({ id: uuid(), order_id: o.id, step: k3, channel: 'email', state: 'sending', why: null, devices: null,
                             devices_of: null, tries: 1, created_at: ago(15 * MIN), updated_at: ago(15 * MIN) });
    r = await run();
    is(mails().length === 0 && o.dispatch_mailed_at != null && r.onway === 0,
       'a run that stopped while sending it: never sent again (nobody knows whether it went); the order is marked', J({ r, m: MAIL.length }));
    is(row(o, k3, 'email').state === 'sending' && row(o, k3, 'email').tries === 1, 'and the record still says so: being sent when a run stopped');
    is(row(o, k3, 'push').state === 'sent', 'its phone message, never sent, goes', J(rows(o)));

    reset();
    o = order({ dispatch_mailed_at: null });
    FAIL_KEY['order-messages'] = true;          // the record's start only: the shop's email still readable
    r = await run();
    is(MAIL.length === 0 && o.dispatch_mailed_at == null && /could not be read/.test(r.messages || '') &&
       CALLS.some((c) => /site_settings_private\?key=eq\.order-messages/.test(c)),
       'the record unreadable (the shop\'s email still working): no customer email this run, nothing marked', J(r));
    FAIL_KEY = {};
    r = await run();
    is(MAIL.length === 1 && r.onway === 1, 'the next run sends it', J(r));

    /* Two runs at once (a slow run, and the next one started): both read
       the record before either has taken the step. The record answers
       one of them only. */
    reset();
    DB.order_push.push(phone('p1', CUST));
    o = order({ dispatch_mailed_at: null });
    HOLD = { n: 2, waiting: [] };
    const both = await Promise.all([run(), run()]);
    HOLD = null;
    is(mails().length === 1 && PUSHED.filter((x) => x.status < 300).length === 1 && both[0].onway + both[1].onway === 1,
       'two runs at once: the email goes once and the phone is told once; the run the record refused sends nothing',
       J({ mails: MAIL.length, pushed: PUSHED.length, onway: both.map((b) => b.onway) }));
    is(row(o, 'onway:' + ms(o.dispatched_at), 'email').state === 'sent' && row(o, 'onway:' + ms(o.dispatched_at), 'email').tries === 1,
       'and the record says sent, after one try', J(rows(o)));

    reset();
    o = order({ dispatch_mailed_at: null });
    FAIL['rpc/order_message_claim'] = true;
    r = await run();
    is(MAIL.length === 0 && o.dispatch_mailed_at == null, 'the record refuses to take it: not sent, not marked', J(r));
    FAIL = {};
    r = await run();
    is(MAIL.length === 1 && row(o, 'onway:' + ms(o.dispatched_at), 'email').state === 'sent', 'the next run sends it, once');

    reset();
    const auto = order({ auto_deliver_at: ago(H) });
    FAIL_KEY['order-messages'] = true;
    r = await run();
    is(auto.status === 'delivered' && r.delivered === 1 && MAIL.length === 0,
       'with the record unreadable an order whose day has passed is still marked delivered (and told later)', J(r));
    FAIL_KEY = {};
    r = await run();
    is(MAIL.length === 1 && /has been delivered/.test(MAIL[0].subject), 'and told on the next run', J(MAIL.map((m) => m.subject)));

    /* ------------------------------------------------------------------ 4 */
    console.log('\n4. Who is told, and how it went');
    reset();
    DB.order_push.push(phone('p1', CUST));
    const guest = order({ customer_id: null, dispatch_mailed_at: null, email: 'guest@example.com' });
    const nophone = order({ customer_id: CUST2, dispatch_mailed_at: null, email: 'other@example.com' });
    r = await run();
    is(mails('guest@example.com').length === 1 && rows(guest, 'push').length === 0, 'a guest: emailed, no phone, no phone row', J(rows(guest)));
    is(mails('other@example.com').length === 1 && rows(nophone, 'push').length === 0, 'no phone turned on: emailed, no phone row', J(rows(nophone)));
    is(PUSHED.length === 0, 'and no phone of anyone else\'s is told about them');

    reset();
    DB.order_push.push(phone('p1', CUST));
    SETTINGS.emails = { orderPhones: false };
    o = order({ dispatch_mailed_at: null });
    r = await run();
    is(mails().length === 1 && PUSHED.length === 0 && row(o, 'onway:' + ms(o.dispatched_at), 'push').state === 'skipped'
       && row(o, 'onway:' + ms(o.dispatched_at), 'push').why === 'shop_off',
       'phone messages switched off in Settings › Emails: the email goes, the phone is not told (written down: shop_off)', J(rows(o)));

    reset();
    DB.order_push.push(phone('p1', CUST));
    delete PRIV.chat_push;
    o = order({ dispatch_mailed_at: null });
    r = await run();
    is(mails().length === 1 && row(o, 'onway:' + ms(o.dispatched_at), 'push').why === 'not_set_up' && PUSHED.length === 0,
       'no notification keys (Live Chats never set up): emails only (not_set_up)', J(rows(o)));

    reset();
    DB.order_push.push(phone('gone', CUST));
    PUSH_STATUS.gone = 410;
    o = order({ dispatch_mailed_at: null });
    r = await run();
    let pk = 'onway:' + ms(o.dispatched_at);
    is(row(o, pk, 'push').state === 'failed' && row(o, pk, 'push').why === 'phones_gone' && DB.order_push.length === 0,
       'the only phone is gone (410): dropped, and written down (phones_gone)', J({ rows: rows(o), phones: DB.order_push.length }));
    r = await run();
    is(PUSHED.length === 1 && row(o, pk, 'push').tries === 1, 'not tried again: there is nobody to tell');

    reset();
    DB.order_push.push(phone('busy', CUST));
    PUSH_STATUS.busy = 503;
    o = order({ dispatch_mailed_at: null });
    r = await run();
    pk = 'onway:' + ms(o.dispatched_at);
    is(row(o, pk, 'push').state === 'failed' && row(o, pk, 'push').why === 'not_taken' && DB.order_push.length === 1
       && DB.order_push[0].fails === 1, 'the push service is down (503): not taken, the phone kept, counted once', J({ rows: rows(o), ph: DB.order_push }));
    PUSH_STATUS.busy = 201;
    r = await run();
    is(row(o, pk, 'push').state === 'sent' && row(o, pk, 'push').tries === 2 && got().length === 1 && mails().length === 1,
       'the next run tries the phone again, and only the phone: sent on the second try', J({ rows: rows(o), m: MAIL.length }));

    reset();
    DB.order_push.push(phone('down', CUST));
    PUSH_STATUS.down = 500;
    o = order({ dispatch_mailed_at: null });
    for (let i = 0; i < 5; i++) await run();
    pk = 'onway:' + ms(o.dispatched_at);
    is(row(o, pk, 'push').tries === 3 && PUSHED.length === 3, 'a phone that never takes it: three tries in all, then no more', J({ tries: row(o, pk, 'push').tries, n: PUSHED.length }));

    reset();
    DB.order_push.push(phone('a', CUST), phone('b', CUST));
    PUSH_STATUS.b = 410;
    o = order({ dispatch_mailed_at: null });
    r = await run();
    pk = 'onway:' + ms(o.dispatched_at);
    is(row(o, pk, 'push').state === 'sent' && row(o, pk, 'push').devices === 1 && row(o, pk, 'push').devices_of === 2
       && row(o, pk, 'push').why === 'some_phones' && DB.order_push.length === 1,
       'two phones, one gone: sent to 1 of 2, the gone one dropped', J(rows(o)));

    reset();
    MAIL_DOWN = true;
    DB.order_push.push(phone('p1', CUST));
    o = order({ dispatch_mailed_at: null });
    r = await run();
    pk = 'onway:' + ms(o.dispatched_at);
    is(row(o, pk, 'email').state === 'failed' && row(o, pk, 'email').why === 'not_sent' && o.dispatch_mailed_at == null
       && row(o, pk, 'push').state === 'sent', 'the mail server down: the email not sent (written down), the phone told anyway', J(rows(o)));
    MAIL_DOWN = false;
    r = await run();
    is(row(o, pk, 'email').state === 'sent' && row(o, pk, 'email').tries === 2 && got().length === 1 && o.dispatch_mailed_at != null,
       'the next run: the email, on its second try; the phone not told twice', J(rows(o)));

    reset();
    SETTINGS.notifications = {};
    o = order({ dispatch_mailed_at: null });
    r = await run();
    is(row(o, 'onway:' + ms(o.dispatched_at), 'email').why === 'email_not_set_up', 'email not set up in Settings: written down as such');

    /* ------------------------------------------------------------------ 5 */
    console.log('\n5. Each step of the history');
    reset();
    DB.order_push.push(phone('p1', CUST));
    o = order({});
    const hub = step(o, 'at_hub', { note: 'Lusaka depot' });
    r = await run();
    let m5 = mails();
    is(m5.length === 1 && m5[0].subject === 'Your order ' + o.ref + ': At the courier\'s hub' && /reached the courier’s hub/.test(m5[0].text)
       && /Lusaka depot/.test(m5[0].text), 'a step: emailed, in its words, with what was written with it', J(m5.map((x) => x.subject)));
    g = got();
    is(g.length === 1 && g[0].title === 'At the courier\'s hub' && g[0].body === 'Your order ' + o.ref + ' has reached the courier’s hub.',
       'and on the phone, its name as the title', J(g));
    is(row(o, 'ev:' + hub.id, 'email').state === 'sent' && row(o, 'ev:' + hub.id, 'push').state === 'sent', 'ev:<the step> in the record');
    is(m5[0].text.indexOf('https://vaultiqueboutique.com/order/' + o.ref + '?t=' + TOKEN) > -1 && !/This is about parcel/.test(m5[0].text),
       'with the order\'s private link; no parcel line for an order in one parcel', m5[0].text);
    r = await run();
    is(MAIL.length === 1 && PUSHED.length === 1, 'never twice');

    console.log('\n   what is not told');
    reset();
    DB.order_push.push(phone('p1', CUST));
    PRIV['order-messages'] = { since: ago(H) };
    o = order({});
    const before = step(o, 'at_hub', { recorded_at: ago(2 * H), happened_at: ago(2 * H) });
    const old = order({});
    step(old, 'out_for_delivery', { recorded_at: ago(50 * H), happened_at: ago(50 * H) });
    PRIV['order-messages'] = { since: ago(3 * D) };
    const late = order({});
    step(late, 'problem', { note: 'Wrong gate', recorded_at: ago(MIN), happened_at: ago(49 * H) });
    const kept = order({});
    step(kept, 'update', { note: 'Kept from before', source: 'earlier', recorded_at: ago(MIN), happened_at: ago(MIN) });
    const gone = order({ status: 'cancelled' });
    step(gone, 'at_hub');
    PRIV['order-messages'] = { since: ago(H) };
    r = await run();
    is(MAIL.length === 0 && PUSHED.length === 0, 'not told: a step written before the file was run, one older than two days, one written now ' +
       'about two days ago, one kept from before the history began, a cancelled order', J(MAIL.map((x) => x.subject)));
    is(DB.order_messages.length === 0, 'and nothing written for them', J(DB.order_messages));
    void before;

    reset();
    DB.order_push.push(phone('p1', CUST));
    o = order({ ship_set_at: ago(4 * MIN), ship_mailed_at: ago(4 * MIN), ship_courier: 'Yango' });
    step(o, 'dispatched', { happened_at: o.dispatched_at, recorded_at: o.dispatched_at });
    step(o, 'courier', { courier: 'Yango', recorded_at: o.ship_set_at, happened_at: o.ship_set_at });
    const dl = order({ status: 'delivered', delivered_at: ago(3 * MIN), delivered_by: 'shop', delivered_mailed_at: ago(2 * MIN) });
    step(dl, 'delivered', { happened_at: dl.delivered_at, recorded_at: dl.delivered_at });
    step(dl, 'delivered', { happened_at: ago(2 * MIN), recorded_at: ago(2 * MIN), shipment: 1 });
    r = await run();
    is(MAIL.length === 0 && DB.order_messages.length === 0,
       'not told twice: "handed to the courier" as the order went out, the first parcel\'s courier, "delivered" as the order was, ' +
       'nor "delivered" again on an order already delivered', J({ s: MAIL.map((x) => x.subject), rows: DB.order_messages }));

    reset();
    DB.order_push.push(phone('p1', CUST));
    o = order({ status: 'delivered', delivered_at: ago(MIN), delivered_by: 'shop', delivered_mailed_at: ago(MIN) });
    const ofd = step(o, 'out_for_delivery', { happened_at: ago(8 * MIN), recorded_at: ago(8 * MIN) });
    const after = step(o, 'problem', { note: 'The box was damaged', happened_at: ago(30000), recorded_at: ago(30000) });
    r = await run();
    is(row(o, 'ev:' + ofd.id, 'email').state === 'skipped' && row(o, 'ev:' + ofd.id, 'email').why === 'moved_on'
       && row(o, 'ev:' + ofd.id, 'push').why === 'moved_on', '"out for delivery" not yet told when the order was delivered: not told (moved_on)', J(rows(o)));
    is(row(o, 'ev:' + after.id, 'email').state === 'sent' && mails().length === 1 && /problem/.test(mails()[0].subject),
       'a problem written after the delivery is news: told', J(mails().map((x) => x.subject)));

    console.log('\n   parcels');
    reset();
    DB.order_push.push(phone('p1', CUST));
    o = order({ ship_courier: 'Yango', ship_tracking: 'YG1', ship_set_at: ago(H), ship_mailed_at: ago(H) });
    const c2 = step(o, 'courier', { shipment: 2, courier: 'DHL', tracking: 'DH-99', tracking_url: 'https://dhl.example/t/DH-99' });
    const d2 = step(o, 'dispatched', { shipment: 2, happened_at: ago(4 * MIN), recorded_at: ago(4 * MIN) });
    r = await run();
    m5 = mails();
    const det = m5.find((x) => /Delivery details/.test(x.subject));
    const hand = m5.find((x) => /Handed to the courier/.test(x.subject));
    is(det && /This is about parcel 2 of your order\./.test(det.text) && /Courier: DHL/.test(det.text) && /Tracking number: DH-99/.test(det.text)
       && /Track it: https:\/\/dhl\.example\/t\/DH-99/.test(det.text), 'a second parcel\'s courier: its own details, said to be parcel 2', det && det.text);
    is(hand && /parcel 2/.test(hand.text) && /Courier: DHL/.test(hand.text) && !/Yango/.test(hand.text),
       'the second parcel handed over: with that parcel\'s courier, not the first\'s', hand && hand.text);
    is(row(o, 'ev:' + c2.id, 'push').state === 'sent' && row(o, 'ev:' + d2.id, 'push').state === 'sent' && got().length === 2,
       'each on the phone too (the phone shows the newest: one notification per order)', J(got().map((x) => x.title)));

    reset();
    o = order({});
    const del1 = step(o, 'delivered', { shipment: 1 });
    step(o, 'courier', { shipment: 2, courier: 'DHL', recorded_at: ago(20 * MIN), happened_at: ago(20 * MIN) });
    PRIV['order-messages'] = { since: ago(10 * MIN) };
    r = await run();
    m5 = mails();
    is(m5.length === 1 && /Delivered by the courier/.test(m5[0].subject) && /This is about parcel 1 of your order\./.test(m5[0].text)
       && row(o, 'ev:' + del1.id, 'email').state === 'sent', 'one parcel of two delivered, the order still on its way: told, said to be parcel 1',
       J(m5.map((x) => [x.subject, x.text])));

    console.log('\n   the customer\'s choice, the shop\'s switches and names');
    reset();
    DB.order_push.push(phone('p1', CUST));
    DB.order_update_prefs.push({ customer_id: CUST, emails: 'main', updated_at: ago(D) });
    o = order({});
    const h1 = step(o, 'at_hub', { happened_at: ago(9 * MIN), recorded_at: ago(9 * MIN) });
    const u1 = step(o, 'update', { note: 'It reaches Kitwe tomorrow.', happened_at: ago(8 * MIN), recorded_at: ago(8 * MIN) });
    const f1 = step(o, 'attempt_failed', { note: 'Nobody at the gate', happened_at: ago(7 * MIN), recorded_at: ago(7 * MIN) });
    r = await run();
    is(row(o, 'ev:' + h1.id, 'email').why === 'customer_main' && row(o, 'ev:' + u1.id, 'email').why === 'customer_main'
       && row(o, 'ev:' + f1.id, 'email').state === 'sent' && mails().length === 1,
       'only the main ones chosen: "at the hub" and a short update not emailed, "could not deliver" emailed', J(rows(o, 'email')));
    is(got().length === 3 && rows(o, 'push').every((x) => x.state === 'sent'), 'on the phone: every step', J(got().map((x) => x.title)));
    const guest2 = order({ customer_id: null, email: 'g2@example.com' });
    step(guest2, 'at_hub');
    r = await run();
    is(mails('g2@example.com').length === 1, 'a guest: every step by email');

    reset();
    DB.order_push.push(phone('p1', CUST));
    SETTINGS.emails = { stepAtHubOn: false, stepNameOutForDelivery: 'On the road to you',
                        stepOutForDeliveryPushText: 'Order {ref}: the driver is on the way.' };
    o = order({});
    const h2 = step(o, 'at_hub', { happened_at: ago(9 * MIN), recorded_at: ago(9 * MIN) });
    const o2 = step(o, 'out_for_delivery', { happened_at: ago(8 * MIN), recorded_at: ago(8 * MIN) });
    r = await run();
    is(row(o, 'ev:' + h2.id, 'email').why === 'shop_off' && row(o, 'ev:' + h2.id, 'push').why === 'shop_off',
       '"at the hub" switched off in Settings › Emails: neither email nor phone', J(rows(o)));
    g = got();
    is(mails().length === 1 && mails()[0].subject === 'Your order ' + o.ref + ': On the road to you' && g.length === 1
       && g[0].title === 'On the road to you' && g[0].body === 'Order ' + o.ref + ': the driver is on the way.',
       'the shop\'s own name for a step, and its own words on the phone', J({ s: mails().map((x) => x.subject), g }));

    reset();
    SETTINGS.emails = { stepNameAtHub: 'A {broken} name' };
    o = order({});
    step(o, 'at_hub');
    r = await run();
    is(mails()[0].subject === 'Your order ' + o.ref + ': At the courier\'s hub', 'a name that does not check out: the original', mails()[0].subject);

    console.log('\n   corrections');
    reset();
    DB.order_push.push(phone('p1', CUST));
    o = order({});
    const wrong = step(o, 'out_for_delivery', { happened_at: ago(20 * MIN), recorded_at: ago(20 * MIN) });
    r = await run();
    is(row(o, 'ev:' + wrong.id, 'email').state === 'sent', '(a step told)');
    const fix = step(o, 'correction', { corrects: wrong.id, note: 'It is still at the hub.', happened_at: ago(MIN), recorded_at: ago(MIN) });
    r = await run();
    m5 = mails();
    is(m5.length === 2 && m5[1].subject === 'A correction about your order ' + o.ref && /“Out for delivery”/.test(m5[1].text)
       && /It is still at the hub\./.test(m5[1].text), 'its correction: told by email, saying what was not right and what is', m5[1] && m5[1].text);
    g = got();
    is(g.length === 2 && g[1].title === 'A correction' && row(o, 'ev:' + fix.id, 'push').state === 'sent', 'and on the phone, where the step went', J(g));

    reset();
    DB.order_push.push(phone('p1', CUST));
    o = order({});
    const w2 = step(o, 'at_hub', { happened_at: ago(9 * MIN), recorded_at: ago(9 * MIN) });
    const fx2 = step(o, 'correction', { corrects: w2.id, note: 'Not yet at the hub.', happened_at: ago(8 * MIN), recorded_at: ago(8 * MIN) });
    r = await run();
    is(MAIL.length === 0 && PUSHED.length === 0 && row(o, 'ev:' + w2.id, 'email').why === 'corrected_first'
       && row(o, 'ev:' + w2.id, 'push').why === 'corrected_first' && row(o, 'ev:' + fx2.id, 'email').why === 'not_told'
       && !row(o, 'ev:' + fx2.id, 'push'), 'put right before it was told: neither the step nor its correction is told', J(rows(o)));

    reset();
    DB.order_push.push(phone('p1', CUST));
    DB.order_update_prefs.push({ customer_id: CUST, emails: 'main', updated_at: ago(D) });
    o = order({});
    const w3 = step(o, 'at_hub', { happened_at: ago(30 * MIN), recorded_at: ago(30 * MIN) });
    r = await run();
    step(o, 'correction', { corrects: w3.id, note: 'That was another parcel.' });
    r = await run();
    is(mails().length === 0 && got().length === 2 && got()[1].title === 'A correction',
       'a step that went to the phone only (main steps by email): its correction too, the same way', J({ m: mails().length, g: got() }));

    reset();
    DB.order_push.push(phone('p1', CUST));
    o = order({ dispatched_at: ago(40 * MIN), dispatch_mailed_at: null });
    const hd = step(o, 'dispatched', { happened_at: o.dispatched_at, recorded_at: o.dispatched_at, note: 'Packed twice' });
    r = await run();
    step(o, 'correction', { corrects: hd.id, note: 'It went out at 9:00, not 8:20.' });
    r = await run();
    is(mails().length === 2 && /A correction/.test(mails()[1].subject) && got().length === 2,
       'a correction of the moment the order went out: told, since On its way was', J({ s: mails().map((x) => x.subject), g: got().length }));

    /* ------------------------------------------------------------------ 6 */
    console.log('\n6. In doubt, not sent');
    reset();
    o = order({});
    const s6 = step(o, 'attempt_failed');
    FAIL.site_settings = 'GET';
    r = await run();
    is(MAIL.length === 0 && !row(o, 'ev:' + s6.id, 'email'), 'the shop\'s switches unreadable: the step waits', J(rows(o)));
    FAIL = {};
    r = await run();
    is(mails().length === 1 && row(o, 'ev:' + s6.id, 'email').state === 'sent', 'and is told on the next run');

    reset();
    o = order({});
    const s7 = step(o, 'out_for_delivery');
    FAIL.order_update_prefs = 'GET';
    r = await run();
    is(MAIL.length === 0 && !row(o, 'ev:' + s7.id, 'email'), 'a customer\'s choice unreadable, for a step they may not want: it waits', J(rows(o)));
    FAIL = {};
    r = await run();
    is(mails().length === 1, 'and goes on the next run');

    reset();
    DB.order_push.push(phone('p1', CUST));
    o = order({ dispatch_mailed_at: null });
    FAIL.order_push = 'GET';
    r = await run();
    pk = 'onway:' + ms(o.dispatched_at);
    is(mails().length === 1 && row(o, pk, 'push').state === 'failed' && row(o, pk, 'push').why === 'phones_unread' && PUSHED.length === 0,
       'the phones unreadable as On its way goes: the email goes, the phone message written down as not sent yet', J(rows(o)));
    FAIL = {};
    r = await run();
    is(row(o, pk, 'push').state === 'sent' && got().length === 1 && mails().length === 1, 'and the next run tells the phone, once', J(rows(o)));

    /* ------------------------------------------------------------------ 7 */
    console.log('\n7. The record\'s own rules');
    is(DB.order_messages.length > 0, '(rows written)');
    is(outside.length === 0, 'nothing went anywhere but the database and the push service', J(outside));
    const OM = require(path.join(F, '_order-messages'))._internals;
    is(OM.pageOf({ ref: 'VB-AB123', progress_token: null }) === '/account/orders/VB-AB123'
       && OM.pageOf({ ref: 'VB-AB123', progress_token: 'x y' }) === '/order/VB-AB123?t=x%20y',
       'an order without a private link opens in the customer\'s account');
    is(OM.open(null, 'push') && !OM.open({ state: 'sent' }, 'email') && !OM.open({ state: 'sending' }, 'push')
       && !OM.open({ state: 'skipped' }, 'email') && OM.open({ state: 'failed', tries: 999 }, 'email')
       && !OM.open({ state: 'failed', tries: 1000 }, 'email') && OM.open({ state: 'failed', tries: 2, why: 'not_taken' }, 'push')
       && !OM.open({ state: 'failed', tries: 3, why: 'not_taken' }, 'push') && !OM.open({ state: 'failed', tries: 1, why: 'phones_gone' }, 'push'),
       'what may be tried again: a failed email for two days, a phone three times, never one sent, being sent or not to be sent');
  } catch (e) {
    failures++;
    console.log('  ✗ the test itself failed: ' + (e && e.stack));
  } finally {
    server.close();
  }
  console.log('\n  ' + (failures ? failures + ' of ' + checks + ' checks FAILED' : 'telling each step: all ' + checks + ' checks passed'));
  process.exit(failures ? 1 : 0);
})();
