/* ===========================================================================
   THE PAGES WITH SUPABASE'S NEWER PUBLIC KEY -- build 95 (D12), in a browser

   config.js can hold Supabase's publishable key (sb_publishable_...) in
   place of the legacy anon key. Supabase reads the newer keys from the
   apikey header, and from a web address only for the live connection. So
   with the publishable key no page may put the key in an address: the
   visit counter's plain-text goodbye (a beacon, which cannot carry
   headers) steps aside, and the goodbye goes by its second way, a request
   with the key in its headers. With the legacy anon key nothing changes.

   The real index.html, app.js and analytics.js; the website's Supabase is
   this file, recording every request exactly as it arrived.
   =========================================================================== */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x ? '\n      ' + x : '')); } };

const PUB = 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH';
const ANON = ['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9', Buffer.from(JSON.stringify({ role: 'anon', ref: 'standin' })).toString('base64url'), 'c2ln'].join('.');
let KEY = PUB;
let RAW = [];

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/json' };
const CATALOGUE = [{ name: 'Silk Wrap Dress', sku: 'VB-DRS-001', category: 'Dresses', price: 1850, size: 'M', color: 'Emerald',
  material: 'Silk', available: true, lowStock: false, wasPrice: 0 }];

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (p === '/api/products') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ products: CATALOGUE, count: 1, generatedAt: new Date().toISOString(), version: 'test' }));
    }
    if (p.indexOf('/rest/v1/') === 0) {
      RAW.push({ path: p, method: req.method, inAddress: url.searchParams.get('apikey'), apikey: req.headers.apikey,
                 auth: req.headers.authorization, type: req.headers['content-type'] || '', body });
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' });
        return res.end();
      }
      res.writeHead(p === '/rest/v1/site_events' ? 201 : 204, { 'Access-Control-Allow-Origin': '*' });
      return res.end();
    }
    if (p === '/.netlify/functions/visit-where') { res.writeHead(204); return res.end(); }
    if (p === '/config.js') {
      res.writeHead(200, { 'Content-Type': TYPES['.js'] });
      return res.end('window.VBP_CONFIG={SUPABASE_URL:"http://127.0.0.1:' + server.address().port + '",SUPABASE_ANON_KEY:"' + KEY + '"};');
    }
    let file = path.join(ROOT, p);
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
});

/* A visitor as analytics.browser.cjs makes one: a real browser's name, and
   not announcing itself as driven. */
const REAL = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';

async function visitAndLeave(browser) {
  RAW = [];
  const ctx = await browser.newContext({ userAgent: REAL });
  ctx.setDefaultTimeout(8000);
  ctx.setDefaultNavigationTimeout(60000);
  await ctx.addInitScript(() => { Object.defineProperty(navigator, 'webdriver', { get: () => false }); });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const page = await ctx.newPage();
  await page.goto('http://127.0.0.1:' + server.address().port + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2200);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.goto('about:blank');
  await page.waitForTimeout(1200);
  await ctx.close();
  return RAW.filter((r) => r.method !== 'OPTIONS');
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch();
  try {
    console.log('\nThe publishable key in config.js');
    KEY = PUB;
    let got = await visitAndLeave(browser);
    const events = got.filter((r) => r.path === '/rest/v1/site_events');
    is(events.length >= 1 && events.every((r) => r.apikey === PUB && r.auth === 'Bearer ' + PUB),
       'the visit is recorded, the key on the apikey header (and as the bearer, as Supabase\'s own library sends it with nobody signed in)',
       JSON.stringify(got.map((r) => r.path + ' ' + (r.apikey ? 'header' : '') + (r.inAddress ? ' address' : ''))));
    is(got.length > 0 && got.every((r) => !r.inAddress), 'no request put the key in a web address', JSON.stringify(got.filter((r) => r.inAddress).map((r) => r.path)));
    is(!got.some((r) => r.path === '/rest/v1/rpc/site_bye'), 'the plain-text goodbye, which can only carry the key in its address, was not sent');
    const gone = got.filter((r) => r.path === '/rest/v1/rpc/site_gone');
    is(gone.length === 1 && gone[0].apikey === PUB && /"p_session"/.test(gone[0].body), 'the goodbye went by its second way, once, with the key in its headers',
       JSON.stringify(gone));

    console.log('\nThe legacy anon key: as before');
    KEY = ANON;
    got = await visitAndLeave(browser);
    const bye = got.filter((r) => r.path === '/rest/v1/rpc/site_bye');
    is(bye.length === 1 && bye[0].inAddress === ANON && /^text\/plain/.test(bye[0].type),
       'the plain-text goodbye goes as it always has, the key in its address', JSON.stringify(bye));
    is(got.some((r) => r.path === '/rest/v1/rpc/site_gone'), 'with the second way as well');
  } finally {
    await browser.close();
    server.close();
  }
  console.log(failures ? '\n  ✗ ' + failures + ' of ' + checks + ' checks FAILED' : '\n  the pages with the newer public key: all ' + checks + ' checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.log('  ✗ the test itself failed: ' + (e && e.stack || e)); process.exit(1); });
