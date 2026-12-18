/* ===========================================================================
   EACH STEP TOLD TO THE CUSTOMER, IN THE BROWSER -- website build 104

   PLAN-CUSTOMER-APP 7, section 8, build 104: "Each step is sent as a push
   (to the installed app) and an email, following each customer's choices
   ... The outcome of each is kept."

   The real index.html, admin.html and assets, and the REAL supabase-js.
   Supabase's sign-in, tables and functions are answered here, following
   supabase-tracking-messages.sql (tests/tracking-messages.sql tries the
   file itself). A browser's notifications are a stand-in: the browser is
   asked, and a subscription made, as Chrome would, with no push service.

     1. Account > Notifications, "Order updates": the choice of emails
        (saved, and put back when it does not save); this phone turned on
        with the shop's key, told apart by its name, and stopped without
        cancelling the browser's own subscription; the phones listed, and
        stopped all at once.
     2. Signing out: this browser forgotten for the account (here, or
        everywhere: every phone); signing the others out forgets none.
     3. A browser that cannot be told: blocked, none, an iPhone not on the
        Home Screen; and phone messages switched off by the shop.
     4. Before supabase-tracking-messages.sql: the card exactly as in 103.
     5. Admin > Orders: "Told to the customer", each step's email and
        phone message, sent or why not, newest first, as words.
     6. The order's page: the shop's own names for the steps (Settings >
        Emails), and the original names for one that cannot be shown.
   SHOTS=<folder> keeps a picture of the card and of the admin's list.
   =========================================================================== */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const SHOTS = process.env.SHOTS || '';

let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x ? '\n      ' + String(x).slice(0, 900) : '')); } };
const J = o => JSON.stringify(o);

let SUPABASE_JS = null;
for (const p of [
  () => path.join(ROOT, 'assets', 'vendor', 'supabase-js-2.120.0.js'),
  () => require.resolve('@supabase/supabase-js/dist/umd/supabase.js'),
  () => path.resolve(ROOT, '..', 'vendor', 'node_modules', '@supabase', 'supabase-js', 'dist', 'umd', 'supabase.js'),
]) {
  try { const f = p(); if (fs.existsSync(f)) { SUPABASE_JS = fs.readFileSync(f, 'utf8'); break; } } catch (e) {}
}
if (!SUPABASE_JS) {
  console.log('  order messages in the browser: skipped (the real supabase-js is not installed here)');
  process.exit(0);
}

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const CATALOGUE = [{ name: 'Linen Dress', sku: 'LD-9', price: 1400, category: 'Bags', size: '', color: '', material: '', available: true,
  lowStock: false, wasPrice: 0, brand: '', description: 'A piece.', details: [], variantGroup: '', maxQty: 5, image_url: '/pic/a.png', gallery: [] }];

const USERS = {
  'owner@example.com': { id: '11111111-1111-4111-8111-111111111111', email: 'owner@example.com', admin: true, name: 'The Owner' },
  'buyer@example.com': { id: '22222222-2222-4222-8222-222222222222', email: 'buyer@example.com', admin: false },
};
const PASSWORD = 'the-right-password-1';
const b64url = s => Buffer.from(s).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const TOKENS = {}, REFRESH = {};
let seq = 0;
function userBody(u) {
  const at = new Date().toISOString();
  return { id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: at, phone: '',
    app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, identities: [], factors: [], created_at: at, updated_at: at };
}
function session(u) {
  const now = Math.floor(Date.now() / 1000), n = ++seq;
  const access = b64url(J({ alg: 'HS256', typ: 'JWT' })) + '.' + b64url(J({
    sub: u.id, email: u.email, role: 'authenticated', aud: 'authenticated', aal: 'aal1',
    amr: [{ method: 'password', timestamp: now }], session_id: 'sess-' + n, iat: now, exp: now + 3600 })) + '.signature';
  const refresh = 'refresh-' + n;
  TOKENS[access] = u; REFRESH[refresh] = u;
  return { access_token: access, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: refresh, user: userBody(u) };
}
const who = req => TOKENS[String(req.headers.authorization || '').replace(/^Bearer\s+/i, '')] || null;

const D = 86400000;
const at = (min) => new Date(Date.now() - min * 60000).toISOString();
const ahead = (ms) => new Date(Date.now() + ms).toISOString();
const TOKEN = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
const buyer = USERS['buyer@example.com'].id;
/* The shop's notification key (Live Chats > Notify me here): a P-256
   point, 65 bytes, as base64url. */
const VAPID = 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM';
const XSS = '<img src=x onerror="window.__omXss=1">';

let ORDERS, EVENTS, MSGS, PREFS, PHONES, CALLS, SQL_RUN, OFFERED, FAIL, SETTINGS;
function seed(opts) {
  opts = opts || {};
  SQL_RUN = opts.sql !== false;
  OFFERED = opts.offered !== false;
  FAIL = {};
  const o = (x) => Object.assign({ currency: 'ZMW', customer_id: buyer, name: 'Test Buyer', phone: '0977000001', email: 'buyer@example.com',
    address: 'Plot 9, Lusaka', pos_receipt: null, pos_receipt_no: null, pos_invoice_no: null, pos_completed_at: null, pos_sale_id: null,
    paid_at: null, ship_note: null, dispatched_at: null, ready_at: null, delivered_at: null, delivered_by: null, auto_deliver_at: null,
    extend_days: 3, extend_max: 2, extend_used: 0, remind_days: 2, refund_state: null, progress_token: null, tracking_hold_at: null,
    delivery_instructions: null, instructions_at: null, ship_courier: null, ship_tracking: null, ship_tracking_url: null, ship_updates: null,
    order_items: [{ sku: 'LD-9', name: 'Linen Dress', price: 1400, qty: 1 }] }, x);
  ORDERS = [
    o({ id: 'o-onwy', ref: 'VB-ONWY1', status: 'dispatched', total: 1530, fulfilment: 'delivery', created_at: at(3000),
        pos_sale_id: 'S-2', pos_receipt_no: 'RCT-0002', pos_completed_at: at(2900), paid_at: at(2950), dispatched_at: at(1440),
        auto_deliver_at: ahead(6 * D), progress_token: TOKEN, ship_courier: 'Yango', ship_tracking: 'YG-55091',
        ship_tracking_url: 'https://yango.example/t/YG-55091',
        ship_updates: [{ at: at(1440), text: 'Handed to the courier', ev: 'e2' }, { at: at(1000), text: 'At the courier\'s hub: Lusaka depot', ev: 'e3' },
                       { at: at(600), text: 'Out for delivery', ev: 'e4' }, { at: at(100), text: 'We will try again tomorrow', ev: 'e7' }] }),
    o({ id: 'o-coll', ref: 'VB-COLL1', status: 'confirmed', total: 250, fulfilment: 'collection', created_at: at(300),
        pos_sale_id: 'S-4', pos_completed_at: at(200) }),
  ];
  const ev = (x) => Object.assign({ order_id: 'o-onwy', shipment: 1, note: null, courier: null, tracking: null, tracking_url: null,
    corrects: null, source: 'staff', staff_name: 'Chanda Clerk', staff_id: 'staff-1' }, x);
  EVENTS = [
    ev({ id: 'e1', kind: 'courier', happened_at: at(1500), recorded_at: at(1500), courier: 'Yango', tracking: 'YG-55091',
         tracking_url: 'https://yango.example/t/YG-55091' }),
    ev({ id: 'e2', kind: 'dispatched', happened_at: at(1440), recorded_at: at(1440) }),
    ev({ id: 'e3', kind: 'at_hub', happened_at: at(1000), recorded_at: at(999), note: 'Lusaka depot' }),
    ev({ id: 'e4', kind: 'out_for_delivery', happened_at: at(600), recorded_at: at(600) }),
    ev({ id: 'e7', kind: 'update', happened_at: at(100), recorded_at: at(100), note: 'We will try again tomorrow ' + XSS }),
  ];
  const m = (x) => Object.assign({ order_id: 'o-onwy', why: null, devices: null, devices_of: null, tries: 1 }, x);
  const onway = 'onway:' + Date.parse(ORDERS[0].dispatched_at);
  /* What order-progress.js wrote, oldest first: on its way by email and
     (not yet) to the phone; at the hub not emailed (the customer chose the
     main steps) but sent to one of two phones; out for delivery both; the
     update's email waiting for the shop's email to be set up. */
  MSGS = [
    m({ step: onway, channel: 'email', state: 'sent', created_at: at(1436), updated_at: at(1436) }),
    m({ step: onway, channel: 'push', state: 'failed', why: 'not_taken', created_at: at(1436), updated_at: at(1436) }),
    m({ step: 'ev:e3', channel: 'email', state: 'skipped', why: 'customer_main', tries: 0, created_at: at(995), updated_at: at(995) }),
    m({ step: 'ev:e3', channel: 'push', state: 'sent', why: 'some_phones', devices: 1, devices_of: 2, created_at: at(995), updated_at: at(995) }),
    m({ step: 'ev:e4', channel: 'email', state: 'sent', created_at: at(596), updated_at: at(596) }),
    m({ step: 'ev:e4', channel: 'push', state: 'sent', devices: 2, devices_of: 2, created_at: at(596), updated_at: at(596) }),
    m({ step: 'ev:e7', channel: 'email', state: 'failed', why: 'email_not_set_up', tries: 3, created_at: at(96), updated_at: at(66) }),
  ];
  PREFS = {};
  PHONES = [{ customer_id: buyer, endpoint: 'https://web.push.apple.com/QOther-phone-1', label: 'Safari on iPhone',
              created_at: at(3 * 1440), last_ok_at: at(1440) }];
  SETTINGS = {
    'customer-accounts': { accountsEnabled: true, orderHistory: true, guestCheckout: true },
    delivery: { deliveryEnabled: true, pickupEnabled: true },
    shopping: { whatsappCheckout: true },
    contact: { orderNumber: '260970000000', whatsapp: '260970000000' },
    emails: Object.assign({ stepNameAtHub: 'At the depot', stepNameOutForDelivery: 'On the {road}' }, opts.emails || {}),
  };
  CALLS = [];
}
seed();
const byId = id => ORDERS.find(o => o.id === id);
const trackOut = (id) => EVENTS.filter(e => e.order_id === id)
  .sort((a, b) => a.happened_at.localeCompare(b.happened_at) || a.recorded_at.localeCompare(b.recorded_at))
  .map(e => ({ id: e.id, shipment: e.shipment, kind: e.kind, at: e.happened_at, note: e.note, courier: e.courier, tracking: e.tracking,
               url: e.tracking_url, corrects: e.corrects, from: e.source === 'courier' ? 'courier' : 'shop' }));
function filtered(rows, u) {
  let list = rows.slice();
  for (const [k, v] of u.searchParams.entries()) {
    if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
    let mm;
    if ((mm = /^eq\.(.*)$/.exec(v))) list = list.filter(r => String(r[k]) === mm[1]);
    else if ((mm = /^in\.\((.*)\)$/.exec(v))) { const set = mm[1].split(',').map(s => s.replace(/^"|"$/g, '')); list = list.filter(r => set.includes(String(r[k]))); }
  }
  return list;
}
/* supabase-tracking-messages.sql's four doors, for the signed-in customer. */
function doors(fn, usr, b) {
  if (!usr) return { ok: false, why: 'signin' };
  if (FAIL[fn]) { FAIL[fn]--; return null; }
  const mine = () => PHONES.filter(p => p.customer_id === usr.id);
  if (fn === 'order_updates_mine') {
    const end = b.p_endpoint || '';
    return { ok: true, emails: PREFS[usr.id] || 'every',
             devices: mine().sort((x, y) => x.created_at.localeCompare(y.created_at))
               .map(p => ({ label: p.label, added: p.created_at, last_ok: p.last_ok_at, here: p.endpoint === end })),
             here: mine().some(p => p.endpoint === b.p_endpoint), offered: OFFERED, key: OFFERED ? VAPID : null };
  }
  if (fn === 'order_updates_emails') {
    if (['every', 'main'].indexOf(b.p_choice) < 0) return { ok: false, why: 'unreadable' };
    PREFS[usr.id] = b.p_choice;
    return { ok: true, emails: b.p_choice };
  }
  if (fn === 'order_updates_device_on') {
    if (!/^https:\/\/[A-Za-z0-9.-]+\//.test(String(b.p_endpoint || '')) || !/^[A-Za-z0-9_+/-]{10,200}={0,2}$/.test(String(b.p_p256dh || '')) ||
        !/^[A-Za-z0-9_+/-]{8,100}={0,2}$/.test(String(b.p_auth || ''))) return { ok: false, why: 'unreadable' };
    if (!OFFERED) return { ok: false, why: 'not_offered' };
    const had = PHONES.find(p => p.endpoint === b.p_endpoint);
    if (had) Object.assign(had, { customer_id: usr.id, label: b.p_label || had.label });
    else PHONES.push({ customer_id: usr.id, endpoint: b.p_endpoint, label: b.p_label || null, created_at: new Date().toISOString(), last_ok_at: null });
    return { ok: true };
  }
  if (fn === 'order_updates_device_off') {
    const before = PHONES.length;
    PHONES = PHONES.filter(p => !(p.customer_id === usr.id && (b.p_all ? true : p.endpoint === String(b.p_endpoint || ''))));
    return { ok: true, stopped: before - PHONES.length };
  }
  return null;
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css',
                '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
let base = '';
let AUTH = [];
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname;
  let raw = '';
  req.on('data', c => raw += c);
  req.on('end', () => {
    const send = (code, o) => {
      res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end(o === undefined ? '' : J(o));
    };
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch (e) {}
    if (p === '/web/auth/v1/token') {
      const grant = u.searchParams.get('grant_type');
      const usr = grant === 'password' ? USERS[body.email] : REFRESH[body.refresh_token];
      if (!usr || (grant === 'password' && body.password !== PASSWORD)) {
        return send(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      }
      return send(200, session(usr));
    }
    if (p === '/web/auth/v1/user') { const usr = who(req); return usr ? send(200, userBody(usr)) : send(401, { msg: 'invalid JWT' }); }
    if (p === '/web/auth/v1/logout') {
      AUTH.push({ grant: 'logout', scope: u.searchParams.get('scope') || 'global', at: CALLS.length });
      return send(204);
    }
    if (p.startsWith('/web/auth/v1/')) return send(200, {});

    const usr = who(req);
    if (p.startsWith('/web/rest/v1/')) CALLS.push({ path: p.slice('/web/rest/v1/'.length), method: req.method, q: u.search, as: usr ? usr.email : 'anon', body });
    if (p === '/web/rest/v1/site_settings') {
      const key = (u.searchParams.get('key') || '').replace('eq.', '');
      const sel = u.searchParams.get('select') || '';
      /* PostgREST's alias:data->>field, as app.js asks for the steps' names. */
      if (key && SETTINGS[key] && /->>/.test(sel)) {
        const row = {};
        sel.split(',').forEach(part => { const mm = /^(\w+):data->>(\w+)$/.exec(part); if (mm) row[mm[1]] = SETTINGS[key][mm[2]] == null ? null : String(SETTINGS[key][mm[2]]); });
        return send(200, [row]);
      }
      if (key && SETTINGS[key]) return send(200, [{ key, data: SETTINGS[key] }]);
      if (!key) return send(200, Object.keys(SETTINGS).map(k => ({ key: k, data: SETTINGS[k] })));
      return send(200, []);
    }
    if (p === '/web/rest/v1/admins') return send(200, usr && usr.admin ? [{ id: usr.id }] : []);
    if (p === '/web/rest/v1/rpc/is_admin') return send(200, !!(usr && usr.admin));
    if (p === '/web/rest/v1/rpc/my_access') {
      return send(200, usr && usr.admin
        ? { is_admin: true, is_owner: true, active: true, role: 'owner', permissions: {}, must_change_password: false }
        : { is_admin: false, is_owner: false, active: false, role: null, permissions: {} });
    }
    if (p === '/web/rest/v1/customers') return send(200, usr ? [{ id: usr.id, name: 'Test Buyer', phone: '0977000001', wishlist: [] }] : []);
    if (p === '/web/rest/v1/orders' && req.method === 'GET') {
      const rows = usr && usr.admin ? ORDERS : (usr ? ORDERS.filter(o => o.customer_id === usr.id) : []);
      return send(200, JSON.parse(J(filtered(rows, u))));
    }
    if (p === '/web/rest/v1/order_tracking') {
      if (!usr || !usr.admin) return send(200, []);
      return send(200, filtered(EVENTS, u).map(e => { const { staff_id, ...r } = e; return r; }));
    }
    /* supabase-tracking-messages.sql: staff with Orders read the record;
       a customer is answered no rows (the rule on it); before the file,
       no table. */
    if (p === '/web/rest/v1/order_messages') {
      if (!SQL_RUN) return send(404, { code: 'PGRST205', message: 'Could not find the table public.order_messages in the schema cache' });
      if (!usr || !usr.admin) return send(200, []);
      return send(200, filtered(MSGS, u));
    }
    const fn = (/^\/web\/rest\/v1\/rpc\/(order_updates_\w+)$/.exec(p) || [])[1];
    if (fn) {
      if (!SQL_RUN) return send(404, { code: 'PGRST202', message: 'Could not find the function public.' + fn + ' in the schema cache' });
      const r = doors(fn, usr, body);
      return r === null ? send(503, { message: 'upstream connect error' }) : send(200, r);
    }
    if (p === '/web/rest/v1/rpc/order_tracking_mine') {
      if (!usr) return send(200, { ok: false, why: 'signin' });
      const orders = {};
      (body.p_ids || []).forEach(id => { const o = byId(id); if (o && o.customer_id === usr.id) orders[id] = trackOut(id); });
      return send(200, { ok: true, orders });
    }
    if (p.startsWith('/web/rest/v1/rpc/')) return send(200, null);
    if (p.startsWith('/web/rest/v1/')) return send(200, []);
    if (p.startsWith('/web/')) return send(200, {});
    if (p === '/api/products') return send(200, { products: CATALOGUE, count: CATALOGUE.length, version: 't' });
    if (p === '/.netlify/functions/account-portal') return send(200, { ok: true, refunds: [], state: 'off' });
    if (p.startsWith('/.netlify/functions/')) return send(200, {});
    if (p.indexOf('/pic/') === 0) { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(PNG); }
    if (p === '/config.js') {
      res.writeHead(200, { 'Content-Type': TYPES['.js'] });
      return res.end('window.VBP_CONFIG={SUPABASE_URL:"' + base + '/web",SUPABASE_ANON_KEY:"anon"};');
    }
    if (p === '/__shop.html') {
      res.writeHead(200, { 'Content-Type': TYPES['.html'] });
      return res.end('<!doctype html><meta charset="utf-8"><title>shop</title>' +
        '<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>' +
        '<script>window.SHOP = window.supabase.createClient(' + J(base + '/web') + ', "anon");</script>');
    }
    let file = path.join(ROOT, p === '/' ? 'index.html' : p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
});

/* A browser's notifications, as Chrome has them, with no push service:
   the permission asked, and a subscription made with the key given. */
const PUSH = (perm, opts) => `(() => {
  const O = ${J(opts || {})};
  if (O.noPush) { try { delete window.PushManager; } catch (e) {} window.PushManager = undefined; return; }
  const S = window.__ps = { perm: ${J(perm || 'default')}, answer: O.answer || 'granted', sub: null, subscribed: 0, unsubscribed: 0,
                            asked: 0, keyLen: 0, keyHead: '', registered: [] };
  /* A subscription outlives the page, as in a browser: kept for the next load. */
  const KEEP = '__ps_kept';
  const keep = () => { try { localStorage.setItem(KEEP, JSON.stringify({ perm: S.perm, subscribed: S.subscribed, unsubscribed: S.unsubscribed,
    asked: S.asked, sub: S.sub ? { n: S.sub.n, key: Array.from(new Uint8Array(S.sub.options.applicationServerKey)) } : null })); } catch (e) {} };
  try { Object.defineProperty(Notification, 'permission', { get: () => S.perm, configurable: true }); } catch (e) {}
  Notification.requestPermission = function (cb) { S.asked++; S.perm = S.answer; keep(); if (cb) cb(S.perm); return Promise.resolve(S.perm); };
  function makeSub(key, n) {
    return { n, endpoint: 'https://fcm.googleapis.com/fcm/send/this-phone-' + n, options: { applicationServerKey: key },
      toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'BPxq1k8c2V3h5yJp0rT7wQmZ9aA1bC2dE3fG4hI5jK6lM7nO8pQ', auth: 'tBHItJI5svbpez7KI4CCXg' } }; },
      unsubscribe() { S.unsubscribed++; S.sub = null; keep(); return Promise.resolve(true); } };
  }
  try {
    const k = JSON.parse(localStorage.getItem(KEEP) || 'null');
    if (k) {
      Object.assign(S, { perm: k.perm, subscribed: k.subscribed, unsubscribed: k.unsubscribed, asked: k.asked });
      if (k.sub) S.sub = makeSub(new Uint8Array(k.sub.key).buffer, k.sub.n);
    }
  } catch (e) {}
  const reg = { scope: location.origin + '/', active: null, installing: null, waiting: null,
    addEventListener() {}, removeEventListener() {}, update() { return Promise.resolve(); }, unregister() { return Promise.resolve(true); },
    showNotification() { return Promise.resolve(); }, getNotifications() { return Promise.resolve([]); },
    pushManager: {
      getSubscription: () => Promise.resolve(S.sub),
      subscribe: (o) => {
        S.subscribed++;
        const k = new Uint8Array(o.applicationServerKey);
        S.keyLen = k.length; S.keyHead = k[0];
        S.sub = makeSub(o.applicationServerKey.buffer ? o.applicationServerKey.buffer.slice(0) : o.applicationServerKey, S.subscribed);
        keep();
        return Promise.resolve(S.sub);
      } } };
  if (O.oldKey && !S.sub && !S.subscribed) S.sub = makeSub(new Uint8Array(65).fill(7).buffer, 0);
  const SWC = ServiceWorkerContainer.prototype;
  SWC.register = function (url) { S.registered.push(String(url)); return Promise.resolve(reg); };
  SWC.getRegistration = function () { return Promise.resolve(reg); };
  SWC.getRegistrations = function () { return Promise.resolve([reg]); };
  Object.defineProperty(SWC, 'ready', { get: () => Promise.resolve(reg), configurable: true });
})();`;

async function context(browser, opts) {
  opts = opts || {};
  const ctx = await browser.newContext(Object.assign({ viewport: opts.viewport || { width: 1200, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 },
    opts.ua ? { userAgent: opts.ua } : {}));
  await ctx.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ status: 200, contentType: 'text/javascript',
    body: /\/@supabase\/supabase-js/.test(r.request().url()) ? SUPABASE_JS : '' }));
  await ctx.route('**/fonts.googleapis.com/**', r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await ctx.route('**/fonts.gstatic.com/**', r => r.fulfill({ status: 200, body: '' }));
  await ctx.route('**/cdnjs.cloudflare.com/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
  if (opts.push !== false) await ctx.addInitScript(PUSH(opts.perm, opts.pushOpts));
  return ctx;
}
const shot = async (page, name, el) => {
  if (!SHOTS) return;
  await page.mouse.move(1, 1);
  await page.waitForTimeout(450);
  if (el) await page.locator(el).first().screenshot({ path: path.join(SHOTS, name + '.png') });
  else await page.screenshot({ path: path.join(SHOTS, name + '.png') });
};
async function signIn(page, email) {
  await page.goto(base + '/__shop.html', { waitUntil: 'load' });
  await page.evaluate((e) => window.SHOP.auth.signInWithPassword({ email: e, password: 'the-right-password-1' }), email);
}
const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 15000 }).then(() => true, () => false);
/* The order-updates card, as the customer sees it. */
const ouCard = (page) => page.evaluate(() => {
  const c = document.querySelector('.ou-card');
  const t = (sel) => { const e = c && c.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; };
  return c ? {
    title: t('h2'), lead: t('.ac-lead'),
    every: !!(c.querySelector('.ou-mail-every') || {}).checked, main: !!(c.querySelector('.ou-mail-main') || {}).checked,
    note: t('.ou-note'), mailMsg: t('.ou-mail-msg'), here: t('.ou-here'), phoneMsg: t('.ou-phone-msg'), allMsg: t('.ou-all-msg'),
    on: !!c.querySelector('.ou-on'), stop: !!c.querySelector('.ou-stop'), heads: [...c.querySelectorAll('h3')].map(h => h.textContent),
    devs: [...c.querySelectorAll('.ou-devs li')].map(li => li.textContent.replace(/\s+/g, ' ').trim()),
    stopAll: t('.ou-stop-all'), xss: !!window.__omXss,
  } : null;
});
const ps = (page) => page.evaluate(() => {
  const S = window.__ps || {};
  return { asked: S.asked, subscribed: S.subscribed, unsubscribed: S.unsubscribed, keyLen: S.keyLen, keyHead: S.keyHead,
           registered: S.registered, endpoint: S.sub ? S.sub.endpoint : null };
});
const calls = (fn) => CALLS.filter(c => c.path === 'rpc/' + fn);
async function notifications(page) {
  await page.goto(base + '/account/notifications', { waitUntil: 'networkidle' });
  await until(page, () => !!document.querySelector('.ou-card'));
}
async function adminOrders(page) {
  await page.goto(base + '/admin.html', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#login:not(.hide)', { timeout: 15000 });
  await page.fill('#email', 'owner@example.com');
  await page.fill('#password', PASSWORD);
  await page.click('#loginBtn');
  await page.waitForSelector('#admin:not(.hide)', { timeout: 15000 });
  await page.evaluate(() => { location.hash = '#/orders'; });
  for (let i = 0; i < 6; i++) {
    await page.selectOption('#ordFilter', '');
    await page.evaluate(() => document.getElementById('ordFilter').dispatchEvent(new Event('change')));
    const all = await page.waitForFunction(() => /VB-ONWY1/.test((document.getElementById('ordList') || {}).innerText || ''),
      null, { timeout: 2500 }).then(() => true, () => false);
    if (all) break;
  }
  await page.waitForSelector('#ordList .card .ord-track', { timeout: 15000 }).catch(() => {});
}
const PHONE = { width: 390, height: 844 };
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const errors = [];
  const watch = (page) => page.on('pageerror', e => errors.push(String(e.message || e)));
  try {
    /* ------------------------------------------------------------------ 1 */
    console.log('\n1. Account > Notifications: Order updates');
    seed();
    let ctx = await context(browser, { viewport: PHONE });
    let page = await ctx.newPage(); watch(page);
    await signIn(page, 'buyer@example.com');
    await notifications(page);
    await until(page, () => !!document.querySelector('.ou-card .ou-on'));
    let c = await ouCard(page);
    is(c && c.title === 'Order updates' && /when it is on its way, the courier’s details, each step of the delivery/.test(c.lead) &&
       /A payment and a refund are always emailed\./.test(c.lead),
       'the card says what is told, and that payments and refunds are always emailed', J(c));
    is(c && c.every && !c.main && /not “at the courier’s hub”, “out for delivery” or short updates/.test(c.note),
       'by email: every step, as nothing was chosen; "only the main ones" says what it leaves out', J(c));
    is(c && c.on && /^Tell this phone each step of your deliveries/.test(c.here) && c.heads.indexOf('On this phone') > -1,
       'this phone: not told yet, with "Tell me on this phone"', J(c));
    is(c && c.devs.length === 1 && /^Safari on iPhone · since .+ · last told .+$/.test(c.devs[0]) && c.stopAll === 'Stop telling it' &&
       c.heads.indexOf('The phone we tell') > -1,
       'their other phone, by its name, since when, and when it was last told; and a way to stop it', J(c && c.devs));
    const mine1 = calls('order_updates_mine');
    is(mine1.length >= 1 && mine1.every(x => x.as === 'buyer@example.com' && x.body.p_endpoint === null),
       'read with the customer\'s own sign-in, telling the shop this browser has no notification address yet', J(mine1));
    if (SHOTS) {
      /* The card on a phone, below the shop's header, as the customer sees it. */
      await page.evaluate(() => { const x = document.querySelector('.ou-card'); window.scrollTo(0, x.getBoundingClientRect().top + window.scrollY - 84); });
      await page.mouse.move(1, 1);
      await page.waitForTimeout(450);
      await page.screenshot({ path: path.join(SHOTS, 'PICTURE-1-order-updates.png') });
    }
    const fold = await page.evaluate(() => {
      const t = document.querySelector('.ou-opt:last-child'), n = t && t.querySelector('.ou-note');
      const a = t && t.getBoundingClientRect(), b = n && n.getBoundingClientRect();
      return a && b ? { below: b.top >= a.top + 12, wide: b.width > a.width * 0.8 } : null;
    });
    is(fold && fold.below && fold.wide, 'on a phone, what "only the main ones" leaves out sits under it, the width of the card', J(fold));

    /* The choice of emails. */
    await page.check('.ou-card .ou-mail-main');
    await until(page, () => /Saved/.test((document.querySelector('.ou-mail-msg') || {}).textContent || ''));
    c = await ouCard(page);
    is(c.main && c.mailMsg === 'Saved. Only the main steps, by email.' && PREFS[buyer] === 'main' &&
       J(calls('order_updates_emails').map(x => x.body)) === J([{ p_choice: 'main' }]),
       'only the main ones: saved at once, and said so', J({ c, PREFS }));
    FAIL.order_updates_emails = 1;
    await page.check('.ou-card .ou-mail-every');
    await until(page, () => /did not save/.test((document.querySelector('.ou-mail-msg') || {}).textContent || ''));
    c = await ouCard(page);
    is(c.main && !c.every && /That did not save\. Check your connection and try again\./.test(c.mailMsg) && PREFS[buyer] === 'main',
       'when it does not save: says so, and the choice goes back to what is kept', J(c));

    /* This phone. */
    await page.click('.ou-card .ou-on');
    await until(page, () => !!document.querySelector('.ou-card .ou-stop'));
    c = await ouCard(page);
    let s = await ps(page);
    const on1 = calls('order_updates_device_on');
    is(s.asked === 1 && s.subscribed === 1 && s.keyLen === 65 && s.keyHead === 4 && J(s.registered) === J(['/sw.js']),
       'Tell me on this phone: the browser asks once, and a subscription is made with the shop\'s key (65 bytes)', J(s));
    is(on1.length === 1 && on1[0].as === 'buyer@example.com' && on1[0].body.p_endpoint === 'https://fcm.googleapis.com/fcm/send/this-phone-1' &&
       on1[0].body.p_p256dh.length > 40 && on1[0].body.p_auth.length > 15 && /^Chrome on Linux$/.test(on1[0].body.p_label),
       'and given to the shop with the account\'s own sign-in, named the way people know it ("Chrome on Linux")', J(on1));
    is(c.stop && c.here === 'This phone is told each step, for every order of yours.' && c.phoneMsg === 'Done. This phone will be told.' &&
       c.devs.length === 2 && /this one$/.test(c.devs[1]) && c.stopAll === 'Stop on all of them' && c.heads.indexOf('The phones we tell') > -1,
       'it says so, and lists it with the other, marked "this one"', J(c));
    await page.click('.ou-card .ou-stop');
    await until(page, () => !!document.querySelector('.ou-card .ou-on'));
    c = await ouCard(page);
    s = await ps(page);
    const off1 = calls('order_updates_device_off');
    is(off1.length === 1 && J(off1[0].body) === J({ p_endpoint: 'https://fcm.googleapis.com/fcm/send/this-phone-1', p_all: false }) &&
       PHONES.length === 1 && PHONES[0].label === 'Safari on iPhone' && c.devs.length === 1 &&
       c.phoneMsg === 'Done. This phone will not be told any more.',
       'Stop on this phone: only this one is forgotten, the other is still told, and it says so', J({ off1, PHONES, c }));
    is(s.unsubscribed === 0 && s.endpoint === 'https://fcm.googleapis.com/fcm/send/this-phone-1',
       'and the browser\'s own subscription is kept (the chat may be using it)', J(s));
    await page.click('.ou-card .ou-on');
    await until(page, () => !!document.querySelector('.ou-card .ou-stop'));
    s = await ps(page);
    is(s.subscribed === 1 && calls('order_updates_device_on').length === 2 && PHONES.length === 2,
       'turned on again: the same subscription, given to the shop again, no new one made', J(s));

    /* Stop on all of them. */
    await page.click('.ou-card .ou-stop-all');
    await until(page, () => !document.querySelector('.ou-card .ou-devs'));
    c = await ouCard(page);
    is(J(calls('order_updates_device_off').pop().body) === J({ p_endpoint: null, p_all: true }) && PHONES.length === 0 && c.on && !c.devs.length &&
       c.phoneMsg === 'Done. No phone is told about your orders now.',
       'Stop on all of them: no phone of theirs is told, and it says so; this one can be turned on again', J({ PHONES, c }));
    is(!c.xss && !errors.length, 'no page error', J(errors));

    /* ------------------------------------------------------------------ 2 */
    console.log('\n2. Signing out forgets this browser');
    await page.click('.ou-card .ou-on');
    await until(page, () => !!document.querySelector('.ou-card .ou-stop'));
    await page.goto(base + '/account', { waitUntil: 'networkidle' });
    await page.waitForSelector('.pt-out', { timeout: 15000 });
    AUTH = []; const n0 = CALLS.length;
    await page.click('.pt-out');
    await until(page, () => !!document.querySelector('#accountBody input[type=password]'));
    let off = CALLS.slice(n0).filter(x => x.path === 'rpc/order_updates_device_off');
    is(off.length === 1 && J(off[0].body) === J({ p_endpoint: 'https://fcm.googleapis.com/fcm/send/this-phone-1', p_all: false }) &&
       off[0].as === 'buyer@example.com' && AUTH.length === 1 && AUTH[0].scope === 'local' && AUTH[0].at > CALLS.indexOf(off[0]) &&
       !PHONES.some(p => p.customer_id === buyer),
       'Sign out: this browser is forgotten for the account first, with its sign-in, then signed out', J({ off, AUTH }));
    await signIn(page, 'buyer@example.com');
    await notifications(page);
    await until(page, () => !!document.querySelector('.ou-card .ou-on'));
    await page.click('.ou-card .ou-on');
    await until(page, () => !!document.querySelector('.ou-card .ou-stop'));
    PHONES.push({ customer_id: buyer, endpoint: 'https://web.push.apple.com/QOther-phone-2', label: 'Safari on iPad', created_at: at(60), last_ok_at: null });
    await page.goto(base + '/account/sessions', { waitUntil: 'networkidle' });
    await page.waitForSelector('.pt-out-others', { timeout: 15000 });
    let n1 = CALLS.length; AUTH = [];
    await page.click('.pt-out-others');
    await until(page, () => /Every other device is signed out/.test(document.getElementById('accountBody').innerText));
    is(!CALLS.slice(n1).some(x => x.path === 'rpc/order_updates_device_off') && PHONES.filter(p => p.customer_id === buyer).length === 2,
       'Sign out of my other devices: no phone is forgotten', J(PHONES.map(p => p.label)));
    n1 = CALLS.length; AUTH = [];
    await page.click('.pt-out-all');
    await until(page, () => !!document.querySelector('#accountBody input[type=password]'));
    off = CALLS.slice(n1).filter(x => x.path === 'rpc/order_updates_device_off');
    is(off.length === 1 && J(off[0].body) === J({ p_endpoint: null, p_all: true }) && AUTH.some(a => a.scope === 'global') &&
       !PHONES.some(p => p.customer_id === buyer),
       'Sign out everywhere: every phone of theirs is forgotten too', J({ off, AUTH, PHONES }));
    seed();
    FAIL.order_updates_device_off = 1;
    await signIn(page, 'buyer@example.com');
    await page.goto(base + '/account', { waitUntil: 'networkidle' });
    await page.waitForSelector('.pt-out', { timeout: 15000 });
    AUTH = [];
    await page.click('.pt-out');
    const out2 = await until(page, () => !!document.querySelector('#accountBody input[type=password]'));
    is(out2 && AUTH.length === 1, 'and when the shop cannot be reached, signing out still happens', J(AUTH));
    await ctx.close();

    /* ------------------------------------------------------------------ 3 */
    console.log('\n3. A browser that cannot be told, and phones switched off');
    const stateOf = async (opts, sql) => {
      seed(sql);
      const x = await context(browser, opts);
      const pg = await x.newPage(); watch(pg);
      await signIn(pg, 'buyer@example.com');
      await notifications(pg);
      await until(pg, () => !!document.querySelector('.ou-card .ou-mail-every'));
      await pg.waitForTimeout(300);
      const got = await ouCard(pg);
      await x.close();
      return got;
    };
    c = await stateOf({ viewport: PHONE, perm: 'denied' });
    is(c && c.on && /^Notifications are blocked for this site in your browser’s settings\./.test(c.here),
       'notifications blocked in the browser: says where to allow them', J(c));
    c = await stateOf({ viewport: PHONE, pushOpts: { noPush: true } });
    is(c && !c.on && c.here === 'This browser cannot show notifications from the shop. Your emails still come.',
       'a browser with no notifications: says so, and that the emails still come', J(c));
    c = await stateOf({ viewport: PHONE, ua: IPHONE_UA, pushOpts: { noPush: true } });
    is(c && !c.on && /^On an iPhone or iPad, add the shop to your Home Screen first/.test(c.here),
       'an iPhone not opened from the Home Screen: how to add it', J(c));
    c = await stateOf({ viewport: PHONE }, { offered: false });
    is(c && c.every && !c.on && c.heads.indexOf('On this phone') < 0 && c.devs.length === 1,
       'phone messages switched off by the shop (or not set up): the email choice only, and the phones still listed to stop', J(c));
    {
      seed();
      const x = await context(browser, { viewport: PHONE, pushOpts: { oldKey: true } });
      const pg = await x.newPage(); watch(pg);
      await signIn(pg, 'buyer@example.com');
      await notifications(pg);
      await until(pg, () => !!document.querySelector('.ou-card .ou-on'));
      await pg.click('.ou-card .ou-on');
      await until(pg, () => !!document.querySelector('.ou-card .ou-stop'));
      const s2 = await ps(pg);
      is(s2.unsubscribed === 1 && s2.subscribed === 1 && s2.keyLen === 65 && calls('order_updates_device_on').length === 1,
         'a subscription made with a key since retired: replaced by one with the shop\'s key', J(s2));
      await x.close();
    }

    /* ------------------------------------------------------------------ 4 */
    console.log('\n4. Before supabase-tracking-messages.sql');
    seed({ sql: false });
    ctx = await context(browser, { viewport: PHONE });
    page = await ctx.newPage(); watch(page);
    await signIn(page, 'buyer@example.com');
    await page.goto(base + '/account/notifications', { waitUntil: 'networkidle' });
    await until(page, () => /Emails about your orders/.test((document.getElementById('accountBody') || {}).innerText || ''));
    await page.waitForTimeout(500);
    const was = await page.evaluate(() => {
      const card = [...document.querySelectorAll('.ac-card')].find(x => /Emails about your orders/.test(x.innerText));
      return card ? { text: card.innerText.replace(/\s+/g, ' ').trim(), ou: !!document.querySelector('.ou-card'), radios: card.querySelectorAll('input').length } : null;
    });
    is(was && !was.ou && was.radios === 0 && was.text === 'Emails about your orders We email the address given with each order: when you pay ' +
       'online, when it is on its way, before it is marked delivered, once it is delivered or collected, and when a refund is made.',
       'the card exactly as in build 103: its heading and its one line, nothing to choose', J(was));
    await ctx.close();

    /* ------------------------------------------------------------------ 5 */
    console.log('\n5. Admin > Orders: Told to the customer');
    seed();
    ctx = await context(browser, { push: false });
    page = await ctx.newPage(); watch(page);
    await adminOrders(page);
    await until(page, () => !!document.querySelector('.ord-msgs-list li'));
    const told = await page.evaluate(() => {
      const card = [...document.querySelectorAll('#ordList .card')].find(x => x.innerText.indexOf('VB-ONWY1') > -1);
      const box = card && card.querySelector('.ord-msgs');
      return box ? { head: box.querySelector('.ord-msgs-h').textContent,
        lines: [...box.querySelectorAll('li')].map(li => ({ txt: li.querySelector('.ord-trk-txt').textContent,
          how: li.querySelector('.ord-msgs-how').textContent, not: li.classList.contains('is-not') })) } : null;
    });
    is(told && told.head === 'Told to the customer' && told.lines.length === 4 &&
       J(told.lines.map(l => l.txt)) === J(['We will try again tomorrow ' + XSS, 'Out for delivery', 'At the courier\'s hub: Lusaka depot', 'On its way']),
       'each step told, newest first, in the history\'s words (the shop\'s words shown as text, never run)', J(told));
    const how = told ? told.lines.map(l => l.how) : [];
    is(how[3] === 'Email: sent · Phone: not sent yet: no phone’s notification service took it (tried 1 of 3 times)' && told.lines[3].not,
       'on its way: the email sent; the phone message not yet, why, and how many tries are left', how[3]);
    is(how[2] === 'Email: not sent: the customer chose only the main steps by email · Phone: sent to 1 of 2 phones' && told.lines[2].not,
       'at the hub: not emailed, as the customer chose; sent to one of their two phones', how[2]);
    is(how[1] === 'Email: sent · Phone: sent to 2 of 2 phones' && !told.lines[1].not, 'out for delivery: both sent', how[1]);
    is(/^Email: not sent yet: email is not set up \(Settings › Notifications\) \(tried 3 times; tried again every 15 minutes, for two days\)$/.test(how[0]) &&
       told.lines[0].not, 'the update: waiting for the shop\'s email to be set up, tried again for two days', how[0]);
    const coll = await page.evaluate(() => {
      const card = [...document.querySelectorAll('#ordList .card')].find(x => x.innerText.indexOf('VB-COLL1') > -1);
      return card ? !!card.querySelector('.ord-msgs') : null;
    });
    const asked = CALLS.filter(x => x.path === 'order_messages');
    is(coll === false && asked.length >= 1 && asked.every(x => x.as === 'owner@example.com' && /order_id=in\./.test(x.q)) &&
       !(await page.evaluate(() => !!window.__omXss)),
       'read with the staff member\'s own sign-in, for the orders on the page; a collection order has no list', J({ coll, asked: asked.map(x => x.q) }));
    await page.evaluate(() => {
      const card = [...document.querySelectorAll('#ordList .card')].find(x => x.innerText.indexOf('VB-ONWY1') > -1);
      if (card) card.scrollIntoView();
    });
    await shot(page, 'PICTURE-2-admin-told', '#ordList .card:has(.ord-msgs)');
    await ctx.close();
    seed({ sql: false });
    ctx = await context(browser, { push: false });
    page = await ctx.newPage(); watch(page);
    await adminOrders(page);
    await until(page, () => document.querySelectorAll('.ord-trk-list li').length > 0);
    await page.waitForTimeout(400);
    const before = await page.evaluate(() => ({ msgs: !!document.querySelector('.ord-msgs'), steps: document.querySelectorAll('.ord-trk-list li').length }));
    is(!before.msgs && before.steps >= 5, 'before the file: the history as in build 103, and no list of messages', J(before));
    await ctx.close();

    /* ------------------------------------------------------------------ 6 */
    console.log('\n6. The order\'s page: the shop\'s names for the steps');
    seed();
    ctx = await context(browser, { viewport: PHONE });
    page = await ctx.newPage(); watch(page);
    await signIn(page, 'buyer@example.com');
    await page.goto(base + '/account/orders/VB-ONWY1', { waitUntil: 'networkidle' });
    await until(page, () => /Lusaka depot/.test((document.getElementById('accountBody') || {}).innerText || ''));
    const pageText = await page.evaluate(() => document.getElementById('accountBody').innerText);
    is(/At the depot: Lusaka depot/.test(pageText) && !/At the courier's hub/.test(pageText),
       'a step the shop named ("At the depot") is shown by that name', pageText.slice(0, 600));
    is(/Out for delivery/.test(pageText) && !/On the \{road\}/.test(pageText),
       'a name that cannot be shown as it is (it holds { }) keeps the original', pageText.slice(0, 600));
    const nameRead = CALLS.filter(x => x.path === 'site_settings' && /key=eq\.emails/.test(x.q));
    is(nameRead.length >= 1 && nameRead.every(x => /select=dispatched:data->>stepNameDispatched,at_hub:data->>stepNameAtHub,/.test(decodeURIComponent(x.q)) &&
       !/Subject|Body|Push|orderPhones/.test(decodeURIComponent(x.q))),
       'only the six names are read from the shop\'s settings, never the emails\' words', J(nameRead.map(x => decodeURIComponent(x.q))));
    is(!errors.length, 'no page error anywhere', J(errors));
    await ctx.close();
  } catch (e) {
    failures++;
    console.log('  ✗ the test itself broke: ' + (e && e.stack || e));
  }
  await browser.close();
  server.close();
  console.log('\n  order messages in the browser: ' + (failures ? failures + ' of ' + checks + ' checks FAILED' : 'all ' + checks + ' checks passed'));
  process.exit(failures ? 1 : 0);
})();
