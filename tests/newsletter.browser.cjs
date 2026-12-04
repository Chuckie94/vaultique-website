/* ===========================================================================
   THE NEWSLETTER FORM, AS A VISITOR USES IT -- build 76, in a real browser

   The real index.html and assets/app.js, talking to the real newsletter
   function (netlify/functions/newsletter.js), which talks to a stand-in for
   this website's Supabase. What the visitor is told for a new address, for
   one that unsubscribed earlier, when the shop's email is not working, and
   the old way still working before the SQL or the service key is in place.

   BUILD 97 · a new address is sent the welcome email at once (it was never
   sent by itself before). So the first check also looks for it, and the
   emails are counted afresh after it: the checks on the confirmation link
   that follow are as they were. And: the button while the welcome goes,
   one join for two presses, and the tick when opening an account, which
   now joins the same way (with the welcome) rather than past it.
   =========================================================================== */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x ? '\n      ' + x : '')); } };

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/json' };
let SUBS, MAILS, MAIL_ON, OLD_RPC_CALLS, NL_POSTS, NL_DELAY;
function reset() {
  SUBS = { 'gone@example.com': { email: 'gone@example.com', unsubscribed_at: '2026-09-01' } };
  MAILS = []; MAIL_ON = true; OLD_RPC_CALLS = []; NL_POSTS = []; NL_DELAY = 0;
}
reset();

const read = (req) => new Promise((r) => { let d = ''; req.on('data', (c) => d += c); req.on('end', () => r(d)); });
let base = '', FN = null;
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname;
  const body = await read(req);
  const send = (code, o, type) => { res.writeHead(code, { 'Content-Type': type || 'application/json' }); res.end(o === undefined ? '' : (typeof o === 'string' ? o : JSON.stringify(o))); };
  const service = (req.headers.authorization || '') === 'Bearer service-key';

  if (p === '/.netlify/functions/newsletter') {
    try { NL_POSTS.push(JSON.parse(body || '{}').email); } catch (e) { NL_POSTS.push(null); }
    if (NL_DELAY) await new Promise((r) => setTimeout(r, NL_DELAY));
    const r = await FN({ httpMethod: req.method, body, headers: req.headers, queryStringParameters: Object.fromEntries(u.searchParams) });
    res.writeHead(r.statusCode, r.headers || {}); return res.end(r.body || '');
  }
  if (p === '/web/rest/v1/site_settings') {
    const key = (u.searchParams.get('key') || '').replace('eq.', '');
    if (key === 'general') return send(200, [{ data: { businessName: 'Vaultique', currency: 'ZMW' } }]);
    if (key === 'notifications') return send(200, [{ data: { emailEnabled: MAIL_ON, smtpHost: 'smtp.example', senderEmail: 'shop@example.com' } }]);
    return send(200, []);
  }
  if (p === '/web/rest/v1/site_settings_private' && service) return send(200, [{ data: {} }]);
  if (p === '/web/rest/v1/rpc/newsletter_join' && service) {
    const b = JSON.parse(body), k = b.p_email.toLowerCase(), r = SUBS[k];
    if (!r) { SUBS[k] = { email: b.p_email, unsubscribed_at: null }; return send(200, { state: 'joined' }); }
    if (!r.unsubscribed_at) return send(200, { state: 'already' });
    if (r.asked) return send(200, { state: 'wait' });
    r.asked = true;
    return send(200, { state: 'confirm', token: 'ab'.repeat(24), email: r.email });
  }
  if (p === '/web/rest/v1/subscribers' && service && req.method === 'PATCH') {
    const b = JSON.parse(body || '{}');
    if ('welcome_tried_at' in b) {                       // build 97: the welcome's record, on that address
      const row = SUBS[(u.searchParams.get('email') || '').replace('eq.', '').toLowerCase()];
      if (row) Object.assign(row, b);
      return send(204);
    }
    Object.values(SUBS).forEach((s) => { s.asked = false; });
    return send(204);
  }
  if (p === '/web/rest/v1/rpc/subscribe_email') {
    OLD_RPC_CALLS.push(JSON.parse(body));
    return send(200, true);
  }
  if (p.startsWith('/web/rest/v1/')) return send(200, []);
  if (p === '/api/products') return send(200, { products: [] });
  if (p.startsWith('/pos/')) return send(200, [{ id: 1, state: { products: [] } }]);
  if (p === '/config.js') return send(200, 'window.VBP_CONFIG={SUPABASE_URL:"' + base + '/web",SUPABASE_ANON_KEY:"anon-key"};', TYPES['.js']);
  let file = path.join(ROOT, p);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
  res.end(fs.readFileSync(file));
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
  Object.assign(process.env, {
    WEB_SUPABASE_URL: base + '/web', WEB_SUPABASE_ANON_KEY: 'anon-key',
    POS_SUPABASE_URL: base + '/pos', POS_SUPABASE_KEY: 'pos-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-key', URL: base,
  });
  const F = path.join(ROOT, 'netlify', 'functions');
  require(path.join(F, 'send-email'))._internals.sendMail = async (m) => { MAILS.push(m); };
  FN = require(path.join(F, 'newsletter')).handler;

  const browser = await chromium.launch();
  const errors = [];
  async function subscribe(email) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(base + '/');
    await page.waitForSelector('#nlForm', { state: 'attached' });
    await page.locator('#nlEmail').scrollIntoViewIfNeeded();
    await page.fill('#nlEmail', email);
    await page.click('#nlBtn');
    await page.waitForFunction(() => {
      const ok = document.querySelector('#nlSuccess'), bad = document.querySelector('#nlError');
      return (ok && ok.classList.contains('show')) || (bad && bad.classList.contains('show'));
    }, null, { timeout: 10000 });
    const out = await page.evaluate(() => ({
      ok: document.querySelector('#nlSuccess').classList.contains('show'),
      said: document.querySelector('#nlSuccess').textContent,
      err: document.querySelector('#nlError').classList.contains('show') ? document.querySelector('#nlError').textContent : '',
      formHidden: document.querySelector('#nlForm').classList.contains('hide'),
      btn: { disabled: document.querySelector('#nlBtn').disabled, text: document.querySelector('#nlBtn').textContent },
    }));
    await page.close();
    return out;
  }

  try {
    console.log('\nA new address');
    let r = await subscribe('new@example.com');
    is(r.ok && r.formHidden && /on the list/i.test(r.said) && SUBS['new@example.com'], 'is thanked and on the list, as before', JSON.stringify(r));
    is(MAILS.length === 1 && MAILS[0].to === 'new@example.com' && MAILS[0].subject === 'Welcome to the list' &&
       SUBS['new@example.com'].welcomed_at && SUBS['new@example.com'].welcome_tries === 1,
       'build 97: and is sent the welcome email at once, recorded on the address', JSON.stringify(MAILS.map((m) => [m.to, m.subject])));
    MAILS = [];                                          // the checks below count the confirmation link alone, as before

    console.log('\nAn address that unsubscribed earlier');
    r = await subscribe('gone@example.com');
    is(r.ok && /emailed a link to gone@example\.com/.test(r.said) && SUBS['gone@example.com'].unsubscribed_at,
       'is told to look for the link in that inbox, and stays off the list until it is followed', JSON.stringify(r));
    is(MAILS.length === 1 && MAILS[0].to === 'gone@example.com', 'the link went to that address');
    r = await subscribe('gone@example.com');
    is(r.ok && /a little while ago/.test(r.said) && MAILS.length === 1, 'asked again, it says the link already went, and sends no second one', JSON.stringify(r));

    console.log('\nWhen the shop\'s email is not working');
    reset(); MAIL_ON = false;
    r = await subscribe('gone@example.com');
    is(!r.ok && /could not send the email/.test(r.err), 'the visitor is told plainly, not told to wait for an email that is not coming', JSON.stringify(r));
    is(r.btn && r.btn.disabled === false && r.btn.text === 'Subscribe', 'build 97: and the button is given back, to try again', JSON.stringify(r.btn));

    console.log('\nBuild 97 · the button while the welcome goes');
    reset(); NL_DELAY = 1500;
    let page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(base + '/');
    await page.waitForSelector('#nlForm', { state: 'attached' });
    await page.locator('#nlEmail').scrollIntoViewIfNeeded();
    await page.fill('#nlEmail', 'quick@example.com');
    await page.evaluate(() => { const f = document.querySelector('#nlForm'); f.requestSubmit(); f.requestSubmit(); f.requestSubmit(); });
    const busy = await page.evaluate(() => ({ disabled: document.querySelector('#nlBtn').disabled, text: document.querySelector('#nlBtn').textContent }));
    is(busy.disabled && busy.text === 'One moment…', 'the button says it is working, and cannot be pressed again', JSON.stringify(busy));
    await page.waitForFunction(() => document.querySelector('#nlSuccess').classList.contains('show'), null, { timeout: 10000 });
    is(NL_POSTS.length === 1 && MAILS.length === 1 && MAILS[0].to === 'quick@example.com',
       'three presses while it works: one join, one welcome', JSON.stringify([NL_POSTS, MAILS.map((m) => m.to)]));
    await page.close();
    NL_DELAY = 0;

    console.log('\nBuild 97 · the tick when opening an account');
    reset();
    page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(base + '/');
    await page.waitForFunction(() => window.VBP_ACCOUNT && window.VBP_ACCOUNT.hooks && typeof window.VBP_ACCOUNT.hooks.subscribe === 'function',
                               null, { timeout: 10000 });
    await page.evaluate(() => window.VBP_ACCOUNT.hooks.subscribe('newaccount@example.com'));
    is(NL_POSTS.length === 1 && NL_POSTS[0] === 'newaccount@example.com' && SUBS['newaccount@example.com'] && OLD_RPC_CALLS.length === 0,
       'joins through the website\'s newsletter function, as the band does, rather than the database directly', JSON.stringify([NL_POSTS, OLD_RPC_CALLS]));
    is(MAILS.length === 1 && MAILS[0].to === 'newaccount@example.com' && MAILS[0].subject === 'Welcome to the list',
       'so the new address is sent the welcome email too', JSON.stringify(MAILS.map((m) => m.to)));
    MAILS = [];
    await page.evaluate(() => window.VBP_ACCOUNT.hooks.subscribe('gone@example.com'));
    is(SUBS['gone@example.com'].unsubscribed_at && MAILS.length === 1 && MAILS[0].to === 'gone@example.com' && OLD_RPC_CALLS.length === 0,
       'an address that left the list is not put back by opening an account: the confirmation link goes, as from the band',
       JSON.stringify([SUBS['gone@example.com'], MAILS.map((m) => m.to)]));
    const key97 = process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    await page.evaluate(() => window.VBP_ACCOUNT.hooks.subscribe('nokey@example.com'));
    process.env.SUPABASE_SERVICE_ROLE_KEY = key97;
    is(OLD_RPC_CALLS.length === 1 && OLD_RPC_CALLS[0].p_email === 'nokey@example.com' && !('p_rejoin' in OLD_RPC_CALLS[0]),
       'without the service key in Netlify: the old way, as before build 97 (which never puts back an address that left)', JSON.stringify(OLD_RPC_CALLS));
    await page.close();

    console.log('\nThe old way, until everything is in place');
    reset();
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    r = await subscribe('new@example.com');
    is(r.ok && OLD_RPC_CALLS.length === 1 && OLD_RPC_CALLS[0].p_email === 'new@example.com',
       'without the service key in Netlify, the form joins through the database directly, as build 75 did', JSON.stringify(OLD_RPC_CALLS));
    process.env.SUPABASE_SERVICE_ROLE_KEY = key;

    is(!errors.length, 'no errors on the page', errors.join(' | '));
  } finally {
    await browser.close();
    server.close();
  }
  console.log(failures ? '\n  ✗ ' + failures + ' of ' + checks + ' checks FAILED' : '\n  the newsletter form: all ' + checks + ' checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.log('  ✗ the test itself failed: ' + (e && e.stack || e)); process.exit(1); });
