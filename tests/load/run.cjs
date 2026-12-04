/* ===========================================================================
   THE LOAD TEST (build 96)

   Sends the requests of many visitors at once, at a fixed rate whatever the
   answers do (as real visitors arrive: a slow answer does not stop the next
   person coming), and says how long each kind of request took, how many
   failed, and, on the stand-in, what each one cost behind it: how many
   times the functions ran, how many answers Netlify's cache gave instead,
   and how many calls reached the databases and Lenco.

   WHERE IT MAY BE SENT (tests/load/guard.cjs): the stand-in on this
   computer, which it starts itself, or a staging copy named in
   LOAD_STAGING_URL with LOAD_STAGING_OWN_DATABASES=yes. Never the live
   shop, never Supabase, Lenco or Flutterwave. Anything else is refused
   before a request is sent.

     node tests/load/run.cjs                              everything, on the stand-in
     node tests/load/run.cjs --scenario browse --visitors 1000,5000,10000
     node tests/load/run.cjs --scenario checkout          500 checkouts, as far as the payment page
     node tests/load/run.cjs --scenario orders            100 orders at the same moment
     node tests/load/run.cjs --storefront 95              build 95's storefront, for before and after
     node tests/load/run.cjs --upstream-ms 100            a slower database
     node tests/load/run.cjs --target https://staging--site.netlify.app   (with the two settings above)

   Against staging, the checkout stops at the price (pay-quote): starting a
   payment there would ask a payment company for one, five hundred times.
   Each stage's numbers are printed, and all of them written to --out (by
   default a file in the system's temporary folder). It ends non-zero when
   a limit below is broken, so a computer running it can tell.

   WHAT IT MEASURES, PLAINLY. On the stand-in: the website's own code, and
   how many calls it makes to the services behind it. Not Netlify's limits,
   not Supabase's, not Lenco's: those are only measured on a staging copy,
   and are otherwise taken from their published limits.
   =========================================================================== */
'use strict';
const http = require('http');
const https = require('https');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const G = require('./guard.cjs');
const V = require('./visitors.cjs');

/* ---- what was asked ---- */
function arg(name, dflt) {
  const i = process.argv.indexOf('--' + name);
  return i > -1 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : dflt;
}
const SCENARIO = arg('scenario', 'all');
const VISITORS = String(arg('visitors', '1000,5000,10000')).split(',').map(Number).filter((n) => n > 0);
const SECONDS = Math.max(2, Number(arg('seconds', '20')));
const STOREFRONT = arg('storefront', '96') === '95' ? '95' : '96';
const UPSTREAM_MS = arg('upstream-ms', process.env.LOAD_UPSTREAM_MS || '25');
const CHECKOUTS = Math.max(1, Number(arg('checkouts', '500')));
const CHECKOUT_SECONDS = Math.max(1, Number(arg('checkout-seconds', '30')));
const ORDERS = Math.max(1, Number(arg('orders', '100')));
const OUT = arg('out', path.join(os.tmpdir(), 'vbp-load-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json'));
const TARGET = arg('target', '');
/* The other reading of what Netlify does not publish: its cache obeys a
   visitor's Cache-Control: no-cache (stand-in only). */
const OBEYS_NO_CACHE = process.argv.indexOf('--cdn-obeys-no-cache') > -1;

/* The limits a run must keep (on the stand-in; see the README for why). */
const LIMITS = { p95Ms: 1000, failedShare: 0.01, escaped: 0 };

/* ---- the stand-in, started here ---- */
function startChild(file, args, word) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, file)].concat(args), {
      env: Object.assign({}, process.env, { LOAD_UPSTREAM_MS: String(UPSTREAM_MS), LOAD_CDN_OBEYS_NO_CACHE: OBEYS_NO_CACHE ? '1' : '0' }),
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let seen = '';
    child.stdout.on('data', (d) => {
      seen += d;
      const m = new RegExp(word + ' (\\d+)').exec(seen);
      if (m) resolve({ child, port: Number(m[1]) });
    });
    child.on('exit', (code) => reject(new Error(file + ' stopped (' + code + ')')));
  });
}

/* ---- sending ---- */
const agents = { 'http:': new http.Agent({ keepAlive: true, maxSockets: 2048 }), 'https:': new https.Agent({ keepAlive: true, maxSockets: 512 }) };
function send(base, req) {
  const u = new URL(req.path, base);
  const lib = u.protocol === 'https:' ? https : http;
  const body = req.body == null ? null : (typeof req.body === 'string' ? req.body : JSON.stringify(req.body));
  const headers = Object.assign({ Accept: 'application/json' }, req.headers || {});
  if (body) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = Buffer.byteLength(body); }
  const t0 = process.hrtime.bigint();
  return new Promise((resolve) => {
    const r = lib.request(u, { method: req.method || 'GET', headers, agent: agents[u.protocol], timeout: 30000 }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { text += c; });
      res.on('end', () => resolve({ code: res.statusCode, ms: Number(process.hrtime.bigint() - t0) / 1e6, text, headers: res.headers }));
    });
    r.on('timeout', () => r.destroy(new Error('timed out')));
    r.on('error', (e) => resolve({ code: 0, ms: Number(process.hrtime.bigint() - t0) / 1e6, text: '', error: e.message }));
    if (body) r.write(body);
    r.end();
  });
}

/* A visitor's connection, as Netlify would report it. Addresses from
   198.18.0.0/15, the block set aside for exactly this (RFC 2544). On staging
   Netlify writes its own, so all of a run comes from one connection there. */
function addr(i) { return '198.18.' + ((i >> 8) & 255) + '.' + (i & 255); }

/* ---- the numbers ---- */
function pct(sorted, p) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p / 100 * sorted.length) - 1))];
}
function summarise(rows, seconds) {
  const out = {};
  for (const r of rows) {
    const k = out[r.kind] = out[r.kind] || { sent: 0, ok: 0, limited: 0, refused: 0, failed: 0, ms: [] };
    k.sent++;
    if (r.code >= 200 && r.code < 400) k.ok++;
    else if (r.code === 429) k.limited++;
    else if (r.code >= 400 && r.code < 500) k.refused++;
    else k.failed++;
    k.ms.push(r.ms);
  }
  for (const k of Object.values(out)) {
    k.ms.sort((a, b) => a - b);
    k.p50 = Math.round(pct(k.ms, 50)); k.p90 = Math.round(pct(k.ms, 90)); k.p95 = Math.round(pct(k.ms, 95));
    k.p99 = Math.round(pct(k.ms, 99)); k.max = Math.round(k.ms[k.ms.length - 1] || 0);
    k.perSecond = Math.round(k.sent / seconds * 10) / 10;
    delete k.ms;
  }
  return out;
}
const getJSON = (base, p) => send(base, { path: p }).then((r) => { try { return JSON.parse(r.text); } catch (e) { return {}; } });
function diff(after, before) {
  const out = {};
  for (const k of Object.keys(after || {})) {
    const a = after[k], b = (before || {})[k];
    if (a && typeof a === 'object') out[k] = diff(a, b || {});
    else if (typeof a === 'number') out[k] = Math.round((a - (Number(b) || 0)) * 10) / 10;
  }
  return out;
}

/* ---- one stage: streams at a rate, and bursts ---- */
async function stage(base, name, seconds, streams, bursts) {
  const rows = [];
  const flying = new Set();
  const t0 = Date.now();
  let n = 0;
  const fire = (kind, req) => {
    const i = n++;
    const p = send(base, typeof req === 'function' ? req(i) : req).then((r) => { rows.push(Object.assign({ kind }, r)); flying.delete(p); });
    flying.add(p);
  };
  const sent = streams.map(() => 0);
  const burstsLeft = (bursts || []).map((b) => Object.assign({ done: 0 }, b));
  await new Promise((resolve) => {
    const tick = setInterval(() => {
      const t = (Date.now() - t0) / 1000;
      streams.forEach((s, j) => {
        const due = Math.floor(s.rate * Math.min(t, seconds));
        while (sent[j] < due) { sent[j]++; fire(s.kind, s.make); }
      });
      burstsLeft.forEach((b) => {
        if (t < b.at) return;
        const due = Math.min(b.count, Math.floor(b.count * Math.min(1, (t - b.at) / Math.max(0.001, b.spread))));
        while (b.done < due) { b.done++; fire(b.kind, b.make); }
      });
      if (t >= seconds) { clearInterval(tick); resolve(); }
    }, 5);
  });
  const waitUntil = Date.now() + 60000;
  while (flying.size && Date.now() < waitUntil) await Promise.race(Array.from(flying));
  return summarise(rows, seconds);
}

/* ---- the scenarios ---- */
/* Where Netlify says a visitor is, in the header it gives every function. */
const GEO = Buffer.from(JSON.stringify({ city: 'Lusaka', country: { code: 'ZM', name: 'Zambia' },
  subdivision: { code: '09', name: 'Lusaka' }, latitude: -15.4, longitude: 28.3 })).toString('base64');

async function browse(base, standIn, results) {
  for (const visitors of VISITORS) {
    const r = V.rates(visitors, STOREFRONT);
    const stamp = new Date().toISOString().replace('Z', '000+00:00');
    const streams = [
      { kind: 'feed, on opening the shop', rate: r.feedOnOpen, make: (i) => ({ path: V.feedAddress('open', STOREFRONT), headers: Object.assign({ 'x-nf-client-connection-ip': addr(i) }, V.feedHeaders('open', STOREFRONT)) }) },
      { kind: 'feed, the timer (no socket)', rate: r.feedTimerFast, make: (i) => ({ path: V.feedAddress('timer', STOREFRONT, stamp, i), headers: Object.assign({ 'x-nf-client-connection-ip': addr(5000 + i) }, V.feedHeaders('timer', STOREFRONT)) }) },
      { kind: 'feed, the timer (socket up)', rate: r.feedTimerSlow, make: (i) => ({ path: V.feedAddress('timer', STOREFRONT, stamp, i), headers: Object.assign({ 'x-nf-client-connection-ip': addr(5000 + i) }, V.feedHeaders('timer', STOREFRONT)) }) },
      { kind: 'feed, a socket opens', rate: r.feedSocketOpens, make: (i) => ({ path: V.feedAddress('socket', STOREFRONT, stamp, i), headers: Object.assign({ 'x-nf-client-connection-ip': addr(5000 + i) }, V.feedHeaders('socket', STOREFRONT)) }) },
      { kind: 'visit-where', rate: r.visitWhere, make: (i) => ({ method: 'POST', path: '/.netlify/functions/visit-where',
        headers: { 'x-nf-client-connection-ip': addr(i), 'x-nf-geo': GEO }, body: { session: 'load' + i + 'v' + Date.now().toString(36) } }) },
    ].filter((s) => s.rate > 0);
    const bursts = [{ kind: 'feed, after a change (the pulse)', at: SECONDS / 2, spread: 2, count: Math.round(r.pulseBurst),
                      make: (i) => ({ path: V.feedAddress('pulse', STOREFRONT, stamp, i), headers: Object.assign({ 'x-nf-client-connection-ip': addr(5000 + i) }, V.feedHeaders('pulse', STOREFRONT)) }) }];
    const before = standIn ? { site: await getJSON(standIn.site, '/__counts'), up: await getJSON(standIn.up, '/__counts') } : null;
    const k = await stage(base, 'browse ' + visitors, SECONDS, streams, bursts);
    const after = standIn ? { site: await getJSON(standIn.site, '/__counts'), up: await getJSON(standIn.up, '/__counts') } : null;
    results.push({ scenario: 'browse', visitors, storefront: STOREFRONT, seconds: SECONDS, model: r, requests: k,
                   behind: standIn ? { site: diff(after.site, before.site), upstream: diff(after.up.counts, before.up.counts) } : null });
    print('Browsing, ' + visitors.toLocaleString('en-GB') + ' visitors at once (storefront ' + STOREFRONT + ', ' + SECONDS + ' s)', results[results.length - 1]);
  }
}

const CART = [{ sku: 'LD-0001', qty: 1 }, { sku: 'LD-0002', qty: 1 }];
const BUYER = (i) => ({ name: 'Load Test ' + i, phone: '097' + String(1000000 + i).slice(-7), email: 'load' + i + '@example.com', address: 'Plot ' + i + ', Lusaka' });
async function checkout(base, standIn, staging, results) {
  const steps = staging ? ['ways', 'quote'] : ['ways', 'quote', 'start', 'status'];
  const rate = CHECKOUTS / CHECKOUT_SECONDS;
  const before = standIn ? { site: await getJSON(standIn.site, '/__counts'), up: await getJSON(standIn.up, '/__counts') } : null;
  const rows = [];
  const t0 = Date.now();
  const all = [];
  for (let i = 0; i < CHECKOUTS; i++) {
    const at = t0 + (i / rate) * 1000;
    all.push(new Promise((r) => setTimeout(r, Math.max(0, at - Date.now()))).then(async () => {
      const h = { 'x-nf-client-connection-ip': addr(20000 + i) };
      const ask = { items: CART, fulfilment: 'collection', town: '', preview: 'shop-preview' };
      let r = await send(base, { path: '/.netlify/functions/pay-status?check=1', headers: h });
      rows.push(Object.assign({ kind: '1 the ways of paying' }, r));
      r = await send(base, { method: 'POST', path: '/.netlify/functions/pay-quote', headers: h, body: ask });
      rows.push(Object.assign({ kind: '2 the price' }, r));
      if (steps.indexOf('start') < 0 || r.code !== 200) return;
      let q = {};
      try { q = JSON.parse(r.text); } catch (e) {}
      r = await send(base, { method: 'POST', path: '/.netlify/functions/pay-start', headers: h,
        body: Object.assign({}, ask, { buyer: BUYER(i), expect: q.total, method: 'mobile', network: 'airtel', momo: BUYER(i).phone, attempt: 'load-' + i + '-' + t0 }) });
      rows.push(Object.assign({ kind: '3 the payment started (Lenco stand-in)' }, r));
      let s = {};
      try { s = JSON.parse(r.text); } catch (e) {}
      if (r.code !== 200 || !s.txRef) return;
      r = await send(base, { path: '/.netlify/functions/pay-status?tx_ref=' + encodeURIComponent(s.txRef), headers: h });
      rows.push(Object.assign({ kind: '4 the waiting page asks once' }, r));
    }));
  }
  await Promise.all(all);
  const seconds = (Date.now() - t0) / 1000;
  const after = standIn ? { site: await getJSON(standIn.site, '/__counts'), up: await getJSON(standIn.up, '/__counts') } : null;
  results.push({ scenario: 'checkout', checkouts: CHECKOUTS, overSeconds: CHECKOUT_SECONDS, steps, requests: summarise(rows, seconds),
                 behind: standIn ? { site: diff(after.site, before.site), upstream: diff(after.up.counts, before.up.counts) } : null });
  print(CHECKOUTS + ' checkouts in ' + CHECKOUT_SECONDS + ' s, as far as ' + (staging ? 'the price' : 'the payment page'), results[results.length - 1]);
}

/* ONE CONNECTION ASKING FOR ADDRESSES NOBODY ELSE ASKS FOR: what build 94
   found. Two ways: a made-up parameter, and a made-up since=. */
async function misses(base, standIn, results) {
  const N = Number(arg('misses', '400'));
  const streams = [
    { kind: 'feed, a made-up parameter (?x=)', rate: N / 10, make: (i) => ({ path: '/api/products?x=' + i + '-' + Date.now(), headers: { 'x-nf-client-connection-ip': '198.19.255.1' } }) },
    { kind: 'feed, a made-up since=', rate: N / 10, make: (i) => ({ path: '/api/products?since=' + i + '-' + Date.now(), headers: { 'x-nf-client-connection-ip': '198.19.255.2' } }) },
  ];
  const before = standIn ? { site: await getJSON(standIn.site, '/__counts'), up: await getJSON(standIn.up, '/__counts') } : null;
  const k = await stage(base, 'misses', 10, streams, []);
  const after = standIn ? { site: await getJSON(standIn.site, '/__counts'), up: await getJSON(standIn.up, '/__counts') } : null;
  results.push({ scenario: 'misses', perConnection: N, seconds: 10, requests: k,
                 behind: standIn ? { site: diff(after.site, before.site), upstream: diff(after.up.counts, before.up.counts) } : null });
  print('One connection, ' + N + ' addresses the cache has not seen, each way, in 10 s', results[results.length - 1]);
}

async function orders(base, standIn, results) {
  const before = standIn ? { site: await getJSON(standIn.site, '/__counts'), up: await getJSON(standIn.up, '/__counts') } : null;
  const t0 = Date.now();
  const rows = await Promise.all(Array.from({ length: ORDERS }, (_, i) => send(base, {
    method: 'POST', path: '/.netlify/functions/place-order', headers: { 'x-nf-client-connection-ip': addr(40000 + i) },
    body: { order: Object.assign(BUYER(i), { fulfilment: 'delivery', instructions: 'Load test ' + i }), items: CART, preview: 'shop-preview' },
  }).then((r) => Object.assign({ kind: 'a WhatsApp order recorded' }, r))));
  const seconds = Math.max(0.001, (Date.now() - t0) / 1000);
  const after = standIn ? { site: await getJSON(standIn.site, '/__counts'), up: await getJSON(standIn.up, '/__counts') } : null;
  results.push({ scenario: 'orders', orders: ORDERS, allAtOnce: true, tookSeconds: Math.round(seconds * 100) / 100, requests: summarise(rows, seconds),
                 behind: standIn ? { site: diff(after.site, before.site), upstream: diff(after.up.counts, before.up.counts) } : null });
  print(ORDERS + ' orders at the same moment', results[results.length - 1]);
}

/* ---- saying it ---- */
const broken = [];
function print(title, r) {
  console.log('\n' + title);
  console.log('  ' + 'kind'.padEnd(42) + 'sent  /s     ok  429  4xx  fail   p50   p95   p99   max (ms)');
  for (const [kind, k] of Object.entries(r.requests)) {
    console.log('  ' + kind.padEnd(42) + String(k.sent).padStart(4) + String(k.perSecond).padStart(5) + String(k.ok).padStart(7) +
      String(k.limited).padStart(5) + String(k.refused).padStart(5) + String(k.failed).padStart(6) +
      String(k.p50).padStart(6) + String(k.p95).padStart(6) + String(k.p99).padStart(6) + String(k.max).padStart(6));
    if (k.p95 > LIMITS.p95Ms) broken.push(title + ': ' + kind + ' took ' + k.p95 + ' ms at the 95th percentile (limit ' + LIMITS.p95Ms + ')');
    if (k.failed / Math.max(1, k.sent) > LIMITS.failedShare) broken.push(title + ': ' + kind + ': ' + k.failed + ' of ' + k.sent + ' failed');
  }
  if (r.behind) {
    const s = r.behind.site, u = r.behind.upstream || {};
    console.log('  behind it: the functions ran ' + JSON.stringify(s.invocations) + '; Netlify\'s cache (stand-in) ' +
      JSON.stringify(s.cache) + '; emails ' + (s.emails || 0) + '; CPU ' + (s.cpuMs || 0) + ' ms');
    const calls = Object.entries(u).sort((a, b) => b[1] - a[1]);
    const total = calls.reduce((t, [, v]) => t + v, 0);
    console.log('  calls behind it (' + total + '): ' + calls.map(([k2, v]) => k2 + ' ' + v).join('; '));
    if ((s.escaped || 0) > LIMITS.escaped) broken.push(title + ': ' + s.escaped + ' calls tried to leave this computer');
  }
}

(async () => {
  let base = TARGET, standIn = null, kids = [];
  let staging = false;
  if (!base) {
    const up = await startChild('upstream.cjs', [], 'UPSTREAM');
    const site = await startChild('site.cjs', [String(up.port)], 'SITE');
    kids = [up.child, site.child];
    base = 'http://127.0.0.1:' + site.port;
    standIn = { site: base, up: 'http://127.0.0.1:' + up.port };
  }
  let ok;
  try { ok = G.assertAllowed(base); } catch (e) { console.error(e.message); kids.forEach((k) => k.kill()); process.exit(3); }
  staging = ok.kind === 'staging';
  console.log('Load test: ' + (staging ? 'the staging copy at ' + ok.host : 'the stand-in on this computer (' + base + '), the databases answering after ' + UPSTREAM_MS + ' ms'));
  if (!staging) console.log('Storefront ' + STOREFRONT + '; the stand-in for Netlify\'s cache ' + (OBEYS_NO_CACHE ? 'OBEYS' : 'ignores') + ' a visitor\'s Cache-Control: no-cache (Netlify does not publish which it does)');
  const results = [];
  try {
    if (SCENARIO === 'all' || SCENARIO === 'browse') await browse(base, standIn, results);
    if (SCENARIO === 'all' || SCENARIO === 'misses') await misses(base, standIn, results);
    if (SCENARIO === 'all' || SCENARIO === 'checkout') await checkout(base, standIn, staging, results);
    if ((SCENARIO === 'all' || SCENARIO === 'orders') && !staging) await orders(base, standIn, results);
  } finally {
    kids.forEach((k) => { k.removeAllListeners('exit'); k.kill(); });
  }
  fs.writeFileSync(OUT, JSON.stringify({ when: new Date().toISOString(), target: staging ? ok.host : 'stand-in', upstreamMs: Number(UPSTREAM_MS),
    storefront: STOREFRONT, limits: LIMITS, results, broken }, null, 2));
  console.log('\nWritten to ' + OUT);
  if (broken.length) { console.log('\nLIMITS BROKEN:\n  ' + broken.join('\n  ')); process.exit(1); }
  console.log('\nEvery limit kept.');
})().catch((e) => { console.error(e && e.stack || e); process.exit(1); });
