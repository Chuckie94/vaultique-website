/* ===========================================================================
   PHOTOS AT THE SIZE THE SHOP SHOWS THEM — driven in a real browser (build 96)

   Settings > Shopping > "Photos at the size the shop shows them", off until
   it is switched on. With it on, a card asks Netlify's image service
   (/.netlify/images?url=<the photo>&w=600) for a photo kept in this
   website's Supabase Storage, instead of the whole photo. Checked here:

     - as delivered (the setting never saved, the website's default) and
       saved off: every card shows the original, exactly as before;
     - on, Netlify answering: the cards ask Netlify, 600 pixels wide, for the
       stored photos only; a photo from anywhere else is left alone;
     - on, Netlify refusing (netlify.toml's [images] line not filled in yet):
       every photo falls back to its original and is shown. A photo is never
       lost to the setting.

   And "Second photo only when pointed at" (also build 96, also off until
   switched on): a card's second photo, shown only while a mouse is over the
   card, fetched the first time a mouse comes over it instead of as the shop
   opens; on a phone, never. Off, it is fetched with the first, as before.

   Nothing here reaches the internet: the photos' addresses are answered by
   the browser's own route handler, which also counts who asked for what.
   =========================================================================== */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { chromium, devices } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
let checks = 0, failures = 0;
const ok = m => { checks++; console.log('  ✓ ' + m); };
const fail = (m, x) => { checks++; failures++; console.log('  ✗ ' + m + (x ? '\n      ' + x : '')); };
const is = (c, m, x) => c ? ok(m) : fail(m, x);

const STORE = 'https://abcdefghijklmnop.supabase.co/storage/v1/object/public/product-images/';
const ELSEWHERE = 'https://photos.example.org/look-book/';
const P = (over) => Object.assign({ name: 'Piece', sku: '', category: 'Bags', price: 500, size: '', color: '',
  material: '', available: true, lowStock: false, wasPrice: 0 }, over);
const CATALOGUE = [
  P({ name: 'Kudu Leather Satchel', sku: 'BG-KULE-BR-OS' }),
  P({ name: 'Kitenge Wrap Dress', sku: 'WF-KIWR-BK-S', category: 'Dresses' }),
];
const META = [
  { sku: 'BG-KULE-BR-OS', image_url: STORE + 'satchel.jpg', gallery: [STORE + 'satchel-2.jpg'] },
  { sku: 'WF-KIWR-BK-S', image_url: ELSEWHERE + 'wrap.jpg', gallery: [] },
];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
                '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/json' };
const SUPABASE_STUB = `
window.supabase = { createClient: function () {
  return { channel: function () { var ch = { on: function(){ return ch; }, subscribe: function(){ return ch; } }; return ch; },
           removeChannel: function () {} }; } };`;

/* undefined: never saved, the way every shop is the day build 96 goes live
   (its saved shopping settings predate both keys). The website's own
   defaults decide, and they must be off. */
let SETTING;                    // Settings > Shopping > photoSizes
let ON_POINT;                   // Settings > Shopping > secondPhotoOnPoint
let NETLIFY = 'answers';        // 'answers' | 'refuses'
const ASKED = { netlify: [], store: [], elsewhere: [] };

function serve() {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://x');
      const p = u.pathname;
      const json = (v) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };
      if (p === '/api/products') {
        return json({ products: CATALOGUE, count: CATALOGUE.length, generatedAt: new Date().toISOString(),
          version: crypto.createHash('sha1').update(JSON.stringify(CATALOGUE)).digest('hex').slice(0, 12) });
      }
      if (p === '/.netlify/images') {
        ASKED.netlify.push({ url: u.searchParams.get('url'), w: u.searchParams.get('w') });
        if (NETLIFY === 'refuses') { res.writeHead(400, { 'Content-Type': 'text/plain' }); return res.end('Remote image URL not allowed'); }
        res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(PNG);
      }
      if (p === '/rest/v1/product_meta') return json(META);
      if (p === '/rest/v1/site_settings' && u.searchParams.get('key') === 'eq.shopping') {
        const saved = { photoAutoSwipe: false };          // a shopping row saved before build 96
        if (SETTING !== undefined) saved.photoSizes = SETTING;
        if (ON_POINT !== undefined) saved.secondPhotoOnPoint = ON_POINT;
        return json([{ data: saved }]);
      }
      if (p.indexOf('/rest/v1/') === 0) return json([]);
      if (p === '/config.js') {
        res.writeHead(200, { 'Content-Type': TYPES['.js'] });
        return res.end('window.VBP_CONFIG={SUPABASE_URL:"http://127.0.0.1:' + server.address().port + '",SUPABASE_ANON_KEY:"test-anon-key"};');
      }
      if (p === '/__stub.js') { res.writeHead(200, { 'Content-Type': TYPES['.js'] }); return res.end(SUPABASE_STUB); }
      let file = path.join(ROOT, p);
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
      let html = null;
      if (file.endsWith('index.html')) {
        html = fs.readFileSync(file, 'utf8').replace('<script src="/config.js"></script>', '<script src="/config.js"></script>\n<script src="/__stub.js"></script>');
      }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
      res.end(html !== null ? html : fs.readFileSync(file));
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function openShop(browser, base, opts) {
  opts = opts || {};
  ASKED.netlify = []; ASKED.store = []; ASKED.elsewhere = [];
  const context = await browser.newContext(opts.phone ? Object.assign({}, devices['iPhone 13']) : {});
  /* The photos' own addresses, answered here: nothing goes out. */
  await context.route('https://abcdefghijklmnop.supabase.co/**', (route) => {
    ASKED.store.push(route.request().url());
    route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
  });
  await context.route('https://photos.example.org/**', (route) => {
    ASKED.elsewhere.push(route.request().url());
    route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
  });
  const page = await context.newPage();
  await page.goto(base + '/shop', { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  if (opts.before) opts.before.store = ASKED.store.slice();
  if (opts.hover) {
    /* The mouse comes over the piece's card: the one shown, as a visitor would. */
    const thumbs = await page.$$('.card');
    for (const c of thumbs) {
      const name = await c.evaluate((e) => (e.querySelector('h3, .name, .n') || e).textContent);
      if (name.indexOf(opts.hover) > -1 && await c.isVisible()) { await (await c.$('.thumb')).hover(); break; }
    }
    await page.waitForTimeout(900);
  }
  const cards = await page.evaluate(() => Array.from(document.querySelectorAll('.card')).map((c) => {
    const im = c.querySelector('img.primary'), s2 = c.querySelector('img.secondary');
    return { name: (c.querySelector('h3, .name, .n') || c).textContent.replace(/\s+/g, ' ').trim().slice(0, 40),
             src: im ? im.getAttribute('src') : null, loaded: im ? (im.complete && im.naturalWidth > 0) : false,
             second: s2 ? s2.getAttribute('src') : null };
  }));
  await context.close();
  return cards;
}
/* A piece can be on the page more than once (a section further down, its
   photo not fetched yet: loading="lazy"). The one read is the one shown. */
const cardOf = (cards, word) => cards.filter((c) => c.name.indexOf(word) > -1).sort((a, b) => (b.loaded ? 1 : 0) - (a.loaded ? 1 : 0))[0] || {};
const sized = (url) => '/.netlify/images?url=' + encodeURIComponent(url) + '&w=600';

(async () => {
  const server = await serve();
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    console.log('\nAs delivered, neither setting ever saved: every photo as before');
    let before = {};
    let cards = await openShop(browser, base, { before });
    let satchel = cardOf(cards, 'Satchel'), wrap = cardOf(cards, 'Wrap');
    is(!!satchel.name && !!wrap.name, 'both pieces are in the shop', JSON.stringify(cards));
    is(satchel.src === STORE + 'satchel.jpg' && satchel.loaded, 'the stored photo is asked for whole, from Supabase Storage', JSON.stringify(satchel));
    is(satchel.second === STORE + 'satchel-2.jpg' && before.store.indexOf(STORE + 'satchel-2.jpg') > -1,
       'and so is its second photo, as the shop opens, before any mouse is near it', JSON.stringify(before.store));
    is(wrap.src === ELSEWHERE + 'wrap.jpg', 'a photo kept anywhere else, as it was');
    is(ASKED.netlify.length === 0, 'Netlify\'s image service is never asked');

    console.log('\nThe setting saved off: the same');
    SETTING = false;
    cards = await openShop(browser, base);
    satchel = cardOf(cards, 'Satchel');
    is(satchel.src === STORE + 'satchel.jpg' && satchel.loaded && ASKED.netlify.length === 0,
       'the stored photo asked for whole, Netlify never asked', JSON.stringify(satchel));

    console.log('\nThe setting on, Netlify answering: the cards ask for 600 pixels');
    SETTING = true; NETLIFY = 'answers';
    cards = await openShop(browser, base);
    satchel = cardOf(cards, 'Satchel'); wrap = cardOf(cards, 'Wrap');
    is(satchel.src === sized(STORE + 'satchel.jpg') && satchel.loaded, 'the stored photo comes from /.netlify/images, 600 wide', JSON.stringify(satchel));
    is(satchel.second === sized(STORE + 'satchel-2.jpg'), 'and its second photo too');
    is(ASKED.store.length === 0, 'Supabase Storage is not asked for the whole photo at all (Netlify fetches it once, for everybody)', JSON.stringify(ASKED.store));
    is(ASKED.netlify.every((a) => a.w === '600' && a.url.indexOf(STORE) === 0), 'every request to Netlify is for a stored photo, 600 wide', JSON.stringify(ASKED.netlify));
    is(wrap.src === ELSEWHERE + 'wrap.jpg' && ASKED.elsewhere.length > 0, 'a photo kept anywhere else is still asked for directly, as before');

    console.log('\nThe setting on, Netlify refusing ([images] not filled in yet): the originals, shown');
    NETLIFY = 'refuses';
    cards = await openShop(browser, base);
    satchel = cardOf(cards, 'Satchel');
    is(ASKED.netlify.length > 0, 'Netlify is asked first');
    is(satchel.src === STORE + 'satchel.jpg' && satchel.loaded, 'and when it refuses, the card shows the original, loaded', JSON.stringify(satchel));
    is(ASKED.store.indexOf(STORE + 'satchel.jpg') > -1, 'fetched from Supabase Storage, as before the setting');

    console.log('\nThe second photo, its setting saved off: fetched with the first, as before');
    SETTING = false; ON_POINT = false; NETLIFY = 'answers';
    before = {};
    cards = await openShop(browser, base, { before });
    is(before.store.indexOf(STORE + 'satchel-2.jpg') > -1, 'the second photo is fetched as the shop opens, before any mouse is near it', JSON.stringify(before.store));

    console.log('\n"Second photo only when pointed at" on, a computer');
    ON_POINT = true;
    before = {};
    cards = await openShop(browser, base, { hover: 'Satchel', before });
    satchel = cardOf(cards, 'Satchel');
    is(before.store.indexOf(STORE + 'satchel.jpg') > -1 && before.store.indexOf(STORE + 'satchel-2.jpg') === -1,
       'as the shop opens: the first photo is fetched, the second is not', JSON.stringify(before.store));
    is(ASKED.store.indexOf(STORE + 'satchel-2.jpg') > -1 && satchel.second === STORE + 'satchel-2.jpg',
       'the mouse over the card: the second photo is fetched, and is the one the card shows on hover', JSON.stringify(satchel));
    is(ASKED.store.filter((u) => u === STORE + 'satchel-2.jpg').length === 1, 'fetched once');

    console.log('\nWith both settings on: the second photo, when pointed at, 600 wide');
    SETTING = true;
    cards = await openShop(browser, base, { hover: 'Satchel' });
    satchel = cardOf(cards, 'Satchel');
    is(satchel.second === sized(STORE + 'satchel-2.jpg') && ASKED.netlify.some((a) => a.url === STORE + 'satchel-2.jpg'),
       'asked of Netlify\'s image service, 600 pixels wide', JSON.stringify(satchel));

    console.log('\n"Second photo only when pointed at" on, a phone (no mouse)');
    SETTING = false;
    cards = await openShop(browser, base, { phone: true });
    satchel = cardOf(cards, 'Satchel');
    is(satchel.src === STORE + 'satchel.jpg' && satchel.loaded, 'the first photo is shown', JSON.stringify(satchel));
    is(ASKED.store.indexOf(STORE + 'satchel-2.jpg') === -1 && !satchel.second,
       'the second photo, which a phone never shows, is never fetched', JSON.stringify(ASKED.store));
  } finally {
    await browser.close();
    server.close();
  }
  console.log(failures ? ('\n' + checks + ' checks, ' + failures + ' failed') : ('\nphotos at the size shown: all ' + checks + ' checks passed'));
  process.exit(failures ? 1 : 0);
})();
