/* ===========================================================================
   ONE SIZE SOLD IS NOT THE PIECE SOLD (website build 101)

   THE OWNER, testing payments in Lenco's sandbox (10 December): "if one
   product was listed with different sizes and colors, selling one would
   prompt sold out. This is wrong, products should be sold out when they're
   completely done."

   What happened, found in build 100's code and reproduced here first:
     - a payment made in Test mode held its piece for a week, as a real one
       does until the till rings it up. The till never rings a Test-mode
       order up (supabase-test-orders.sql), so the hold ran the whole week;
     - the shop's card offers the first colour and size on the shelf, which
       was the one held, so every later try met the same one;
     - the checkout refused it with "Kitenge Wrap Dress has just sold out",
       the name of the whole dress.

   Build 101: a Test-mode payment holds nothing; a Live one still holds its
   own colour and size, and only that one; and the checkout names it.

   The payment functions run as Netlify runs them, against stand-ins for the
   platform and this website's Supabase (the harness of payments-77). Paid
   orders are put in the stand-in as the payment functions leave them; how a
   payment comes to be recorded paid, in each mode, is payments-77's.
   =========================================================================== */
const http = require('http');
const path = require('path');

let checks = 0, failures = 0;
const ok = m => { checks++; console.log('  ✓ ' + m); };
const fail = (m, x) => { checks++; failures++; console.log('  ✗ ' + m + (x ? '\n      ' + x : '')); };
const is = (c, m, x) => c ? ok(m) : fail(m, x);

/* ---------------- the platform's pieces ---------------- */
const P = (sku, name, category, color, size, stock, price) =>
  ({ sku, name, category, colour: color, size, stock, price: price || 940, active: true });
const POS = [
  /* The owner's case: one dress, six ways, one of each. */
  P('KW-BK-S', 'Kitenge Wrap Dress', "Women's Fashion", 'Black', 'S', 1),
  P('KW-BK-M', 'Kitenge Wrap Dress', "Women's Fashion", 'Black', 'M', 0),   // sold out at the till
  P('KW-BK-L', 'Kitenge Wrap Dress', "Women's Fashion", 'Black', 'L', 1),
  P('KW-RD-S', 'Kitenge Wrap Dress', "Women's Fashion", 'Red', 'S', 1),
  P('KW-RD-M', 'Kitenge Wrap Dress', "Women's Fashion", 'Red', 'M', 1),
  P('KW-RD-L', 'Kitenge Wrap Dress', "Women's Fashion", 'Red', 'L', 2),
  /* Colours only: every one the same size. */
  P('TO-NV', 'Leather Tote', 'Bags', 'Navy', 'One size', 1, 1180),
  P('TO-TN', 'Leather Tote', 'Bags', 'Tan', 'One size', 1, 1180),
  /* Sizes only: every one the same colour. */
  P('SA-38', 'Woven Sandal', 'Shoes', 'Tan', '38', 1, 650),
  P('SA-40', 'Woven Sandal', 'Shoes', 'Tan', '40', 1, 650),
  /* Sizes the till already writes with the word in front. */
  P('LS-6', 'Linen Shirt', "Women's Fashion", 'White', 'Size 6', 1, 520),
  P('LS-8', 'Linen Shirt', "Women's Fashion", 'White', 'Size 8', 1, 520),
  /* A piece on its own, and one that shares its name with a piece in
     another category: neither comes in several. */
  P('BC-1', 'Beaded Clutch', 'Bags', 'Gold', 'One size', 1, 400),
  P('SS-A', 'Silk Scarf', 'Accessories', 'Green', 'One size', 1, 300),
  P('SS-D', 'Silk Scarf', "Women's Fashion", 'Blue', 'M', 1, 300),
  /* Written two ways at the till: the shop groups them all the same. */
  P('JK-1', 'Denim Jacket', 'Outerwear', 'Blue', 'M', 1, 900),
  P('JK-2', ' denim jacket ', 'outerwear', 'Black', 'M', 1, 900),
];
const SETTINGS = {
  general: { businessName: 'Vaultique', currency: 'ZMW' }, pricing: {},
  payments: { onlineEnabled: true, onlineMode: 'live', onlineCard: true, onlineMobile: true, flwEnabled: true },
  delivery: { payDelivery: false, standardFee: '', freeOver: '' },
};
let DB, seq = 0;
function reset() { DB = { orders: [], order_items: [] }; }
reset();
/* An order as the payment functions leave it once its payment is in. */
function paidOrder(mode, items, extra) {
  const id = 'ord-' + (++seq);
  DB.orders.push(Object.assign({ id, ref: 'VB-' + seq, status: 'pending', payment_method: 'online',
    payment_status: 'paid', pay_mode: mode, created_at: new Date().toISOString() }, extra || {}));
  items.forEach(([sku, qty]) => DB.order_items.push({ order_id: id, sku, qty, name: sku }));
  return DB.orders[DB.orders.length - 1];
}

const read = (req) => new Promise((r) => { let d = ''; req.on('data', (c) => d += c); req.on('end', () => r(d)); });
function filters(q) {
  const out = [];
  for (const [k, v] of new URLSearchParams(q)) {
    if (['select', 'order', 'limit', 'on_conflict'].includes(k)) continue;
    const m = /^(eq|neq|in|gt|lt|is)\.(.*)$/.exec(v);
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
    if (op === 'lt') return row[k] != null && x < v;
    if (op === 'is') return v === 'null' ? row[k] == null : x === v;
    if (op === 'in') return v.replace(/^\(|\)$/g, '').split(',').map((s) => decodeURIComponent(s).replace(/^"|"$/g, '')).includes(x);
    return false;
  });
}
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;
  const body = await read(req);
  const send = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(o === undefined ? '' : JSON.stringify(o)); };
  const service = (req.headers.authorization || '') === 'Bearer service-key';
  if (p === '/pos/rest/v1/app_state') return send(200, [{ id: 100, state: { products: POS } }]);
  if (p === '/web/rest/v1/site_settings') {
    const key = (u.searchParams.get('key') || '').replace('eq.', '');
    return send(200, SETTINGS[key] ? [{ data: SETTINGS[key] }] : []);
  }
  if (p === '/web/rest/v1/site_settings_private') return send(200, []);
  if (p === '/web/rest/v1/product_meta') return send(200, []);
  if (p === '/web/rest/v1/sold_out_since') return send(200, req.method === 'GET' ? [] : undefined);
  if (p === '/web/rest/v1/rpc/preview_ok') return send(200, JSON.parse(body || '{}').p_key === 'shop-preview');
  if (p === '/web/rest/v1/rpc/throttle') return service ? send(204) : send(401, {});
  const t = /^\/web\/rest\/v1\/(orders|order_items)$/.exec(p);
  if (t && req.method === 'GET') {
    if (!service) return send(401, {});
    return send(200, DB[t[1]].filter((r) => matches(r, filters(u.search.slice(1)))));
  }
  send(404, { path: p });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  Object.assign(process.env, {
    WEB_SUPABASE_URL: base + '/web', WEB_SUPABASE_ANON_KEY: 'anon-key',
    POS_SUPABASE_URL: base + '/pos', SUPABASE_SERVICE_ROLE_KEY: 'service-key',
    URL: 'https://vaultiqueboutique.com',
  });
  const F = path.join(__dirname, '..', 'netlify', 'functions');
  const quote = require(path.join(F, 'pay-quote')).handler;
  const ask = async (items) => {
    const r = await quote({ httpMethod: 'POST', headers: {},
      body: JSON.stringify({ preview: 'shop-preview', items, fulfilment: 'collection' }) });
    return { code: r.statusCode, body: JSON.parse(r.body || '{}') };
  };
  const first = (r) => (r.body.problems || [])[0] || '';
  const one = (sku, qty) => ask([{ sku, qty: qty || 1 }]);

  try {
    console.log('\n1. The owner\'s case: one of six paid for in Test mode');
    paidOrder('test', [['KW-BK-S', 1]]);
    let r = await one('KW-BK-S');
    is(r.code === 200 && r.body.total === 940,
       'the Black Small paid for in Test mode is still on offer to the next customer', JSON.stringify(r.body));
    r = await ask([{ sku: 'KW-BK-S', qty: 1 }, { sku: 'KW-RD-M', qty: 1 }]);
    is(r.code === 200 && r.body.total === 1880, 'and with another of the dress in the same order', JSON.stringify(r.body));
    paidOrder('test', [['KW-BK-S', 1]]);
    paidOrder('test', [['KW-BK-S', 1]]);
    r = await one('KW-BK-S');
    is(r.code === 200, 'however many times the shop tries a payment in Test mode', JSON.stringify(r.body));

    console.log('\n2. A Live payment holds its own colour and size, and only that one');
    reset();
    paidOrder('live', [['KW-BK-S', 1]]);
    r = await one('KW-BK-S');
    is(r.code === 409 && first(r) === 'Kitenge Wrap Dress (Black, size S) has just sold out.',
       'the next customer is told the Black Small has sold out, by its colour and size', JSON.stringify(r.body));
    let fine = 0;
    for (const sku of ['KW-BK-L', 'KW-RD-S', 'KW-RD-M', 'KW-RD-L']) { if ((await one(sku)).code === 200) fine++; }
    is(fine === 4, 'every other colour and size the shop has can still be paid for (4 of 4)', String(fine));
    r = await ask([{ sku: 'KW-BK-S', qty: 1 }, { sku: 'KW-RD-M', qty: 1 }]);
    is(r.code === 409 && r.body.problems.length === 1 && /\(Black, size S\)/.test(first(r)),
       'an order with the held one and another: only the held one is named', JSON.stringify(r.body));
    paidOrder(null, [['KW-RD-S', 1]]);
    r = await one('KW-RD-S');
    is(r.code === 409 && first(r) === 'Kitenge Wrap Dress (Red, size S) has just sold out.',
       'an order whose mode was never written down is held, as before: it may have been a real payment', JSON.stringify(r.body));
    paidOrder('test', [['KW-RD-L', 1]]);
    paidOrder('live', [['KW-RD-L', 1]]);
    r = await one('KW-RD-L', 2);
    is(r.code === 409 && first(r) === 'Only 1 of Kitenge Wrap Dress (Red, size L) is available.',
       'two Red Large in stock, one paid for live and one in Test mode: one is still on offer', JSON.stringify(r.body));
    r = await one('KW-RD-L', 1);
    is(r.code === 200, 'and it can be paid for', JSON.stringify(r.body));
    r = await one('KW-BK-M');
    is(r.code === 409 && first(r) === 'Kitenge Wrap Dress (Black, size M) has just sold out.',
       'one sold out at the till is named the same way', JSON.stringify(r.body));
    r = await one('KW-BK-L', 3);
    is(r.code === 409 && first(r) === 'Only 1 of Kitenge Wrap Dress (Black, size L) is available.',
       'and so is the most that can be had of one', JSON.stringify(r.body));

    console.log('\n3. Named by what differs, and only when the piece comes in several');
    reset();
    paidOrder('live', [['TO-NV', 1], ['SA-38', 1], ['LS-6', 1], ['BC-1', 1], ['SS-A', 1], ['JK-2', 1]]);
    r = await one('TO-NV');
    is(first(r) === 'Leather Tote (Navy) has just sold out.', 'a tote in colours only: the colour', first(r));
    r = await one('SA-38');
    is(first(r) === 'Woven Sandal (size 38) has just sold out.', 'a sandal in sizes only: the size', first(r));
    r = await one('LS-6');
    is(first(r) === 'Linen Shirt (Size 6) has just sold out.', 'a size the till writes as "Size 6" is not "size Size 6"', first(r));
    r = await one('BC-1');
    is(first(r) === 'Beaded Clutch has just sold out.', 'a piece on its own keeps its name alone, as before', first(r));
    r = await one('SS-A');
    is(first(r) === 'Silk Scarf has just sold out.',
       'a piece sharing its name with one in another category is still a piece on its own', first(r));
    r = await one('JK-2');
    is(first(r) === 'denim jacket (Black) has just sold out.',
       'a piece written with other capitals and spaces at the till is grouped as the shop groups it', first(r));
    r = await one('TO-TN');
    is(r.code === 200, 'and the Tan tote, the Woven Sandal in 40 and the rest are untouched',
       JSON.stringify(r.body));
  } catch (e) {
    fail('threw: ' + (e && e.stack || e));
  } finally {
    server.close();
  }
  console.log('\n' + (failures ? '  ✗ ' + failures + ' of ' + checks + ' checks FAILED'
                               : '  one size sold is not the piece sold: all ' + checks + ' checks passed'));
  process.exit(failures ? 1 : 0);
})();
