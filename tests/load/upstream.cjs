/* ===========================================================================
   THE OUTSIDE SERVICES, STOOD IN FOR (build 96)

   The website's functions talk to three things outside Netlify: this
   website's own Supabase (/web), the business platform's Supabase (/pos),
   and Lenco (/lenco). For a load test all three are this one small server
   on 127.0.0.1, so no request of a load test ever reaches a real database or
   a real payment company.

   EACH ANSWER WAITS a set time first (LOAD_UPSTREAM_MS, 25 by default), as a
   real one would over the internet, and EVERY CALL IS COUNTED by kind, so a
   load test can say how many database calls each visitor costs. The counts
   are at GET /__counts; POST /__reset empties them.

   What it is NOT: Supabase. It answers the way PostgREST answers (the same
   addresses, the same shapes, the same status codes), from memory, with no
   database behind it. How long the real database takes is measured apart,
   on PostgreSQL itself (tests/load/db-timings.sh).

     node tests/load/upstream.cjs [port]     prints  UPSTREAM <port>
   =========================================================================== */
'use strict';
const http = require('http');
const crypto = require('crypto');

const DELAY = Math.max(0, Number(process.env.LOAD_UPSTREAM_MS || 25));
const PRODUCTS = Math.max(1, Number(process.env.LOAD_PRODUCTS || 300));
const LENCO_TOKEN = 'load-standin-lenco-token';

/* ---- a catalogue the size of a boutique's ---- */
const CATS = ['Dresses', 'Bags', 'Shoes', 'Accessories', 'Tops', 'Skirts', 'Jewellery', 'Outerwear'];
const COLOURS = ['Black', 'Emerald', 'Tan', 'Ivory', 'Navy', 'Gold', 'Red', 'Blush'];
const SIZES = ['XS', 'S', 'M', 'L', 'XL', '38', '39', '40', ''];
function catalogue() {
  const out = [];
  for (let i = 1; i <= PRODUCTS; i++) {
    const cat = CATS[i % CATS.length];
    out.push({
      sku: 'LD-' + String(i).padStart(4, '0'),
      name: COLOURS[i % COLOURS.length] + ' ' + cat.replace(/s$/, '') + ' No. ' + i,
      category: cat, price: 150 + (i * 37) % 4000, stock: 1 + (i % 9), active: i % 23 !== 0,
      // the door's own fields: whether it can be bought, and how many may go in a cart
      available: true, lowStock: i % 9 === 0, maxQty: 1 + (i % 9),
      size: SIZES[i % SIZES.length], color: COLOURS[i % COLOURS.length], material: i % 2 ? 'Leather' : 'Cotton',
      wasPrice: i % 7 === 0 ? 200 + (i * 37) % 4000 : 0, updatedAt: '2026-12-01T10:00:00Z',
      attrs: { style: 'Classic', season: 'All seasons', gender: 'Women', liningMaterial: 'Polyester' },
    });
  }
  return out;
}
const POS = catalogue();
const STAMP = '2026-12-03T16:00:00.000000+00:00';

/* ---- this website's database, in memory ---- */
const SETTINGS = {
  general: { businessName: 'Vaultique', currency: 'ZMW', websiteStatus: 'live' },
  pricing: {},
  payments: { onlineEnabled: true, onlineMode: 'test', onlineCard: true, onlineMobile: true,
              lencoEnabled: true, lencoAirtel: true, lencoMtn: true, lencoZamtel: true, lencoCard: true,
              flwEnabled: false, onlineConfirmEmail: true, onlineNotifyShop: true },
  delivery: { payDelivery: false, standardFee: '50', freeOver: '' },
  contact: { email: 'shop@example.com' },
  notifications: { emailEnabled: false },
};
const PRIV = {};
const DB = {};
const table = (name) => (DB[name] = DB[name] || []);

let COUNTS = {};
const THROTTLE = {};
const count = (k) => { COUNTS[k] = (COUNTS[k] || 0) + 1; };
let seq = 0;

function filters(q) {
  const out = [];
  for (const [k, v] of new URLSearchParams(q)) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'apikey'].includes(k)) continue;
    const m = /^(eq|neq|in|gt|gte|lt|lte|is)\.(.*)$/.exec(v);
    if (m) out.push([k, m[1], m[2]]);
  }
  return out;
}
function matches(row, fs) {
  return fs.every(([k, op, v]) => {
    const x = row[k] == null ? '' : String(row[k]);
    if (op === 'eq') return x === v;
    if (op === 'neq') return x !== v;
    if (op === 'gt') return row[k] != null && x > v;
    if (op === 'gte') return row[k] != null && x >= v;
    if (op === 'lt') return row[k] != null && x < v;
    if (op === 'lte') return row[k] != null && x <= v;
    if (op === 'is') return v === 'null' ? row[k] == null : x === v;
    if (op === 'in') return v.replace(/^\(|\)$/g, '').split(',').map(s => s.replace(/^"|"$/g, '')).includes(x);
    return true;
  });
}

function collection(c) {
  return {
    id: c.id, initiatedAt: c.initiatedAt, completedAt: null, amount: Number(c.amount).toFixed(2), fee: null,
    bearer: 'merchant', currency: 'ZMW', reference: c.reference, lencoReference: c.lencoReference, type: c.type,
    status: c.status, source: 'api', reasonForFailure: null, settlementStatus: null, settlement: null,
    mobileMoneyDetails: c.type === 'mobile-money' ? { country: 'zm', phone: c.phone, operator: c.operator, accountName: 'Load Test', operatorTransactionId: null } : null,
    bankAccountDetails: null, cardDetails: null,
  };
}
const LENCO = {};

const read = (req) => new Promise((r) => { let d = ''; req.on('data', (c) => { d += c; }); req.on('end', () => r(d)); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;
  const body = await read(req);
  const send = (code, o, headers) => {
    res.writeHead(code, Object.assign({ 'Content-Type': 'application/json' }, headers || {}));
    res.end(o === undefined ? '' : (typeof o === 'string' ? o : JSON.stringify(o)));
  };

  if (p === '/__counts') return send(200, { counts: COUNTS, delayMs: DELAY, products: PRODUCTS });
  if (p === '/__reset') { COUNTS = {}; return send(200, { ok: true }); }

  if (DELAY) await wait(DELAY);
  const auth = String(req.headers.authorization || req.headers.apikey || '');
  const service = /service-key/.test(auth) || /service-key/.test(String(req.headers.apikey || ''));

  /* ---- the platform ---- */
  if (p.startsWith('/pos/')) {
    if (p === '/pos/rest/v1/rpc/vbp_website_products') { count('platform: the products door'); return send(200, { door: 'vbp_website_products', products: POS }); }
    if (p === '/pos/rest/v1/rpc/vbp_website_products_stamp') { count('platform: the door\'s bell'); return send(200, { door: 'vbp_website_products', stamp: STAMP }); }
    if (p === '/pos/rest/v1/app_state') { count('platform: app_state (old way)'); return send(200, [{ id: 100, state: { products: POS }, updated_at: STAMP }]); }
    count('platform: other ' + p);
    return send(404, { message: 'not found' });
  }

  /* ---- Lenco ---- */
  if (p.startsWith('/lenco/')) {
    if (auth !== 'Bearer ' + LENCO_TOKEN) { count('lenco: refused'); return send(401, { status: false, message: 'Invalid or missing token', data: null }); }
    const q = p.replace(/^\/lenco/, '');
    if (q === '/collections/mobile-money' && req.method === 'POST') {
      count('lenco: mobile money request');
      const b = JSON.parse(body || '{}');
      if (LENCO[b.reference]) return send(400, { status: false, message: 'Duplicate reference', data: null, errorCode: '04' });
      const c = { id: crypto.randomUUID(), initiatedAt: new Date().toISOString(), amount: b.amount, reference: b.reference,
                  lencoReference: String(240000000 + (++seq)), type: 'mobile-money', status: 'pay-offline', phone: b.phone, operator: b.operator };
      LENCO[b.reference] = c;
      return send(200, { status: true, message: '', data: collection(c) });
    }
    const m = /^\/collections\/status\/(.+)$/.exec(q);
    if (m) {
      count('lenco: status');
      const c = LENCO[decodeURIComponent(m[1])];
      return c ? send(200, { status: true, message: '', data: collection(c) }) : send(404, { status: false, message: 'Payment details was not found', data: null });
    }
    count('lenco: other ' + q);
    return send(404, { status: false, message: 'Not found', data: null });
  }

  /* ---- this website's Supabase ---- */
  if (p === '/web/auth/v1/user') { count('website: who is signed in'); return send(401, { msg: 'invalid JWT' }); }
  const rpc = /^\/web\/rest\/v1\/rpc\/([a-z_0-9]+)$/.exec(p);
  if (rpc) {
    const fn = rpc[1];
    count('website: rpc ' + fn);
    const b = body ? JSON.parse(body) : {};
    if (fn === 'preview_ok') return send(200, b.p_key === 'shop-preview');
    if (fn === 'is_admin') return send(200, false);
    if (fn === 'place_order') {
      if (!service) return send(401, { message: 'permission denied for function place_order' });
      const id = 'ord-' + (++seq);
      const ref = 'VB-L' + seq.toString(36).toUpperCase().padStart(4, '0').slice(-4);   // the real shape: VB- and five
      table('orders').push(Object.assign({ id, ref, status: 'pending', created_at: new Date().toISOString() }, b.p_order || {}));
      (b.p_items || []).forEach((i) => table('order_items').push(Object.assign({ order_id: id }, i)));
      return send(200, { id, ref });
    }
    if (fn === 'risk_facts' || fn === 'risk_refund_facts' || fn === 'risk_staff_facts') return send(200, {});
    /* The counter (supabase-hardening.sql, throttle): so many in a window
       per bucket and key, then "Too many", as the real one says it. */
    if (fn === 'throttle') {
      if (!service) return send(401, {});
      const w = /^(\d+)\s+(minute|hour)s?$/.exec(String(b.p_window || '')) || [0, 1, 'minute'];
      const span = Number(w[1]) * (w[2] === 'hour' ? 3600000 : 60000);
      const k = b.p_bucket + ' ' + b.p_key, now = Date.now();
      const seen = (THROTTLE[k] || []).filter((t) => t > now - span);
      if (seen.length >= Number(b.p_max)) {
        count('website: the counter said too many');
        THROTTLE[k] = seen;
        return send(400, { code: 'P0429', message: 'Too many tries just now. Please wait a little and try again.', hint: b.p_bucket });
      }
      seen.push(now);
      THROTTLE[k] = seen;
      return send(204);
    }
    return send(204);
  }
  const t = /^\/web\/rest\/v1\/([a-z_0-9]+)$/.exec(p);
  if (t) {
    const name = t[1];
    count('website: ' + req.method + ' ' + name);
    if (name === 'site_settings') {
      const key = (u.searchParams.get('key') || '').replace('eq.', '');
      if (key) return send(200, SETTINGS[key] ? [{ key, data: SETTINGS[key] }] : []);
      return send(200, Object.keys(SETTINGS).map((k) => ({ key: k, data: SETTINGS[k] })));
    }
    if (name === 'site_settings_private') {
      if (!service) return send(401, {});
      if (req.method === 'POST') { const b = JSON.parse(body); PRIV[b.key] = b.data; return send(201); }
      const key = (u.searchParams.get('key') || '').replace('eq.', '');
      return send(200, PRIV[key] ? [{ data: PRIV[key] }] : []);
    }
    /* A visit the website has recorded (analytics.js writes it before it
       asks where the visit came from). */
    if (name === 'site_events' && req.method === 'GET') return send(200, [{ id: 1 }]);
    const rows = table(name), fs = filters(u.search.slice(1));
    const minimal = /return=minimal/.test(String(req.headers.prefer || ''));
    if (req.method === 'GET') {
      let got = rows.filter((r) => matches(r, fs));
      if (/\.desc/.test(u.searchParams.get('order') || '')) got = got.slice().reverse();
      if (u.searchParams.has('limit')) got = got.slice(0, Number(u.searchParams.get('limit')));
      return send(200, got);
    }
    if (req.method === 'POST') {
      const b = JSON.parse(body || '{}');
      const list = Array.isArray(b) ? b : [b];
      if (name === 'payments' && list.some((x) => x.client_key && rows.some((r) => r.client_key === x.client_key))) {
        return send(409, { code: '23505', message: 'duplicate key value violates unique constraint "payments_client_key"' });
      }
      const made = list.map((x) => {
        const row = Object.assign({ id: name + '-' + (++seq), created_at: new Date().toISOString() },
          name === 'payments' ? { status: 'started', provider: 'lenco', asked_at: null } : {}, x);
        rows.push(row);
        return row;
      });
      return minimal ? send(201) : send(201, made);
    }
    if (req.method === 'PATCH') {
      const patch = JSON.parse(body || '{}');
      const hit = rows.filter((r) => matches(r, fs));
      hit.forEach((r) => Object.assign(r, patch));
      return minimal ? send(204) : send(200, hit);
    }
    if (req.method === 'DELETE') {
      const keep = rows.filter((r) => !matches(r, fs));
      DB[name] = keep;
      return send(204);
    }
  }
  count('other: ' + req.method + ' ' + p);
  return send(404, { path: p });
});

server.keepAliveTimeout = 60000;
const port = Number(process.argv[2] || process.env.LOAD_UPSTREAM_PORT || 0);
server.listen(port, '127.0.0.1', () => {
  console.log('UPSTREAM ' + server.address().port);
});

module.exports = { LENCO_TOKEN };
