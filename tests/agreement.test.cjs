/* ===========================================================================
   THE CHECKOUT AGREEMENT, ON EACH ORDER -- netlify/functions/_agreement.js
   (build 97)

   The owner: "Checkout agreement should have timestamp, date and ip address
   of the click. Log those." Every order (on WhatsApp, from the cart, paid
   online) waits for one ticked box. Now the order keeps when it arrived,
   when the box was ticked (on the website's clock, from how long before
   sending the page says it was ticked), the IP address Netlify saw, and the
   shop's own words as set at that moment; never words the page sends.

   Run as Netlify runs it, against stand-ins for the POS and this website's
   Supabase. The paid-online path (pay-start.js) is checked in
   lenco.test.cjs, against its own stand-ins for Lenco.
   =========================================================================== */
const http = require('http');
const path = require('path');
const fs = require('fs');

let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x ? '\n      ' + x : '')); } };
const J = (o) => JSON.stringify(o);
const ROOT = path.join(__dirname, '..');

const POS = [
  { sku: 'BG-1', name: 'Leather Satchel', category: 'Bags', price: 500, stock: 3, active: true },
  { sku: 'SC-1', name: 'Silk Scarf', category: 'Accessories', price: 300, stock: 10, active: true },
];
let SETTINGS, PATCHES, CALLS, AG_OLD, SETTINGS_DOWN, SLOW_ORDER, RPC_AT, ORDERS;
function reset() {
  SETTINGS = { general: { businessName: 'Vaultique', currency: 'ZMW' }, pricing: {},
               shopping: { consentText: '  I agree to the shop\'s terms, as written on 4 December.  ' } };
  PATCHES = []; CALLS = []; AG_OLD = false; SETTINGS_DOWN = false; SLOW_ORDER = 0; RPC_AT = 0; ORDERS = {};
}
reset();

const read = (req) => new Promise((r) => { let d = ''; req.on('data', (c) => d += c); req.on('end', () => r(d)); });
let seq = 0;
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname, raw = await read(req);
  const send = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(o === undefined ? '' : J(o)); };
  const service = (req.headers.authorization || '') === 'Bearer service-key';
  if (p === '/pos/rest/v1/app_state') return send(200, [{ id: 100, state: { products: POS } }]);
  if (p === '/web/rest/v1/site_settings') {
    if (SETTINGS_DOWN) return send(503, { message: 'unavailable' });
    const key = (u.searchParams.get('key') || '').replace('eq.', '');
    return send(200, SETTINGS[key] ? [{ data: SETTINGS[key] }] : []);
  }
  if (p === '/web/rest/v1/product_meta') return send(200, []);
  if (p === '/web/rest/v1/sold_out_since') return req.method === 'GET' ? send(200, []) : send(201);
  if (p === '/web/auth/v1/user') return send(401, {});
  if (p === '/web/rest/v1/orders' && req.method === 'PATCH') {
    if (!service) return send(401, {});
    const b = JSON.parse(raw || '{}');
    if (AG_OLD && 'agreed_at' in b) return send(400, { code: 'PGRST204', message: "Could not find the 'agreed_at' column of 'orders' in the schema cache" });
    const id = (u.searchParams.get('id') || '').replace('eq.', '');
    const o = ORDERS[id] || (ORDERS[id] = {});
    const onlyEmpty = u.searchParams.get('agreed_at') === 'is.null';
    const hit = !onlyEmpty || o.agreed_at == null;
    if (hit) Object.assign(o, b);
    PATCHES.push({ q: u.search, body: b, prefer: req.headers.prefer || '', hit });
    return send(204);
  }
  if (p === '/web/rest/v1/rpc/place_order') {
    RPC_AT = Date.now();
    if (SLOW_ORDER) await new Promise((r) => setTimeout(r, SLOW_ORDER));
    CALLS.push(JSON.parse(raw));
    if (!service) return send(401, {});
    seq++;
    ORDERS['ord-' + seq] = {};
    return send(200, { id: 'ord-' + seq, ref: 'VB-AG' + seq });
  }
  send(404, { path: p });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  Object.assign(process.env, {
    WEB_SUPABASE_URL: base + '/web', WEB_SUPABASE_ANON_KEY: 'anon-key',
    POS_SUPABASE_URL: base + '/pos', POS_SUPABASE_KEY: 'pos-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  });
  const F = path.join(ROOT, 'netlify', 'functions');
  const A = require(path.join(F, '_agreement'));
  const place = require(path.join(F, 'place-order')).handler;
  const post = (b, headers) => place({ httpMethod: 'POST', body: J(b), headers: headers || {} })
    .then((r) => ({ code: r.statusCode, body: r.body ? JSON.parse(r.body) : null }));
  const ev = (ip, extra) => ({ headers: Object.assign(ip ? { 'x-nf-client-connection-ip': ip } : {}, extra || {}) });
  const BUYER = { name: 'Chanda', phone: '0977 123456', email: 'chanda@example.com', address: 'Plot 5, Lusaka', fulfilment: 'delivery' };
  const SHOP_WORDS = 'I agree to the shop\'s terms, as written on 4 December.';
  const agreedPatch = () => PATCHES.filter((x) => 'agreed_at' in x.body);

  try {
    /* ------------------------------------------------------------------ */
    console.log('\nWhat an order keeps, from what the page sends (record)');
    const T = Date.UTC(2026, 11, 4, 6, 30, 0);      // 08:30 in Lusaka
    let r = A.record({ given: true, ms: 20000 }, ev('203.0.113.9'), T, 'The words.');
    is(r && r.agreed_at === '2026-12-04T06:30:00.000Z' && r.agreed_click_at === '2026-12-04T06:29:40.000Z' &&
       r.agreed_ip === '203.0.113.9' && r.agreed_text === 'The words.',
       'when it arrived, when the box was ticked (twenty seconds before, on the website\'s clock), the IP address and the words', J(r));
    r = A.record({ given: true, ms: 1234.6 }, ev('203.0.113.9'), T, 'w');
    is(r.agreed_click_at === new Date(T - 1235).toISOString(), 'to the millisecond, rounded');
    r = A.record({ given: true, ms: 0 }, ev('203.0.113.9'), T, 'w');
    is(r.agreed_click_at === r.agreed_at, 'ticked as the order was sent: the same moment');
    r = A.record({ given: true, ms: 24 * 3600000 }, ev('203.0.113.9'), T, 'w');
    is(r.agreed_click_at === new Date(T - 24 * 3600000).toISOString(), 'ticked a day before: still kept (the database allows a day)');
    const unknown = [null, undefined, -5, '20000', 'soon', NaN, Infinity, 24 * 3600000 + 1, {}];
    const kept = unknown.map((ms) => A.record({ given: true, ms }, ev('203.0.113.9'), T, 'w'));
    is(kept.every((x) => x && x.agreed_at === '2026-12-04T06:30:00.000Z' && x.agreed_click_at === null && x.agreed_ip === '203.0.113.9'),
       'a time the page did not send, or that is not a time (negative, words, more than a day): the order still keeps the agreement, ' +
       'without the moment of ticking', J(kept.map((x) => x && x.agreed_click_at)));
    const refused = [{ given: 'true' }, { given: 1 }, { given: false }, {}, null, undefined, 'yes', true, [true]];
    is(refused.every((x) => A.record(x, ev('203.0.113.9'), T, 'w') === null),
       'nothing kept unless the page says, in so many words, that the box was ticked');
    r = A.record({ given: true, ms: 5 }, ev('203.0.113.9'), T, 'x'.repeat(1500));
    is(r.agreed_text.length === 1000, 'words longer than the database keeps are cut to its thousand characters');
    r = A.record({ given: true, ms: 5 }, ev('203.0.113.9'), T, '');
    is(r.agreed_text === A.STANDARD, 'no words: the standard words');

    /* ------------------------------------------------------------------ */
    console.log('\nThe IP address (ipOf)');
    is(A.ipOf(ev('203.0.113.9')) === '203.0.113.9', 'the address Netlify saw the connection come from (x-nf-client-connection-ip)');
    is(A.ipOf(ev('2001:db8::7')) === '2001:db8::7', 'an IPv6 address, as it is');
    is(A.ipOf(ev('fe80::1%eth0')) === 'fe80::1', 'an IPv6 address with its network card\'s name: the address alone');
    is(A.ipOf(ev(null, { 'x-forwarded-for': '198.51.100.4, 10.0.0.1' })) === '198.51.100.4', 'off Netlify, the first address forwarded');
    is([ev('not-an-address'), ev('203.0.113.9:443'), ev("1.2.3.4'; drop table orders;--"), ev(null), {}].every((e) => A.ipOf(e) === null),
       'anything that is not an address is not kept as one: empty, never something else');

    /* ------------------------------------------------------------------ */
    console.log('\nThe words: the shop\'s own, as set at that moment (words)');
    is(await A.words() === SHOP_WORDS, 'Settings > Shopping\'s words, without the spaces around them');
    SETTINGS.shopping = { consentText: '   ' };
    is(await A.words() === A.STANDARD, 'left empty in Settings: the standard words, which is what the checkout shows then');
    delete SETTINGS.shopping;
    is(await A.words() === A.STANDARD, 'never saved: the standard words');
    SETTINGS.shopping = { consentText: 'y'.repeat(1400) };
    is((await A.words()).length === 1000, 'too long: cut to a thousand characters');
    SETTINGS_DOWN = true;
    is(await A.words() === A.STANDARD, 'the settings cannot be read: the standard words, and the order goes on');
    reset();

    /* ------------------------------------------------------------------ */
    console.log('\nWritten once, by the website alone (keep)');
    ORDERS['ord-x'] = {};
    let ok = await A.keep('ord-x', { given: true, ms: 9000 }, ev('203.0.113.9'), T);
    let w = PATCHES[0];
    is(ok === true && w && w.q === '?id=eq.ord-x&agreed_at=is.null' && /return=minimal/.test(w.prefer),
       'written onto that order with the service key, and only where none is written yet', J(w));
    is(w && J(Object.keys(w.body).sort()) === J(['agreed_at', 'agreed_click_at', 'agreed_ip', 'agreed_text']) &&
       w.body.agreed_text === SHOP_WORDS && w.body.agreed_ip === '203.0.113.9',
       'the four things and nothing else', J(w && w.body));
    ok = await A.keep('ord-x', { given: true, ms: 1 }, ev('198.51.100.66'), T + 60000);
    is(ORDERS['ord-x'].agreed_ip === '203.0.113.9' && ORDERS['ord-x'].agreed_at === new Date(T).toISOString(),
       'asked again: the first record stands (the database\'s own rule refuses a change as well; tests/agreement.sql)');
    reset();
    ok = await A.keep('ord-y', null, ev('203.0.113.9'), T);
    is(ok === false && PATCHES.length === 0, 'no tick sent: nothing written');
    ok = await A.keep('', { given: true, ms: 1 }, ev('203.0.113.9'), T);
    is(ok === false && PATCHES.length === 0, 'no order: nothing written');
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    ok = await A.keep('ord-y', { given: true, ms: 1 }, ev('203.0.113.9'), T);
    process.env.SUPABASE_SERVICE_ROLE_KEY = key;
    is(ok === false && PATCHES.length === 0, 'no service key in Netlify: nothing written, nothing thrown');
    AG_OLD = true;
    let threw = null;
    try { ok = await A.keep('ord-y', { given: true, ms: 1 }, ev('203.0.113.9'), T); } catch (e) { threw = e; }
    is(ok === false && !threw, 'before supabase-agreement.sql: the database refuses the columns, and keep says false without throwing');
    reset();

    /* ------------------------------------------------------------------ */
    console.log('\nA WhatsApp or cart order, end to end (place-order.js)');
    SLOW_ORDER = 300;
    const t0 = Date.now();
    let o = await post({ order: BUYER, items: [{ sku: 'BG-1', qty: 1 }], agreement: { given: true, ms: 15000 } },
                       { 'x-nf-client-connection-ip': '203.0.113.9' });
    w = agreedPatch()[0];
    is(o.code === 200 && /^VB-AG/.test(o.body.ref) && w && w.q === '?id=eq.' + o.body.id + '&agreed_at=is.null',
       'the order is recorded, and its agreement kept on it', J([o, w && w.q]));
    is(w && w.body.agreed_ip === '203.0.113.9' && w.body.agreed_text === SHOP_WORDS &&
       Date.parse(w.body.agreed_at) - Date.parse(w.body.agreed_click_at) === 15000,
       'the IP address, the shop\'s words, and the box ticked fifteen seconds before the order was sent', J(w && w.body));
    is(w && Date.parse(w.body.agreed_at) >= t0 && Date.parse(w.body.agreed_at) <= RPC_AT,
       'the time is when the order reached the website, not when the database got round to recording it',
       J({ t0, agreed: w && w.body.agreed_at, rpc: new Date(RPC_AT).toISOString() }));
    SLOW_ORDER = 0;
    PATCHES = [];
    o = await post({ order: Object.assign({}, BUYER, { consentText: 'I agree to nothing.' }), items: [{ sku: 'SC-1', qty: 1 }],
                     agreement: { given: true, ms: 1000, text: 'I agree to nothing.', words: 'I agree to nothing.' },
                     consentText: 'I agree to nothing.' }, { 'x-nf-client-connection-ip': '203.0.113.9' });
    w = agreedPatch()[0];
    is(w && w.body.agreed_text === SHOP_WORDS && !/nothing/.test(J(PATCHES)),
       'words the page sends are never kept: only the shop\'s own', J(w && w.body));
    PATCHES = [];
    o = await post({ order: BUYER, items: [{ sku: 'SC-1', qty: 1 }] }, { 'x-nf-client-connection-ip': '203.0.113.9' });
    is(o.code === 200 && agreedPatch().length === 0, 'an order sent without the tick (an old page still open): recorded, with no agreement on it');
    o = await post({ order: BUYER, items: [{ sku: 'SC-1', qty: 1 }], agreement: { given: 'yes', ms: 10 } });
    is(o.code === 200 && agreedPatch().length === 0, 'nor with anything that is not the tick');
    PATCHES = [];
    o = await post({ order: Object.assign({}, BUYER, { instructions: 'Blue gate' }), items: [{ sku: 'SC-1', qty: 1 }],
                     agreement: { given: true, ms: 2000 } }, { 'x-nf-client-connection-ip': '2001:db8::7' });
    is(PATCHES.length === 2 && PATCHES[0].body.delivery_instructions === 'Blue gate' && PATCHES[1].body.agreed_ip === '2001:db8::7' &&
       PATCHES.every((x) => x.q.indexOf('?id=eq.' + o.body.id) === 0),
       'with delivery instructions: both kept on the same order (build 89\'s, then the agreement)', J(PATCHES.map((x) => x.q)));
    AG_OLD = true;
    o = await post({ order: BUYER, items: [{ sku: 'SC-1', qty: 1 }], agreement: { given: true, ms: 2000 } });
    is(o.code === 200 && /^VB-AG/.test(o.body.ref), 'before supabase-agreement.sql: the order is still recorded, and its reference comes back');
    AG_OLD = false;

    /* ------------------------------------------------------------------ */
    console.log('\nThe same words everywhere');
    const def = (file) => {
      const m = /consentText:\s*'([^']*)'/.exec(fs.readFileSync(path.join(ROOT, file), 'utf8'));
      return m ? m[1] : null;
    };
    is(def('assets/app.js') === A.STANDARD, 'the standard words the checkout shows are the ones the order keeps (assets/app.js)');
    is(def('assets/admin/settings/shopping.js') === A.STANDARD, 'and the ones Settings > Shopping starts from (assets/admin/settings/shopping.js)');

    /* ------------------------------------------------------------------ */
    console.log('\nWhere it can be seen');
    const keys = require(path.join(F, 'account-portal'))._internals.ORDER_KEYS;
    is(['agreed_at', 'agreed_click_at', 'agreed_ip', 'agreed_text'].every((k) => keys.indexOf(k) > -1),
       'the customer\'s own copy of their data (Account > Your data) includes it');
    const shell = fs.readFileSync(path.join(ROOT, 'assets', 'admin', 'shell.js'), 'utf8');
    is(/function agreementFor\(o\)/.test(shell) && /agreed_ip/.test(shell) && /Agreed at checkout/.test(shell),
       'and Admin > Orders shows it on each order (tests/shopping.browser.cjs looks at it on the page)');
  } catch (e) {
    is(false, 'the test itself failed: ' + (e && e.stack || e));
  } finally {
    server.close();
  }
  console.log(failures ? '\n  ✗ ' + failures + ' of ' + checks + ' checks FAILED' : '\n  the checkout agreement: all ' + checks + ' checks passed');
  process.exit(failures ? 1 : 0);
})();
