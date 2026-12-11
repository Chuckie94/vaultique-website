/* ===========================================================================
   ONE SIZE SOLD IS NOT THE PIECE SOLD — website 101, in a real browser

   THE SHOP OWNER: "during lenco sandbox payment testing, if one product was
   listed with different sizes and colors, selling one would prompt sold out.
   This is wrong, products should be sold out when they're completely done"

   Two things were wrong, and both are tried here against the real page and
   the real payment functions (netlify/functions/pay-*.js, products.js), which
   talk to stand-ins for the platform and this website's database:

   1. A payment made in Test mode held its piece for seven days, as a real
      one does until the till rings it up. The till never rings up a test, so
      the next person to add the dress (the card adds the first size and
      colour on the shelf, the one the test had bought) was told it had just
      sold out. Since 101 a Test-mode payment holds nothing; a Live one still
      holds exactly its own variation.

   2. The words. The checkout said "Kitenge Wrap Dress has just sold out"
      when one size of it had; a product page said "Currently sold out" on a
      sold-out size while the others were on the shelf, and a card said
      "Sold Out". Now each says which size or colour, and "sold out" alone
      only once every variation is.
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

/* The platform's pieces, as Product Setup splits them: one code and one
   count per size and colour. */
const piece = (sku, name, category, price, stock, color, size) =>
  ({ sku, name, category, price, stock, active: true, color, size });
const POS = [
  /* The owner's case: a dress in two colours and three sizes. Black L has
     sold out; one of each of the rest is on the shelf. */
  piece('KW-BK-S', 'Kitenge Wrap Dress', "Women's Fashion", 940, 1, 'Black', 'S'),
  piece('KW-BK-M', 'Kitenge Wrap Dress', "Women's Fashion", 940, 1, 'Black', 'M'),
  piece('KW-BK-L', 'Kitenge Wrap Dress', "Women's Fashion", 940, 0, 'Black', 'L'),
  piece('KW-RD-S', 'Kitenge Wrap Dress', "Women's Fashion", 940, 1, 'Red', 'S'),
  piece('KW-RD-M', 'Kitenge Wrap Dress', "Women's Fashion", 940, 1, 'Red', 'M'),
  piece('KW-RD-L', 'Kitenge Wrap Dress', "Women's Fashion", 940, 1, 'Red', 'L'),
  /* Colours only. */
  piece('LT-BK', 'Leather Tote', 'Bags', 1200, 0, 'Black', ''),
  piece('LT-TN', 'Leather Tote', 'Bags', 1200, 2, 'Tan', ''),
  /* Sizes only. */
  piece('WS-38', 'Woven Sandal', 'Shoes', 450, 0, '', '38'),
  piece('WS-40', 'Woven Sandal', 'Shoes', 450, 3, '', '40'),
  /* Sizes and colours, but what is left is only another colour: the words
     must not offer "other sizes" that are not there. */
  piece('SK-GR-M', 'Silk Kaftan', "Women's Fashion", 1500, 0, 'Green', 'M'),
  piece('SK-GR-L', 'Silk Kaftan', "Women's Fashion", 1500, 0, 'Green', 'L'),
  piece('SK-GD-M', 'Silk Kaftan', "Women's Fashion", 1500, 2, 'Gold', 'M'),
  /* Every variation sold out: this one IS sold out. */
  piece('BW-S', 'Batik Wrap', "Women's Fashion", 700, 0, 'Blue', 'S'),
  piece('BW-M', 'Batik Wrap', "Women's Fashion", 700, 0, 'Blue', 'M'),
  /* A piece that comes one way only, sold out, and one on the shelf. */
  piece('BC-1', 'Beaded Clutch', 'Bags', 600, 0, 'Gold', ''),
  piece('KS-1', 'Kudu Satchel', 'Bags', 3200, 1, 'Brown', 'One size'),
  /* Sizes the shop wrote with the word already in them. */
  piece('LS-6', 'Linen Shirt', 'Shirts', 380, 1, 'White', 'Size 6'),
  piece('LS-8', 'Linen Shirt', 'Shirts', 380, 1, 'White', 'Size 8'),
  /* The same belt entered twice (two consignors' Brown L), one sold, and a
     Black L listed between them. */
  piece('HB-BR-1', 'Heritage Belt', 'Accessories', 290, 0, 'Brown', 'L'),
  piece('HB-BK', 'Heritage Belt', 'Accessories', 290, 1, 'Black', 'L'),
  piece('HB-BR-2', 'Heritage Belt', 'Accessories', 290, 1, 'Brown', 'L'),
];
const SETTINGS = {
  general: { businessName: 'Vaultique', currency: 'ZMW' },
  payments: { onlineEnabled: true, onlineMode: 'test', onlineCard: true, onlineMobile: true, flwEnabled: true },
  delivery: { payDelivery: true, standardFee: 80 },
  shopping: { requireName: true, requirePhone: true, requireEmail: false, requireAddress: false },
  contact: { orderNumber: '260970000000', whatsapp: '260970000000' },
};
const DB = { orders: [], order_items: [], payments: [] };
let seq = 0;

/* A paid online order, as pay-start and the payment's return leave one. */
function paidOrder(mode, items) {
  const id = 'ord-' + (++seq);
  DB.orders.push({ id, ref: 'VB-T' + seq, status: 'pending', payment_method: 'online',
    payment_status: 'paid', pay_mode: mode, created_at: new Date().toISOString() });
  items.forEach(([sku, qty]) => DB.order_items.push({ order_id: id, sku, qty, name: 'Kitenge Wrap Dress' }));
  return DB.orders[DB.orders.length - 1];
}

const read = req => new Promise(r => { let d = ''; req.on('data', c => d += c); req.on('end', () => r(d)); });
function filters(q) {
  const out = [];
  for (const [k, v] of new URLSearchParams(q)) {
    if (['select', 'order', 'limit', 'on_conflict'].includes(k)) continue;
    const m = /^(eq|neq|in|gt|lt|is)\.(.*)$/.exec(v); if (m) out.push([k, m[1], m[2]]);
  }
  return out;
}
function matches(row, fs2) {
  return fs2.every(([k, op, v]) => {
    const x = row[k] == null ? '' : String(row[k]);
    if (op === 'eq') return x === v; if (op === 'neq') return x !== v;
    if (op === 'gt') return x > v; if (op === 'lt') return x < v;
    if (op === 'is') return v === 'null' ? row[k] == null : x === v;
    return v.replace(/^\(|\)$/g, '').split(',').map(s => decodeURIComponent(s.replace(/^"|"$/g, ''))).includes(x);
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
    const r = await FN[name]({ httpMethod: req.method, body, headers: req.headers,
                               queryStringParameters: Object.fromEntries(u.searchParams) });
    res.writeHead(r.statusCode, r.headers || {}); return res.end(r.body || '');
  }
  if (p === '/api/products') {
    const r = await FN.products({ queryStringParameters: {}, headers: {} });
    res.writeHead(r.statusCode, r.headers); return res.end(r.body);
  }
  if (p === '/pos/rest/v1/app_state') return send(200, [{ id: 100, state: { products: POS } }]);
  if (p.startsWith('/pos/')) return send(404, { message: 'not here' });     // no door: the fallback, as payments.browser.cjs
  if (p === '/web/rest/v1/site_settings') {
    const key = (u.searchParams.get('key') || '').replace('eq.', '');
    return send(200, SETTINGS[key] ? [{ data: SETTINGS[key] }] : []);
  }
  if (p === '/web/rest/v1/rpc/pay_expire_stale') return send(204);
  if (p === '/web/rest/v1/rpc/preview_ok') return send(200, JSON.parse(body || '{}').p_key === 'shop-preview');
  const t = /^\/web\/rest\/v1\/(orders|order_items|payments)$/.exec(p);
  if (t && service) {
    const table = DB[t[1]], fs2 = filters(u.search.slice(1));
    if (req.method === 'GET') return send(200, table.filter(r => matches(r, fs2)));
    return send(201, []);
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
  require(path.join(F, 'send-email'))._internals.sendMail = async () => {};
  FN = {
    'pay-quote': require(path.join(F, 'pay-quote')).handler,
    'pay-start': require(path.join(F, 'pay-start')).handler,
    'pay-status': require(path.join(F, 'pay-status')).handler,
    'place-order': require(path.join(F, 'place-order')).handler,
    products: require(path.join(F, 'products')).handler,
  };
  const browser = await chromium.launch();
  const errors = [];

  /* A fresh visitor each time, with what they had saved: a cart, a wishlist. */
  async function open(at, saved) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript((s) => {
      if (sessionStorage.getItem('seeded')) return;
      if (s.cart) localStorage.setItem('vbp_cart', JSON.stringify(s.cart));
      if (s.wish) localStorage.setItem('vbp_wishlist', JSON.stringify(s.wish));
      sessionStorage.setItem('seeded', '1');
    }, saved || {});
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(String(e.message || e)));
    await page.goto(base + at, { waitUntil: 'domcontentloaded' });
    return { ctx, page };
  }
  const availLine = page => page.evaluate(() =>
    ((document.querySelector('#view-detail .avail-line') || {}).textContent || '').replace(/\s+/g, ' ').trim());
  async function productPage(page, sku) {
    await page.waitForFunction(s => document.querySelector('#view-detail .avail-line') &&
      new RegExp(s).test(location.href), sku, { timeout: 15000 }).catch(() => {});
  }
  /* A chip pressed as a shopper presses it, matched on its whole text:
     ":has-text('L')" would also find "Black". */
  async function pick(page, label, value) {
    const hit = await page.evaluate(([l, v]) => {
      const b = Array.from(document.querySelectorAll('#view-detail .opt-block'))
        .filter(x => ((x.querySelector('.lbl') || {}).textContent || '').trim() === l)[0];
      const c = b && Array.from(b.querySelectorAll('.opt-chip.opt-pick')).filter(x => (x.textContent || '').trim() === v)[0];
      if (!c) return false;
      c.click(); return true;
    }, [label, value]);
    if (hit) await page.waitForFunction(([l, v]) => {
      const b = Array.from(document.querySelectorAll('#view-detail .opt-block'))
        .filter(x => ((x.querySelector('.lbl') || {}).textContent || '').trim() === l)[0];
      const on = b && b.querySelector('.opt-chip.on');
      return !!on && on.textContent.trim() === v;
    }, [label, value], { timeout: 10000 }).catch(() => {});
    return hit;
  }

  try {
    console.log('\nThe shelf');
    {
      const { ctx, page } = await open('/#/shop');
      await page.waitForSelector('#grid .card', { state: 'attached', timeout: 15000 }).catch(() => {});
      const cards = await page.evaluate(() => Array.from(document.querySelectorAll('#grid .card')).map(c => ({
        name: ((c.querySelector('.n') || {}).textContent || '').trim(),
        badge: ((c.querySelector('.badges .tag:last-child') || {}).textContent || '').trim(),
        cart: (c.querySelector('[data-cart-sku]') || { getAttribute: () => '' }).getAttribute('data-cart-sku')
      })));
      const dress = cards.filter(c => c.name === 'Kitenge Wrap Dress');
      is(dress.length === 1 && !/sold out/i.test(dress[0].badge) && /^KW-/.test(dress[0].cart || ''),
         'the dress is one card, on the shelf, though its Black L has sold out', JSON.stringify(dress));
      const batik = cards.filter(c => c.name === 'Batik Wrap');
      is(batik.length === 1 && batik[0].badge === 'Sold Out',
         'a piece whose every variation is gone says "Sold Out", as before', JSON.stringify(batik));
      await ctx.close();
    }

    console.log('\nA product page, on a size or colour that has sold out');
    {
      const { ctx, page } = await open('/#/product/KW-BK-S');
      await productPage(page, 'KW-BK-S');
      is(/^In stock/.test(await availLine(page)), 'the Black S is in stock', await availLine(page));
      await pick(page, 'Size', 'L');
      const said = await availLine(page);
      is(said === 'Sold out in Black, size L. Other sizes and colours are in stock.',
         'pressing L on the black: "Sold out in Black, size L. Other sizes and colours are in stock."', said);
      is(!/Currently sold out/.test(said), 'not "Currently sold out", which read as the whole dress');
      await ctx.close();
    }
    {
      const { ctx, page } = await open('/#/product/LT-TN');
      await productPage(page, 'LT-TN');
      await pick(page, 'Colour', 'Black');
      const said = await availLine(page);
      is(said === 'Sold out in Black. Other colours are in stock.',
         'a tote in colours only: "Sold out in Black. Other colours are in stock."', said);
      await ctx.close();
    }
    {
      const { ctx, page } = await open('/#/product/WS-40');
      await productPage(page, 'WS-40');
      await pick(page, 'Size', '38');
      const said = await availLine(page);
      is(said === 'Sold out in size 38. Other sizes are in stock.',
         'a sandal in sizes only: "Sold out in size 38. Other sizes are in stock."', said);
      await ctx.close();
    }
    {
      const { ctx, page } = await open('/#/product/SK-GD-M');
      await productPage(page, 'SK-GD-M');
      await pick(page, 'Colour', 'Green');
      const said = await availLine(page);
      is(said === 'Sold out in Green, size M. Other colours are in stock.',
         'only another colour left: "Other colours are in stock", not sizes that are not there', said);
      await ctx.close();
    }
    {
      const { ctx, page } = await open('/#/product/BW-S');
      await productPage(page, 'BW-S');
      is(await availLine(page) === 'Currently sold out',
         'every variation gone: "Currently sold out", as before', await availLine(page));
      await ctx.close();
    }
    {
      const { ctx, page } = await open('/#/product/BC-1');
      await productPage(page, 'BC-1');
      is(await availLine(page) === 'Currently sold out',
         'a piece that comes one way only: "Currently sold out", as before', await availLine(page));
      await ctx.close();
    }

    console.log('\nThe same size and colour entered twice');
    {
      const { ctx, page } = await open('/#/product/HB-BR-1');
      await page.waitForFunction(() => /HB-BR-2|HB-BK/.test(location.href) &&
        document.querySelector('#view-detail .avail-line'), null, { timeout: 15000 }).catch(() => {});
      const at = await page.evaluate(() => location.href);
      is(/HB-BR-2/.test(at), 'a link to the sold Brown L opens the other Brown L, not the Black', at);
      await page.goto(base + '/#/product/HB-BK', { waitUntil: 'domcontentloaded' });
      await productPage(page, 'HB-BK');
      await pick(page, 'Colour', 'Brown');
      await page.waitForFunction(() => /HB-BR-/.test(location.href), null, { timeout: 10000 }).catch(() => {});
      const v = { at: await page.evaluate(() => location.href), said: await availLine(page) };
      is(/HB-BR-2/.test(v.at) && /^In stock/.test(v.said),
         'and pressing Brown on the black one opens the Brown L that is on the shelf', JSON.stringify(v));
      await ctx.close();
    }

    console.log('\nThe wishlist: badges and the quick view');
    {
      const wish = ['KW-BK-L', 'LT-BK', 'WS-38', 'SK-GR-M', 'BW-S', 'BC-1', 'HB-BR-1'];
      const { ctx, page } = await open('/#/wishlist', { wish });
      await page.waitForFunction(() => document.querySelectorAll('#grid .card').length >= 7, null, { timeout: 15000 }).catch(() => {});
      const badges = await page.evaluate(() => {
        const out = {};
        Array.from(document.querySelectorAll('#grid .card')).forEach(c => {
          out[((c.querySelector('.n') || {}).textContent || '').trim()] =
            ((c.querySelector('.badges .tag:last-child') || {}).textContent || '').trim();
        });
        return out;
      });
      is(badges['Kitenge Wrap Dress'] === 'Size Sold Out',
         'the Black L dress: "Size Sold Out" (the black is on the shelf in other sizes)', JSON.stringify(badges));
      is(badges['Leather Tote'] === 'Colour Sold Out', 'the black tote: "Colour Sold Out"', badges['Leather Tote']);
      is(badges['Woven Sandal'] === 'Size Sold Out', 'the size 38 sandal: "Size Sold Out"', badges['Woven Sandal']);
      is(badges['Silk Kaftan'] === 'Colour Sold Out', 'the green kaftan, with only gold left: "Colour Sold Out"', badges['Silk Kaftan']);
      is(badges['Batik Wrap'] === 'Sold Out' && badges['Beaded Clutch'] === 'Sold Out',
         'and "Sold Out" only where every variation is gone', JSON.stringify([badges['Batik Wrap'], badges['Beaded Clutch']]));
      is(badges['Heritage Belt'] === 'Another In Stock', 'the sold Brown L belt, with its twin on the shelf: "Another In Stock"', badges['Heritage Belt']);

      const quick = async (name) => {
        await page.evaluate(n => {
          const c = Array.from(document.querySelectorAll('#grid .card'))
            .filter(x => ((x.querySelector('.n') || {}).textContent || '').trim() === n)[0];
          if (c) c.querySelector('.quick').click();
        }, name);
        await page.waitForFunction(n => document.querySelector('#qv.open') &&
          ((document.querySelector('#qvBody h3') || {}).textContent || '').trim() === n, name, { timeout: 10000 }).catch(() => {});
        const text = await page.evaluate(() => ((document.querySelector('#qvBody .meta') || {}).textContent || '').replace(/\s+/g, ' ').trim());
        await page.evaluate(() => { const b = document.querySelector('#qvBody .qv-close'); if (b) b.click(); });
        return text;
      };
      const q1 = await quick('Kitenge Wrap Dress');
      is(/Sold out in Black, size L\. Other sizes and colours are in stock\.$/.test(q1),
         'the quick view says the same as the page', q1);
      const q2 = await quick('Batik Wrap');
      is(/Sold out$/.test(q2) && !/Sold out in/.test(q2), 'and plain "Sold out" for the wrap that is all gone', q2);
      const q3 = await quick('Heritage Belt');
      is(/This one has sold out\. Another just like it is in stock\.$/.test(q3),
         'and for the belt: "This one has sold out. Another just like it is in stock."', q3);
      await ctx.close();
    }

    console.log('\nThe cart says which one');
    {
      const cart = [{ sku: 'KW-RD-M', qty: 1 }, { sku: 'WS-40', qty: 1 }, { sku: 'LT-TN', qty: 1 }, { sku: 'KS-1', qty: 1 }, { sku: 'LS-8', qty: 1 }];
      const { ctx, page } = await open('/#/shop', { cart });
      await page.waitForSelector('#grid .card', { state: 'attached', timeout: 15000 }).catch(() => {});
      await page.click('#cartBtn');
      await page.waitForFunction(() => document.querySelectorAll('.cart-line').length >= 5, null, { timeout: 15000 }).catch(() => {});
      const lines = await page.evaluate(() => {
        const out = {};
        Array.from(document.querySelectorAll('.cart-line')).forEach(l => {
          out[l.getAttribute('data-sku')] = {
            v: ((l.querySelector('.cart-var') || {}).textContent || '').trim(),
            rm: (l.querySelector('.cart-rm') || { getAttribute: () => '' }).getAttribute('aria-label')
          };
        });
        return out;
      });
      is(lines['KW-RD-M'] && lines['KW-RD-M'].v === 'Red, size M', 'the dress line reads "Red, size M"', JSON.stringify(lines['KW-RD-M']));
      is(lines['WS-40'] && lines['WS-40'].v === 'Size 40', 'the sandal "Size 40"', JSON.stringify(lines['WS-40']));
      is(lines['LT-TN'] && lines['LT-TN'].v === 'Tan', 'the tote "Tan"', JSON.stringify(lines['LT-TN']));
      is(lines['LS-8'] && lines['LS-8'].v === 'Size 8', 'a size written "Size 8" stays "Size 8", not "Size size 8"', JSON.stringify(lines['LS-8']));
      is(lines['KS-1'] && lines['KS-1'].v === '', 'and a piece that comes one way only gains nothing', JSON.stringify(lines['KS-1']));
      is(lines['KW-RD-M'] && lines['KW-RD-M'].rm === 'Remove Kitenge Wrap Dress, Red, size M from your cart',
         'a screen reader hears which one its buttons are for', lines['KW-RD-M'] && lines['KW-RD-M'].rm);
      await ctx.close();
    }

    console.log('\nThe owner\'s case: paying, after a payment for the Black S');
    async function payScreen(cart) {
      const { ctx, page } = await open('/?preview=shop-preview', { cart });
      await page.waitForSelector('.card', { state: 'attached', timeout: 15000 }).catch(() => {});
      await page.click('#cartBtn');
      await page.waitForSelector('#ctGo', { timeout: 15000 });
      await page.click('#ctGo');
      await page.waitForSelector('#odPay', { timeout: 15000 });
      if (await page.$('#od_consent')) await page.check('#od_consent');
      await page.fill('#od_name', 'Chanda');
      await page.fill('#od_phone', '0977123456');
      await page.fill('#od_email', 'chanda@example.com');
      if (await page.$('#od_address')) await page.fill('#od_address', 'Plot 5, Lusaka');
      await page.click('#odPay');
      await page.waitForFunction(() => !!document.querySelector('.pq-total') || !!document.querySelector('#pqLead.err'),
        null, { timeout: 15000 }).catch(() => {});
      const v = await page.evaluate(() => ({
        total: !!document.querySelector('.pq-total'),
        refused: !!document.querySelector('#pqLead.err'),
        lead: ((document.getElementById('pqLead') || {}).textContent || '').trim(),
        rows: Array.from(document.querySelectorAll('.pq-row')).map(r => r.textContent.replace(/\s+/g, ' ').trim())
      }));
      await ctx.close();
      return v;
    }
    const order = paidOrder('test', [['KW-BK-S', 1]]);
    let v = await payScreen([{ sku: 'KW-BK-S', qty: 1 }]);
    is(v.total && !v.refused,
       'paid for in Test mode, the Black S can be bought again: a test payment holds nothing', JSON.stringify(v));
    is(v.rows.some(r => /^Kitenge Wrap Dress \(Black, size S\) × 1(?!\d)/.test(r)),
       'and the summary names it: "Kitenge Wrap Dress (Black, size S) × 1"', JSON.stringify(v.rows));

    order.pay_mode = 'live';
    v = await payScreen([{ sku: 'KW-BK-S', qty: 1 }]);
    is(v.refused && v.lead === 'Kitenge Wrap Dress (Black, size S) has just sold out.',
       'paid for in Live mode, it is held, and the refusal names the size and colour', JSON.stringify(v));
    v = await payScreen([{ sku: 'KW-RD-M', qty: 1 }]);
    is(v.total && !v.refused, 'while the Red M of the same dress can still be paid for', JSON.stringify(v));

    is(errors.length === 0, 'with no errors on any page' + (errors.length ? ': ' + errors[0] : ''));
  } catch (e) {
    fail('threw: ' + (e && e.stack || e));
  } finally {
    await browser.close();
    server.close();
  }

  console.log('\n' + (failures ? '  ✗ ' + failures + ' of ' + checks + ' checks FAILED'
                                : '  one size sold is not the piece sold: all ' + checks + ' checks passed'));
  process.exit(failures ? 1 : 0);
})();
