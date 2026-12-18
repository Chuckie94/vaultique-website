/* ===========================================================================
   THE STOREFRONT'S REFRESH LETS NETLIFY'S CACHE ANSWER (build 96)

   Build 95's storefront asked for /api/products?at=<the time> on every
   refresh: an address nobody else asked for, so every refresh of every tab
   went past Netlify's cache to the function and on to the platform's
   database (WEBSITE-96-SCALE.md: 306 readings of the platform in twenty
   seconds for a thousand visitors). Driven here in a real browser, against
   a server that keeps copies the way products.js now tells Netlify to
   (two minutes; found by preview and since, and by no other parameter):

     - a pulse carrying the time of its change: every tab asks for the same
       ?since=<that time>; the first is answered by the function, the
       second by the kept copy, and both show the change;
     - the moment a socket opens, and a pulse with no time in it: an address
       of their own (?since=now<the time>), past the cache, as before;
     - opening the shop: one address for everybody in the same minute
       (?since=minute<n>), the kept copy for all but the first, with no
       request header asking a cache not to answer (build 95's opening sent
       Cache-Control: no-cache, which Netlify may or may not obey);
     - the timer and a connection coming back: the plain address, the kept
       copy, with no such header either.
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

let CATALOGUE = [
  { name: 'Silk Wrap Dress', sku: 'VB-DRS-001', category: 'Dresses', price: 1850, size: 'M', color: 'Emerald',
    material: 'Silk', available: true, lowStock: false, wasPrice: 0 },
  { name: 'Leather Tote Bag', sku: 'VB-BAG-003', category: 'Bags', price: 3200, size: '', color: 'Tan',
    material: 'Leather', available: true, lowStock: false, wasPrice: 0 },
];
const crypto = require('crypto');
const versionOf = list => crypto.createHash('sha1').update(JSON.stringify(list)).digest('hex').slice(0, 12);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
                '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/json' };

const SUPABASE_STUB = `
window.__pulse = { handlers: [], subscribed: 0 };
window.supabase = { createClient: function () { return {
  channel: function () { var ch = {
    on: function (_e, _f, fn) { window.__pulse.handlers.push(fn); return ch; },
    subscribe: function (cb) { window.__pulse.subscribed++; if (cb) setTimeout(function () { cb('SUBSCRIBED'); }, 0); return ch; } };
    return ch; },
  removeChannel: function () {} }; } };
`;

/* What the page asked for, and what answered it. */
const ASKED = [];
let RAN = 0;                                   // times "the function" ran
const KEPT = new Map();                        // the cache: key -> { until, body }
function keyOf(u) {
  const keep = [];
  for (const [k, v] of u.searchParams) if (k === 'preview' || k === 'since') keep.push(k + '=' + v);
  return u.pathname + '?' + keep.sort().join('&');
}

function serve() {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://x');
      const p = u.pathname;
      if (p === '/api/products') {
        const key = keyOf(u);
        const kept = KEPT.get(key);
        const hit = !!(kept && kept.until > Date.now());
        ASKED.push({ url: req.url, key, hit, cc: String(req.headers['cache-control'] || ''), pragma: String(req.headers.pragma || '') });
        let body;
        if (hit) body = kept.body;
        else {
          RAN++;
          body = JSON.stringify({ products: CATALOGUE, count: CATALOGUE.length, generatedAt: new Date().toISOString(), version: versionOf(CATALOGUE) });
          KEPT.set(key, { until: Date.now() + 120000, body });
        }
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });   // the browser keeps nothing; the "edge" above does
        return res.end(body);
      }
      if (p.indexOf('/rest/v1/') === 0) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end('[]'); }
      if (p === '/config.js') {
        res.writeHead(200, { 'Content-Type': TYPES['.js'] });
        return res.end('window.VBP_CONFIG={SUPABASE_URL:"http://127.0.0.1:' + server.address().port + '",SUPABASE_ANON_KEY:"test-anon-key"};');
      }
      if (p === '/__stub.js') { res.writeHead(200, { 'Content-Type': TYPES['.js'] }); return res.end(SUPABASE_STUB); }
      let file = path.join(ROOT, p);
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
      let html = null;
      if (file.endsWith('index.html')) {
        html = fs.readFileSync(file, 'utf8').replace('<script src="/config.js"></script>',
          '<script src="/config.js"></script>\n<script src="/__stub.js"></script>');
      }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
      res.end(html !== null ? html : fs.readFileSync(file));
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

const shown = page => page.evaluate(() => Array.from(document.querySelectorAll('.card')).map(e => (e.textContent || '').replace(/\s+/g, ' ').trim()).filter(Boolean));
const showing = (list, name) => list.some(t => t.indexOf(name) > -1);
const since = () => ASKED.length;
const askedFrom = n => ASKED.slice(n);
const noCacheHeader = a => !/no-cache|no-store|max-age=0/i.test(a.cc) && !/no-cache/i.test(a.pragma);

(async () => {
  const server = await serve();
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    /* Build 104: the two tabs open a few seconds apart, and must ask in the
       same minute. When the minute is about to turn (50 seconds or more
       past it), wait for the next one first, rather than fail on the turn. */
    const intoMinute = Date.now() % 60000;
    if (intoMinute >= 50000) await new Promise((r) => setTimeout(r, 60000 - intoMinute + 1000));
    const tab1 = await browser.newPage();
    await tab1.goto(base + '/shop', { waitUntil: 'networkidle' });
    await tab1.waitForTimeout(700);
    const tab2 = await browser.newPage();
    await tab2.goto(base + '/shop', { waitUntil: 'networkidle' });
    await tab2.waitForTimeout(700);

    console.log('\nOpening the shop: one address for everybody in the same minute');
    const opened = ASKED.filter(a => /^\/api\/products\?since=minute\d+$/.test(a.url));
    const minuteNow = Math.floor(Date.now() / 60000);
    is(opened.length === 2, 'each tab asks for /api/products?since=minute<n> as the shop opens', JSON.stringify(ASKED.map(a => a.url)));
    is(opened.length === 2 && opened[0].url === opened[1].url && Math.abs(Number(opened[0].url.split('minute')[1]) - minuteNow) <= 1,
       'the same address for both, the minute it is now');
    is(opened.length === 2 && !opened[0].hit && opened[1].hit, 'the first visitor\'s is answered by the function, the second\'s by the kept copy');
    is(opened.every(noCacheHeader), 'with no request header telling the cache not to answer (build 95 sent Cache-Control: no-cache)', JSON.stringify(opened));

    console.log('\nThe moment a socket opens: past the cache, as before');
    const opens = ASKED.filter(a => /since=now\d{10,}/.test(a.url));
    is(opens.length === 2 && opens.every(a => !a.hit), 'each tab asks once, at an address of its own (since=now<the time>), and the function answers', JSON.stringify(ASKED.map(a => a.url)));
    is(!ASKED.some(a => /[?&]at=/.test(a.url)), 'and ?at= is never asked for any more');

    console.log('\nA change, announced by a pulse with its time: one address for every tab');
    CATALOGUE = CATALOGUE.concat([{ name: 'Beaded Clutch', sku: 'VB-CLU-009', category: 'Bags', price: 950, size: '', color: 'Gold',
      material: 'Beadwork', available: true, lowStock: false, wasPrice: 0 }]);
    const stamp = '2026-12-03T16:00:00.123456+00:00';
    let n = since(), ran = RAN;
    const fire = (page, payload) => page.evaluate(pl => window.__pulse.handlers.forEach(fn => fn(pl)), payload);
    await fire(tab1, { eventType: 'UPDATE', new: { id: 1, pos_updated_at: stamp, revision: 7 } });
    await tab1.waitForTimeout(600);
    await fire(tab2, { eventType: 'UPDATE', new: { id: 1, pos_updated_at: stamp, revision: 7 } });
    await tab2.waitForTimeout(600);
    const pulsed = askedFrom(n);
    const want = '/api/products?since=' + encodeURIComponent(stamp);
    is(pulsed.length === 2 && pulsed.every(a => a.url === want), 'both tabs ask for ' + want, JSON.stringify(pulsed.map(a => a.url)));
    is(RAN - ran === 1 && pulsed[0] && !pulsed[0].hit && pulsed[1] && pulsed[1].hit,
       'the first is answered by the function, the second by the kept copy (the function ran once for two tabs)');
    is(pulsed.every(noCacheHeader), 'neither request tells a cache not to answer it', JSON.stringify(pulsed.map(a => a.cc + '|' + a.pragma)));
    is(showing(await shown(tab1), 'Beaded Clutch') && showing(await shown(tab2), 'Beaded Clutch'), 'and both tabs show the new piece');

    console.log('\nA pulse with no time in it is met as before: past the cache');
    CATALOGUE = CATALOGUE.filter(p => p.sku !== 'VB-BAG-003');
    n = since();
    await fire(tab1, { eventType: 'UPDATE' });
    await tab1.waitForTimeout(600);
    const bare = askedFrom(n);
    is(bare.length === 1 && /^\/api\/products\?since=now\d{10,}$/.test(bare[0].url) && !bare[0].hit,
       'an address of its own (since=now<the time>), answered by the function', JSON.stringify(bare));
    is(!showing(await shown(tab1), 'Leather Tote Bag'), 'and the change is on the page');

    console.log('\nThe safety net asks for the plain address, and is given the kept copy');
    n = since(); ran = RAN;
    await tab1.evaluate(() => window.dispatchEvent(new Event('online')));
    await tab1.waitForTimeout(600);
    await tab2.evaluate(() => window.dispatchEvent(new Event('online')));
    await tab2.waitForTimeout(600);
    const net = askedFrom(n);
    is(net.length === 2 && net.every(a => a.url === '/api/products'), 'the plain /api/products, from each tab', JSON.stringify(net));
    is(net.length === 2 && !net[0].hit && net[1].hit && RAN - ran === 1, 'the function answered the first, the kept copy the second');
    is(net.every(noCacheHeader), 'with no request header telling the cache not to answer', JSON.stringify(net));
  } finally {
    await browser.close();
    server.close();
  }
  console.log(failures ? ('\n' + checks + ' checks, ' + failures + ' failed') : ('\nthe refresh and the cache: all ' + checks + ' checks passed'));
  process.exit(failures ? 1 : 0);
})();
