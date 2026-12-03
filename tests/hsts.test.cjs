/* ===========================================================================
   HSTS: HOW LONG, AND READY FOR THE PRELOAD LIST (website build 94)
   tools/hsts.cjs, and tools/live-check.cjs's section 10

     1. the header read as a browser reads it: the first of two, its
        max-age, includeSubDomains and preload, in any letter case;
     2. how long: a year or more is enough, less is not;
     3. which domain the preload list would take, and where it does not
        apply (a netlify.app address, a computer on the network);
     4. the preload list's seven requirements, each failing on its own,
        on a stand-in for the live site: Netlify as it is today (not
        asked for), ready, two headers, the bare domain's redirect to
        www without it, http:// going straight to www, www without
        HTTPS, a site that cannot be asked;
     5. with Node's own fetch: a redirect is seen as a redirect, not
        followed;
     6. the live check itself, against a stand-in on this computer, over
        http:// and over HTTPS (a certificate made for the run).
   =========================================================================== */
'use strict';
const http = require('http');
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

let checks = 0, failures = 0;
const ok = (m) => { checks++; console.log('  ✓ ' + m); };
const fail = (m, x) => { checks++; failures++; console.log('  ✗ ' + m + (x ? '\n      ' + String(x).replace(/\n/g, '\n      ') : '')); };
const is = (c, m, x) => (c ? ok(m) : fail(m, x));

const ROOT = path.resolve(__dirname, '..');
const H = require(path.join(ROOT, 'tools', 'hsts.cjs'));

/* A stand-in for the live site: each address answers as given. */
function site(answers) {
  return async (url) => {
    const a = answers[url];
    if (!a) throw Object.assign(new Error('fetch failed'), { cause: { code: 'ENOTFOUND' } });
    if (a.error) throw Object.assign(new Error('fetch failed'), { cause: { code: a.error } });
    const headers = new Map(Object.entries(a.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    return { status: a.status, headers: { get: (k) => headers.get(k.toLowerCase()) || null }, body: null };
  };
}
const dnsWith = (names) => async (n) => { if (names.indexOf(n) < 0) throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' }); return { address: '192.0.2.1' }; };

const SHOP = 'shop.example';
const NETLIFY = 'max-age=31536000';
const READY = 'max-age=63072000; includeSubDomains; preload';
function netlifyToday(over) {
  return Object.assign({
    'http://shop.example/': { status: 301, headers: { Location: 'https://shop.example/' } },
    'https://shop.example/': { status: 200, headers: { 'Strict-Transport-Security': NETLIFY } },
    'https://www.shop.example/': { status: 301, headers: { Location: 'https://shop.example/', 'Strict-Transport-Security': NETLIFY } },
  }, over || {});
}

(async function main() {
  console.log('\nThe header, read as a browser reads it');
  let p = H.parse(NETLIFY);
  is(p.present && p.count === 1 && p.maxAge === 31536000 && !p.sub && !p.preload, 'Netlify\'s own: a year, nothing more', JSON.stringify(p));
  p = H.parse('MAX-AGE="63072000" ; IncludeSubDomains;PRELOAD');
  is(p.maxAge === 63072000 && p.sub && p.preload, 'any letter case, quotes and spaces', JSON.stringify(p));
  p = H.parse('max-age=31536000, max-age=63072000; includeSubDomains; preload');
  is(p.count === 2 && p.maxAge === 31536000 && !p.sub && !p.preload, 'two headers: counted as two, and only the first obeyed', JSON.stringify(p));
  p = H.parse('includeSubDomains; preload');
  is(p.present === false && p.maxAge === null, 'no max-age: no header worth the name');
  is(H.parse('max-age=0; preloaded').preload === false, '"preloaded" is not "preload"');

  console.log('\nHow long');
  is(H.length(NETLIFY).verdict === 'long' && H.length(NETLIFY).days === 365, 'a year: enough (365 days)');
  is(H.length(READY).verdict === 'long' && H.length(READY).days === 730, 'two years: enough (730 days)');
  is(H.length('max-age=86400').verdict === 'short' && H.length('max-age=86400').days === 1, 'a day: too short');
  is(H.length('max-age=31535999').verdict === 'short', 'a second under a year: too short');
  is(H.length('').verdict === 'none' && H.length(null).verdict === 'none', 'none at all: nothing to measure');
  is(H.length('max-age=31536000, max-age=60').twice === true, 'two arriving: said');

  console.log('\nWhich domain the preload list would take');
  is(H.domainOf('https://vaultiqueboutique.com') === 'vaultiqueboutique.com', 'the shop\'s own domain, as it is');
  is(H.domainOf('https://www.vaultiqueboutique.com') === 'vaultiqueboutique.com', 'www. taken off: the list takes the bare domain');
  is(H.domainOf('https://vaultique.netlify.app') === null, 'a netlify.app address: not the shop\'s to put on the list');
  is(H.domainOf('http://127.0.0.1:8080') === null && H.domainOf('http://localhost:8888') === null, 'this computer: nothing to check');
  is(H.domainOf('not an address') === null, 'nonsense: nothing');

  console.log('\nThe seven requirements, on a stand-in site');
  let f = await H.gather('https://' + SHOP, site(netlifyToday()), dnsWith(['www.' + SHOP]));
  let v = H.preload(f);
  is(f.domain === SHOP && f.http.status === 301 && f.https.header === NETLIFY && f.www.exists === true && !f.www.error,
     'Netlify as it is today: everything asked, nothing followed', JSON.stringify(f));
  is(!v.ready && v.wants.length === 2 && /includeSubDomains/.test(v.wants[0]) && /^preload/.test(v.wants[1]),
     'not ready: it wants includeSubDomains and preload, nothing else', v.wants.join(' | '));
  is(H.parse(f.https.header).preload === false, 'and it has not asked for the list (no preload word), so the live check says so plainly');

  f = await H.gather('https://www.' + SHOP, site(netlifyToday({ 'https://shop.example/': { status: 200, headers: { 'Strict-Transport-Security': READY } } })),
    dnsWith(['www.' + SHOP]));
  v = H.preload(f);
  is(v.ready && !v.wants.length && !v.unknown.length, 'one header, two years, includeSubDomains and preload, redirects in order: ready',
     v.wants.join(' | '));

  f = await H.gather('https://' + SHOP, site(netlifyToday({
    'https://shop.example/': { status: 200, headers: { 'Strict-Transport-Security': NETLIFY + ', ' + READY } } })), dnsWith([]));
  v = H.preload(f);
  is(!v.ready && v.wants.some((w) => /exactly one .* \(2 arrive\)/.test(w)), 'Netlify\'s and the shop\'s both arriving: not ready, and why',
     v.wants.join(' | '));

  f = await H.gather('https://' + SHOP, site(netlifyToday({
    'https://shop.example/': { status: 301, headers: { Location: 'https://www.shop.example/', 'Strict-Transport-Security': NETLIFY } },
    'https://www.shop.example/': { status: 200, headers: { 'Strict-Transport-Security': READY } } })), dnsWith(['www.' + SHOP]));
  v = H.preload(f);
  is(!v.ready && v.wants.every((w) => /on https:\/\/shop\.example's redirect/.test(w)) && v.wants.length === 2,
     'the bare domain redirecting to www with Netlify\'s own header: not ready, even though www has the right one',
     v.wants.join(' | '));

  f = await H.gather('https://' + SHOP, site(netlifyToday({
    'http://shop.example/': { status: 301, headers: { Location: 'https://www.shop.example/' } },
    'https://shop.example/': { status: 200, headers: { 'Strict-Transport-Security': READY } } })), dnsWith([]));
  v = H.preload(f);
  is(!v.ready && v.wants.length === 1 && /must redirect to https:\/\/shop\.example first \(it goes to https:\/\/www\.shop\.example\)/.test(v.wants[0]),
     'http:// going straight to www: not ready (the same host first)', v.wants.join(' | '));

  f = await H.gather('https://' + SHOP, site(netlifyToday({
    'http://shop.example/': { status: 200, headers: {} },
    'https://shop.example/': { status: 200, headers: { 'Strict-Transport-Security': READY } } })), dnsWith([]));
  v = H.preload(f);
  is(!v.ready && /answered 200/.test(v.wants.join()), 'http:// serving the shop without redirecting: not ready', v.wants.join(' | '));

  f = await H.gather('https://' + SHOP, site(netlifyToday({
    'https://shop.example/': { status: 200, headers: { 'Strict-Transport-Security': READY } },
    'https://www.shop.example/': { error: 'ERR_TLS_CERT_ALTNAME_INVALID' } })), dnsWith(['www.' + SHOP]));
  v = H.preload(f);
  is(!v.ready && v.wants.length === 1 && /www\.shop\.example must answer over HTTPS \(ERR_TLS_CERT_ALTNAME_INVALID\)/.test(v.wants[0]),
     'www in the DNS but not answering over HTTPS: not ready', v.wants.join(' | '));
  f = await H.gather('https://' + SHOP, site(netlifyToday({
    'https://shop.example/': { status: 200, headers: { 'Strict-Transport-Security': READY } },
    'https://www.shop.example/': { error: 'ECONNREFUSED' } })), dnsWith([]));
  is(H.preload(f).ready && f.www.exists === false, 'no www in the DNS: nothing asked of it, and ready');

  f = await H.gather('https://' + SHOP, site(netlifyToday({
    'https://shop.example/': { status: 200, headers: { 'Strict-Transport-Security': 'max-age=600; includeSubDomains; preload' } } })), dnsWith([]));
  v = H.preload(f);
  is(!v.ready && v.wants.length === 1 && /at least a year .* \(it is 0 days\)/.test(v.wants[0]), 'ten minutes: not ready', v.wants.join(' | '));

  f = await H.gather('https://' + SHOP, site(netlifyToday({ 'http://shop.example/': { error: 'ETIMEDOUT' },
    'https://shop.example/': { status: 200, headers: { 'Strict-Transport-Security': READY } } })), dnsWith([]));
  v = H.preload(f);
  is(!v.ready && v.unknown.length === 1 && /could not be asked \(ETIMEDOUT\)/.test(v.unknown[0]),
     'a site that cannot be asked: never called ready', v.unknown.join(' | '));
  f = await H.gather('https://vaultique.netlify.app', site({}), dnsWith([]));
  is(f.domain === null, 'a netlify.app address: nothing is asked at all');

  console.log('\nNode\'s own fetch: a redirect is seen, not followed');
  const asked = [];
  const stand = http.createServer((req, res) => {
    asked.push(req.url);
    if (req.url === '/') { res.writeHead(301, { Location: 'https://shop.example/', 'Strict-Transport-Security': READY }); return res.end(''); }
    res.writeHead(404); res.end('');
  });
  await new Promise((r) => stand.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + stand.address().port;
  const got = await H._internals.ask(fetch, base + '/');
  is(got.status === 301 && got.location === 'https://shop.example/' && got.header === READY,
     'the 301 itself, with its Location and its header', JSON.stringify(got));
  is(asked.length === 1, 'and nothing else was asked', asked.join(', '));
  const none = await H._internals.ask(fetch, 'http://127.0.0.1:1/');
  is(!!none.error && !none.status, 'a closed door: an error, never an answer', JSON.stringify(none));

  stand.close();

  console.log('\nThe live check\'s section 10, against a stand-in on this computer');
  /* The shop's page at /, and nothing else: enough for the live check to
     run every section and reach its last. */
  const shop = http.createServer((req, res) => {
    if (req.url === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<!doctype html><title>The shop</title>'); }
    res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('');
  });
  await new Promise((r) => shop.listen(0, '127.0.0.1', r));
  const shopBase = 'http://127.0.0.1:' + shop.address().port;
  const out = await new Promise((done) => {
    const pr = spawn(process.execPath, [path.join(ROOT, 'tools', 'live-check.cjs'), shopBase], { env: process.env });
    let o = '';
    pr.stdout.on('data', (d) => { o += d; });
    pr.stderr.on('data', (d) => { o += d; });
    const t = setTimeout(() => pr.kill(), 120000);
    pr.on('close', () => { clearTimeout(t); done(o); });
  });
  const s10 = (/\n10\. HSTS[^\n]*\n([\s\S]*?)(\n\s*\n|$)/.exec(out) || [])[1] || '';
  is(/! this address is http:\/\/, and HSTS only arrives over HTTPS/.test(s10), 'an http:// address: told to use the https:// one', s10);
  is(/- the preload list: only for the shop's own domain, so nothing to check on 127\.0\.0\.1/.test(s10),
     'and the preload list is not for this computer: a plain line, not a mark against it', s10);
  is(!/✗/.test(s10), 'and no cross in the section', s10);
  shop.close();

  /* Over HTTPS, with a certificate made for this run (openssl), so the
     header is read as on the live site. */
  console.log('\nThe live check\'s section 10 over HTTPS: how long');
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vbp-hsts-'));
  const made = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost',
    '-addext', 'subjectAltName=DNS:localhost', '-keyout', path.join(TMP, 'key.pem'), '-out', path.join(TMP, 'cert.pem')], { encoding: 'utf8' });
  if (made.status !== 0 || !fs.existsSync(path.join(TMP, 'cert.pem'))) {
    console.log('  (skipped: openssl is not on this computer, so the HTTPS part did not run; it runs where openssl is, as on GitHub)');
  } else {
    let STS = '';
    const sec = https.createServer({ key: fs.readFileSync(path.join(TMP, 'key.pem')), cert: fs.readFileSync(path.join(TMP, 'cert.pem')) }, (req, res) => {
      const h = { 'Content-Type': req.url === '/' ? 'text/html' : 'text/plain' };
      if (STS) h['Strict-Transport-Security'] = STS;
      if (req.url === '/') { res.writeHead(200, h); return res.end('<!doctype html><title>The shop</title>'); }
      res.writeHead(404, h); res.end('');
    });
    await new Promise((r) => sec.listen(0, '127.0.0.1', r));
    const secBase = 'https://localhost:' + sec.address().port;
    const env = Object.assign({}, process.env, { NODE_EXTRA_CA_CERTS: path.join(TMP, 'cert.pem') });
    const section = async () => {
      const o = await new Promise((done) => {
        const pr = spawn(process.execPath, [path.join(ROOT, 'tools', 'live-check.cjs'), secBase], { env });
        let t = '';
        pr.stdout.on('data', (d) => { t += d; });
        pr.stderr.on('data', (d) => { t += d; });
        const k = setTimeout(() => pr.kill(), 120000);
        pr.on('close', () => { clearTimeout(k); done(t); });
      });
      return (/\n10\. HSTS[^\n]*\n([\s\S]*?)(\n\s*\n|$)/.exec(o) || [])[1] || o.slice(-600);
    };
    STS = NETLIFY;
    let t = await section();
    is(/✓ browsers keep to HTTPS for 365 days after each visit/.test(t) && !/✗/.test(t), 'Netlify\'s own year: a tick', t);
    STS = 'max-age=86400';
    t = await section();
    is(/✗ browsers keep to HTTPS for only 1 day after a visit: it should be at least a year/.test(t), 'a day: a cross, saying why', t);
    STS = NETLIFY + ', ' + READY;
    t = await section();
    is(/✓ browsers keep to HTTPS for 365 days/.test(t) && /! two Strict-Transport-Security headers arrive; browsers obey only the first/.test(t),
       'two arriving: the first is measured, and the second is worth knowing', t);
    STS = '';
    t = await section();
    is(/- no Strict-Transport-Security to measure \(section 2 says why\)/.test(t) && !/✗/.test(t), 'none: a plain line here (section 2 has the note)', t);
    sec.close();
  }
  fs.rmSync(TMP, { recursive: true, force: true });

  console.log(failures ? '\n  ✗ ' + failures + ' of ' + checks + ' checks FAILED' : '\n  HSTS: all ' + checks + ' checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.log('  ✗ the test itself failed: ' + (e && e.stack || e)); process.exit(1); });
