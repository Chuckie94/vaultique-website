/* ===========================================================================
   ANALYTICS ON A BUSY DAY -- driven in a real browser (build 96)

   The Analytics page is told of every visitor's heartbeat by Realtime: about
   one message a second for every ten people on the site. Supabase publishes
   a limit of 100 a second for the whole project on its Free plan (500 on
   Pro), and disconnects past it, the storefront's live updates included.

     - WATCHING, always: from twenty changes a second, the page says how many
       Realtime is delivering to it, and what the plan allows;
     - COUNTING, past the number in Settings > General > Busy days (0, as
       delivered, is never): the page lets go of Realtime and asks
       site_live() every fifteen seconds; below four fifths of the number it
       is told of every visit again.

   The real assets/admin/analytics.js, with the database and Realtime
   scripted (the same stand-in as analytics-live.browser.cjs).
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

const PAGE = `<!DOCTYPE html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="/assets/admin/admin.css"></head><body>
<div class="wrap"><div id="host"></div></div>
<script src="/assets/formats.js"></script>
<script src="/assets/admin/registry.js"></script>
<script>
window.PLAN = window.PLAN || {};
function answer(spec) {
  return new Promise(function (res) { setTimeout(function () {
    if (spec && spec.error) res({ data: null, error: { message: spec.error, code: spec.code } });
    else res({ data: spec ? spec.data : null, count: spec ? spec.count : null, error: null });
  }, 5); });
}
window.__heard = {};
window.__asked = 0;
window.__rpc = {};
window.__channels = [];
window.__chanState = window.__chanState || {};
window.__sb = {
  rpc: function (name) {
    window.__rpc[name] = (window.__rpc[name] || 0) + 1;
    if (name === 'site_stats') window.__asked++;
    return answer(window.PLAN['rpc:' + name]);
  },
  channel: function (name) {
    window.__channels.push(name);
    var ch = {
      on: function (kind, filter, fn) { window.__heard[filter.table] = fn; return ch; },
      subscribe: function (cb) {
        setTimeout(function () { cb && cb(window.__chanState[name] || 'SUBSCRIBED'); }, 5);
        return ch;
      }
    };
    return ch;
  },
  removeChannel: function () { window.__removed = (window.__removed || 0) + 1; },
  from: function () { var b = { select: function () { return b; }, eq: function () { return b; },
    gte: function () { return b; }, lte: function () { return b; }, order: function () { return b; },
    limit: function () { return b; }, then: function (a, c) { return answer({ data: [] }).then(a, c); } }; return b; }
};
window.__store = { load: function (k) { return Promise.resolve((window.PLAN['settings:' + k] || {}).data || {}); } };
</script>
<script src="/assets/admin/analytics.js"></script>
</body></html>`;

const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  if (p === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(PAGE); }
  const f = path.join(ROOT, p);
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(''); }
  res.writeHead(200, { 'Content-Type': p.endsWith('.css') ? 'text/css' : 'text/javascript' });
  res.end(fs.readFileSync(f));
});


const stats = n => ({ data: { visits: n, visitors: n, page_views: n * 2, product_views: n - 1,
  add_to_cart: 0, checkout_starts: 0, orders: 0, sales: 0, currency: 'ZMW' } });

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch();
  const errors = [];
  async function open(plan) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 1400 } });
    page.on('pageerror', e => errors.push(String(e.message || e)));
    await page.route(/cdnjs\.cloudflare\.com|tile\.openstreetmap\.org/, route => route.abort());
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    await page.evaluate((p) => {
      window.PLAN = p;
      window.VBP_ADMIN.pages.analytics.render(document.getElementById('host'), { sb: window.__sb, store: window.__store });
    }, plan);
    await page.waitForTimeout(600);
    return page;
  }
  /* n visitors' heartbeats, all within a second, as Realtime delivers them. */
  const beats = (page, from, n) => page.evaluate(([a, b]) => {
    for (let i = a; i < a + b; i++) window.__heard.site_presence({ eventType: 'UPDATE', new: { session: 's' + i } });
  }, [from, n]);
  const said = page => page.evaluate(() => ({
    here: (document.querySelector('.an-live') || {}).textContent || '',
    rate: (document.querySelector('.an-rate') || {}).textContent || '',
    rateShown: !!document.querySelector('.an-rate') && !document.querySelector('.an-rate').classList.contains('hide'),
    live: window.__rpc.site_live || 0, hereAsked: window.__rpc.site_here || 0,
    removed: window.__removed || 0, channels: window.__channels.slice(),
  }));

  try {
    console.log('\nAs delivered (Busy days 0): told of every visit, and the cost said');
    let page = await open({ 'rpc:site_stats': stats(5), 'rpc:site_here': { data: [] }, 'settings:general': { data: { timezone: 'Africa/Lusaka' } } });
    await beats(page, 1, 300);
    await page.waitForTimeout(1300);
    let s = await said(page);
    is(/300 people here now/.test(s.here), 'three hundred heartbeats: 300 people here now', s.here);
    is(s.rateShown && /about 30 changes a second/.test(s.rate) && /100 a second for the whole project on its Free plan \(500 on Pro\)/.test(s.rate),
       'and it says Realtime is delivering about 30 changes a second, against the plan\'s 100', s.rate);
    is(s.live === 0 && s.removed === 0, 'it never stops being told, with Busy days at 0', JSON.stringify(s));
    await page.close();

    console.log('\nQuiet: nothing said');
    page = await open({ 'rpc:site_stats': stats(5), 'rpc:site_here': { data: [] } });
    await beats(page, 1, 12);
    await page.waitForTimeout(1300);
    s = await said(page);
    is(/12 people here now/.test(s.here) && !s.rateShown, 'twelve people: the count, and no word about Realtime', JSON.stringify(s));
    await page.close();

    console.log('\nBusy days at 100: past it, counted every fifteen seconds');
    page = await open({ 'rpc:site_stats': stats(5), 'rpc:site_here': { data: [] }, 'rpc:site_live': { data: 150 },
                        'settings:general': { data: { timezone: 'Africa/Lusaka', liveCountAbove: 100 } } });
    await beats(page, 1, 90);
    await page.waitForTimeout(1300);
    s = await said(page);
    is(/90 people here now/.test(s.here) && s.live === 0 && s.removed === 0, 'ninety: still told of every visit', JSON.stringify(s));
    await beats(page, 91, 60);
    await page.waitForTimeout(1500);
    s = await said(page);
    is(s.removed === 2, 'a hundred and fifty: it lets go of both Realtime channels', JSON.stringify(s));
    is(s.live >= 1 && /150 people here now, counted every 15 seconds/.test(s.here), 'and shows site_live()\'s number, saying it is counted every 15 seconds', s.here);
    is(!s.rateShown, 'with no word about Realtime, which it is no longer using');
    const before = s.live;
    await page.evaluate(() => { window.PLAN['rpc:site_live'] = { data: 120 }; });
    await page.waitForTimeout(15600);
    s = await said(page);
    is(s.live === before + 1 && /120 people here now, counted every 15 seconds/.test(s.here),
       'fifteen seconds later it asks again (120: still above four fifths of 100)', JSON.stringify(s));
    await page.evaluate(() => { window.PLAN['rpc:site_live'] = { data: 70 }; });
    const channelsBefore = s.channels.length, hereBefore = s.hereAsked;
    await page.waitForTimeout(15600);
    s = await said(page);
    is(s.channels.length === channelsBefore + 2 && s.hereAsked === hereBefore + 1,
       'seventy (below 80): it is told of every visit again, both channels back, and who is here asked afresh', JSON.stringify(s));
    const liveAfter = s.live;
    await page.waitForTimeout(15600);
    s = await said(page);
    is(s.live === liveAfter, 'and it has stopped counting on the timer', JSON.stringify(s));
    await page.close();

    is(errors.length === 0, 'no errors on the page', errors.join(' | '));
  } finally {
    await browser.close();
    server.close();
  }
  console.log(failures ? ('\n' + checks + ' checks, ' + failures + ' failed') : ('\nanalytics on a busy day: all ' + checks + ' checks passed'));
  process.exit(failures ? 1 : 0);
})();
