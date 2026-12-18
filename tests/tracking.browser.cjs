/* ===========================================================================
   AN ORDER'S TRACKING HISTORY, IN THE BROWSER -- website build 103

   PLAN-CUSTOMER-APP, section 8, build 103: "Admin > Orders gains the staff
   entries ... The new history becomes the timeline's source, and the two
   are matched so no step shows twice."

   The real index.html, admin.html and assets, and the REAL supabase-js.
   Supabase's sign-in, tables and functions are answered here, following
   supabase-tracking.sql (tests/tracking.sql tries the file itself).

     1. Admin > Orders: each order's tracking, newest first, with who
        recorded each step; the hold said in words; a step added (Handed to
        the courier sends a rung-up order On its way), pressed twice and
        kept once; a refusal in the shop's words; a step that needs words
        or a plain https page asked for before anything is sent; a
        correction, which lifts the hold; names and notes shown as words,
        never run as markup; a collection order has no box.
     2. The customer's order page: the history in place of the shop's
        updates, every step once, a second parcel named with its own
        tracking page; read with the customer's own sign-in, for their own
        delivery orders only.
     3. The private link from the email: the same, by the order's number
        and its own key.
     4. Before supabase-tracking.sql: the admin's courier box, the order
        page and the private link exactly as in build 102.
   SHOTS=<folder> keeps a picture of each.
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
  console.log('  tracking in the browser: skipped (the real supabase-js is not installed here)');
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
const XSS_NAME = '<img src=x onerror="window.__trkXss=1">Mutale';

let ORDERS, EVENTS, CALLS, SQL_RUN, evSeq;
function seed(sqlRun) {
  SQL_RUN = sqlRun !== false;
  evSeq = 100;
  const o = (x) => Object.assign({ currency: 'ZMW', customer_id: buyer, name: 'Test Buyer', phone: '0977000001', email: 'buyer@example.com',
    address: 'Plot 9, Lusaka', pos_receipt: null, pos_receipt_no: null, pos_invoice_no: null, pos_completed_at: null, pos_sale_id: null,
    paid_at: null, ship_note: null, dispatched_at: null, ready_at: null, delivered_at: null, delivered_by: null, auto_deliver_at: null,
    extend_days: 3, extend_max: 2, extend_used: 0, remind_days: 2, refund_state: null, progress_token: null,
    delivery_instructions: null, instructions_at: null, ship_courier: null, ship_tracking: null, ship_tracking_url: null, ship_updates: null,
    order_items: [{ sku: 'LD-9', name: 'Linen Dress', price: 1400, qty: 1 }] }, x);
  ORDERS = [
    o({ id: 'o-prep', ref: 'VB-PREP1', status: 'confirmed', total: 1400, fulfilment: 'delivery', created_at: at(600),
        pos_sale_id: 'S-1', pos_receipt_no: 'RCT-0001', pos_completed_at: at(500) }),
    o({ id: 'o-onwy', ref: 'VB-ONWY1', status: 'dispatched', total: 1530, fulfilment: 'delivery', created_at: at(3000),
        pos_sale_id: 'S-2', pos_receipt_no: 'RCT-0002', pos_completed_at: at(2900), paid_at: at(2950), dispatched_at: at(1440),
        auto_deliver_at: ahead(6 * D), progress_token: TOKEN,
        ship_courier: 'Yango', ship_tracking: 'YG-55091', ship_tracking_url: 'https://yango.example/t/YG-55091',
        /* What the database writes on the order for the till and older
           pages: the same lines the history keeps. */
        ship_updates: [{ at: at(1440), text: 'Handed to the courier', ev: 'e2' },
                       { at: at(1000), text: 'At the courier\'s hub: Lusaka depot' },
                       { at: at(700), text: 'Parcel 2: Zampost · ZP 1', ev: 'e4' },
                       { at: at(690), text: 'Parcel 2: Handed to the courier', ev: 'e5' },
                       { at: at(120), text: 'The courier could not deliver it this time: Nobody at the gate', ev: 'e6' },
                       { at: at(100), text: 'We will try again tomorrow <b>morning</b>', ev: 'e7' }],
        tracking_hold_at: at(120) }),
    o({ id: 'o-noru', ref: 'VB-NORU1', status: 'confirmed', total: 800, fulfilment: 'delivery', created_at: at(400),
        ship_courier: 'Courier Z', ship_tracking_url: 'javascript:alert(2)' }),
    o({ id: 'o-coll', ref: 'VB-COLL1', status: 'confirmed', total: 250, fulfilment: 'collection', created_at: at(300),
        pos_sale_id: 'S-4', pos_completed_at: at(200) }),
    o({ id: 'o-theirs', ref: 'VB-THEIRS', customer_id: '33333333-3333-4333-8333-333333333333', status: 'dispatched', total: 90,
        fulfilment: 'delivery', created_at: at(900), pos_sale_id: 'S-9', dispatched_at: at(800) }),
  ];
  if (!SQL_RUN) ORDERS.forEach((x) => { delete x.tracking_hold_at; });
  else ORDERS.forEach((x) => { if (!('tracking_hold_at' in x)) x.tracking_hold_at = null; });
  const ev = (x) => Object.assign({ order_id: 'o-onwy', shipment: 1, note: null, courier: null, tracking: null, tracking_url: null,
    corrects: null, source: 'staff', staff_name: 'Chanda Clerk', staff_id: 'staff-1' }, x);
  EVENTS = SQL_RUN ? [
    ev({ id: 'e1', kind: 'courier', happened_at: at(1500), recorded_at: at(1500), courier: 'Yango', tracking: 'YG-55091',
         tracking_url: 'https://yango.example/t/YG-55091', source: 'platform', staff_name: null, staff_id: null }),
    ev({ id: 'e2', kind: 'dispatched', happened_at: at(1440), recorded_at: at(1440) }),
    ev({ id: 'e3', kind: 'at_hub', happened_at: at(1000), recorded_at: at(999), note: 'Lusaka depot', source: 'courier', source_id: 'yango-ev-1',
         staff_name: null, staff_id: null }),
    ev({ id: 'e4', kind: 'courier', shipment: 2, happened_at: at(700), recorded_at: at(700), courier: 'Zampost', tracking: 'ZP 1',
         tracking_url: 'https://zampost.example/t/ZP1' }),
    ev({ id: 'e5', kind: 'dispatched', shipment: 2, happened_at: at(690), recorded_at: at(690) }),
    ev({ id: 'e6', kind: 'attempt_failed', happened_at: at(120), recorded_at: at(120), note: 'Nobody at the gate' }),
    ev({ id: 'e7', kind: 'update', happened_at: at(100), recorded_at: at(100), note: 'We will try again tomorrow <b>morning</b>',
         staff_name: XSS_NAME }),
    ev({ id: 'e9', order_id: 'o-theirs', kind: 'at_hub', happened_at: at(700), recorded_at: at(700), note: 'Another customer\'s parcel' }),
  ] : [];
  CALLS = [];
}
seed();
const byId = id => ORDERS.find(o => o.id === id);
const shipOut = (o) => (o.ship_courier || o.ship_tracking || o.ship_tracking_url || (o.ship_updates || []).length)
  ? { courier: o.ship_courier, tracking: o.ship_tracking, url: o.ship_tracking_url, updates: o.ship_updates || [] } : null;
function out(o) {
  return { ref: o.ref, status: o.status, fulfilment: o.fulfilment, rungUp: !!o.pos_sale_id, paidAt: o.paid_at || o.pos_completed_at,
    preparingAt: o.pos_completed_at, dispatchedAt: o.dispatched_at, readyAt: o.ready_at, deliveredAt: o.delivered_at,
    deliveredBy: o.delivered_by, note: o.ship_note, autoAt: o.auto_deliver_at, remindDays: o.remind_days, remindedAt: null,
    extend: { days: 3, max: 2, used: 0, left: 2, can: o.status === 'dispatched' }, refund: null, ship: shipOut(o) };
}
/* supabase-tracking.sql's order_tracking_out: oldest first, as the customer reads it. */
const trackOut = (id) => EVENTS.filter(e => e.order_id === id)
  .sort((a, b) => a.happened_at.localeCompare(b.happened_at) || a.recorded_at.localeCompare(b.recorded_at))
  .map(e => ({ id: e.id, shipment: e.shipment, kind: e.kind, at: e.happened_at, note: e.note, courier: e.courier, tracking: e.tracking,
               url: e.tracking_url, corrects: e.corrects, from: e.source === 'courier' ? 'courier' : 'shop' }));
const MOVING = ['dispatched', 'at_hub', 'out_for_delivery', 'attempt_failed', 'problem', 'delivered'];
function newestPerParcel(id) {
  const fixed = new Set(EVENTS.filter(e => e.corrects).map(e => e.corrects));
  const last = {};
  EVENTS.filter(e => e.order_id === id && MOVING.includes(e.kind) && !fixed.has(e.id))
    .sort((a, b) => a.happened_at.localeCompare(b.happened_at) || a.recorded_at.localeCompare(b.recorded_at))
    .forEach(e => { last[e.shipment] = e.kind; });
  return last;
}
/* order_tracking_admin, as supabase-tracking.sql decides, for what this test does. */
function trackAdmin(usr, b) {
  if (!usr || !usr.admin) return { ok: false, why: 'not_allowed' };
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(String(b.p_key || ''))) return { ok: false, why: 'unreadable' };
  const o = byId(b.p_id);
  if (!o) return { ok: false, why: 'not_found' };
  const again = EVENTS.find(e => e.source === 'staff' && e.source_id === b.p_key);
  if (again) return { ok: true, again: true, event: again, status: o.status };
  if (o.fulfilment !== 'delivery') return { ok: false, why: 'not_delivery' };
  const kind = b.p_kind, note = String(b.p_note || '').trim() || null;
  let ship = Number(b.p_shipment) || 1;
  if (kind === 'correction') {
    const c = EVENTS.find(e => e.id === b.p_corrects && e.order_id === o.id);
    if (!c) return { ok: false, why: 'no_entry' };
    if (c.kind === 'correction') return { ok: false, why: 'not_correctable' };
    ship = c.shipment;
  } else if (['confirmed', 'dispatched', 'delivered'].indexOf(o.status) < 0) return { ok: false, why: 'not_confirmed' };
  if (!note && ['problem', 'update', 'correction'].includes(kind)) return { ok: false, why: 'note_needed' };
  if (MOVING.includes(kind) && kind !== 'dispatched' && o.status === 'confirmed') return { ok: false, why: 'not_on_its_way' };
  if (kind === 'dispatched' && ship === 1 && o.status === 'confirmed' && !o.pos_sale_id) return { ok: false, why: 'not_rung_up' };
  if (kind === 'courier' && b.p_url && !/^https:\/\//.test(b.p_url)) return { ok: false, why: 'bad_link' };
  const now = new Date().toISOString();
  const e = { id: 'ev-' + (++evSeq), order_id: o.id, shipment: ship, kind, happened_at: b.p_at || now, recorded_at: now, note,
    courier: kind === 'courier' ? b.p_courier : null, tracking: kind === 'courier' ? b.p_tracking : null,
    tracking_url: kind === 'courier' ? b.p_url : null, corrects: kind === 'correction' ? b.p_corrects : null,
    source: 'staff', source_id: b.p_key, staff_id: usr.id, staff_name: usr.name || usr.email };
  EVENTS.push(e);
  let moved = null, stays = null;
  if (kind === 'courier' && ship === 1) { o.ship_courier = e.courier; o.ship_tracking = e.tracking; o.ship_tracking_url = e.tracking_url; }
  if (kind === 'dispatched' && ship === 1 && o.status === 'confirmed') {
    Object.assign(o, { status: 'dispatched', dispatched_at: e.happened_at, auto_deliver_at: ahead(7 * D), progress_token: o.progress_token || TOKEN });
    moved = 'dispatched';
  }
  if (kind === 'delivered' && o.status === 'dispatched') {
    const last = newestPerParcel(o.id);
    if (Object.keys(last).every(k => last[k] === 'delivered')) {
      Object.assign(o, { status: 'delivered', delivered_at: e.happened_at, delivered_by: 'shop' });
      moved = 'delivered';
    } else stays = 'other_parcels';
  }
  const last = newestPerParcel(o.id);
  const held = Object.keys(last).some(k => last[k] === 'attempt_failed' || last[k] === 'problem');
  o.tracking_hold_at = held ? (o.tracking_hold_at || now) : null;
  const { source_id, ...shown } = e;
  return { ok: true, again: false, event: shown, moved, stays, status: o.status };
}
/* PostgREST's filters, as far as this test asks them. */
function filtered(rows, u) {
  let list = rows.slice();
  for (const [k, v] of u.searchParams.entries()) {
    if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
    let m;
    if ((m = /^eq\.(.*)$/.exec(v))) list = list.filter(r => String(r[k]) === m[1]);
    else if ((m = /^in\.\((.*)\)$/.exec(v))) { const set = m[1].split(',').map(s => s.replace(/^"|"$/g, '')); list = list.filter(r => set.includes(String(r[k]))); }
  }
  return list;
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css',
                '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
let base = '';
const SETTINGS = {
  'customer-accounts': { accountsEnabled: true, orderHistory: true, guestCheckout: true },
  delivery: { deliveryEnabled: true, pickupEnabled: true },
  shopping: { whatsappCheckout: true },
  contact: { orderNumber: '260970000000', whatsapp: '260970000000' },
};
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
    if (p === '/web/auth/v1/logout') return send(204);
    if (p.startsWith('/web/auth/v1/')) return send(200, {});

    const usr = who(req);
    if (p.startsWith('/web/rest/v1/')) CALLS.push({ path: p.slice('/web/rest/v1/'.length), method: req.method, q: u.search, as: usr ? usr.email : 'anon', body });
    if (p === '/web/rest/v1/site_settings') {
      const key = (u.searchParams.get('key') || '').replace('eq.', '');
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
    /* supabase-tracking.sql: staff with Orders read the table; nobody else
       (a customer is answered no rows, as the rule on it answers them). */
    if (p === '/web/rest/v1/order_tracking') {
      if (!SQL_RUN) return send(404, { code: 'PGRST205', message: 'Could not find the table public.order_tracking in the schema cache' });
      if (!usr || !usr.admin) return send(200, []);
      const rows = filtered(EVENTS, u).map(e => { const { source_id, staff_id, ...r } = e; return r; })
        .sort((a, b) => a.happened_at.localeCompare(b.happened_at) || a.recorded_at.localeCompare(b.recorded_at));
      return send(200, rows);
    }
    if (/^\/web\/rest\/v1\/rpc\/order_tracking_/.test(p) && !SQL_RUN) {
      return send(404, { code: 'PGRST202', message: 'Could not find the function in the schema cache' });
    }
    if (p === '/web/rest/v1/rpc/order_tracking_admin') return send(200, trackAdmin(usr, body));
    if (p === '/web/rest/v1/rpc/order_tracking_mine') {
      if (!usr) return send(200, { ok: false, why: 'signin' });
      const orders = {};
      (body.p_ids || []).forEach(id => {
        const o = byId(id);
        if (o && o.customer_id === usr.id && EVENTS.some(e => e.order_id === id)) orders[id] = trackOut(id);
      });
      return send(200, { ok: true, orders });
    }
    if (p === '/web/rest/v1/rpc/order_tracking_link') {
      const o = ORDERS.find(x => x.ref === String(body.p_ref || '').toUpperCase() && x.progress_token && x.progress_token === body.p_token);
      return send(200, o ? { ok: true, events: trackOut(o.id) } : { ok: false, why: 'not_found' });
    }
    if (p === '/web/rest/v1/rpc/order_progress_link') {
      const o = ORDERS.find(x => x.ref === String(body.p_ref || '').toUpperCase() && x.progress_token && x.progress_token === body.p_token);
      if (!o) return send(200, { ok: false, why: 'not_found' });
      return send(200, { ok: true, order: { ref: o.ref, createdAt: o.created_at, firstName: o.name.split(' ')[0], total: o.total,
        currency: 'ZMW', receiptNo: o.pos_receipt_no, items: o.order_items.map(i => ({ name: i.name, qty: i.qty })) }, progress: out(o) });
    }
    if (p.startsWith('/web/rest/v1/rpc/')) return send(200, null);
    if (p.startsWith('/web/rest/v1/')) return send(200, []);
    if (p.startsWith('/web/')) return send(200, {});
    if (p === '/api/products') return send(200, { products: CATALOGUE, count: CATALOGUE.length, version: 't' });
    if (p === '/.netlify/functions/account-portal') return send(200, { ok: true, refunds: [] });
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

async function context(browser, viewport) {
  const ctx = await browser.newContext({ viewport: viewport || { width: 1200, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ status: 200, contentType: 'text/javascript',
    body: /\/@supabase\/supabase-js/.test(r.request().url()) ? SUPABASE_JS : '' }));
  await ctx.route('**/fonts.googleapis.com/**', r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await ctx.route('**/fonts.gstatic.com/**', r => r.fulfill({ status: 200, body: '' }));
  await ctx.route('**/cdnjs.cloudflare.com/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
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
async function adminOrders(page) {
  await page.goto(base + '/admin.html', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#login:not(.hide)', { timeout: 15000 });
  await page.fill('#email', 'owner@example.com');
  await page.fill('#password', PASSWORD);
  await page.click('#loginBtn');
  await page.waitForSelector('#admin:not(.hide)', { timeout: 15000 });
  await page.evaluate(() => { location.hash = '#/orders'; });
  /* All orders. The list's first read (of the filter's first choice) may
     still be on its way, and a change while it is is not read again: so
     until every order is there, choose All once more. */
  for (let i = 0; i < 6; i++) {
    await page.selectOption('#ordFilter', '');
    await page.evaluate(() => document.getElementById('ordFilter').dispatchEvent(new Event('change')));
    const all = await page.waitForFunction(() => /VB-ONWY1/.test((document.getElementById('ordList') || {}).innerText || ''),
      null, { timeout: 2500 }).then(() => true, () => false);
    if (all) break;
  }
  await page.waitForSelector('#ordList .card .ord-ship', { timeout: 15000 }).catch(() => {});
}
const cardOf = (page, ref) => page.evaluate((r) => {
  const c = [...document.querySelectorAll('#ordList .card')].find(x => x.innerText.indexOf(r) > -1);
  if (!c) return null;
  const t = c.querySelector('.ord-track');
  return {
    text: c.innerText.replace(/\s+/g, ' '), track: !!t, old: !!c.querySelector('.ord-ship-edit'),
    hold: (c.querySelector('.ord-trk-hold') || {}).textContent || '',
    progress: (c.querySelector('.progress-line') || {}).textContent || '',
    lines: t ? [...t.querySelectorAll('.ord-trk-list li')].map(li => ({
      at: (li.querySelector('.ord-trk-at') || {}).textContent || '', txt: (li.querySelector('.ord-trk-txt') || {}).textContent || '',
      by: (li.querySelector('.ord-trk-by') || {}).textContent || '', cls: li.className, fix: !!li.querySelector('.ord-trk-fix'),
      link: (li.querySelector('.ord-trk-link') || {}).href || '' })) : [],
    all: t && t.querySelector('.ord-trk-all') ? t.querySelector('.ord-trk-all').textContent : '',
    stat: t ? (t.querySelector('.stat') || {}).textContent || '' : '',
  };
}, ref);
const inCard = (page, ref, fn) => page.evaluate(([r, f]) => {
  const c = [...document.querySelectorAll('#ordList .card')].find(x => x.innerText.indexOf(r) > -1);
  return c ? new Function('c', f)(c) : null;
}, [ref, fn]);
const dialogText = (page) => page.evaluate(() => {
  const d = document.querySelector('.ask-card');
  return d ? d.innerText.replace(/\s+/g, ' ') : '';
});
const closeDialog = (page) => page.evaluate(() => {
  const b = document.querySelector('.ask-card button');
  if (b) b.click();
});
const PHONE = { width: 390, height: 844 };

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const errors = [];
  const watch = (page) => page.on('pageerror', e => errors.push(String(e.message || e)));
  try {
    /* ------------------------------------------------------------------ 1 */
    console.log('\n1. Admin > Orders: the tracking');
    seed();
    let ctx = await context(browser);
    let page = await ctx.newPage(); watch(page);
    await adminOrders(page);
    await page.waitForFunction(() => document.querySelectorAll('.ord-trk-list li').length > 0, null, { timeout: 15000 }).catch(() => {});
    let c = await cardOf(page, 'VB-ONWY1');
    is(c && c.track && !c.old && c.lines.length === 6 && c.all === 'Show all 7 steps',
       'an order on its way: its tracking, the newest six steps, and Show all 7 steps', J(c));
    is(c && J(c.lines.map(l => l.txt)) === J(['We will try again tomorrow <b>morning</b>',
      'The courier could not deliver it this time: Nobody at the gate', 'Parcel 2: Handed to the courier', 'Parcel 2: Zampost · ZP 1',
      'At the courier\'s hub: Lusaka depot', 'Handed to the courier']),
       'newest first, each in the words the customer reads, a second parcel named', J(c && c.lines.map(l => l.txt)));
    is(c && c.lines[1].by === 'by Chanda Clerk' && c.lines[4].by === 'from the courier' && c.lines[3].link === 'https://zampost.example/t/ZP1' &&
       c.lines.every(l => l.fix),
       'who recorded each (a member of staff by name, the courier); a parcel\'s own tracking page; each can be corrected', J(c && c.lines));
    const xss = await page.evaluate(() => ({ ran: !!window.__trkXss, imgs: document.querySelectorAll('#ordList .ord-track img, #ordList .ord-trk-list b').length }));
    is(c && c.lines[0].by === 'by ' + XSS_NAME && !xss.ran && xss.imgs === 0,
       'a name or a note with markup in it is shown as words, never run', J([c && c.lines[0], xss]));
    is(c && /^Held since .*: the newest step says the courier could not deliver it, or there is a problem\. No reminder goes, and it is not marked delivered automatically, until a later step\.$/.test(c.hold) &&
       /held since .*: not marked delivered automatically until a later tracking step/.test(c.progress) && !/marked delivered automatically on/.test(c.progress),
       'held: said in words, on the box and on the order\'s line, in place of the day it would be marked delivered', J(c && [c.hold, c.progress]));
    const read = CALLS.filter(x => x.path === 'order_tracking');
    is(read.length === 1 && read[0].as === 'owner@example.com' && /order_id=in\./.test(decodeURIComponent(read[0].q)),
       'the history of the whole page read at once, with the owner\'s own sign-in', J(read));
    await inCard(page, 'VB-ONWY1', "c.querySelector('.ord-trk-all').click();");
    c = await cardOf(page, 'VB-ONWY1');
    is(c && c.lines.length === 7 && c.lines[6].txt === 'Yango · YG-55091' && c.lines[6].by === 'from the till' &&
       c.lines[6].link === 'https://yango.example/t/YG-55091',
       'Show all: the seventh, the courier the till recorded', J(c && c.lines[6]));
    const badLinks = await page.evaluate(() => [...document.querySelectorAll('#ordList a')].filter(a => !/^https:/.test(a.href)).map(a => a.href));
    is(badLinks.length === 0, 'a tracking page that is not a plain https page is never a link in the admin', J(badLinks));
    const coll = await cardOf(page, 'VB-COLL1');
    is(coll && !coll.track && !coll.old, 'an order collected at the shop has no courier steps, and no box', J(coll && coll.text));
    await shot(page, 'tracking-1-admin-history', '#ordList .card:has(.ord-trk-hold)');

    /* Handed to the courier, on an order rung up and waiting. */
    await inCard(page, 'VB-PREP1', "c.querySelector('.ord-trk-add').click();");
    await page.waitForSelector('.ord-trk-form', { timeout: 5000 });
    const form = await inCard(page, 'VB-PREP1', `
      const f = c.querySelector('.ord-trk-form');
      return { kind: f.querySelector('.ord-trk-kind').value, parcels: [...f.querySelectorAll('.ord-trk-parcel option')].map(o => o.textContent),
               says: f.querySelector('.ord-trk-says').textContent, courierShut: f.querySelector('.ord-trk-courier').hidden };`);
    is(form && form.kind === 'dispatched' && J(form.parcels) === J(['Parcel 1', 'A new parcel (parcel 2)']) && form.courierShut &&
       /sends the order On its way, as the till's Dispatched does: the customer is emailed, and it is marked delivered automatically 7 days from now/.test(form.says),
       'Add a tracking step: Handed to the courier first, and what it will do said before it is saved', J(form));
    await page.fill('.ord-trk-form .ord-trk-note', 'With Yango, arriving this afternoon');
    await shot(page, 'tracking-2-admin-add-step', '#ordList .card:has(.ord-trk-form)');
    CALLS = [];
    await inCard(page, 'VB-PREP1', "const b = c.querySelector('.ord-trk-save'); b.click(); b.click();");
    await page.waitForFunction(() => [...document.querySelectorAll('#ordList .card')].some(x => /VB-PREP1/.test(x.innerText) &&
      /On its way since/.test(x.innerText) && x.querySelector('.ord-trk-list li')), null, { timeout: 10000 }).catch(() => {});
    const adds = CALLS.filter(x => x.path === 'rpc/order_tracking_admin');
    c = await cardOf(page, 'VB-PREP1');
    is(adds.length === 1 && adds[0].as === 'owner@example.com' && adds[0].body.p_id === 'o-prep' && adds[0].body.p_kind === 'dispatched' &&
       adds[0].body.p_shipment === 1 && adds[0].body.p_note === 'With Yango, arriving this afternoon' && adds[0].body.p_at === null &&
       /^adm-[0-9a-f]{24}-[0-9a-z]+$/.test(adds[0].body.p_key),
       'pressed twice, sent once: as the owner, through order_tracking_admin, with a key of the page\'s own for it', J(adds));
    is(c && /On its way since/.test(c.progress) && c.stat === 'Saved ✓ On its way: the customer is emailed within 15 minutes.' &&
       c.lines.length === 1 && c.lines[0].txt === 'Handed to the courier: With Yango, arriving this afternoon' && c.lines[0].by === 'by The Owner',
       'the order read again: On its way, the step in its history under the owner\'s name, and what happened said', J(c));
    is(EVENTS.filter(e => e.order_id === 'o-prep').length === 1, 'and kept once');

    /* Refused by the database: in the shop's words. */
    await inCard(page, 'VB-NORU1', "c.querySelector('.ord-trk-add').click();");
    await page.waitForSelector('#ordList .card .ord-trk-form', { timeout: 5000 });
    const noru = await inCard(page, 'VB-NORU1', "return c.querySelector('.ord-trk-says').textContent;");
    is(/The till has not rung this order up yet\. Ring it up first, then record this\./.test(noru || ''),
       'an order the till has not rung up: said before anything is sent', noru);
    CALLS = [];
    await inCard(page, 'VB-NORU1', "c.querySelector('.ord-trk-save').click();");
    await page.waitForSelector('.ask-card', { timeout: 5000 }).catch(() => {});
    let dt = await dialogText(page);
    is(/Ring the order up at the till first: an order goes On its way once it has been rung up\./.test(dt) &&
       CALLS.filter(x => x.path === 'rpc/order_tracking_admin').length === 1 &&
       (await inCard(page, 'VB-NORU1', "return c.querySelector('.stat').textContent;")) === 'Not saved',
       'and if sent, the database\'s refusal in the shop\'s words: Not saved', dt);
    await closeDialog(page);
    await page.waitForSelector('.ask-card', { state: 'detached', timeout: 5000 }).catch(() => {});

    /* Asked for before anything is sent. */
    await inCard(page, 'VB-ONWY1', "c.querySelector('.ord-trk-add').click();");
    await page.waitForSelector('#ordList .card .ord-trk-form', { timeout: 5000 });
    const onForm = await inCard(page, 'VB-ONWY1', `
      const f = c.querySelector('.ord-trk-form');
      return { kind: f.querySelector('.ord-trk-kind').value, parcels: [...f.querySelectorAll('.ord-trk-parcel option')].map(o => o.textContent) };`);
    is(onForm && onForm.kind === 'at_hub' && J(onForm.parcels) === J(['Parcel 1', 'Parcel 2', 'A new parcel (parcel 3)']),
       'on its way: At the courier\'s hub first, and its two parcels, or a third', J(onForm));
    await page.selectOption('#ordList .card .ord-trk-kind', 'problem');
    const probSays = await inCard(page, 'VB-ONWY1', "return c.querySelector('.ord-trk-says').textContent;");
    is(/This holds the order: no reminder goes, and it is not marked delivered automatically, until a later step for this parcel/.test(probSays || ''),
       'A problem: said that it holds the order', probSays);
    CALLS = [];
    await inCard(page, 'VB-ONWY1', "c.querySelector('.ord-trk-save').click();");
    await page.waitForSelector('.ask-card', { timeout: 5000 }).catch(() => {});
    dt = await dialogText(page);
    is(/This step needs a few words: say what happened\./.test(dt) && !CALLS.some(x => x.path === 'rpc/order_tracking_admin'),
       'a problem with no words: asked for them, and nothing sent', dt);
    await closeDialog(page);
    await page.waitForSelector('.ask-card', { state: 'detached', timeout: 5000 }).catch(() => {});
    await page.selectOption('#ordList .card .ord-trk-kind', 'courier');
    await page.selectOption('#ordList .card .ord-trk-parcel', '2');
    const filled = await inCard(page, 'VB-ONWY1', `
      const f = c.querySelector('.ord-trk-form');
      return { c: f.querySelector('.ord-trk-c').value, t: f.querySelector('.ord-trk-t').value, u: f.querySelector('.ord-trk-u').value,
               open: !f.querySelector('.ord-trk-courier').hidden };`);
    is(filled && filled.open && filled.c === 'Zampost' && filled.t === 'ZP 1' && filled.u === 'https://zampost.example/t/ZP1',
       'the courier and tracking number for parcel 2: the boxes start from what that parcel has', J(filled));
    await page.fill('#ordList .card .ord-trk-u', 'javascript:alert(1)');
    await inCard(page, 'VB-ONWY1', "c.querySelector('.ord-trk-save').click();");
    await page.waitForSelector('.ask-card', { timeout: 5000 }).catch(() => {});
    dt = await dialogText(page);
    is(/The tracking page must be the courier's own web address, starting https:\/\//.test(dt) && !CALLS.some(x => x.path === 'rpc/order_tracking_admin'),
       'a tracking page that is not a plain https page: refused, and nothing sent', dt);
    await closeDialog(page);
    await page.waitForSelector('.ask-card', { state: 'detached', timeout: 5000 }).catch(() => {});
    await inCard(page, 'VB-ONWY1', "c.querySelector('.ord-trk-cancel').click();");

    /* A correction: the step stays, marked; the hold lifts. */
    await inCard(page, 'VB-ONWY1', `
      const li = [...c.querySelectorAll('.ord-trk-list li')].find(x => /could not deliver/.test(x.textContent));
      li.querySelector('.ord-trk-fix').click();`);
    await page.waitForSelector('#ordList .card .ord-trk-correct', { timeout: 5000 });
    const corr = await inCard(page, 'VB-ONWY1', "return c.querySelector('.ord-trk-correct').innerText.replace(/\\s+/g, ' ');");
    is(/^Correcting: .* · The courier could not deliver it this time: Nobody at the gate\. The step stays in the history, marked corrected, and the customer sees the correction under it\./.test(corr || ''),
       'Correct: which step, and that it stays in the history', corr);
    await page.fill('#ordList .card .ord-trk-correct .ord-trk-note', 'Delivered to the neighbour, Mrs Phiri');
    await shot(page, 'tracking-3-admin-correct', '#ordList .card:has(.ord-trk-correct)');
    CALLS = [];
    await inCard(page, 'VB-ONWY1', "c.querySelector('.ord-trk-correct .ord-trk-save').click();");
    await page.waitForFunction(() => [...document.querySelectorAll('#ordList .card')].some(x => /VB-ONWY1/.test(x.innerText) &&
      /Correction: Delivered to the neighbour/.test(x.innerText) && /Saved/.test((x.querySelector('.ord-track .stat') || {}).textContent || '')),
      null, { timeout: 10000 }).catch(() => {});
    const cc = CALLS.find(x => x.path === 'rpc/order_tracking_admin');
    c = await cardOf(page, 'VB-ONWY1');
    is(cc && cc.body.p_kind === 'correction' && cc.body.p_corrects === 'e6' && cc.body.p_note === 'Delivered to the neighbour, Mrs Phiri',
       'sent as a correction of that step', J(cc && cc.body));
    const fixedLine = c && c.lines.find(l => /could not deliver/.test(l.txt));
    is(c && c.lines[0].txt === 'Correction: Delivered to the neighbour, Mrs Phiri' && !c.lines[0].fix &&
       fixedLine && /\(corrected\)$/.test(fixedLine.txt) && fixedLine.cls === 'is-corrected' && !c.hold &&
       /marked delivered automatically on/.test(c.progress),
       'the correction is the newest step (not itself to be corrected), the step it corrects is marked, and the hold has lifted', J(c));
    /* The list's filter, changed while a read is on its way (found while
       writing this test): the list follows the last choice. */
    await page.evaluate(() => {
      const f = document.getElementById('ordFilter');
      f.value = 'confirmed'; f.dispatchEvent(new Event('change'));
      f.value = ''; f.dispatchEvent(new Event('change'));
    });
    await page.waitForTimeout(1500);
    const listNow = await page.evaluate(() => [...document.querySelectorAll('#ordList .card')].map(x => (/VB-[A-Z0-9]+/.exec(x.innerText) || [''])[0]));
    is(listNow.indexOf('VB-ONWY1') > -1 && listNow.indexOf('VB-PREP1') > -1 && listNow.length === new Set(listNow).size,
       'the filter changed twice at once: the list is the last choice\'s (All), each order once', J(listNow));
    is(errors.length === 0, 'no script error', errors.join(' | '));
    await ctx.close();

    /* ------------------------------------------------------------------ 2 */
    console.log('\n2. The customer\'s order page');
    seed();
    ctx = await context(browser, PHONE);
    page = await ctx.newPage(); watch(page);
    await signIn(page, 'buyer@example.com');
    CALLS = [];
    await page.goto(base + '/account/orders/VB-ONWY1', { waitUntil: 'networkidle' });
    await page.waitForSelector('.acd-kv', { timeout: 15000 });
    await page.waitForSelector('.acd-history li', { timeout: 10000 }).catch(() => {});
    let mine = await page.evaluate(() => ({
      lines: [...document.querySelectorAll('.acd-history li')].map(li => ({
        txt: (li.querySelector('.acd-up-txt') || {}).textContent || '', cls: li.className,
        link: (li.querySelector('a') || {}).href || '', at: (li.querySelector('.acd-up-at') || {}).textContent || '' })),
      old: document.querySelectorAll('.acd-updates:not(.acd-history) li').length,
      heads: [...document.querySelectorAll('.acd-h')].map(h => h.textContent).filter(t => t === 'Delivery updates').length,
      bold: document.querySelectorAll('.acd-history b').length,
      kv: [...document.querySelectorAll('.acd-kv dt')].map(d => d.textContent + ': ' + ((d.nextElementSibling || {}).textContent || '')),
    }));
    is(mine.heads === 1 && mine.old === 0 && J(mine.lines.map(l => l.txt)) === J([
      'We will try again tomorrow <b>morning</b>', 'The courier could not deliver it this time: Nobody at the gate',
      'Parcel 2: Handed to the courier', 'Parcel 2: Zampost · ZP 1', 'At the courier\'s hub: Lusaka depot · from the courier']),
       'Delivery updates: the history, newest first, in place of the shop\'s updates, every step once', J(mine));
    is(mine.lines[3].link === 'https://zampost.example/t/ZP1' && mine.lines.every((l, i) => i === 3 || !l.link) && mine.bold === 0 &&
       mine.kv.indexOf('Courier: Yango') > -1 && mine.kv.indexOf('Tracking number: YG-55091') > -1,
       'parcel 2\'s own tracking page; the first parcel\'s courier above, as before; a note with markup shown as words', J(mine));
    const asked = CALLS.filter(x => x.path === 'rpc/order_tracking_mine');
    is(asked.length >= 1 && asked.every(x => x.as === 'buyer@example.com') &&
       asked.every(x => J(x.body.p_ids.slice().sort()) === J(['o-noru', 'o-onwy', 'o-prep'])),
       'read with the customer\'s own sign-in, for their own delivery orders only (not one collected at the shop)', J(asked.map(x => x.body)));
    await page.evaluate(() => {
      const h = [...document.querySelectorAll('.acd-h')].find(x => /Delivery updates/.test(x.textContent));
      if (h) window.scrollTo({ top: h.getBoundingClientRect().top + window.scrollY - 160, behavior: 'instant' });
    });
    await shot(page, 'tracking-4-customer-order');

    /* A correction, seen by the customer. */
    EVENTS.push({ id: 'e8', order_id: 'o-onwy', shipment: 1, kind: 'correction', happened_at: at(50), recorded_at: at(50),
                  note: 'Delivered to the neighbour, Mrs Phiri', corrects: 'e6', source: 'staff', staff_name: 'Chanda Clerk' });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.acd-history li', { timeout: 10000 }).catch(() => {});
    mine = await page.evaluate(() => [...document.querySelectorAll('.acd-history li')].map(li => ({ txt: li.textContent, cls: li.className })));
    is(mine[0].txt.indexOf('Correction: Delivered to the neighbour, Mrs Phiri') > -1 && mine[0].cls === 'is-correction' &&
       mine.some(l => /The courier could not deliver it this time: Nobody at the gate \(corrected\)/.test(l.txt) && l.cls === 'is-corrected'),
       'a correction: its own line, and the step it corrects marked "(corrected)"', J(mine));
    await page.goto(base + '/account/orders/VB-THEIRS', { waitUntil: 'networkidle' });
    is(!/Another customer/.test(await page.evaluate(() => document.body.innerText)), 'another customer\'s order and its steps: nothing');
    is(errors.length === 0, 'no script error', errors.join(' | '));
    await ctx.close();

    /* ------------------------------------------------------------------ 3 */
    console.log('\n3. The private link');
    seed();
    ctx = await context(browser, PHONE);
    page = await ctx.newPage(); watch(page);
    CALLS = [];
    await page.goto(base + '/order/VB-ONWY1?t=' + TOKEN, { waitUntil: 'networkidle' });
    await page.waitForSelector('#orderModal.open .pg-history li', { timeout: 15000 }).catch(() => {});
    const lk = await page.evaluate(() => {
      const m = document.querySelector('#orderModal');
      return { text: m.innerText.replace(/\s+/g, ' '),
               lines: [...m.querySelectorAll('.pg-history li .pg-up-txt')].map(x => x.textContent),
               old: m.querySelectorAll('.pg-updates:not(.pg-history) li').length,
               link: (m.querySelector('.pg-history a') || {}).href || '', track: (m.querySelector('.pg-track') || {}).href || '' };
    });
    const lc = CALLS.find(x => x.path === 'rpc/order_tracking_link');
    is(J(lk.lines) === J(['We will try again tomorrow <b>morning</b>', 'The courier could not deliver it this time: Nobody at the gate',
      'Parcel 2: Handed to the courier', 'Parcel 2: Zampost · ZP 1', 'At the courier\'s hub: Lusaka depot · from the courier']) && lk.old === 0,
       'the same steps as the order page, in place of the updates', J(lk));
    is(/Courier: Yango/.test(lk.text) && lk.track === 'https://yango.example/t/YG-55091' && lk.link === 'https://zampost.example/t/ZP1',
       'the courier and its page above, and parcel 2\'s own', J(lk));
    is(lc && lc.as === 'anon' && J(Object.keys(lc.body).sort()) === J(['p_ref', 'p_token']) && lc.body.p_token === TOKEN,
       'asked with the order\'s number and its own key, nothing else', J(lc));
    await shot(page, 'tracking-5-private-link', '#orderModal .pg-ship');
    /* More than five: the newest five, as the updates were, and the rest a press away. */
    EVENTS.push({ id: 'e10', order_id: 'o-onwy', shipment: 1, kind: 'out_for_delivery', happened_at: at(40), recorded_at: at(40), source: 'staff' },
                { id: 'e11', order_id: 'o-onwy', shipment: 1, kind: 'update', happened_at: at(30), recorded_at: at(30), note: 'At the gate now', source: 'staff' });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('#orderModal.open .pg-history li', { timeout: 15000 }).catch(() => {});
    const five = await page.evaluate(() => ({ n: document.querySelectorAll('#orderModal .pg-history li .pg-up-txt').length,
      more: (document.querySelector('#orderModal .pg-up-more button') || {}).textContent || '' }));
    await page.click('#orderModal .pg-up-more button').catch(() => {});
    const seven = await page.evaluate(() => ({ n: document.querySelectorAll('#orderModal .pg-history li .pg-up-txt').length,
      more: !!document.querySelector('#orderModal .pg-up-more'),
      last: [...document.querySelectorAll('#orderModal .pg-history li .pg-up-txt')].pop().textContent }));
    is(five.n === 5 && five.more === 'Show all 7 steps' && seven.n === 7 && !seven.more && /Lusaka depot/.test(seven.last),
       'more than five: the newest five, and Show all 7 steps gives the rest', J([five, seven]));
    await page.goto(base + '/order/VB-ONWY1?t=' + TOKEN.replace(/.$/, '0'), { waitUntil: 'networkidle' });
    await page.waitForFunction(() => /does not open an order/.test((document.querySelector('#olLead') || {}).textContent || ''), null, { timeout: 10000 }).catch(() => {});
    is(await page.evaluate(() => /does not open an order/.test(document.querySelector('#olLead').textContent) && !document.querySelector('.pg-history')),
       'a wrong key: no order, and no steps');
    is(errors.length === 0, 'no script error', errors.join(' | '));
    await ctx.close();

    /* ------------------------------------------------------------------ 4 */
    console.log('\n4. Before supabase-tracking.sql');
    seed(false);
    ctx = await context(browser);
    page = await ctx.newPage(); watch(page);
    await adminOrders(page);
    c = await cardOf(page, 'VB-ONWY1');
    is(c && !c.track && c.old && /Courier and tracking: Yango, tracking YG-55091/.test(c.text) &&
       /We will try again tomorrow <b>morning<\/b>/.test(c.text) && /marked delivered automatically on/.test(c.progress),
       'Admin > Orders: the courier box of build 89, exactly as before', J(c && c.text.slice(0, 400)));
    is(!CALLS.some(x => x.path === 'order_tracking'), 'and the history is not asked for');
    const badLinks0 = await page.evaluate(() => [...document.querySelectorAll('#ordList a')].filter(a => !/^https:/.test(a.href)).map(a => a.href));
    is(badLinks0.length === 0, 'and in that box too, a link only to a plain https page (until build 103 any address was linked)', J(badLinks0));
    await ctx.close();
    ctx = await context(browser, PHONE);
    page = await ctx.newPage(); watch(page);
    await signIn(page, 'buyer@example.com');
    await page.goto(base + '/account/orders/VB-ONWY1', { waitUntil: 'networkidle' });
    await page.waitForSelector('.acd-updates li', { timeout: 15000 }).catch(() => {});
    const before = await page.evaluate(() => ({ ups: [...document.querySelectorAll('.acd-updates li')].map(li => li.textContent.replace(/\s+/g, ' ').trim()),
                                                hist: !!document.querySelector('.acd-history') }));
    is(!before.hist && before.ups.length === 6 && /We will try again tomorrow <b>morning<\/b>$/.test(before.ups[0]),
       'the customer\'s order page: the shop\'s updates, as before', J(before));
    await page.goto(base + '/order/VB-ONWY1?t=' + TOKEN, { waitUntil: 'networkidle' });
    await page.waitForSelector('#orderModal.open .pg-updates li', { timeout: 15000 }).catch(() => {});
    const lk0 = await page.evaluate(() => ({ n: document.querySelectorAll('#orderModal .pg-updates li').length,
                                             hist: !!document.querySelector('#orderModal .pg-history') }));
    is(lk0.n === 5 && !lk0.hist, 'the private link: the newest five updates, as before', J(lk0));
    is(errors.length === 0, 'no script error', errors.join(' | '));
    await ctx.close();
  } catch (e) {
    is(false, 'the test itself broke', e && e.stack);
  } finally {
    await browser.close();
    server.close();
  }
  console.log(failures ? '\n  ✗ ' + failures + ' of ' + checks + ' checks FAILED' : '\n  tracking in the browser: all ' + checks + ' checks passed');
  process.exit(failures ? 1 : 0);
})();
