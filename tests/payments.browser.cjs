/* ===========================================================================
   ONLINE PAYMENT, END TO END -- in a real browser

   The real index.html and assets/app.js, talking to the real payment
   functions (netlify/functions/pay-*.js), which talk to stand-ins for the
   POS, this website's Supabase and Flutterwave. Flutterwave's payment page
   is a plain page here; "paying" on it is the test telling the stand-in
   the payment went through, then coming back the way Flutterwave sends
   customers back.

   What matters most: with the switch off nothing has changed, and with it
   on the WhatsApp checkout still works exactly as before.
   =========================================================================== */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
let checks = 0, failures = 0;
const ok = m => { checks++; console.log('  ✓ ' + m); };
const fail = (m, x) => { checks++; failures++; console.log('  ✗ ' + m + (x ? '\n      ' + x : '')); };
const is = (c, m, x) => c ? ok(m) : fail(m, x);

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/json' };
const POS = [
  { sku: 'BG-1', name: 'Leather Satchel', category: 'Bags', price: 500, stock: 3, active: true, unitWeight: 2 },
  { sku: 'SC-1', name: 'Silk Scarf', category: 'Accessories', price: 300, stock: 10, active: true, unitWeight: 1.5 },
];
const SETTINGS = {
  general: { businessName: 'Vaultique', currency: 'ZMW' },
  payments: { onlineEnabled: false, onlineMode: 'test', onlineCard: true, onlineMobile: true,
    /* build 88: Flutterwave takes payments only once switched on in its own
       setting (flwEnabled), as the shop will once its account is approved */
    flwEnabled: true },
  delivery: { payDelivery: true, standardFee: 80 },
  shopping: { requireName: true, requirePhone: true, requireEmail: false, requireAddress: false },
  contact: { orderNumber: '260970000000', whatsapp: '260970000000' },
};
const DB = { orders: [], order_items: [], payments: [] };
const FLW = { verify: {} };
const SENT = [];          // build 97: what the page sends to place-order and pay-start
let seq = 0;

const read = req => new Promise(r => { let d = ''; req.on('data', c => d += c); req.on('end', () => r(d)); });
function filters(q) {
  const out = [];
  for (const [k, v] of new URLSearchParams(q)) {
    if (['select', 'order', 'limit'].includes(k)) continue;
    const m = /^(eq|neq|in|gt)\.(.*)$/.exec(v); if (m) out.push([k, m[1], m[2]]);
  }
  return out;
}
function matches(row, fs2) {
  return fs2.every(([k, op, v]) => {
    const x = row[k] == null ? '' : String(row[k]);
    if (op === 'eq') return x === v; if (op === 'neq') return x !== v; if (op === 'gt') return x > v;
    return v.replace(/^\(|\)$/g, '').split(',').map(s => s.replace(/^"|"$/g, '')).includes(x);
  });
}
let base = '';
let FN = {};
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;
  const body = await read(req);
  const send = (code, o, type) => { res.writeHead(code, { 'Content-Type': type || 'application/json' }); res.end(o === undefined ? '' : (typeof o === 'string' ? o : JSON.stringify(o))); };
  const service = (req.headers.authorization || '') === 'Bearer service-key';

  if (p.startsWith('/.netlify/functions/pay-') || p === '/.netlify/functions/place-order') {
    const name = p.split('/').pop();
    if (name === 'place-order' || name === 'pay-start') { try { SENT.push({ name, body: JSON.parse(body || '{}') }); } catch (e) { /* not JSON */ } }
    const r = await FN[name]({ httpMethod: req.method, body, headers: req.headers,
                               queryStringParameters: Object.fromEntries(u.searchParams) });
    res.writeHead(r.statusCode, r.headers || {}); return res.end(r.body || '');
  }
  if (p === '/api/products') {
    const r = await FN.products({ queryStringParameters: {}, headers: {} });
    res.writeHead(r.statusCode, r.headers); return res.end(r.body);
  }
  if (p === '/pos/rest/v1/app_state') return send(200, [{ id: 100, state: { products: POS } }]);
  if (p === '/fake-flutterwave') return send(200, '<h1>Flutterwave</h1><p id="tx">' + u.searchParams.get('tx_ref') + '</p>', 'text/html');
  if (p.startsWith('/flw/')) {
    if (p === '/flw/payments') {
      const b = JSON.parse(body);
      /* Flutterwave's page is always https://, and since build 78 nothing
         else is followed: the browser below serves this address itself. */
      return send(200, { status: 'success', data: { link: 'https://checkout.flutterwave.test/fake-flutterwave?tx_ref=' + b.tx_ref } });
    }
    const m = /^\/flw\/transactions\/(\d+)\/verify$/.exec(p);
    const t = m ? Object.values(FLW.verify).find(v => String(v.id) === m[1]) : FLW.verify[u.searchParams.get('tx_ref')];
    return t ? send(200, { status: 'success', data: t }) : send(404, { status: 'error' });
  }
  if (p === '/web/rest/v1/site_settings') {
    const key = (u.searchParams.get('key') || '').replace('eq.', '');
    return send(200, SETTINGS[key] ? [{ data: SETTINGS[key] }] : []);
  }
  if (p === '/web/rest/v1/rpc/place_order') {
    // After supabase-hardening.sql (build 76) only the service key may call it.
    if (!service) return send(401, { message: 'permission denied for function place_order' });
    const b = JSON.parse(body); const id = 'ord-' + (++seq); const ref = 'VB-ABCD' + seq;
    DB.orders.push(Object.assign({ id, ref, status: 'pending' }, b.p_order));
    b.p_items.forEach(i => DB.order_items.push(Object.assign({ order_id: id }, i)));
    return send(200, { id, ref });
  }
  if (p === '/web/rest/v1/rpc/pay_expire_stale') return send(204);
  // Build 77: Test mode is the shop's own. The owner tests with the
  // preview key, and the database says whether a key is right.
  if (p === '/web/rest/v1/rpc/preview_ok') return send(200, JSON.parse(body || '{}').p_key === 'shop-preview');
  const t = /^\/web\/rest\/v1\/(orders|order_items|payments)$/.exec(p);
  if (t && service) {
    const table = DB[t[1]], fs2 = filters(u.search.slice(1));
    const minimal = /return=minimal/.test(req.headers.prefer || '');
    if (req.method === 'GET') return send(200, table.filter(r => matches(r, fs2)));
    if (req.method === 'POST') { const row = Object.assign({ id: 'pay-' + (++seq), status: 'started' }, JSON.parse(body)); table.push(row); return send(201, [row]); }
    if (req.method === 'PATCH') { const patch = JSON.parse(body), hit = table.filter(r => matches(r, fs2)); hit.forEach(r => Object.assign(r, patch)); return minimal ? send(204) : send(200, hit); }
  }
  if (p.startsWith('/web/rest/v1/')) return send(200, []);
  if (p === '/config.js') return send(200, 'window.VBP_CONFIG={SUPABASE_URL:"' + base + '/web",SUPABASE_ANON_KEY:"anon-key"};', TYPES['.js']);
  let file = path.join(ROOT, p);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
  res.end(fs.readFileSync(file));
});

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
  Object.assign(process.env, {
    WEB_SUPABASE_URL: base + '/web', WEB_SUPABASE_ANON_KEY: 'anon-key',
    POS_SUPABASE_URL: base + '/pos', POS_SUPABASE_KEY: 'pos-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-key', FLW_SECRET_KEY_TEST: 'FLWSECK_TEST-x',
    FLW_WEBHOOK_HASH: 'h', FLW_API_BASE: base + '/flw', URL: base,
  });
  const F = path.join(ROOT, 'netlify', 'functions');
  const STANDARD = require(path.join(F, '_agreement')).STANDARD;
  require(path.join(F, 'send-email'))._internals.sendMail = async () => {};
  FN = {
    'pay-quote': require(path.join(F, 'pay-quote')).handler,
    'pay-start': require(path.join(F, 'pay-start')).handler,
    'pay-status': require(path.join(F, 'pay-status')).handler,
    'place-order': require(path.join(F, 'place-order')).handler,
    products: require(path.join(F, 'products')).handler,
  };
  const browser = await chromium.launch();
  /* Online payment runs in Test mode here, and since build 77 only the
     shop may use it: the page is opened as the owner testing, with the
     preview key, unless a check says it is a stranger. */
  async function open(opts) {
    const stranger = !!(opts && opts.stranger);
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.route('https://checkout.flutterwave.test/**', r => {
      const tx = new URL(r.request().url()).searchParams.get('tx_ref') || '';
      return r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Flutterwave</h1><p id="tx">' + tx.replace(/[<>&"]/g, '') + '</p>' });
    });
    await ctx.addInitScript(() => {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem('vbp_cart', JSON.stringify([{ sku: 'BG-1', qty: 2 }, { sku: 'SC-1', qty: 1 }]));
        sessionStorage.setItem('seeded', '1');
      }
      window.__opened = [];
      /* BUILD 76 · the order form opens WhatsApp's tab at the tap and fills
         it in once the order's number is back (the number heads the message;
         tests/pos-orders.browser.cjs). So a tab is handed back here, and where
         it was sent is what is kept: __opened[i] is the address the i-th tab
         ended up on, as the address window.open was given used to be. */
      window.__opened = [];
      window.open = function (u) {
        var i = window.__opened.length;
        window.__opened.push(u || '');
        var tab = { closed: false, close: function () { tab.closed = true; } };
        tab.location = {};
        Object.defineProperty(tab.location, 'href', {
          get: function () { return window.__opened[i]; },
          set: function (v) { window.__opened[i] = String(v); }
        });
        return tab;
      };
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e.message || e)));
    await page.goto(base + (stranger ? '/' : '/?preview=shop-preview'), { waitUntil: 'domcontentloaded' });
    /* Until the shop has its prices and settings the cart says "one
       moment" instead of offering checkout, and checkout() waits for that
       as well; this only lets the shop show its pieces first, as it has
       for a customer who opens the cart. */
    await page.waitForSelector('.card', { state: 'attached', timeout: 15000 }).catch(() => {});
    return { ctx, page, errors };
  }
  async function checkout(page) {
    await page.click('#cartBtn');
    await page.waitForSelector('#ctGo', { timeout: 15000 });
    await page.click('#ctGo');
    await page.waitForSelector('#odGo', { timeout: 15000 });
    /* Every order now needs the consent box ticked, as a customer would.
       The box itself is checked under "Consent before any order". */
    if (!page.__leaveConsent && await page.$('#od_consent')) await page.check('#od_consent');
  }
  /* Each check waits for what it is about to look at, never for a set
     time (build 79): on a slow or busy computer it waits longer rather
     than looking too soon. A wait that runs out is not a failure by
     itself; the check after it says what was there instead. */
  async function press(page, sel, re) {
    // The form's message is emptied first, so one left by an earlier
    // press is not taken for the answer to this one.
    await page.evaluate(() => { const m = document.getElementById('odMsg'); if (m) m.textContent = ''; });
    await page.click(sel);
    await page.waitForFunction(s => new RegExp(s, 'i').test((document.getElementById('odMsg') || {}).textContent || '') ||
      !!document.getElementById('pqLead') || (window.__opened || []).length > 0, re.source, { timeout: 10000 }).catch(() => {});
  }
  // A tab counts once it has been sent somewhere: since website 80 the order
  // form opens it at the tap and fills it in when the order's number is back.
  const opened = (page, n) => page.waitForFunction(k => (window.__opened || []).filter(Boolean).length >= k, n, { timeout: 10000 }).catch(() => {});
  async function until(test) {
    for (const end = Date.now() + 10000; !test() && Date.now() < end;) await new Promise(r => setTimeout(r, 50));
  }

  try {
    console.log('\nSwitched off: nothing has changed');
    {
      const { ctx, page } = await open();
      await checkout(page);
      const v = await page.evaluate(() => ({
        pay: !!document.getElementById('odPay'),
        extra: document.querySelectorAll('#orderBody .od-opt').length,
        email: !!document.getElementById('od_email')
      }));
      is(!v.pay && !v.email, 'no Pay button, and no extra questions', JSON.stringify(v));
      await ctx.close();
    }

    console.log('\nIn Test mode, a stranger is not offered it (build 77)');
    SETTINGS.payments.onlineEnabled = true;
    {
      const { ctx, page } = await open({ stranger: true });
      await checkout(page);
      const v = await page.evaluate(() => ({ pay: !!document.getElementById('odPay'), go: !!document.getElementById('odGo') }));
      is(!v.pay && v.go, 'no Pay button for a customer while the shop is testing: WhatsApp checkout as usual', JSON.stringify(v));
      await ctx.close();
    }

    console.log('\nConsent before any order');
    {
      const { ctx, page } = await open();
      page.__leaveConsent = true;
      await checkout(page);
      const box = await page.evaluate(() => {
        const l = document.querySelector('#orderBody .od-consent');
        const a = l && l.querySelector('a');
        return l && { text: l.textContent.trim(), href: a && a.getAttribute('href'), ticked: l.querySelector('input').checked,
                      beforeButtons: !!(l.compareDocumentPosition(document.querySelector('#odGo')) & Node.DOCUMENT_POSITION_FOLLOWING) };
      });
      is(box && /^I confirm that the information provided is accurate/.test(box.text) && /outside Zambia/.test(box.text),
         'the order form carries the consent, in the shop\'s words', JSON.stringify(box));
      is(box && box.href === '/policies/privacy-policy', '"Privacy Policy" in it links to the privacy policy', box && box.href);
      is(box && !box.ticked && box.beforeButtons, 'unticked to begin with, just above the buttons');
      await page.fill('#od_name', 'Chanda');
      await page.fill('#od_phone', '0977123456');
      await press(page, '#odGo', /tick the box/);
      is((await page.evaluate(() => window.__opened)).length === 0, 'WhatsApp does not open until it is ticked');
      is(/tick the box/i.test(await page.textContent('#odMsg')), 'and the customer is told why');
      await page.fill('#od_email', 'c@e.com');
      if (await page.$('#od_address')) await page.fill('#od_address', 'Plot 9, Kabulonga');
      await press(page, '#odPay', /tick the box/);
      is(!(await page.$('#pqLead')) && /tick the box/i.test(await page.textContent('#odMsg')),
         'nor does paying online go ahead');
      await page.check('#od_consent');
      await page.click('#odGo');
      await opened(page, 1);
      const sent = await page.evaluate(() => window.__opened);
      is(sent.length === 1 && /Privacy%20consent%3A%20given/.test(sent[0]), 'ticked, the order goes, saying consent was given',
         JSON.stringify(sent).slice(0, 300));
      /* BUILD 97 · and the order itself keeps it (netlify/functions/_agreement.js). */
      await until(() => SENT.some(x => x.name === 'place-order') && DB.orders.some(o => o.agreed_at));
      const asked = (SENT.filter(x => x.name === 'place-order').pop() || {}).body || {};
      const kept = DB.orders.filter(o => o.agreed_at).pop() || {};
      is(asked.agreement && asked.agreement.given === true && typeof asked.agreement.ms === 'number' && asked.agreement.ms >= 0,
         'build 97: the order says the box was ticked, and how long before it was sent', JSON.stringify(asked.agreement));
      is(!/I confirm that the information|consentText/.test(JSON.stringify(asked)) && Object.keys(asked.agreement || {}).sort().join() === 'given,ms',
         'but not the words, nor anything else: the website keeps the shop\'s own, so no page can put other words on the record', JSON.stringify(asked).slice(0, 300));
      is(kept.agreed_text === STANDARD && Date.parse(kept.agreed_at) - Date.parse(kept.agreed_click_at) === asked.agreement.ms,
         'and the order keeps when it arrived, when the box was ticked, and the words shown', JSON.stringify([kept.agreed_at, kept.agreed_click_at, kept.agreed_text]));
      await ctx.close();
    }

    console.log('\nBuild 97 · the moment of ticking is the last tick');
    {
      const { ctx, page } = await open();
      page.__leaveConsent = true;
      await checkout(page);
      await page.fill('#od_name', 'Chanda');
      await page.fill('#od_phone', '0977123456');
      await page.check('#od_consent');
      await page.waitForTimeout(1500);           // a gap to measure, not a wait for something to happen
      await page.uncheck('#od_consent');
      await page.check('#od_consent');
      await page.waitForTimeout(1200);
      const n = SENT.length;
      await page.click('#odGo');
      await until(() => SENT.length > n);
      const a = ((SENT[SENT.length - 1] || {}).body || {}).agreement || {};
      is(a.given === true && a.ms >= 1100 && a.ms < 2600,
         'ticked, unticked and ticked again: the time kept is that of the last tick (about 1.2 seconds before sending, not 2.7)', JSON.stringify(a));
      await ctx.close();
    }
    {
      /* There is no switching it off: a shop that once saved
         consentRequired: false still gets the box, and so does a shop
         that asks for nothing at all before WhatsApp. */
      SETTINGS.shopping = { requireName: false, requirePhone: false, requireEmail: false,
                            requireAddress: false, orderNotes: false, consentRequired: false, consentText: '' };
      const was = SETTINGS.payments.onlineEnabled;
      SETTINGS.payments.onlineEnabled = false;
      const { ctx, page } = await open();
      page.__leaveConsent = true;
      await checkout(page);
      const bare = await page.evaluate(() => ({
        box: !!document.getElementById('od_consent'),
        text: (document.querySelector('.od-consent') || {}).textContent || '',
        note: /kept on this device/i.test(document.getElementById('orderBody').textContent)
      }));
      is(bare.box, 'the box is always there, even with every other question switched off');
      is(/^I confirm that the information provided is accurate/.test(bare.text.trim()),
         'and wording left empty falls back to the standard words', bare.text);
      is(!bare.note, 'the "kept on this device" line is gone');
      await press(page, '#odGo', /tick the box/);
      is((await page.evaluate(() => window.__opened)).length === 0, 'and nothing goes to WhatsApp without the tick');
      await ctx.close();
      SETTINGS.payments.onlineEnabled = was;

      SETTINGS.shopping = { requireName: true, requirePhone: true, requireEmail: false, requireAddress: false,
        consentText: 'I agree to the shop\'s Privacy Policy and terms.' };
      const two = await open();
      await checkout(two.page);
      is(await two.page.evaluate(() => document.querySelector('.od-consent').textContent.trim()) ===
         'I agree to the shop\'s Privacy Policy and terms.', 'the shop\'s own wording is used when changed');
      const hrefs = await two.page.evaluate(() => Array.from(document.querySelectorAll('.card a.btn-wa, #buyDetail, #qvBuy')).map(a => a.getAttribute('href')));
      is(hrefs.length > 0 && hrefs.every(h => !/wa\.me|whatsapp/i.test(h || '')),
         'no buy button carries a WhatsApp link that could skip the form', JSON.stringify(hrefs));
      await two.ctx.close();
      SETTINGS.shopping = { requireName: true, requirePhone: true, requireEmail: false, requireAddress: false };
    }

    console.log('\nSwitched on');
    {
      const { ctx, page, errors } = await open();
      await checkout(page);
      const v = await page.evaluate(() => {
        const acts = document.querySelector('#orderBody .rv-actions');
        const btns = Array.from(acts.querySelectorAll('button')).map(b => b.id);
        return { btns, pay: (document.getElementById('odPay') || {}).textContent,
                 email: !!document.getElementById('od_email') };
      });
      is(v.btns[0] === 'odPay' && v.btns[1] === 'odGo', 'build 85: Website checkout first, WhatsApp checkout beside it', JSON.stringify(v.btns));
      is(v.pay === 'Website checkout', 'worded "Website checkout" (build 85)', v.pay);
      is(v.email, 'and an email box is added, marked as needed only to pay online');

      console.log('\nWhatsApp checkout, with the switch on');
      await page.fill('#od_name', 'Chanda');
      await page.fill('#od_phone', '0977123456');
      const before = DB.orders.length;
      await page.click('#odGo');
      await opened(page, 1);
      const wa = await page.evaluate(() => window.__opened);
      is(wa.length === 1 && /wa\.me\/260970000000/.test(wa[0]),
         'still goes straight to WhatsApp, without asking for the email', JSON.stringify(wa));
      await until(() => DB.orders.length > before);
      const rec = DB.orders[DB.orders.length - 1];
      const lines = DB.order_items.filter(i => rec && i.order_id === rec.id);
      is(rec && rec.name === 'Chanda' && rec.total === 1300 && lines.length === 2 && lines[0].price === 500,
         'and the order reaches the Orders tab at the catalogue\'s prices, priced by the server (build 76)',
         JSON.stringify({ rec, lines }));

      console.log('\nPaying online');
      await checkout(page);
      await page.fill('#od_name', 'Chanda');
      await page.fill('#od_phone', '0977123456');
      await press(page, '#odPay', /email/);
      const need = await page.evaluate(() => document.getElementById('odMsg').textContent);
      is(/email/i.test(need), 'the email is asked for before paying', need);
      await page.fill('#od_email', 'chanda@example.com');
      await press(page, '#odPay', /address/);
      const need2 = await page.evaluate(() => document.getElementById('odMsg').textContent);
      is(/address/i.test(need2), 'and a delivery address', need2);
      await page.fill('#od_address', 'Plot 5, Lusaka');
      await page.click('#odPay');
      await page.waitForSelector('.pq-total', { timeout: 15000 });
      const q = await page.evaluate(() => ({
        rows: Array.from(document.querySelectorAll('.pq-row')).map(r => r.textContent.replace(/\s+/g, ' ').trim()),
        btn: document.getElementById('pqPay').textContent
      }));
      is(q.rows.some(r => /Delivery\s*K80/.test(r)) && q.rows.some(r => /Total\s*K1,380/.test(r)),
         'the quote shows the delivery fee added before paying', JSON.stringify(q.rows));
      is(q.btn === 'Pay K1,380', 'and the button says exactly what will be paid', q.btn);
      if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });

      await Promise.all([page.waitForURL(/fake-flutterwave/, { timeout: 10000 }), page.click('#pqPay')]);
      const tx = await page.textContent('#tx');
      is(/^VB-ABCD\d-[a-f0-9]{10}$/.test(tx), 'the customer is sent to Flutterwave\'s page with the order\'s reference', tx);
      const o = DB.orders[DB.orders.length - 1];
      is(o.total === 1380 && o.payment_status === 'awaiting', 'the order is in the Orders tab, awaiting payment');
      const payAsk = (SENT.filter(x => x.name === 'pay-start').pop() || {}).body || {};
      is(payAsk.agreement && payAsk.agreement.given === true && typeof payAsk.agreement.ms === 'number' &&
         Object.keys(payAsk.agreement).sort().join() === 'given,ms' &&
         !/I confirm that the information/.test(JSON.stringify(payAsk)) && o.agreed_text === STANDARD && o.agreed_at,
         'build 97: paying online, the order keeps the agreement too, with the website\'s words, not the page\'s',
         JSON.stringify([payAsk.agreement, o.agreed_at, o.agreed_text && o.agreed_text.slice(0, 40)]));

      console.log('\nComing back, paid');
      FLW.verify[tx] = { id: 900, tx_ref: tx, status: 'successful', amount: 1380, currency: 'ZMW', payment_type: 'card' };
      await page.goto(base + '/payment-return?status=successful&tx_ref=' + tx + '&transaction_id=900');
      await page.waitForFunction(() => /payment received/i.test((document.getElementById('prHead') || {}).textContent || ''), null, { timeout: 10000 });
      const done = await page.evaluate(() => ({
        head: document.getElementById('prHead').textContent,
        lead: document.getElementById('prLead').textContent,
        cart: localStorage.getItem('vbp_cart'), path: location.pathname
      }));
      is(done.head === 'Test payment received' && /TEST payment: no money was taken/.test(done.lead) && !/is paid/.test(done.lead),
         'a Test-mode payment says so when they come back, and never "paid" (build 77)', done.head + ' | ' + done.lead);
      is(done.cart === '[]', 'the cart is emptied', done.cart);
      is(done.path === '/', 'and the address is tidied, so a refresh does not ask again', done.path);
      is(o.payment_status === 'paid', 'the order is marked paid');
      is(errors.length === 0, 'with no errors on the page' + (errors.length ? ': ' + errors[0] : ''));
      await ctx.close();
    }

    console.log('\nComing back, not paid');
    {
      const { ctx, page } = await open();
      await checkout(page);
      await page.fill('#od_name', 'Chanda'); await page.fill('#od_phone', '0966000000');
      await page.fill('#od_email', 'c@example.com'); await page.fill('#od_address', 'Plot 5');
      await page.click('#odPay');
      await page.waitForSelector('.pq-total', { timeout: 15000 });
      await Promise.all([page.waitForURL(/fake-flutterwave/), page.click('#pqPay')]);
      const tx = await page.textContent('#tx');
      FLW.verify[tx] = { id: 901, tx_ref: tx, status: 'cancelled', amount: 1380, currency: 'ZMW' };
      await page.goto(base + '/payment-return?status=cancelled&tx_ref=' + tx + '&transaction_id=901');
      await page.waitForFunction(() => /did not go through/.test((document.getElementById('prHead') || {}).textContent || ''), null, { timeout: 10000 });
      const cart = await page.evaluate(() => JSON.parse(localStorage.getItem('vbp_cart')).length);
      is(cart === 2, 'the customer is told it did not go through, and their cart is still there');
      await ctx.close();
    }

    console.log('\nTyping straight away');
    {
      /* The form used to put the cursor in the name box 60 ms after it
         opened, wherever the customer already was. Somebody quick (or a
         slow phone, where 60 ms is much longer) had their phone number
         typed into the name box. */
      const { ctx, page } = await open();
      await page.click('#cartBtn');
      await page.waitForSelector('#ctGo', { timeout: 15000 });
      await page.click('#ctGo');
      await page.waitForSelector('#od_phone', { timeout: 15000 });
      await page.focus('#od_phone');
      await page.keyboard.type('0977123456', { delay: 30 });
      await page.waitForTimeout(200);
      const v = await page.evaluate(() => ({ phone: document.getElementById('od_phone').value,
                                             name: document.getElementById('od_name').value }));
      is(v.phone === '0977123456' && v.name === '',
         'a customer who starts on their phone number at once keeps it in the phone box', JSON.stringify(v));
      await ctx.close();
    }

    console.log('\nThe price changing between the quote and Pay');
    {
      const { ctx, page } = await open();
      await checkout(page);
      await page.fill('#od_name', 'Mutale'); await page.fill('#od_phone', '0977000001');
      await page.fill('#od_email', 'm@example.com'); await page.fill('#od_address', 'Plot 7');
      await page.click('#odPay');
      await page.waitForSelector('.pq-total', { timeout: 15000 });
      const first = await page.textContent('#pqPay');
      const orders = DB.orders.length;
      POS[1].price = 350;                       // the scarf goes up at the till meanwhile
      await page.click('#pqPay');
      await page.waitForFunction(() => /changed/.test((document.getElementById('pqMsg') || {}).textContent || ''), null, { timeout: 15000 });
      const now = await page.evaluate(() => ({ btn: document.getElementById('pqPay').textContent,
        msg: document.getElementById('pqMsg').textContent, path: location.pathname,
        total: (document.querySelector('.pq-total') || {}).textContent || '' }));
      is(first === 'Pay K1,380' && now.btn === 'Pay K1,430' && /now K1,430/.test(now.msg) && now.path === '/' &&
         DB.orders.length === orders,
         'quoted K1,380, now K1,430: the new total is shown and explained, and nothing is charged or ordered yet', JSON.stringify(now));
      if (process.env.SHOT3) await page.screenshot({ path: process.env.SHOT3 });
      await Promise.all([page.waitForURL(/fake-flutterwave/, { timeout: 10000 }), page.click('#pqPay')]);
      const o = DB.orders[DB.orders.length - 1];
      is(o.total === 1430, 'pressing Pay on the new total goes ahead at the new total');
      POS[1].price = 300;
      await ctx.close();
    }

    console.log('\nOnly ever a web page (build 78)');
    {
      const { ctx, page } = await open();
      /* Whatever answers in place of the website's own function, a
         payment page that is not https:// is never followed. */
      await page.route('**/.netlify/functions/pay-start', r => r.fulfill({ status: 200, contentType: 'application/json',
        body: JSON.stringify({ link: 'javascript:window.__pwned=1', ref: 'VB-XXXXX', txRef: 'VB-XXXXX-0123456789', total: 1380 }) }));
      await checkout(page);
      await page.fill('#od_name', 'Chanda'); await page.fill('#od_phone', '0966000001');
      await page.fill('#od_email', 'c@example.com'); await page.fill('#od_address', 'Plot 5');
      await page.click('#odPay');
      await page.waitForSelector('.pq-total', { timeout: 15000 });
      const before = page.url();
      await page.click('#pqPay');
      await page.waitForFunction(() => /could not be opened/.test((document.querySelector('#orderBody') || document.body).textContent || ''),
        null, { timeout: 8000 }).catch(() => {});
      const after = await page.evaluate(() => ({ url: location.href, pwned: window.__pwned === 1,
        said: (document.querySelector('#orderBody') || document.body).textContent }));
      is(after.url === before && !after.pwned && /could not be opened/.test(after.said),
         'a javascript: address in its place is not followed: the customer is told the page could not be opened',
         JSON.stringify({ url: after.url, pwned: after.pwned }));
      await ctx.close();
    }

    console.log('\nCollecting instead');
    SETTINGS.payments.onlineMode = 'test';
    {
      const { ctx, page } = await open();
      SETTINGS.delivery = { payDelivery: true, standardFee: 80, pickupEnabled: true, deliveryEnabled: true };
      await checkout(page);
      const both = await page.$('input[name="odHow"][value="collection"]');
      if (both) {
        await both.check();
        await page.fill('#od_name', 'C'); await page.fill('#od_phone', '0955000000'); await page.fill('#od_email', 'c@e.com');
        await page.click('#odPay');
        await page.waitForSelector('.pq-total', { timeout: 15000 });
        const rows = await page.evaluate(() => Array.from(document.querySelectorAll('.pq-row')).map(r => r.textContent.replace(/\s+/g, ' ').trim()));
        is(!rows.some(r => /Delivery/.test(r)) && rows.some(r => /Total\s*K1,300/.test(r)), 'no delivery fee when collecting', JSON.stringify(rows));
      } else {
        ok('(this shop offers only one way to receive an order)');
      }
      await ctx.close();
    }
    console.log('\nDelivery priced by town and weight');
    SETTINGS.delivery = {
      payDelivery: true, feeMethod: 'zones', tierSmallMax: 5, tierMediumMax: 15,
      zone1Small: 11, zone1Medium: 12, zone1Large: 13, zone2Small: 21, zone2Medium: 22, zone2Large: 23,
      towns: [{ name: 'Lusaka', zone: 'zone1' }, { name: 'Kitwe', zone: 'zone2' }], missingWeight: 'block',
    };
    {
      const { ctx, page } = await open();
      await checkout(page);
      const opts = await page.evaluate(() => Array.from(document.querySelectorAll('#od_town option')).map(o => o.textContent));
      is(opts.join('|') === 'Choose your town|Lusaka|Kitwe|My town is not listed',
         'a town dropdown lists the shop\'s towns', opts.join('|'));
      await page.fill('#od_name', 'C'); await page.fill('#od_phone', '0955000001');
      await page.fill('#od_email', 'c@e.com'); await page.fill('#od_address', 'Plot 9');
      await press(page, '#odPay', /town/);
      const why = await page.evaluate(() => ({ msg: document.getElementById('odMsg').textContent,
        labels: Array.from(document.querySelectorAll('#orderBody label')).map(l => l.textContent),
        lead: (document.getElementById('pqLead') || {}).textContent || null }));
      is(/town/i.test(why.msg), 'the town must be chosen before paying', JSON.stringify(why));
      await page.selectOption('#od_town', 'Kitwe');
      await page.click('#odPay');
      await page.waitForSelector('.pq-total', { timeout: 15000 });
      const rows = await page.evaluate(() => Array.from(document.querySelectorAll('.pq-row')).map(r => r.textContent.replace(/\s+/g, ' ').trim()));
      is(rows.some(r => /Delivery to Kitwe · 5\.5 kg\s*K22/.test(r)) && rows.some(r => /Total\s*K1,322/.test(r)),
         'two satchels (2 kg) and a scarf (1.5 kg) to Kitwe: 5.5 kg, medium, zone 2 fee added', JSON.stringify(rows));
      if (process.env.SHOT2) await page.screenshot({ path: process.env.SHOT2 });
      await page.click('#pqBack');
      await page.waitForSelector('#od_town');
      await page.selectOption('#od_town', '__other');
      await page.fill('#od_name', 'C'); await page.fill('#od_phone', '0955000001');
      await page.fill('#od_email', 'c@e.com'); await page.fill('#od_address', 'Plot 9');
      await page.click('#odPay');
      await page.waitForFunction(() => /WhatsApp/.test((document.getElementById('pqLead') || {}).textContent || ''), null, { timeout: 15000 });
      const lead = await page.textContent('#pqLead');
      /* Build 88: the button says "Complete your order via WhatsApp", the
         owner's words on the payment screens (it said "Order on WhatsApp
         instead" before). */
      is(/collect in person, or order on WhatsApp/.test(lead) && /Complete your order via WhatsApp/.test(await page.textContent('#pqPay')),
         '"My town is not listed" is pointed to collection or WhatsApp, never charged a guess', lead);
      await ctx.close();
    }
  } catch (e) {
    fail('threw: ' + (e && e.stack || e));
  } finally {
    await browser.close();
    server.close();
  }
  console.log('\n' + (failures ? '  ✗ ' + failures + ' of ' + checks + ' checks FAILED'
                                : '  online payment in the browser: all ' + checks + ' checks passed'));
  process.exit(failures ? 1 : 0);
})();
