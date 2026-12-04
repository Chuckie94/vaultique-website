/* ===========================================================================
   WHAT NETLIFY MAY KEEP OF THE PRODUCT LIST, AND HOW IT FINDS IT (build 96)

   products.js tells Netlify's cache, on every answer, two things: whether to
   keep it (Netlify-CDN-Cache-Control, which Netlify reads before
   Cache-Control) and which parameters find a kept copy (Netlify-Vary). The
   load test showed both matter (WEBSITE-96-SCALE.md):

     - an answer that said no-store in Cache-Control alone would still be
       kept by Netlify for two minutes, for every location, once
       Netlify-CDN-Cache-Control is on the answer: the shop shut, the
       catalogue unreadable;
     - an answer that did not name the parameters sent the next requests
       back to the whole query string (the load test's first 429 did that).

   Each of the function's answers is driven here, and read with the same
   rule the load test's stand-in for the cache uses (tests/load/cdn.cjs).
   =========================================================================== */
const path = require('path');
const { keepFor, keyFor, header } = require('./load/cdn.cjs');

let checks = 0, failures = 0;
const ok = (m) => { checks++; console.log('  ✓ ' + m); };
const fail = (m, x) => { checks++; failures++; console.log('  ✗ ' + m + (x ? '\n      ' + x : '')); };
const is = (c, m, x) => (c ? ok(m) : fail(m, x));

const FN = path.resolve(__dirname, '..', 'netlify', 'functions');
const VARY = 'query=preview|since';

const DOOR = {
  v: 1, row: 102, door: 'vbp_website_products', stamp: '2026-12-03T16:00:00+00:00',
  products: [
    { sku: 'VB-DRS-001', name: 'Silk Wrap Dress', size: 'M', price: 1850, active: true, colour: 'Emerald',
      maxQty: 4, category: 'Dresses', lowStock: false, material: 'Silk', available: true },
  ],
};

const reply = (status, body) => ({
  ok: status >= 200 && status < 300, status,
  json: async () => body, text: async () => (body === undefined ? '' : JSON.stringify(body)),
});

/* The website's database, the platform, and the limit's counter, as one
   stand-in. Nothing here leaves this process. */
function world(w) {
  const calls = [];
  global.fetch = async (url, init) => {
    const u = String(url), m = (init && init.method) || 'GET';
    calls.push(m + ' ' + u);
    if (/\/rest\/v1\/rpc\/throttle$/.test(u)) {
      return w.over ? reply(400, { code: 'P0429', message: 'Too many tries just now. Please wait a little and try again.' })
                    : reply(204);
    }
    if (/\/rest\/v1\/site_settings\?key=eq\.general/.test(u)) return reply(200, w.closed ? [{ data: { websiteStatus: 'closed' } }] : []);
    if (/\/rest\/v1\/site_settings/.test(u)) return reply(200, []);
    if (/\/rest\/v1\/rpc\/preview_ok$/.test(u)) return reply(200, false);
    if (/\/rest\/v1\/rpc\/vbp_website_products$/.test(u)) return w.door === 'down' ? reply(500, { code: 'XX000' }) : reply(200, DOOR);
    if (/\/rest\/v1\/app_state/.test(u)) {
      if (w.oldWay === 'throws') throw new Error('connection reset');
      if (w.oldWay === 'error') return reply(500, { code: 'XX000' });
      return reply(200, []);                                     // the lock: 200 with nothing
    }
    if (/\/rest\/v1\//.test(u)) return reply(200, []);
    return reply(404, {});
  };
  return calls;
}

async function ask(w, query) {
  const saved = Object.assign({}, process.env);
  Object.assign(process.env, {
    WEB_SUPABASE_URL: 'https://web.example.co', WEB_SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-key',
    POS_SUPABASE_URL: 'https://pos.example.co', POS_PUBLIC_KEY: 'pos-public-key',
  });
  const calls = world(w);
  for (const k of Object.keys(require.cache)) if (k.startsWith(FN)) delete require.cache[k];
  try {
    const res = await require(FN + '/products.js').handler({
      httpMethod: 'GET', path: '/api/products', headers: { 'x-nf-client-connection-ip': '198.18.0.7' },
      queryStringParameters: query || {},
    });
    return { res, body: JSON.parse(res.body), calls };
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
}

const kept = (res) => keepFor(res.headers, res.statusCode);
const H = (res, name) => header(res.headers, name);

(async () => {
  console.log('\nThe product list itself: kept for two minutes, one copy for every location');
  {
    const { res, body } = await ask({});
    is(res.statusCode === 200 && body.products.length === 1, 'the door answers, and the list is given');
    is(kept(res) === 120, 'Netlify keeps it for 120 seconds', JSON.stringify(res.headers));
    is(/\bdurable\b/.test(H(res, 'Netlify-CDN-Cache-Control')), 'one copy for all of Netlify\'s locations (durable)');
    is(H(res, 'Cache-Control') === 'public, max-age=60, s-maxage=120', 'browsers read the same Cache-Control as before build 96');
    is(H(res, 'Netlify-Vary') === VARY, 'and the copy is found by preview and since alone');
  }

  console.log('\nNothing else is kept, by Netlify or anyone, and each names the same two parameters');
  const cases = [
    ['the shop shut (the closed answer)', { closed: true }, 200],
    ['the limit reached (429)', { over: true }, 429],
    ['the catalogue unreadable (503: no door, and the lock on the old way)', { door: 'down' }, 503],
    ['the old way failing (502)', { door: 'down', oldWay: 'error' }, 502],
    ['the old way throwing (502)', { door: 'down', oldWay: 'throws' }, 502],
  ];
  for (const [what, w, code] of cases) {
    const { res } = await ask(w);
    const both = H(res, 'Cache-Control') === 'no-store' && H(res, 'Netlify-CDN-Cache-Control') === 'no-store';
    is(res.statusCode === code && kept(res) === 0 && both && H(res, 'Netlify-Vary') === VARY,
       what + ': ' + code + ', no-store in both headers, and Netlify-Vary', JSON.stringify(res));
  }
  {
    const { res, calls } = await ask({ over: true });
    is(H(res, 'Retry-After') === '600' && H(res, 'Access-Control-Allow-Origin') === '*' && /json/.test(H(res, 'Content-Type')),
       'the 429 keeps its Retry-After (ten minutes), its JSON and its cross-origin answer');
    is(!calls.some((c) => /vbp_website_products|app_state/.test(c)), 'and the platform is not asked at all');
    is(calls.some((c) => /^POST .*\/rpc\/throttle$/.test(c)), 'counted by this website\'s own database');
  }
  {
    const { res } = await ask({ closed: true }, { preview: 'not-the-key' });
    is(res.statusCode === 200 && kept(res) === 0, 'a wrong preview key while shut: the closed answer, kept nowhere');
  }

  console.log('\nHow a kept copy is found');
  {
    const plain = keyFor('/api/products', '', VARY);
    is(keyFor('/api/products', '?at=1764777600000', VARY) === plain, 'an old storefront\'s ?at= is given the kept copy');
    is(keyFor('/api/products', '?x=1&y=2&utm_source=a', VARY) === plain, 'so is any made-up parameter');
    const a = keyFor('/api/products', '?since=2026-12-03T16%3A00%3A00.123456%2B00%3A00', VARY);
    is(a !== plain && a === keyFor('/api/products', '?x=9&since=2026-12-03T16%3A00%3A00.123456%2B00%3A00', VARY),
       'one change, one copy: every tab\'s ?since=<the same time> finds the same copy');
    is(keyFor('/api/products', '?preview=K&since=S', VARY) !== keyFor('/api/products', '?since=S', VARY),
       'the owner\'s preview is never handed to anybody else');
    is(keyFor('/api/products', '?at=1', '') !== keyFor('/api/products', '?at=2', ''),
       'without Netlify-Vary every address is its own copy (build 95)');
  }

  console.log(failures ? ('\n' + checks + ' checks, ' + failures + ' failed') : ('\nthe product list and Netlify\'s cache: all ' + checks + ' checks passed'));
  process.exit(failures ? 1 : 0);
})();
