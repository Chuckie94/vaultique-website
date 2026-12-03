/* ===========================================================================
   THE LIMITS ON THE WEBSITE'S OPEN DOORS (website build 94)
   netlify/functions/_limits.js, and every function that uses it

   The functions run as Netlify runs them. The database is a stand-in that
   answers only the counter, as supabase-hardening.sql's throttle() does:
   it counts per name and connection, and past the limit it refuses with
   the same words and code (P0429). Everything else it is asked fails, so a
   door that does more than count after saying no is caught.

   Checked:
     1. the limits themselves: each readable, each job's gap under half its
        schedule in netlify.toml, no limit unused, no door without one;
     2. the counting: per connection, the shop-wide backstop, and the door
        left open when nothing can be counted;
     3. the answer to one too many (429, Retry-After, never cached);
     4. each door that has one, at its limit: refused, and nothing else done;
     5. each scheduled job, run again inside its gap: skipped, nothing done.
   The database side (the counter's own rules, the visit record's and the
   "here now" beat's limits) is tests/limits.sql.
   =========================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const FN = (n) => path.join(ROOT, 'netlify', 'functions', n);

/* Before anything is loaded: a database that is not the shop's, no payment
   keys but Lenco's test token (for a signed webhook), nothing real. */
process.env.WEB_SUPABASE_URL = 'https://db.test';
process.env.WEB_SUPABASE_ANON_KEY = 'anon';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
delete process.env.WEB_SUPABASE_SERVICE_KEY;
['FLW_SECRET_KEY_TEST', 'FLW_SECRET_KEY_LIVE', 'FLW_WEBHOOK_HASH', 'LENCO_SECRET_KEY_LIVE', 'LENCO_PUBLIC_KEY_LIVE',
 'LENCO_PUBLIC_KEY_TEST', 'POS_SUPABASE_URL', 'POS_SUPABASE_KEY', 'POS_REWARDS_KEY', 'VBP_WEB_ORDERS_KEY']
  .forEach((k) => { delete process.env[k]; });
const LENCO_TOKEN = 'lenco-test-token-for-the-checks-0123456789';
process.env.LENCO_SECRET_KEY_TEST = LENCO_TOKEN;

let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x ? '\n      ' + String(x).replace(/\n/g, '\n      ') : '')); } };

/* ---- The stand-in database -------------------------------------------- */
const counts = new Map();          // name|key -> how many counted
let counter = 'counts';            // 'counts' | 'down' | 'missing'
let calls = [];
const reply = (status, text) => ({
  ok: status >= 200 && status < 300, status,
  text: async () => text,
  json: async () => JSON.parse(text || 'null'),
  headers: { get: () => null },
});
global.fetch = async (url, opts) => {
  const call = { url: String(url), method: (opts && opts.method) || 'GET', body: opts && opts.body };
  calls.push(call);
  if (call.url === 'https://db.test/rest/v1/rpc/throttle' && call.method === 'POST') {
    const b = JSON.parse(call.body);
    call.counted = b;
    if (counter === 'down') return reply(503, 'unavailable');
    if (counter === 'missing') return reply(404, '{"code":"PGRST202","message":"Could not find the function public.throttle"}');
    const k = b.p_bucket + '|' + b.p_key;
    const n = counts.get(k) || 0;
    if (n >= b.p_max) {
      return reply(400, JSON.stringify({ code: 'P0429', message: 'Too many tries just now. Please wait a little and try again.', hint: b.p_bucket }));
    }
    counts.set(k, n + 1);
    return reply(204, '');
  }
  return reply(503, 'the stand-in database answers only the counter');
};
const counted = () => calls.filter((c) => c.counted).map((c) => c.counted);
const others = () => calls.filter((c) => !c.counted);
const fresh = () => { counts.clear(); calls = []; counter = 'counts'; };

const ADDR = '196.46.0.10';
const ev = (method, more) => Object.assign({
  httpMethod: method,
  headers: { 'x-nf-client-connection-ip': ADDR },
  queryStringParameters: {},
  body: '',
}, more || {});
/* Runs a handler with its log caught, not printed: what it wrote is kept
   in logged. */
let logged = [];
const quietly = async (f) => {
  const was = [console.log, console.error, console.warn];
  logged = [];
  console.log = console.error = console.warn = (...a) => { logged.push(a.join(' ')); };
  try { return await f(); } finally { [console.log, console.error, console.warn] = was; }
};

const L = require(FN('_limits.js'));

(async () => {
  /* ---- 1. The limits themselves ------------------------------------- */
  console.log('\n1. The limits, in one place');
  const WINDOW = /^(\d+) (minute|hour)s?$/;
  const doorsOk = Object.keys(L.DOORS).filter((n) => {
    const d = L.DOORS[n];
    return !(Number.isInteger(d.max) && d.max > 0 && WINDOW.test(d.window));
  });
  is(Object.keys(L.DOORS).length >= 11 && doorsOk.length === 0, 'each of the ' + Object.keys(L.DOORS).length + ' doors has a whole number and a window the database reads', doorsOk.join(', '));
  is(Object.keys(L.SHOP).every((n) => L.DOORS[n] && Number.isInteger(L.SHOP[n].max) && WINDOW.test(L.SHOP[n].window) && L.SHOP[n].max > L.DOORS[n].max),
     'each shop-wide backstop is for a door that has its own limit, and above it');
  is(L._internals.seconds('1 minute') === 60 && L._internals.seconds('10 minutes') === 600 && L._internals.seconds('1 hour') === 3600
     && L._internals.seconds('2 hours') === 7200 && L._internals.seconds('soon') === 60,
     'windows read as seconds: 1 minute, 10 minutes, 1 hour, 2 hours; anything else as a minute');
  is(L.DOORS.pay_status.max >= 60, 'the page that waits with a customer for their payment (one ask every 3 to 10 seconds) is allowed 120 a minute, far above it');

  /* Every name a function counts under is here, and every one here is used. */
  const src = fs.readdirSync(path.join(ROOT, 'netlify', 'functions')).filter((f) => /\.js$/.test(f) && f !== '_limits.js')
    .map((f) => ({ f, s: fs.readFileSync(FN(f), 'utf8') }));
  const used = new Set();
  src.forEach(({ s }) => { for (const m of s.matchAll(/LIM\.over\(\s*event\s*,\s*'([a-z_]+)'\s*\)/g)) used.add(m[1]); });
  const noLimit = [...used].filter((n) => !L.DOORS[n]);
  const unused = Object.keys(L.DOORS).filter((n) => !used.has(n));
  is(noLimit.length === 0, 'every name a function counts under has its limit here', noLimit.join(', '));
  is(unused.length === 0, 'and every limit here is used by a function', unused.join(', '));

  /* The scheduled jobs: netlify.toml's schedules against the gaps. */
  const toml = fs.readFileSync(path.join(ROOT, 'netlify.toml'), 'utf8');
  const scheduled = {};
  for (const m of toml.matchAll(/\[functions\."([a-z-]+)"\]\s*\n\s*schedule\s*=\s*"([^"]+)"/g)) scheduled[m[1]] = m[2];
  const every = (cron) => {
    const p = cron.trim().split(/\s+/);
    const step = /^\*\/(\d+)$/.exec(p[0]);
    if (step && p.slice(1).every((x) => x === '*')) return Number(step[1]) * 60;
    if (/^\d+$/.test(p[0]) && /^\d+$/.test(p[1]) && p.slice(2).every((x) => x === '*')) return 86400;
    if (/^\d+$/.test(p[0]) && p.slice(1).every((x) => x === '*')) return 3600;
    return null;
  };
  const jobNames = Object.keys(scheduled).sort();
  is(jobNames.length >= 7 && JSON.stringify(jobNames) === JSON.stringify(Object.keys(L.JOBS).sort()),
     'every scheduled job in netlify.toml has a gap, and nothing else has one (' + jobNames.length + ')',
     'netlify.toml: ' + jobNames.join(', ') + '\n_limits.js: ' + Object.keys(L.JOBS).sort().join(', '));
  const tooLong = jobNames.filter((j) => !(L.JOBS[j] && every(scheduled[j]) && L._internals.seconds(L.JOBS[j]) * 2 < every(scheduled[j])));
  is(tooLong.length === 0, 'each gap is under half its schedule, so a run on time always goes ahead',
     tooLong.map((j) => j + ' ' + scheduled[j] + ' gap ' + L.JOBS[j]).join(', '));
  const notWired = jobNames.filter((j) => {
    const f = src.find((x) => x.f === j + '.js');
    return !f || f.s.indexOf("tooSoon('" + j + "')") < 0;
  });
  is(notWired.length === 0, 'and each job asks for its own gap before doing anything', notWired.join(', '));

  /* ---- 2. Counting ---------------------------------------------------- */
  console.log('\n2. Counting, per connection');
  fresh();
  const e1 = ev('GET');
  let r = [];
  for (let i = 0; i < 31; i++) r.push(await L.over(e1, 'visit_where'));
  is(r.slice(0, 30).every((x) => x === false) && r[30] === true, 'the first 30 from one connection pass, the 31st is one too many');
  const c0 = counted()[0] || {};
  is(c0.p_bucket === 'visit_where' && c0.p_key === ADDR && c0.p_max === 30 && c0.p_window === '10 minutes',
     'counted under the door\'s name and the connection, with the door\'s own limit', JSON.stringify(c0));
  is(await L.over({ headers: { 'x-nf-client-connection-ip': '102.68.1.1' } }, 'visit_where') === false, 'another connection is not held back by it');
  fresh();
  await L.over({ headers: { 'x-forwarded-for': '41.72.9.9, 10.0.0.1' } }, 'places');
  is((counted()[0] || {}).p_key === '41.72.9.9', 'without Netlify\'s own header, the first address that passed the request on');
  fresh();
  await L.over({ headers: { 'x-nf-client-connection-ip': 'x'.repeat(200) } }, 'places');
  is(((counted()[0] || {}).p_key || '').length === 64, 'a key is never longer than 64 characters');

  console.log('\nThe shop-wide backstop');
  fresh();
  counts.set('csp_report|shop', L.SHOP.csp_report.max);
  is(await L.over(ev('POST'), 'csp_report') === true, 'once the whole shop has sent 1,000 in the hour, a fresh connection is refused too');
  is(counted().length === 2 && counted()[1].p_key === 'shop' && counted()[1].p_max === 1000 && counted()[1].p_window === '1 hour',
     'counted once for the connection and once for the shop', JSON.stringify(counted()));
  fresh();
  counts.set('csp_report|' + ADDR, L.DOORS.csp_report.max);
  is(await L.over(ev('POST'), 'csp_report') === true && counted().length === 1, 'a connection over its own limit is refused without touching the shop\'s count');
  fresh();
  await L.over(ev('GET'), 'places');
  is(counted().length === 1, 'a door with no backstop is counted once');

  console.log('\nWhen nothing can be counted, the door stays open');
  fresh();
  is(await L.over({ headers: {} }, 'places') === false && calls.length === 0, 'no address on the request: not counted, not refused');
  fresh(); counter = 'down';
  is(await L.over(ev('GET'), 'places') === false, 'the database not answering: not refused');
  fresh(); counter = 'missing';
  is(await L.over(ev('GET'), 'places') === false, 'supabase-hardening.sql not run (no counter): not refused');
  fresh();
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  is(await L.over(ev('GET'), 'places') === false && calls.length === 0, 'no service key: nothing asked, not refused');
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
  let threw = '';
  try { await L.over(ev('GET'), 'no_such_door'); } catch (e) { threw = e.message; }
  is(/No limit is set for no_such_door/.test(threw), 'a door with no limit set is a mistake that shows at once, not an open door', threw);

  /* ---- 3. The answer --------------------------------------------------- */
  console.log('\n3. The answer to one too many');
  const a = L.refused('pay_status');
  let body = {};
  try { body = JSON.parse(a.body); } catch (e) {}
  is(a.statusCode === 429 && a.headers['Retry-After'] === '60' && a.headers['Cache-Control'] === 'no-store' && /wait a little/.test(body.error || ''),
     '429, try again in 60 seconds, never kept by a cache, in plain words', JSON.stringify(a));
  is(L.refused('places').headers['Retry-After'] === '600' && L.refused('pay_testkeys').headers['Retry-After'] === '600',
     'never asked to wait more than ten minutes, even for a door counted by the hour');
  is(JSON.parse(L.refused('pay_testkeys', 'The keys have been tested a lot.').body).error === 'The keys have been tested a lot.', 'a door can say it in its own words');

  /* ---- 4. Each door, at its limit -------------------------------------- */
  console.log('\n4. Each door, at its limit');
  /* Fills the count to one below the limit, then asks twice: the first goes
     through (and does whatever it does), the second is refused and nothing
     but the count is asked. */
  async function door(name, file, make, expect) {
    const h = require(FN(file)).handler;
    const d = L.DOORS[name];
    fresh();
    counts.set(name + '|' + ADDR, d.max - 1);
    const first = await quietly(() => h(make()));
    const mine = counted().filter((c) => c.p_bucket === name && c.p_key !== 'shop');
    const worked = others().length > 0;
    calls = [];
    const second = await quietly(() => h(make()));
    const done = others().map((c) => c.method + ' ' + c.url.replace('https://db.test', ''));
    /* Below the limit the door does its work: a door that answers 429 when
       refused answers something else; one that answers 204 either way (the
       reports, the visit's place) is seen going on to the database. */
    const wentOn = expect.status ? worked : first.statusCode !== 429;
    const okFirst = wentOn && mine.length === 1 && mine[0].p_key === ADDR && mine[0].p_max === d.max && mine[0].p_window === d.window;
    const okSecond = second.statusCode === (expect.status || 429) && done.length === 0 && (!expect.silent || logged.length === 0)
      && (!expect.check || expect.check(second));
    is(okFirst && okSecond, expect.what,
       'below the limit: ' + first.statusCode + (worked ? ', went on' : ', did nothing more') + ' (counted ' + JSON.stringify(mine) + ')\nat the limit: ' + second.statusCode +
       ' ' + JSON.stringify(second.headers || {}) + '\nand then: ' + (done.join(' | ') || 'nothing') + (logged.length ? '\nlogged: ' + logged.join(' | ') : ''));
  }
  const retry = (s) => (x) => x.headers && x.headers['Retry-After'] === String(s);

  await door('pay_status', 'pay-status.js', () => ev('GET', { queryStringParameters: { tx_ref: 'VB-AB12C-0a1b2c3d4e' } }),
    { check: retry(60), what: 'the payment status page: 120 a minute, then 429 (try in 60 seconds), and the payment is not looked up' });
  await door('pay_check', 'pay-status.js', () => ev('GET', { queryStringParameters: { check: '1' } }),
    { check: retry(60), what: 'the ways of paying on offer: 60 a minute, then 429, and nothing is read' });
  await door('pay_cancel', 'pay-status.js', () => ev('POST', { body: JSON.stringify({ action: 'cancel', tx_ref: 'VB-AB12C-0a1b2c3d4e' }) }),
    { check: retry(600), what: 'Cancel payment: 20 in ten minutes, then 429, and nothing is cancelled' });
  await door('pay_testkeys', 'pay-status.js', () => ev('POST', { queryStringParameters: { check: '1' }, body: JSON.stringify({ action: 'test-keys' }) }),
    { check: (x) => retry(600)(x) && /tested a lot/.test(x.body), what: 'Test the keys: 20 an hour, then 429 in its own words, and no provider is called' });
  await door('pay_quote', 'pay-quote.js', () => ev('POST', { body: JSON.stringify({ items: [{ sku: 'X', qty: 1 }], fulfilment: 'collection' }) }),
    { check: retry(600), what: 'the price before paying: 60 in ten minutes, then 429, and nothing is priced' });
  await door('places', 'places.js', () => ev('GET', { queryStringParameters: { list: 'countries' } }),
    { check: (x) => retry(600)(x) && x.headers['Cache-Control'] === 'no-store', what: 'the places lists: 60 in ten minutes, then 429, never kept by the CDN' });
  await door('rewards_check', 'rewards-check.js', () => ev('GET'),
    { check: retry(600), what: 'can the rewards read the platform: 20 in ten minutes, then 429, and the platform is not asked' });
  await door('staff_checkin', 'staff-signin.js', () => ev('POST', { body: JSON.stringify({ event: 'signin' }) }),
    { check: retry(600), what: 'a staff sign-in written down (build 93\'s guard): 30 in ten minutes, then 429, and nothing is written' });
  await door('lenco_unsigned', 'lenco-webhook.js', () => ev('POST', { body: '{"event":"collection.successful","data":{"reference":"x"}}' }),
    { check: retry(600), what: 'unsigned calls to Lenco\'s webhook: 30 in ten minutes, then 429, and not even noted as refused' });
  /* BUILD 95 (D13): Flutterwave's webhook, the same as Lenco's. */
  await door('flw_unsigned', 'pay-webhook.js', () => ev('POST', { headers: { 'x-nf-client-connection-ip': ADDR, 'verif-hash': 'not-the-phrase' }, body: '{"event":"charge.completed","data":{"tx_ref":"x"}}' }),
    { check: retry(600), what: 'calls to Flutterwave\'s webhook with the wrong secret hash (D13): 30 in ten minutes, then 429, and not even noted as refused' });
  await door('csp_report', 'csp-report.js', () => ev('POST', { body: JSON.stringify({ 'csp-report': { 'document-uri': 'https://s/', 'effective-directive': 'img-src', 'blocked-uri': 'https://a.example/p.png' } }) }),
    { status: 204, silent: true, what: 'the security policy\'s reports: 30 in ten minutes, then still 204, and nothing is logged or kept' });
  await door('visit_where', 'visit-where.js', () => ev('POST', { headers: { 'x-nf-client-connection-ip': ADDR, 'x-country': 'ZM' }, body: JSON.stringify({ session: 'abcdef0123456789' }) }),
    { status: 204, silent: true, what: 'where a visit came from: 30 in ten minutes, then still 204, and nothing is read or written' });

  console.log('\nWhat is not counted');
  fresh();
  counts.set('lenco_unsigned|' + ADDR, 1000);
  const raw = JSON.stringify({ event: 'collection.successful', data: { reference: 'not-ours' } });
  const sig = crypto.createHmac('sha512', crypto.createHash('sha256').update(LENCO_TOKEN).digest('hex')).update(raw).digest('hex');
  const signed = await quietly(() => require(FN('lenco-webhook.js')).handler(ev('POST', { headers: { 'x-nf-client-connection-ip': ADDR, 'x-lenco-signature': sig }, body: raw })));
  is(signed.statusCode !== 429 && signed.statusCode !== 401 && !counted().some((c) => c.p_bucket === 'lenco_unsigned'),
     'Lenco\'s own signed calls, even from a connection over the unsigned limit: never counted, never refused', signed.statusCode + ' ' + JSON.stringify(counted()));
  /* BUILD 95 (D13): Flutterwave's own notices, with the right hash, are never
     counted; a call with no Flutterwave header at all costs nothing, as before. */
  fresh();
  counts.set('flw_unsigned|' + ADDR, 1000);
  process.env.FLW_WEBHOOK_HASH = 'the-right-phrase-for-the-checks';
  const flwRight = await quietly(() => require(FN('pay-webhook.js')).handler(ev('POST', { headers: { 'x-nf-client-connection-ip': ADDR, 'verif-hash': 'the-right-phrase-for-the-checks' }, body: '{}' })));
  delete process.env.FLW_WEBHOOK_HASH;
  is(flwRight.statusCode === 200 && !counted().some((c) => c.p_bucket === 'flw_unsigned'),
     'Flutterwave\'s own notices (the right hash), even from a connection over the limit: never counted, never refused', flwRight.statusCode + ' ' + JSON.stringify(counted()));
  fresh();
  const flwBare = await quietly(() => require(FN('pay-webhook.js')).handler(ev('POST', { body: '{"data":{"tx_ref":"x"}}' })));
  is(flwBare.statusCode === 401 && calls.length === 0, 'a call to Flutterwave\'s webhook with no Flutterwave header: refused (401) and, as before, not counted and nothing read or written',
     flwBare.statusCode + ' ' + JSON.stringify(calls.map((c) => c.method + ' ' + c.url)));
  fresh();
  await quietly(() => require(FN('staff-signin.js')).handler(ev('POST', { body: JSON.stringify({ event: 'failed', email: 'someone@example.com' }) })));
  is(!counted().some((c) => c.p_bucket === 'staff_checkin'), 'a wrong password is not counted as a sign-in (it keeps its own limits, build 93)');
  fresh();
  await quietly(() => require(FN('pay-status.js')).handler(ev('GET', { queryStringParameters: { tx_ref: 'not a reference' } })));
  is(counted().length === 0, 'a request turned away before any work (an unreadable reference) is not counted');
  fresh();
  await quietly(() => require(FN('csp-report.js')).handler(ev('POST', { body: JSON.stringify({ 'csp-report': { 'blocked-uri': 'chrome-extension://abc/x.js', 'effective-directive': 'script-src' } }) })));
  is(counted().length === 0, 'a report from a visitor\'s own extension, which is dropped, is not counted');

  /* ---- 5. The scheduled jobs ------------------------------------------- */
  console.log('\n5. Each scheduled job, run again inside its gap');
  for (const job of Object.keys(L.JOBS)) {
    const h = require(FN(job + '.js')).handler;
    fresh();
    await quietly(() => h({}));
    const first = counted().find((c) => c.p_bucket === 'job') || {};
    const firstRan = others().length > 0;
    calls = [];
    const again = await quietly(() => h({}));
    let b = {};
    try { b = JSON.parse(again.body); } catch (e) {}
    is(first.p_key === job && first.p_max === 1 && first.p_window === L.JOBS[job] && firstRan
       && again.statusCode === 200 && b.skipped && others().length === 0,
       job + ': once in ' + L.JOBS[job] + '; run again sooner, it does nothing and says so',
       'first: ' + JSON.stringify(first) + (firstRan ? ', ran' : ', did not run') + '\nagain: ' + again.statusCode + ' ' + again.body + '\nthen: ' + others().map((c) => c.url).join(' | '));
  }
  fresh(); counter = 'down';
  const down = await quietly(() => require(FN('pay-reconcile.js')).handler({}));
  let db = {};
  try { db = JSON.parse(down.body); } catch (e) {}
  is(!db.skipped, 'a job whose gap cannot be checked runs as before: a missed run costs more than a spare one');
  let jobThrew = '';
  try { await L.tooSoon('no-such-job'); } catch (e) { jobThrew = e.message; }
  is(/No gap is set for the job no-such-job/.test(jobThrew), 'a job with no gap set is a mistake that shows at once');

  console.log(failures ? '\n  ✗ ' + failures + ' of ' + checks + ' checks FAILED' : '\n  the limits on the open doors: all ' + checks + ' checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.log('  ✗ the checks themselves broke: ' + (e && e.stack || e)); process.exit(1); });
