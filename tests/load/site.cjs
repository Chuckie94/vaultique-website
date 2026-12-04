/* ===========================================================================
   THE WEBSITE'S OWN FUNCTIONS, RUN HERE FOR A LOAD TEST (build 96)

   The real handlers in netlify/functions, unchanged, answering on
   127.0.0.1 the addresses the storefront uses (/api/products and
   /.netlify/functions/<name>), with everything they talk to pointed at the
   stand-in for the outside services (tests/load/upstream.cjs).

   IN FRONT OF THEM, A STAND-IN FOR NETLIFY'S CACHE, following Netlify's
   published rules and nothing more (cdn.cjs): only GET is kept; a response is kept
   when it says public with an s-maxage (Netlify-CDN-Cache-Control, then
   CDN-Cache-Control, then Cache-Control), for that many seconds, never
   when it says no-store or private; the copy is found by the address and
   its whole query string, unless the response names the parameters that
   matter (Netlify-Vary: query=a|b). Requests for the same address that
   arrive together while nothing is kept all reach the function: Netlify
   does not publish that it joins them, so this does not assume it. It is
   one cache, as one of Netlify's edge locations is one; the real one has
   many, so the real number of misses can only be higher.

   NOTHING LEAVES THIS COMPUTER. Every fetch the functions make is checked
   first, and one to anywhere but 127.0.0.1 is refused and counted
   (escaped, in /__counts): a load test that reached a real service would
   be a fault, and the runner fails on it. No email is sent; each one the
   functions would send is counted instead.

     node tests/load/site.cjs <upstream-port> [port]     prints  SITE <port>
   =========================================================================== */
'use strict';
const http = require('http');
const path = require('path');
const fs = require('fs');

/* LOAD_FUNCTIONS: another copy's functions, for a before-and-after (an
   earlier build's netlify/functions). By default, this copy's own. */
const FUNCS = process.env.LOAD_FUNCTIONS ? path.resolve(process.env.LOAD_FUNCTIONS) : path.join(__dirname, '..', '..', 'netlify', 'functions');
const upstreamPort = Number(process.argv[2]);
if (!upstreamPort) { console.error('Usage: node tests/load/site.cjs <upstream-port> [port]'); process.exit(2); }
const UP = 'http://127.0.0.1:' + upstreamPort;
const { LENCO_TOKEN } = { LENCO_TOKEN: 'load-standin-lenco-token' };

/* ---- every key and address the functions read: stand-ins only ---- */
for (const k of Object.keys(process.env)) {
  if (/^(LENCO_|FLW_|POS_|WEB_SUPABASE|SITE_SUPABASE|SUPABASE_|SMTP|BACKUP_|MONITOR_|PUSH_|VAPID_)/.test(k)) delete process.env[k];
}
Object.assign(process.env, {
  WEB_SUPABASE_URL: UP + '/web', WEB_SUPABASE_ANON_KEY: 'anon-key',
  POS_SUPABASE_URL: UP + '/pos', POS_PUBLIC_KEY: 'pos-public-key',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  LENCO_SECRET_KEY_TEST: LENCO_TOKEN, LENCO_PUBLIC_KEY_TEST: 'load-standin-public', LENCO_API_BASE_TEST: UP + '/lenco',
  URL: 'http://127.0.0.1',
});

/* ---- nothing leaves this computer ---- */
const COUNTS = { invocations: {}, status: {}, cache: { hit: 0, miss: 0, notCacheable: 0, refusedCopy: 0 }, escaped: 0, emails: 0, wallMs: {}, errors: {} };
const OBEYS_NO_CACHE = process.env.LOAD_CDN_OBEYS_NO_CACHE === '1';
const realFetch = global.fetch;
global.fetch = function (url, opts) {
  const s = String(url && url.url ? url.url : url);
  if (!/^http:\/\/127\.0\.0\.1:\d+\//.test(s)) {
    COUNTS.escaped++;
    return Promise.reject(new Error('Refused by the load stand-in: ' + s.slice(0, 80) + ' is not on this computer.'));
  }
  return realFetch(url, opts);
};
require(path.join(FUNCS, 'send-email'))._internals.sendMail = async () => { COUNTS.emails++; };

/* ---- the functions ---- */
const NAMES = fs.readdirSync(FUNCS).filter((f) => /^[a-z][a-z0-9-]*\.js$/.test(f)).map((f) => f.replace(/\.js$/, ''));
const loaded = {};
function handlerFor(name) {
  if (NAMES.indexOf(name) < 0) return null;
  if (!loaded[name]) loaded[name] = require(path.join(FUNCS, name)).handler;
  return loaded[name];
}

/* ---- the cache, by Netlify's published rules (cdn.cjs) ---- */
const CACHE = new Map();
const { header, keepFor, keyFor } = require('./cdn.cjs');
/* The parameters that find a copy, per path, learned from the latest
   answer for that path. How Netlify's own cache learns them is not
   published; here an answer that does not name them sends the next request
   back to the whole query string, the cautious reading. This is how the
   load test found build 96's first 429, which did not name them. */
const VARY = new Map();

const read = (req) => new Promise((r) => { let d = ''; req.on('data', (c) => { d += c; }); req.on('end', () => r(d)); });

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/__counts') {
    const cpu = process.cpuUsage();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(Object.assign({}, COUNTS, { cpuMs: Math.round((cpu.user + cpu.system) / 1000), cached: CACHE.size })));
  }
  if (u.pathname === '/__reset') {
    for (const k of ['invocations', 'status', 'wallMs', 'errors']) COUNTS[k] = {};
    COUNTS.cache = { hit: 0, miss: 0, notCacheable: 0, refusedCopy: 0 }; COUNTS.escaped = 0; COUNTS.emails = 0;
    CACHE.clear(); VARY.clear();
    res.writeHead(200); return res.end('{}');
  }

  let name = null;
  if (u.pathname === '/api/products') name = 'products';
  const m = /^\/\.netlify\/functions\/([a-z][a-z0-9-]*)$/.exec(u.pathname);
  if (m) name = m[1];
  const fn = name && handlerFor(name);
  if (!fn) { res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end('{"error":"not found"}'); }

  const body = await read(req);
  const now = Date.now();
  let key = null;
  /* LOAD_CDN_OBEYS_NO_CACHE=1: the other reading of what Netlify does not
     publish. A request that says no-cache is then never answered from a
     copy (its answer is still kept for the next one). */
  const refusesCopy = OBEYS_NO_CACHE && /no-cache|no-store|max-age=0/i.test(String(req.headers['cache-control'] || '') + ' ' + String(req.headers.pragma || ''));
  if (refusesCopy) COUNTS.cache.refusedCopy++;
  if (req.method === 'GET' && !refusesCopy) {
    key = keyFor(u.pathname, u.search, VARY.get(u.pathname));
    const kept = CACHE.get(key);
    if (kept && kept.until > now) {
      COUNTS.cache.hit++;
      res.writeHead(kept.statusCode, Object.assign({}, kept.headers, { 'Cache-Status': '"Netlify Edge"; hit' }));
      return res.end(kept.body);
    }
  }

  const headers = {};
  for (const k of Object.keys(req.headers)) headers[k.toLowerCase()] = req.headers[k];
  const event = {
    httpMethod: req.method, path: u.pathname, rawUrl: 'http://127.0.0.1' + req.url,
    headers, queryStringParameters: Object.fromEntries(u.searchParams), body: body || null, isBase64Encoded: false,
  };
  COUNTS.invocations[name] = (COUNTS.invocations[name] || 0) + 1;
  const t0 = process.hrtime.bigint();
  let out;
  try {
    out = await fn(event, {});
  } catch (e) {
    COUNTS.errors[name] = (COUNTS.errors[name] || 0) + 1;
    out = { statusCode: 500, headers: {}, body: JSON.stringify({ error: 'the function threw: ' + String(e && e.message).slice(0, 120) }) };
  }
  COUNTS.wallMs[name] = (COUNTS.wallMs[name] || 0) + Number(process.hrtime.bigint() - t0) / 1e6;
  const code = (out && out.statusCode) || 200;
  COUNTS.status[name + ' ' + code] = (COUNTS.status[name + ' ' + code] || 0) + 1;
  const h = Object.assign({}, (out && out.headers) || {});
  const text = out && out.body != null ? String(out.body) : '';

  if (req.method === 'GET') {
    const vary = header(h, 'Netlify-Vary');
    if (vary) VARY.set(u.pathname, vary); else VARY.delete(u.pathname);
    const secs = keepFor(h, code);
    if (secs > 0) {
      COUNTS.cache.miss++;
      CACHE.set(keyFor(u.pathname, u.search, vary), { until: now + secs * 1000, statusCode: code, headers: h, body: text });
    } else {
      COUNTS.cache.notCacheable++;
    }
    h['Cache-Status'] = '"Netlify Edge"; fwd=miss';
  }
  res.writeHead(code, h);
  res.end(text);
});

server.keepAliveTimeout = 60000;
server.listen(Number(process.argv[3] || 0), '127.0.0.1', () => {
  console.log('SITE ' + server.address().port);
});
