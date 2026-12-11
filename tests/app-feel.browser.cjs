/* ===========================================================================
   THE APP'S FEEL, IN THE BROWSER -- website build 100 (App 2)

   THE PLAN (PLAN-CUSTOMER-APP-3, section 6), for build 100: the bar at the
   foot of the app (Home, Shop, Wishlist, Orders, Account) for the three
   kinds of visitor; /orders; the Account screen as rows; the shop's
   filters in a sheet; each page keeping its place, and only a new page
   starting at the top; short fades, none with reduce motion; every tab
   reached by keyboard and named, targets of at least 44 pixels, the tab
   open marked by more than colour; small and large phones; nothing of
   another customer's.
   THE OWNER, 10 December, of the strip at the top of the shop:
   "Nationwide delivery and shop and buy on WhatsApp should go. Best
   alternative, make a section I can edit them so that they're changed
   whenever I want". And of build 99's "A new version is ready" (squeezed
   beside the Live chat button): "I don't want it to show on customers".

   The real index.html and assets, and the real supabase-js; Supabase is
   answered here. The worker is left out (tests/customer-app.browser.cjs
   has it). On a phone, 390 x 844, unless said otherwise:
     1. Signed in: each tab's page, the tab marked, no page loaded again;
        an order opened from the Orders tab, with its timeline.
     2. A guest: the Orders tab (the link in the order's emails, and
        signing in); the Account tab's rows; the phone's wishlist; /orders
        not indexed; no order asked for.
     3. Accounts switched off: the Account screen's rows; the Orders tab.
        And the Orders tab opened first thing, signed in: the customer's
        orders once the sign-in is read, not the guest's words.
     4. Keyboard, names, 44-pixel targets, the open tab marked by more
        than colour; the wishlist switched off.
     5. Never on a computer's screen, never with the switch off, never
        while a box is typed in (a list is not typing).
     6. The filter sheet.
     7. Each page keeps its place.
     8. Fades, and none with reduce motion.
     9. Small and large phones (360 x 640, 430 x 932); the install bar
        beside a wide Live chat button.
    10. The strip at the top: only the shop's own words.
   =========================================================================== */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');

let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x !== undefined ? '\n      ' + String(x).slice(0, 900) : '')); } };
const J = (o) => JSON.stringify(o);

let SUPABASE_JS = null;
for (const p of [
  () => path.join(ROOT, 'assets', 'vendor', 'supabase-js-2.120.0.js'),
  () => require.resolve('@supabase/supabase-js/dist/umd/supabase.js'),
]) {
  try { const f = p(); if (fs.existsSync(f)) { SUPABASE_JS = fs.readFileSync(f, 'utf8'); break; } } catch (e) {}
}
if (!SUPABASE_JS) {
  console.log('  the app\'s feel in the browser: skipped (the real supabase-js is not here: assets/vendor/supabase-js-2.120.0.js)');
  process.exit(0);
}

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
/* 24 pieces: three colours, three sizes, every fifth out of stock. */
const COLOURS = ['Black', 'Ivory', 'Navy'], SIZES = ['S', 'M', 'L'];
const CATALOGUE = [];
for (let i = 0; i < 24; i++) {
  CATALOGUE.push({ name: 'Piece ' + (i + 1), sku: 'PC-' + (i + 1), category: i % 2 ? 'Bags' : 'Dresses',
    price: 100 + ((i * 14) % 23) * 50, size: SIZES[Math.floor(i / 3) % 3], color: COLOURS[i % 3], material: '',
    available: i % 5 !== 0, lowStock: false, wasPrice: 0, brand: '', description: 'A piece.', details: [], variantGroup: '',
    maxQty: 5, image_url: '/pic/' + (i + 1) + '.png', gallery: [] });
}
const BLACK = CATALOGUE.filter((p) => p.color === 'Black');
const BLACK_IN = BLACK.filter((p) => p.available);
const CHEAPEST_BLACK_IN = BLACK_IN.slice().sort((a, b) => a.price - b.price)[0].name;

const USERS = {
  'buyer@example.com': { id: '22222222-2222-4222-8222-222222222222', email: 'buyer@example.com' },
  'other@example.com': { id: '33333333-3333-4333-8333-333333333333', email: 'other@example.com' },
};
const PASSWORD = 'the-right-password-1';
const b64url = (s) => Buffer.from(s).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const TOKENS = {}, REFRESH = {};
let seq = 0;
function userBody(u) {
  const at = '2026-10-01T08:00:00Z';
  return { id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: at, phone: '',
    app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: { portal_since: at }, identities: [], factors: [],
    created_at: at, updated_at: at };
}
function session(u) {
  const now = Math.floor(Date.now() / 1000), n = ++seq;
  const access = b64url(J({ alg: 'HS256', typ: 'JWT' })) + '.' + b64url(J({
    sub: u.id, email: u.email, role: 'authenticated', aud: 'authenticated', aal: 'aal1',
    amr: [{ method: 'password', timestamp: now }], session_id: 'sess-' + n, iat: now, exp: now + 3600,
  })) + '.signature';
  const refresh = 'refresh-' + n;
  TOKENS[access] = u; REFRESH[refresh] = u;
  return { access_token: access, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600,
           refresh_token: refresh, user: userBody(u) };
}
const who = (req) => TOKENS[String(req.headers.authorization || '').replace(/^Bearer\s+/i, '')] || null;

const at = (min) => new Date(Date.now() - min * 60000).toISOString();
const buyer = USERS['buyer@example.com'].id;
const o = (x) => Object.assign({ currency: 'ZMW', customer_id: buyer, name: 'Test Buyer', phone: '0977000001', address: null,
  pos_receipt: null, pos_receipt_no: null, pos_completed_at: null, pos_sale_id: null, paid_at: null,
  payment_method: null, payment_status: null, pay_channel: null, goods_total: null, delivery_fee: null, paid_amount: null,
  ship_note: null, dispatched_at: null, ready_at: null, delivered_at: null, delivered_by: null, auto_deliver_at: null,
  extend_days: null, extend_max: null, extend_used: null, remind_days: null,
  refund_state: null, refund_amount: null, refund_ref: null, refund_note: null, refund_at: null, updated_at: null,
  order_items: [{ sku: 'PC-2', name: 'Piece 2', price: 900, qty: 1 }] }, x);
const ORDERS = [
  o({ id: 'o1', ref: 'VB-OPEN1', status: 'pending', total: 900, fulfilment: 'delivery', created_at: at(30) }),
  o({ id: 'o2', ref: 'VB-ONWY1', status: 'dispatched', total: 900, fulfilment: 'delivery', created_at: at(3000),
      pos_sale_id: 'S-2', pos_receipt_no: 'RCT-0002', pos_completed_at: at(2900), dispatched_at: at(1440), ship_note: 'With Courier X',
      auto_deliver_at: new Date(Date.now() + 5 * 86400000).toISOString(), extend_days: 3, extend_max: 2, extend_used: 0 }),
  o({ id: 'o3', ref: 'VB-DONE1', status: 'completed', total: 600, fulfilment: 'collection', created_at: at(600),
      pos_sale_id: 'S-4', pos_receipt_no: 'RCT-0004', pos_completed_at: at(590) }),
  o({ id: 'o4', ref: 'VB-THEIRS', customer_id: USERS['other@example.com'].id, status: 'pending', total: 50, fulfilment: 'delivery', created_at: at(20) }),
];

/* What the shop's settings say, set by each part below. */
let APP, ACCOUNTS, SHOPPING, HOME, CONTENT, HOME_SLOW, ORDERS_ASKED, AUTH_SLOW;
function reset() {
  APP = { enabled: true, installOffer: false };
  ACCOUNTS = { accountsEnabled: true, orderHistory: true, guestCheckout: true };
  SHOPPING = { rewardsOnline: false, wishlist: true };
  HOME = null; CONTENT = null; HOME_SLOW = 0; AUTH_SLOW = 0; ORDERS_ASKED = [];
}
reset();

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css',
                '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
let base = '';
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname;
  let raw = '';
  req.on('data', (c) => raw += c);
  req.on('end', () => {
    const send = (code, body) => {
      res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end(body === undefined ? '' : J(body));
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
    if (p === '/web/auth/v1/user') {
      const usr = who(req);
      if (!usr) return send(401, { msg: 'invalid JWT' });
      return AUTH_SLOW ? setTimeout(() => send(200, userBody(usr)), AUTH_SLOW) : send(200, userBody(usr));
    }
    if (p.startsWith('/web/auth/v1/')) return send(200, {});
    const usr = who(req);
    if (p === '/web/rest/v1/site_settings') {
      const key = u.searchParams.get('key');
      if (key === 'eq.customer-accounts') return send(200, [{ data: ACCOUNTS }]);
      if (key === 'eq.shopping') return send(200, [{ data: SHOPPING }]);
      if (key === 'eq.general') return send(200, [{ data: { businessName: 'Vaultique Boutique Point' } }]);
      if (key === 'eq.app') return send(200, APP ? [{ data: APP }] : []);
      if (key === 'eq.homepage') {
        const rows = HOME ? [{ data: HOME }] : [];
        return HOME_SLOW ? setTimeout(() => send(200, rows), HOME_SLOW) : send(200, rows);
      }
      return send(200, []);
    }
    if (p === '/web/rest/v1/site_content') return send(200, CONTENT ? [{ data: CONTENT }] : []);
    if (p === '/web/rest/v1/customers') {
      if (req.method === 'GET') return send(200, usr ? [{ id: usr.id, name: 'Test Buyer', phone: '0977000001', wishlist: ['PC-2', 'PC-5'] }] : []);
      return send(usr ? 201 : 401, usr ? [{ id: usr.id }] : {});
    }
    if (p === '/web/rest/v1/customer_addresses') return send(200, []);
    if (p === '/web/rest/v1/orders' && req.method === 'GET') {
      ORDERS_ASKED.push({ as: usr ? usr.email : null });
      const rows = usr ? ORDERS.filter((x) => x.customer_id === usr.id) : [];
      return send(200, rows.map((x) => JSON.parse(J(x))));
    }
    if (p.startsWith('/web/rest/v1/rpc/')) return send(200, null);
    if (p.startsWith('/web/rest/v1/')) return send(200, []);
    if (p.startsWith('/web/')) return send(200, {});
    if (p === '/api/products') return send(200, { products: CATALOGUE, count: CATALOGUE.length, version: 't' });
    if (p === '/.netlify/functions/account-portal' && req.method === 'POST') {
      if (!usr) return send(401, { error: 'Please sign in again.' });
      if (body.action === 'newsletter') return send(200, { state: 'off', email: usr.email });
      if (body.action === 'refunds') return send(200, { refunds: [] });
      return send(200, {});
    }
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
    let file = path.join(ROOT, p === '/' ? 'index.html' : decodeURIComponent(p));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
});

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const COMPUTER = { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false };
async function context(browser, opts) {
  const ctx = await browser.newContext(Object.assign({ serviceWorkers: 'block' }, PHONE, opts || {}));
  /* Nothing leaves this computer: any other site is answered empty. */
  await ctx.route((url) => !/^http:\/\/127\.0\.0\.1:/.test(url.href), (r) => r.fulfill({ status: 200, body: '' }));
  await ctx.route('**/cdn.jsdelivr.net/**', (r) => r.fulfill({ status: 200, contentType: 'text/javascript',
    body: /\/@supabase\/supabase-js/.test(r.request().url()) ? SUPABASE_JS : '' }));
  await ctx.route('**/fonts.googleapis.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await ctx.route('**/fonts.gstatic.com/**', (r) => r.fulfill({ status: 200, body: '' }));
  await ctx.route('**/cdnjs.cloudflare.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
  return ctx;
}
async function signIn(page, email) {
  await page.goto(base + '/__shop.html', { waitUntil: 'load' });
  await page.evaluate((e) => window.SHOP.auth.signInWithPassword({ email: e, password: 'the-right-password-1' }), email);
}
const appOn = (page) => page.waitForFunction(() => document.documentElement.classList.contains('vbp-app-on') &&
  document.documentElement.classList.contains('vbp-app'), null, { timeout: 15000 }).then(() => true).catch(() => false);
const cardsIn = (page) => page.waitForFunction(() => document.querySelectorAll('#grid .card').length > 0, null, { timeout: 15000 }).catch(() => {});
const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 15000 }).then(() => true).catch(() => false);
const at_ = (page, p) => until(page, (x) => location.pathname === x, p);
const bodyText = (page) => page.evaluate(() => (document.getElementById('accountBody').innerText || '').replace(/\s+/g, ' ').trim());
const shownView = (page) => page.evaluate(() => ['home', 'shop', 'detail', 'account', 'policies']
  .filter((v) => { const e = document.getElementById('view-' + v); return e && getComputedStyle(e).display !== 'none'; }).join(','));
const tabs = (page) => page.evaluate(() => {
  const bar = document.getElementById('appTabs');
  const cs = getComputedStyle(bar), r = bar.getBoundingClientRect();
  const links = [...bar.querySelectorAll('a[data-tab]')];
  const shown = links.filter((a) => getComputedStyle(a).display !== 'none');
  return {
    shown: cs.display !== 'none' && r.height > 0, position: cs.position, z: cs.zIndex,
    navLabel: bar.getAttribute('aria-label'), gap: Math.round(window.innerHeight - r.bottom), top: Math.round(r.top),
    height: Math.round(r.height), width: Math.round(r.width),
    labels: shown.map((a) => a.textContent.trim()),
    current: links.filter((a) => a.getAttribute('aria-current') === 'page').map((a) => a.getAttribute('data-tab')),
    sizes: shown.map((a) => { const b = a.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)]; }),
    hrefs: shown.map((a) => a.getAttribute('href')),
    iconsHidden: shown.every((a) => { const s = a.querySelector('svg'); return !!s && s.getAttribute('aria-hidden') === 'true'; }),
    cut: shown.filter((a) => { const s = a.querySelector('span'); return s.scrollWidth > s.clientWidth + 0.5; }).map((a) => a.textContent.trim()),
    sideScroll: document.documentElement.scrollWidth > window.innerWidth + 1,
  };
});
const tap = async (page, tab, want) => {
  await page.click('#appTabs a[data-tab="' + tab + '"]');
  await at_(page, want);
  await page.waitForTimeout(150);
};
const refineState = (page) => page.evaluate(() => {
  const sheet = document.getElementById('refineSheet'), btn = document.getElementById('refineBtn'), inner = document.querySelector('.toolbar-inner');
  const disp = (e) => (e ? getComputedStyle(e).display : 'missing');
  const b = btn.getBoundingClientRect();
  return {
    open: sheet.classList.contains('open'), sheetShown: disp(sheet) !== 'none',
    btn: disp(btn), btnH: Math.round(b.height), btnText: btn.innerText.replace(/\s+/g, ' ').trim(),
    expanded: btn.getAttribute('aria-expanded'), label: btn.getAttribute('aria-label'),
    badge: (document.getElementById('refineN') || {}).textContent, badgeShown: !document.getElementById('refineN').classList.contains('hide'),
    inSheet: [...document.querySelectorAll('#refineBody select, #refineBody input')].map((e) => e.id),
    order: [...inner.children].map((c) => c.id || c.className.split(' ')[0]),
    filters: disp(inner.querySelector(':scope > .filters')), end: disp(inner.querySelector(':scope > .toolbar-end')),
    focus: document.activeElement && (document.activeElement.id || document.activeElement.className),
    overflow: document.body.style.overflow, cards: document.querySelectorAll('#grid .card').length,
    first: ((document.querySelector('#grid .card') || {}).innerText || '').match(/Piece \d+/) ? document.querySelector('#grid .card').innerText.match(/Piece \d+/)[0] : '',
  };
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const errors = [];
  const watch = (page) => page.on('pageerror', (e) => errors.push(String(e.message || e)));
  let ctx, page, s, t;
  try {
    /* ================================================================ 1 */
    console.log('\n1. Signed in: the tabs');
    reset();
    ctx = await context(browser);
    page = await ctx.newPage(); watch(page);
    await signIn(page, 'buyer@example.com');
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    is(await appOn(page), 'with Settings › Shop app on, the page is the app\'s (html.vbp-app.vbp-app-on)');
    await page.evaluate(() => { window.__same = 1; });
    t = await tabs(page);
    is(t.shown && t.position === 'fixed' && t.gap === 0 && t.navLabel === 'Shop sections',
       'the bar is at the foot of the screen, named "Shop sections" for screen readers', J(t));
    is(J(t.labels) === J(['Home', 'Shop', 'Wishlist', 'Orders', 'Account']) &&
       J(t.hrefs) === J(['/', '/shop', '/wishlist', '/orders', '/account']),
       'five tabs, each with its word and a real address: Home, Shop, Wishlist, Orders, Account', J(t));
    is(J(t.current) === J(['home']), 'Home is marked as the page shown (aria-current="page")', J(t.current));
    await tap(page, 'shop', '/shop');
    await cardsIn(page);
    t = await tabs(page);
    s = { view: await shownView(page), cards: await page.evaluate(() => document.querySelectorAll('#grid .card').length) };
    is(s.view === 'shop' && s.cards === 24 && J(t.current) === J(['shop']), 'Shop: the shop\'s pieces, and the Shop tab marked', J([s, t.current]));
    await tap(page, 'wishlist', '/wishlist');
    await page.waitForTimeout(300);
    s = await page.evaluate(() => ({ title: document.getElementById('shopTitle').textContent,
      names: [...document.querySelectorAll('#grid .card')].map((c) => (c.innerText.match(/Piece \d+/) || [''])[0]) }));
    t = await tabs(page);
    is(s.title === 'Your Wishlist' && s.names.indexOf('Piece 2') > -1 && s.names.indexOf('Piece 5') > -1 && J(t.current) === J(['wishlist']),
       'Wishlist: the account\'s wishlist (Piece 2 and Piece 5)', J([s, t.current]));
    await tap(page, 'orders', '/orders');
    await until(page, () => document.querySelectorAll('#accountBody .ac-order').length >= 3);
    s = { refs: await page.evaluate(() => [...document.querySelectorAll('#accountBody .ac-order')].map((r) => r.getAttribute('data-ref'))),
          text: await bodyText(page), robots: await page.evaluate(() => (document.querySelector('meta[name="robots"]') || {}).content || ''),
          title: await page.title() };
    t = await tabs(page);
    is(J(s.refs.slice().sort()) === J(['VB-DONE1', 'VB-ONWY1', 'VB-OPEN1']) && !/VB-THEIRS/.test(s.text) && J(t.current) === J(['orders']),
       'Orders: this customer\'s three orders, each with where it is, and never another customer\'s', J([s.refs, t.current]));
    is(/noindex/.test(s.robots) && /^Your orders/.test(s.title), '/orders is not indexed, and is titled "Your orders"', J([s.robots, s.title]));
    await page.click('#accountBody a[href$="/account/orders/VB-ONWY1"]');
    await at_(page, '/account/orders/VB-ONWY1');
    await until(page, () => document.querySelectorAll('#accountBody .otl-step').length >= 4);
    s = await page.evaluate(() => ({ steps: [...document.querySelectorAll('#accountBody .otl-step')].map((li) => li.getAttribute('data-step') +
      (li.classList.contains('done') ? '+' : '-') + (li.classList.contains('now') ? '*' : '')) }));
    t = await tabs(page);
    is(s.steps.join(' ') === 'placed+ confirmed+ paid+ onway+* delivered-' && J(t.current) === J(['orders']),
       'an order opened from there shows its timeline, the step reached marked, with the Orders tab still marked', J([s, t.current]));
    await page.goBack();
    await at_(page, '/orders');
    t = await tabs(page);
    is(J(t.current) === J(['orders']), 'the phone\'s Back returns to the Orders tab', J(t.current));
    await tap(page, 'account', '/account');
    await until(page, () => !!document.querySelector('.pt-hero'));
    t = await tabs(page);
    is((await page.evaluate(() => !!document.querySelector('.pt-hero'))) && J(t.current) === J(['account']),
       'Account: the customer portal, as before', J(t.current));
    await tap(page, 'home', '/');
    is((await shownView(page)) === 'home' && J((await tabs(page)).current) === J(['home']), 'Home: the home page');
    is(await page.evaluate(() => window.__same === 1), 'and no tab loaded the page again: each was drawn by the page already open');
    await ctx.close();

    /* the other customer sees only theirs */
    ctx = await context(browser);
    page = await ctx.newPage(); watch(page);
    await signIn(page, 'other@example.com');
    ORDERS_ASKED = [];
    await page.goto(base + '/orders', { waitUntil: 'networkidle' });
    await until(page, () => document.querySelectorAll('#accountBody .ac-order').length >= 1);
    await page.waitForTimeout(400);
    s = await page.evaluate(() => [...document.querySelectorAll('#accountBody .ac-order')].map((r) => r.getAttribute('data-ref')));
    is(J(s) === J(['VB-THEIRS']) && ORDERS_ASKED.every((a) => a.as === 'other@example.com'),
       'another customer, on the same tab, sees their one order and nothing of the first customer\'s', J([s, ORDERS_ASKED]));
    await ctx.close();

    /* ================================================================ 2 */
    console.log('\n2. A guest');
    reset();
    ctx = await context(browser);
    await ctx.addInitScript(() => { try { if (!localStorage.getItem('vbp_wishlist')) localStorage.setItem('vbp_wishlist', JSON.stringify(['PC-3'])); } catch (e) {} });
    page = await ctx.newPage(); watch(page);
    ORDERS_ASKED = [];
    await page.goto(base + '/orders', { waitUntil: 'networkidle' });
    await appOn(page);
    await until(page, () => !!document.querySelector('#accountBody .ac-orders-tab .ac-orders-signin'));
    s = { text: await bodyText(page), signin: await page.evaluate(() => { const a = document.querySelector('.ac-orders-signin'); return a ? [a.textContent, a.getAttribute('href')] : null; }),
          rows: await page.evaluate(() => document.querySelectorAll('#accountBody .ac-order').length), t: await tabs(page),
          robots: await page.evaluate(() => (document.querySelector('meta[name="robots"]') || {}).content || '') };
    is(/link to it is in the emails we send about your order/.test(s.text) && /Your order:/.test(s.text),
       'Orders: how to open an order, from the link in the emails about it', s.text);
    is(s.signin && s.signin[0] === 'Sign in to see all your orders' && /\/account$/.test(s.signin[1]), '"Sign in to see all your orders"', J(s.signin));
    is(s.rows === 0 && !/VB-/.test(s.text) && ORDERS_ASKED.length === 0, 'no order shown, and none asked for: a guest has no list', J([s.rows, ORDERS_ASKED]));
    is(J(s.t.current) === J(['orders']) && /noindex/.test(s.robots), 'the Orders tab marked; the page not indexed', J([s.t.current, s.robots]));
    await page.click('.ac-orders-signin');
    await at_(page, '/account');
    await until(page, () => document.querySelectorAll('#accountBody .ac-row').length >= 1);
    s = await page.evaluate(() => ({
      signIn: !!document.querySelector('#accountBody input[type="email"]'),
      rows: [...document.querySelectorAll('#accountBody .ac-row')].map((r) => { const b = r.getBoundingClientRect();
        return { t: (r.querySelector('.ac-row-t') || {}).textContent, h: Math.round(b.height), tag: r.tagName, href: r.getAttribute('href') }; }),
      app: !!document.querySelector('#accountBody .ac-row-app'),
    }));
    t = await tabs(page);
    is(s.signIn && s.rows.some((r) => r.t === 'Help and chat') && J(t.current) === J(['account']),
       'Account: signing in or creating an account, then Help and chat as a row', J(s));
    is(s.rows.every((r) => r.h >= 56), 'each row a whole row to press, at least 56 pixels tall', J(s.rows));
    await tap(page, 'wishlist', '/wishlist');
    await page.waitForTimeout(300);
    s = await page.evaluate(() => [...document.querySelectorAll('#grid .card')].map((c) => (c.innerText.match(/Piece \d+/) || [''])[0]));
    is(J(s) === J(['Piece 3']), 'Wishlist: the wishlist kept on this phone', J(s));
    await ctx.close();

    /* ================================================================ 3 */
    console.log('\n3. Accounts switched off');
    reset();
    ACCOUNTS = { accountsEnabled: false };
    ctx = await context(browser);
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/account', { waitUntil: 'networkidle' });
    await appOn(page);
    await until(page, () => document.querySelectorAll('#accountBody .ac-row').length >= 2);
    await page.evaluate(() => { window.__same = 1; });
    s = await page.evaluate(() => ({
      head: (document.querySelector('#accountBody h1') || {}).textContent,
      rows: [...document.querySelectorAll('#accountBody .ac-row')].map((r) => { const b = r.getBoundingClientRect();
        return { t: (r.querySelector('.ac-row-t') || {}).textContent, s: (r.querySelector('.ac-row-s') || {}).textContent, h: Math.round(b.height) }; }),
      signIn: !!document.querySelector('#accountBody input[type="email"]'), view: getComputedStyle(document.getElementById('view-account')).display,
    }));
    is(s.head === 'Account' && s.view !== 'none' && !s.signIn, 'Account: a screen of its own, with no sign-in (the shop has no accounts)', J(s));
    is(s.rows.length >= 2 && s.rows[0].t === 'Your orders' && s.rows[1].t === 'Help and chat' && s.rows.every((r) => r.h >= 56 && r.s),
       'rows: Your orders, Help and chat, each with a line under its name, each at least 56 pixels tall', J(s.rows));
    await page.click('#accountBody .ac-row >> text=Your orders');
    await at_(page, '/orders');
    await until(page, () => !!document.querySelector('#accountBody .ac-orders-tab'));
    s = { text: await bodyText(page), signin: await page.evaluate(() => !!document.querySelector('.ac-orders-signin')), t: await tabs(page) };
    is(/emails we send about your order/.test(s.text) && !s.signin && J(s.t.current) === J(['orders']) && await page.evaluate(() => window.__same === 1),
       'Your orders: how to open an order from its email, with no sign-in offered, without loading the page again', J([s.text, s.signin, s.t.current]));
    await ctx.close();

    /* The Orders shortcut opens /orders at launch, before the sign-in has
       been read: the customer's orders, once it is. */
    reset();
    AUTH_SLOW = 1500;
    ctx = await context(browser);
    page = await ctx.newPage(); watch(page);
    await signIn(page, 'buyer@example.com');
    await page.goto(base + '/orders', { waitUntil: 'load' });
    await until(page, () => document.querySelectorAll('#accountBody .ac-order').length >= 3);
    s = { refs: await page.evaluate(() => [...document.querySelectorAll('#accountBody .ac-order')].map((r) => r.getAttribute('data-ref')).sort()),
          guest: await page.evaluate(() => !!document.querySelector('.ac-orders-signin')) };
    is(J(s.refs) === J(['VB-DONE1', 'VB-ONWY1', 'VB-OPEN1']) && !s.guest,
       'the Orders tab opened first thing, signed in: the customer\'s orders once the sign-in is read, not the guest\'s words', J(s));
    await ctx.close();

    /* ================================================================ 4 */
    console.log('\n4. Keyboard, names and targets');
    reset();
    ctx = await context(browser);
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/shop', { waitUntil: 'networkidle' });
    await appOn(page); await cardsIn(page);
    t = await tabs(page);
    is(t.sizes.length === 5 && t.sizes.every(([w, h]) => w >= 44 && h >= 44), 'every tab at least 44 x 44 pixels', J(t.sizes));
    is(t.iconsHidden, 'each icon hidden from screen readers; each tab is named by its word');
    s = await page.evaluate(() => [...document.querySelectorAll('#appTabs a')].map((a) => a.tabIndex));
    is(s.every((x) => x === 0), 'each tab a link the keyboard reaches', J(s));
    await page.focus('#appTabs a[data-tab="wishlist"]');
    await page.keyboard.press('Tab');
    s = await page.evaluate(() => { const a = document.activeElement; const cs = getComputedStyle(a);
      return { tab: a.getAttribute('data-tab'), outline: cs.outlineStyle, width: cs.outlineWidth }; });
    is(s.tab === 'orders' && s.outline === 'solid', 'Tab moves along the bar, with a visible outline on the tab reached', J(s));
    await page.keyboard.press('Enter');
    await at_(page, '/orders');
    is((await page.evaluate(() => location.pathname)) === '/orders', 'and Enter opens it');
    s = await page.evaluate(() => {
      const on = document.querySelector('#appTabs a[aria-current="page"]'), off = document.querySelector('#appTabs a[data-tab="shop"]');
      const f = (a) => ({ w: getComputedStyle(a).fontWeight, dot: getComputedStyle(a, '::after').content,
        stroke: getComputedStyle(a.querySelector('svg')).stroke, colour: getComputedStyle(a).color });
      return { on: f(on), off: f(off) };
    });
    is(s.on.w === '600' && s.off.w === '400' && s.on.dot !== 'none' && s.off.dot === 'none' && s.on.stroke !== s.off.stroke && s.on.colour === s.off.colour,
       'the open tab is marked by heavier words and a dot under it, as well as its gold icon: not by colour alone', J(s));
    await page.goto(base + '/shop', { waitUntil: 'networkidle' });
    await cardsIn(page);
    s = await page.evaluate(() => { const b = document.getElementById('refineBtn').getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)]; });
    is(s[0] >= 44 && s[1] >= 44, 'the filter button at least 44 pixels tall', J(s));
    await page.click('#refineBtn');
    await page.waitForTimeout(250);
    s = await page.evaluate(() => [...document.querySelectorAll('#refineSheet button, #refineSheet select, #refineSheet .stock-toggle')]
      .filter((e) => e.offsetParent !== null).map((e) => { const b = e.getBoundingClientRect(); return [e.id || e.className, Math.round(b.width), Math.round(b.height)]; }));
    is(s.length >= 6 && s.every(([, w, h]) => w >= 44 && h >= 44), 'and everything in the sheet at least 44 pixels', J(s));
    await page.keyboard.press('Escape');
    await ctx.close();

    SHOPPING = { rewardsOnline: false, wishlist: false };
    ctx = await context(browser);
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await appOn(page);
    await page.waitForTimeout(300);
    t = await tabs(page);
    is(J(t.labels) === J(['Home', 'Shop', 'Orders', 'Account']) && t.sizes.every(([w, h]) => w >= 44 && h >= 44),
       'with the wishlist switched off (Settings › Shopping), the Wishlist tab goes, and the other four share the bar', J(t));
    await ctx.close();

    /* ================================================================ 5 */
    console.log('\n5. Where the tabs never show');
    reset();
    ctx = await context(browser, COMPUTER);
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/shop', { waitUntil: 'networkidle' });
    await appOn(page); await cardsIn(page);
    s = await page.evaluate(() => ({ on: document.documentElement.classList.contains('vbp-app-on'),
      tabs: getComputedStyle(document.getElementById('appTabs')).display, refine: getComputedStyle(document.getElementById('refineBtn')).display,
      filters: getComputedStyle(document.querySelector('.toolbar-inner > .filters')).display, pad: getComputedStyle(document.body).paddingBottom }));
    is(s.on && s.tabs === 'none' && s.refine === 'none' && s.filters !== 'none' && s.pad === '0px',
       'on a computer\'s screen, with the switch on: no tabs, the filters in the toolbar as before', J(s));
    await ctx.close();

    APP = { enabled: false, installOffer: true };
    ACCOUNTS = { accountsEnabled: false };
    ctx = await context(browser);
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/shop', { waitUntil: 'networkidle' });
    await cardsIn(page);
    await page.waitForTimeout(400);
    s = await page.evaluate(() => ({ cls: document.documentElement.className,
      tabs: getComputedStyle(document.getElementById('appTabs')).display, refine: getComputedStyle(document.getElementById('refineBtn')).display,
      filters: getComputedStyle(document.querySelector('.toolbar-inner > .filters')).display, restore: history.scrollRestoration }));
    is(!/vbp-app-on/.test(s.cls) && s.tabs === 'none' && s.refine === 'none' && s.filters !== 'none' && s.restore === 'auto',
       'on a phone with the switch off: no tabs, no filter sheet, the page\'s own scrolling: the website of build 99', J(s));
    await page.goto(base + '/account', { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    is((await shownView(page)) === 'home', 'and /account on a shop without accounts is the home page, as before', await shownView(page));
    await ctx.close();

    reset();
    ctx = await context(browser);
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/shop', { waitUntil: 'networkidle' });
    await appOn(page); await cardsIn(page);
    await page.focus('#shopSearch');
    await page.waitForTimeout(100);
    s = await page.evaluate(() => ({ typing: document.body.classList.contains('vbp-typing'), tabs: getComputedStyle(document.getElementById('appTabs')).display }));
    is(s.typing && s.tabs === 'none', 'while the search box is typed in, the tabs step aside for the keyboard', J(s));
    await page.evaluate(() => document.activeElement.blur());
    await page.waitForTimeout(100);
    s = await page.evaluate(() => getComputedStyle(document.getElementById('appTabs')).display);
    is(s !== 'none', 'and come back when it is left', s);
    await page.click('#refineBtn');
    await page.waitForTimeout(250);
    await page.focus('#sortSelect');
    await page.waitForTimeout(100);
    s = await page.evaluate(() => {
      const d = document.createElement('input'); d.type = 'date'; d.id = '__d'; document.body.appendChild(d);
      return document.body.classList.contains('vbp-typing');
    });
    await page.focus('#__d');
    await page.waitForTimeout(100);
    const dateTyping = await page.evaluate(() => document.body.classList.contains('vbp-typing'));
    is(s === false && dateTyping === false, 'a list (the sort) and a date picker are not typing: the tabs stay', J([s, dateTyping]));
    await ctx.close();

    /* ================================================================ 6 */
    console.log('\n6. The filter sheet');
    reset();
    ctx = await context(browser);
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await appOn(page);
    await tap(page, 'shop', '/shop');
    await cardsIn(page);
    s = await refineState(page);
    is(s.filters === 'none' && s.end === 'none' && s.btn !== 'none' && s.btnText === 'Filter and sort' && s.expanded === 'false' && !s.badgeShown,
       'in the app, the toolbar shows one button, "Filter and sort", in place of the lists', J(s));
    const ORDER = J(s.order);
    await page.click('#refineBtn');
    await page.waitForTimeout(250);
    s = await refineState(page);
    const dlg = await page.evaluate(() => { const d = document.getElementById('refineSheet'), c = d.querySelector('.refine-card').getBoundingClientRect();
      return { role: d.getAttribute('role'), modal: d.getAttribute('aria-modal'), title: document.getElementById(d.getAttribute('aria-labelledby')).textContent,
        foot: Math.round(window.innerHeight - c.bottom), w: Math.round(c.width) }; });
    is(s.open && s.sheetShown && s.expanded === 'true' && J(s.inSheet) === J(['filterColor', 'filterSize', 'filterStock', 'sortSelect']),
       'it opens a sheet holding the same lists: colour, size, in stock, and the order', J(s));
    is(dlg.role === 'dialog' && dlg.modal === 'true' && dlg.title === 'Filter and sort' && dlg.foot === 0 && dlg.w === 390,
       'a sheet from the foot of the screen, named for screen readers ("Filter and sort", a dialog)', J(dlg));
    is(s.focus === 'refineClose' && s.overflow === 'hidden', 'the keyboard starts on Close, and the page behind stays still', J([s.focus, s.overflow]));
    await page.selectOption('#filterColor', 'Black');
    await page.waitForTimeout(150);
    is((await refineState(page)).cards === BLACK.length, 'choosing Black shows the ' + BLACK.length + ' black pieces at once');
    await page.click('#refineSheet .stock-toggle');
    await page.waitForTimeout(150);
    await page.selectOption('#sortSelect', 'price-asc');
    await page.waitForTimeout(150);
    s = await refineState(page);
    is(s.cards === BLACK_IN.length && s.first === CHEAPEST_BLACK_IN, 'in stock only: ' + BLACK_IN.length + ' pieces; and low to high, ' + CHEAPEST_BLACK_IN + ' first', J([s.cards, s.first]));
    await page.focus('#refineDone');
    await page.keyboard.press('Tab');
    const wrapped = await page.evaluate(() => document.activeElement && document.activeElement.id);
    await page.keyboard.press('Shift+Tab');
    const wrappedBack = await page.evaluate(() => document.activeElement && document.activeElement.id);
    is(wrapped === 'refineClose' && wrappedBack === 'refineDone', 'the keyboard stays inside the sheet while it is open', J([wrapped, wrappedBack]));
    await page.click('#refineDone');
    await page.waitForTimeout(200);
    s = await refineState(page);
    is(!s.open && J(s.order) === ORDER && s.filters === 'none', 'Done closes it, and the lists go back where they were in the toolbar', J(s));
    is(s.badgeShown && s.badge === '2' && s.label === 'Filter and sort, 2 filters chosen' && s.cards === BLACK_IN.length,
       'the button carries the number of filters chosen (2), for the eye and for screen readers; the shop stays filtered', J(s));
    is(s.focus === 'refineBtn' && s.overflow === '', 'the keyboard is back on the button, and the page scrolls again', J([s.focus, s.overflow]));
    await page.click('#refineBtn');
    await page.waitForTimeout(200);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    s = await refineState(page);
    is(!s.open && J(s.order) === ORDER && s.focus === 'refineBtn', 'Escape closes it the same way', J(s));
    await page.click('#refineBtn');
    await page.waitForTimeout(200);
    await page.mouse.click(195, 40);
    await page.waitForTimeout(200);
    s = await refineState(page);
    is(!s.open && J(s.order) === ORDER, 'so does a tap above it', J(s));
    await page.click('#refineBtn');
    await page.waitForTimeout(200);
    await page.goBack();
    await at_(page, '/');
    await page.waitForTimeout(200);
    s = await refineState(page);
    is(!s.open && J(s.order) === ORDER && s.overflow === '', 'the phone\'s Back closes it too, with the lists back in place', J(s));
    await ctx.close();

    /* ================================================================ 7 */
    console.log('\n7. Each page keeps its place');
    reset();
    ctx = await context(browser);
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await appOn(page);
    await tap(page, 'shop', '/shop');
    await cardsIn(page);
    const scrollTo = (y) => page.evaluate((v) => { window.scrollTo({ top: v, left: 0, behavior: 'instant' }); return Math.round(window.scrollY); }, y);
    const y = await scrollTo(900);
    await page.waitForTimeout(150);
    await page.evaluate(() => {
      const c = [...document.querySelectorAll('#grid .card .thumb')].find((e) => { const r = e.getBoundingClientRect(); return r.top > 60 && r.bottom < window.innerHeight - 80; });
      c.click();
    });
    await until(page, () => /^\/product\//.test(location.pathname));
    await page.waitForTimeout(300);
    s = await page.evaluate(() => ({ path: location.pathname, y: Math.round(window.scrollY) }));
    is(/^\/product\/PC-\d+$/.test(s.path) && s.y === 0, 'a piece opened from the grid: a new page, at the top', J(s));
    await page.goBack();
    await at_(page, '/shop');
    await page.waitForTimeout(400);
    s = await page.evaluate(() => Math.round(window.scrollY));
    is(y >= 600 && Math.abs(s - y) <= 4, 'Back: the same place in the grid (' + y + ' pixels down)', J([y, s]));
    await page.goForward();
    await until(page, () => /^\/product\//.test(location.pathname));
    await page.waitForTimeout(300);
    is((await page.evaluate(() => Math.round(window.scrollY))) === 0, 'Forward: the piece again, at its top');
    await page.goBack();
    await at_(page, '/shop');
    await page.waitForTimeout(400);
    await tap(page, 'home', '/');
    is((await page.evaluate(() => Math.round(window.scrollY))) === 0, 'a tab is a new page: at the top');
    await tap(page, 'shop', '/shop');
    await page.waitForTimeout(200);
    is((await page.evaluate(() => Math.round(window.scrollY))) === 0, 'the Shop tab again, a new page: at the top');
    const y2 = await scrollTo(1100);
    await page.waitForTimeout(150);
    await page.reload({ waitUntil: 'networkidle' });
    await cardsIn(page);
    await page.waitForTimeout(500);
    s = await page.evaluate(() => [Math.round(window.scrollY), sessionStorage.getItem('vbp_place'), history.scrollRestoration]);
    is(y2 >= 600 && Math.abs(s[0] - y2) <= 4 && s[1] === null && s[2] === 'manual',
       'the page refreshed: the same place (' + y2 + ' pixels down), read once from this window\'s own store', J([y2, s]));
    await scrollTo(1100);
    await page.waitForTimeout(150);
    await page.goto(base + '/shop', { waitUntil: 'networkidle' });
    await cardsIn(page);
    await page.waitForTimeout(500);
    is((await page.evaluate(() => Math.round(window.scrollY))) === 0, 'but the same address opened afresh is a new page: at the top');
    await page.evaluate(() => { window.scrollTo({ top: 400, behavior: 'instant' }); });
    await tap(page, 'orders', '/orders');
    await page.evaluate(() => { window.dispatchEvent(new Event('pagehide')); });
    s = await page.evaluate(() => [sessionStorage.getItem('vbp_place'), JSON.stringify(history.state)]);
    is(s[0] === null, 'and never kept for the orders or the account: only an address of the shop and how far down', J(s));
    await ctx.close();

    APP = { enabled: false, installOffer: true };
    ctx = await context(browser);
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/shop', { waitUntil: 'networkidle' });
    await cardsIn(page);
    await scrollTo(900);
    await page.evaluate(() => document.querySelector('#grid .card .thumb').click());
    await until(page, () => /^\/product\//.test(location.pathname));
    s = await page.evaluate(() => [history.scrollRestoration, JSON.stringify(history.state)]);
    await page.goBack();
    await at_(page, '/shop');
    const off = await page.evaluate(() => [history.scrollRestoration, JSON.stringify(history.state)]);
    is(s[0] === 'auto' && !/vbpY/.test(s[1]) && off[0] === 'auto' && !/vbpY/.test(off[1]),
       'with the switch off, nothing of this is used: the browser\'s own scrolling, nothing kept', J([s, off]));
    await ctx.close();

    /* ================================================================ 8 */
    console.log('\n8. Fades, and none with reduce motion');
    reset();
    ctx = await context(browser);
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await appOn(page);
    const anim = (v) => page.evaluate((id) => { const e = document.getElementById('view-' + id); const cs = getComputedStyle(e);
      return { cls: e.classList.contains('view-in'), name: cs.animationName, dur: cs.animationDuration }; }, v);
    await tap(page, 'shop', '/shop');
    s = await anim('shop');
    is(s.cls && s.name === 'viewIn' && s.dur === '0.22s', 'Home to Shop: the page fades up into place, in a fifth of a second', J(s));
    await tap(page, 'orders', '/orders');
    await page.evaluate(() => document.getElementById('view-account').classList.remove('view-in'));
    await tap(page, 'account', '/account');
    s = await anim('account');
    is(s.cls && s.name === 'viewIn' && s.dur === '0.22s', 'Orders to Account, two tabs on one view: a fade too', J(s));
    await ctx.close();

    ctx = await context(browser, { reducedMotion: 'reduce' });
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await appOn(page);
    await tap(page, 'shop', '/shop');
    await cardsIn(page);
    s = await anim('shop');
    await page.click('#refineBtn');
    await page.waitForTimeout(100);
    const sheetMove = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('.refine-card')); return { t: c.transform, d: c.transitionDuration }; });
    is(s.name === 'none', 'with reduce motion: no fade at all', J(s));
    is(sheetMove.t === 'none' && parseFloat(sheetMove.d) < 0.001, 'and the sheet appears without moving', J(sheetMove));
    await ctx.close();

    ctx = await context(browser, COMPUTER);
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await appOn(page);
    await page.evaluate(() => { const a = document.querySelector('a[href="/shop"]'); if (a) a.click(); });
    await at_(page, '/shop');
    s = await anim('shop');
    is(s.dur === '0.45s', 'on a computer\'s screen the website\'s own fade is unchanged', J(s));
    await ctx.close();

    /* ================================================================ 9 */
    console.log('\n9. Small and large phones');
    for (const vp of [{ width: 360, height: 640 }, { width: 430, height: 932 }]) {
      reset();
      ctx = await context(browser, { viewport: vp });
      page = await ctx.newPage(); watch(page);
      await page.goto(base + '/shop', { waitUntil: 'networkidle' });
      await appOn(page); await cardsIn(page);
      t = await tabs(page);
      is(t.shown && t.width === vp.width && t.sizes.length === 5 && t.sizes.every(([w, h]) => w >= 44 && h >= 44) && t.cut.length === 0 && !t.sideScroll,
         vp.width + ' x ' + vp.height + ': five tabs across the screen, every word whole, nothing wider than the screen', J(t));
      s = await page.evaluate(() => {
        window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
        const tabsTop = document.getElementById('appTabs').getBoundingClientRect().top;
        const foot = document.querySelector('footer');
        const last = foot ? foot.getBoundingClientRect().bottom : 0;
        const corner = [...document.querySelectorAll('.chat-fab, .fab, .to-top.show')].filter((e) => e.offsetParent !== null && getComputedStyle(e).display !== 'none')
          .map((e) => Math.round(e.getBoundingClientRect().bottom));
        return { tabsTop: Math.round(tabsTop), footBottom: Math.round(last), corner };
      });
      is(s.footBottom > 0 && s.footBottom <= s.tabsTop + 1 && s.corner.every((b) => b <= s.tabsTop), 'the foot of the page and the corner buttons clear of the tabs', J(s));
      await ctx.close();
    }

    /* The install bar on a 360-pixel phone with the chat button showing
       "Live chat" (the owner's screenshot, build 99): the bar takes the
       whole width above the corner, its words on readable lines. */
    reset();
    APP = { enabled: true, installOffer: true };
    ctx = await context(browser, { viewport: { width: 360, height: 640 } });
    await ctx.addInitScript(() => { try { localStorage.setItem('vbp_app_visits', '5'); } catch (e) {} });
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await appOn(page);
    await page.evaluate(() => {
      const fab = document.getElementById('chatFab'), label = document.getElementById('chatFabLabel');
      fab.classList.remove('hide'); fab.classList.add('has-label'); label.classList.remove('hide');
      const e = new Event('beforeinstallprompt', { cancelable: true });
      e.prompt = () => Promise.resolve(); e.userChoice = Promise.resolve({ outcome: 'dismissed', platform: 'web' });
      window.dispatchEvent(e);
    });
    await until(page, () => !!document.querySelector('.vbp-sheet'));
    await page.waitForTimeout(500);
    s = await page.evaluate(() => {
      const box = document.querySelector('.vbp-sheet');
      if (!box) return null;
      const r = box.getBoundingClientRect(), words = box.querySelector('.vs-words'), fab = document.getElementById('chatFab').getBoundingClientRect();
      const tabsTop = document.getElementById('appTabs').getBoundingClientRect().top;
      const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const lineH = parseFloat(getComputedStyle(box.querySelector('.vs-t')).lineHeight) || 20;
      return { lift: box.classList.contains('vs-lift'), left: Math.round(r.left), right: Math.round(window.innerWidth - r.right),
        words: Math.round(words.getBoundingClientRect().width), overlap: hit(r, fab), aboveTabs: r.bottom <= tabsTop + 0.5,
        fabW: Math.round(fab.width), titleLines: Math.round(box.querySelector('.vs-t').getBoundingClientRect().height / lineH) };
    });
    is(s && s.fabW >= 100 && s.lift && s.left >= 12 && s.right >= 12 && s.words >= 200 && !s.overlap && s.aboveTabs && s.titleLines <= 2,
       '360 pixels wide, beside "Live chat": the bar across the screen above the corner, its title on one or two lines', J(s));
    await ctx.close();

    /* =============================================================== 10 */
    console.log('\n10. The strip at the top: the shop\'s own words only');
    is(!/Nationwide|WhatsApp/i.test((fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').match(/<div class="announce[^>]*id="announceBar"[^>]*>([\s\S]*?)<\/div>/) || ['', 'missing'])[1]),
       'index.html\'s strip holds no words of its own');
    const STRIP_SEEN = () => {
      window.__strip = [];
      const look = () => { const b = document.getElementById('announceBar'); if (b && b.textContent.trim() && !b.classList.contains('hide')) window.__strip.push(b.textContent.trim()); };
      new MutationObserver(look).observe(document, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class'] });
    };
    const strip = (page) => page.evaluate(() => { const b = document.getElementById('announceBar');
      return { text: b.textContent.trim(), shown: !b.classList.contains('hide') && getComputedStyle(b).display !== 'none', ever: window.__strip, memo: localStorage.getItem('vbp_announce') }; });

    reset();
    ctx = await context(browser);
    await ctx.addInitScript(STRIP_SEEN);
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    s = await strip(page);
    is(!s.shown && s.text === '' && s.ever.length === 0 && s.memo === null,
       'a shop that has written no strip shows none, not even for a moment: no "Nationwide delivery", no "Shop & buy on WhatsApp"', J(s));
    HOME = { announceEnabled: true, announceText: 'Free gift wrapping this week' };
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    s = await strip(page);
    is(s.shown && s.text === 'Free gift wrapping this week' && s.memo === 'Free gift wrapping this week',
       'Settings › Homepage › Announcement bar: the words written there, as written', J(s));
    HOME_SLOW = 2500;
    await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(400);
    s = await strip(page);
    is(s.shown && s.text === 'Free gift wrapping this week', 'on the next visit they are up at once, before the settings have answered (no jump)', J(s));
    await page.waitForLoadState('networkidle');
    HOME_SLOW = 0;
    HOME = { announceEnabled: true, announceText: 'Closed on Monday for stock-taking' };
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    s = await strip(page);
    is(s.shown && s.text === 'Closed on Monday for stock-taking', 'changed there, changed on the site at the next visit', J(s));
    HOME = { announceEnabled: false, announceText: 'Closed on Monday for stock-taking' };
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    s = await strip(page);
    is(!s.shown && s.text === '' && s.memo === null, 'switched off there: no strip, and nothing remembered for the next visit', J(s));
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    s = await strip(page);
    is(!s.shown && s.ever.length === 0, 'and the next visit shows nothing at any moment', J(s));
    HOME = { announceEnabled: true, announceText: '   ' };
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    is(!(await strip(page)).shown, 'switched on with no words: no empty strip');
    await ctx.close();

    reset();
    CONTENT = { announce: 'Words from the old Site Content tab' };
    ctx = await context(browser);
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    s = await strip(page);
    is(s.shown && s.text === 'Words from the old Site Content tab',
       'a shop that never saved Settings › Homepage keeps the strip its old Site Content tab held, until it is changed there', J(s));
    HOME = { announceEnabled: false, announceText: '' };
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    is(!(await strip(page)).shown, 'and once Settings › Homepage is saved, what it says is what shows');
    await ctx.close();

    console.log('\nPage errors');
    const real = errors.filter((e) => !/WebSocket|realtime|Failed to fetch|NetworkError|Load failed/i.test(e));
    is(real.length === 0, 'no page error anywhere above', J(real.slice(0, 5)));
  } catch (e) {
    is(false, 'the run itself', e && e.stack);
  }
  await browser.close();
  server.close();
  console.log('\nthe app\'s feel (browser): ' + (failures === 0 ? 'all ' + checks + ' checks passed' : (checks - failures) + ' passed, ' + failures + ' failed'));
  process.exit(failures === 0 ? 0 : 1);
})();
