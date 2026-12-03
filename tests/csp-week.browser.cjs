/* ===========================================================================
   ADMIN > SETTINGS > SECURITY: THE SECURITY POLICY'S WEEK (website build 94)
   -- in a real browser

   The real admin.html, shell.js, settings-ui.js and settings/security.js;
   Supabase and the health check answered here (the harness of
   tests/backups-admin.browser.cjs).

     - before supabase-limits.sql: which SQL to run, and where the reports
       are until then; a role without Settings: told so
     - each verdict as the database gives it: watching, reports, waiting
       for a card payment, clean (with and without Lenco's cards on offer)
     - the seven days, the kinds of report, Lusaka's time
     - what Netlify holds for the next deploy, asked of the health check
       with the signed-in administrator's own token
     - a report's words are shown as words: one carrying HTML runs nothing
     - the steps to enforce the whole policy, and to go back
     - a phone's width; no errors

   SHOTS=<folder> keeps pictures.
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
const J = o => JSON.stringify(o);
const SHOTS = process.env.SHOTS || '';

const SUPA = `
(function () {
  var S = window.__SETUP || {};
  var DB = { site_settings: S.pub || {}, site_settings_private: S.priv || {} };
  window.__writes = [];
  window.__rpc = [];
  function answer(st) {
    if (st.table === 'admins') return { data: [{ id: 'u1' }], error: null };
    if (st.table === 'site_settings' || st.table === 'site_settings_private') {
      var rows = DB[st.table];
      if (st.op === 'upsert') {
        window.__writes.push({ table: st.table, row: JSON.parse(JSON.stringify(st.row)) });
        rows[st.row.key] = st.row.data;
        return { data: null, error: null };
      }
      if (st.key) return { data: rows[st.key] ? { data: rows[st.key] } : null, error: null };
      return { data: Object.keys(rows).map(function (k) { return { key: k, data: rows[k] }; }), error: null };
    }
    if (st.op !== 'select') window.__writes.push({ table: st.table, op: st.op, row: st.row ? JSON.parse(JSON.stringify(st.row)) : null });
    if (st.table === 'backup_runs') {
      if (S.missing) return { data: null, error: { message: 'Could not find the table public.backup_runs in the schema cache' } };
      return { data: S.runs || [], error: null };
    }
    return { data: st.one ? null : [], error: null, count: 0 };
  }
  function from(table) {
    var st = { table: table, op: 'select', key: null, row: null, one: false, open: false };
    var b = {};
    ['select','neq','gt','gte','lt','lte','order','limit','range','is','or','not','ilike','like','match','filter','contains']
      .forEach(function (k) { b[k] = function () { return b; }; });
    b.in = function (col) { if (col === 'review_state') st.open = true; return b; };
    b.eq = function (col, val) { if (col === 'key') st.key = val; return b; };
    b.single = b.maybeSingle = function () { st.one = true; return b; };
    b.upsert = function (row) { st.op = 'upsert'; st.row = row; return b; };
    b.insert = function (row) { st.op = 'insert'; st.row = row; return b; };
    b.update = function (row) { st.op = 'update'; st.row = row; return b; };
    b.delete = function () { st.op = 'delete'; return b; };
    b.then = function (ok, bad) { return Promise.resolve(answer(st)).then(ok, bad); };
    return b;
  }
  function rpcAnswer(n, a) {
    window.__rpc.push([n, a]);
    if (n === 'my_access') return { data: S.access, error: null };
    if (n === 'risk_summary') {
      if (S.missing) return { data: null, error: { message: 'Could not find the function public.risk_summary(p_days) in the schema cache' } };
      if (S.refused) return { data: { ok: false, why: 'not_allowed' }, error: null };
      return { data: Object.assign({}, S.summary, { days: a.p_days }), error: null };
    }
    if (n === 'risk_decide') {
      var c = (S.cases || []).filter(function (x) { return x.id === a.p_id; })[0];
      if (!c) return { data: { ok: false, why: 'not_found' }, error: null };
      if (a.p_decision === 'reject' && !a.p_note) return { data: { ok: false, why: 'say_why' }, error: null };
      c.review_state = { approve: 'approved', reject: 'rejected', escalate: 'escalated' }[a.p_decision];
      return { data: { ok: true, state: c.review_state, release: a.p_decision === 'approve' && c.action === 'held' && c.moment === 'payment_paid' }, error: null };
    }
    if (n === 'audit_verify') return { data: S.verify || { ok: true, checked: 1204, entries: 1204, lastAt: '2026-11-27T00:10:00Z', anchors: 9 }, error: null };
    if (n === 'csp_week') {
      if (S.week === 'missing') return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.csp_week without parameters in the schema cache' } };
      if (S.week === 'refused') return { data: null, error: { code: '42501', message: 'Only the owner, or a role with Settings ticked, can see the reports of the security policy.' } };
      return { data: S.week, error: null };
    }
    return { data: null, error: null };
  }
  window.supabase = { createClient: function () {
    var session = { access_token: 'owner-session-token', user: { id: 'u1', email: 'owner@example.com', email_confirmed_at: 'x' } };
    return {
      auth: {
        getSession: function () { return Promise.resolve({ data: { session: session } }); },
        getUser: function () { return Promise.resolve({ data: { user: session.user } }); },
        onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; },
        signOut: function () { return Promise.resolve({ error: null }); },
        mfa: {
          getAuthenticatorAssuranceLevel: function () { return Promise.resolve({ data: { currentLevel: 'aal2', nextLevel: 'aal2' }, error: null }); },
          listFactors: function () { return Promise.resolve({ data: { totp: [], all: [] }, error: null }); }
        }
      },
      from: from,
      rpc: function (n, a) { var r = rpcAnswer(n, a || {}); var t = from('rpc'); t.then = function (ok, bad) { return Promise.resolve(r).then(ok, bad); }; return t; },
      channel: function () { var ch = { on: function () { return ch; }, subscribe: function () { return ch; } }; return ch; },
      removeChannel: function () {},
      storage: { from: function () { return { list: function () { return Promise.resolve({ data: [] }); },
        getPublicUrl: function () { return { data: { publicUrl: '' } }; } }; } }
    };
  } };
  window.NATIVE = [];
  window.confirm = function (m) { window.NATIVE.push('confirm: ' + m); return true; };
  window.alert = function (m) { window.NATIVE.push('alert: ' + m); };
  window.prompt = function (m) { window.NATIVE.push('prompt: ' + m); return 'x'; };
})();`;

let HEALTH = { policy: 'scripts enforced' }, HEALTH_CALLS = [];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
let base = '';
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname;
  const json = (o, code) => { res.writeHead(code || 200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (p === '/.netlify/functions/health') {
    HEALTH_CALLS.push(req.headers.authorization || '');
    if (req.headers.authorization !== 'Bearer owner-session-token') return json({ error: 'Administrators only.' }, 403);
    if (!HEALTH) return json({ error: 'down' }, 500);
    return json(Object.assign({ status: 'working', build: 94 }, HEALTH));
  }
  if (p === '/api/products') return json({ products: [], version: 't' });
  if (p.startsWith('/web/')) return json([]);
  if (p.startsWith('/.netlify/functions/')) return json({});
  if (p === '/config.js') {
    res.writeHead(200, { 'Content-Type': TYPES['.js'] });
    return res.end('window.VBP_CONFIG={SUPABASE_URL:"' + base + '/web",SUPABASE_ANON_KEY:"anon"};');
  }
  let file = path.join(ROOT, p === '/' ? 'index.html' : p);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  res.end(fs.readFileSync(file));
});

const OWNER = { is_admin: true, is_owner: true, active: true, must_change_password: false };
/* The week as csp_week() gives it: Lusaka's days, newest last. */
function week(o) {
  const today = new Date(Date.now() + 2 * 3600000).toISOString().slice(0, 10);
  const day = (i) => new Date(Date.parse(today + 'T12:00:00Z') - i * 86400000).toISOString().slice(0, 10);
  const counts = (o && o.counts) || [0, 0, 0, 0, 0, 0, 0];
  return Object.assign({
    today, since: '2026-11-20T08:15:00Z', daysKept: 12,
    days: counts.map((n, i) => ({ day: day(6 - i), reports: n })),
    total: counts.reduce((a, b) => a + b, 0), lastAt: null, kinds: [],
    cardPayments: 3, cardPaymentsPaid: 2, cardPaymentsLivePaid: 2, lencoCardOn: true, payMode: 'live', verdict: 'clean',
  }, o || {});
}

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const errors = [];
  async function open(setup, size) {
    HEALTH_CALLS = [];
    const ctx = await browser.newContext({ viewport: size || { width: 1100, height: 1400 }, deviceScaleFactor: SHOTS ? 2 : 1 });
    await ctx.addInitScript('window.__SETUP = ' + J(Object.assign({ access: OWNER, pub: {}, priv: {} }, setup || {})) + ';');
    await ctx.route(/\/assets\/vendor\/supabase-js-[0-9.]+\.js(\?.*)?$/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: SUPA }));
    await ctx.route('**/fonts.googleapis.com/**', r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(String(e.message || e)));
    page.on('dialog', d => { errors.push('a browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
    await page.goto(base + '/admin.html#/settings/security', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#cspWeek h3', { timeout: 10000 });
    await page.waitForFunction(() => !/Reading the week/.test((document.querySelector('#cspWeek') || {}).innerText || ''), null, { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(400);
    return { ctx, page };
  }
  const text = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ') : ''; }, sel);

  try {
    console.log('\nBefore supabase-limits.sql, and for a role without Settings');
    let { ctx, page } = await open({ week: 'missing' });
    let t = await text(page, '#cspWeek');
    is(/The security policy: the last 7 days/.test(t) && /run supabase-limits\.sql in Supabase/.test(t) && /Netlify.s function log \(csp-report\)/.test(t),
       'not run yet: which SQL, and where the reports are until then', t);
    await ctx.close();
    ({ ctx, page } = await open({ week: 'refused' }));
    t = await text(page, '#cspWeek');
    is(/Only the owner, or a role with Settings ticked, can see the reports/.test(t), 'a role without Settings: told so, nothing else', t);
    await ctx.close();

    console.log('\nEach verdict, as the database gives it');
    ({ ctx, page } = await open({ week: week({ verdict: 'watching', daysKept: 3, since: '2026-11-29T06:40:00Z' }) }));
    t = await text(page, '#cspWeek .csp-verdict');
    is(/^Watching/.test(t) && /kept for 3 of the 7 days/.test(t) && /since 29 Nov, 08:40, Lusaka/.test(t),
       'watching: how many days of the seven, and since when in Lusaka\'s time (06:40 UTC is 08:40 there)', t);
    await ctx.close();

    const kinds = [
      { directive: 'frame-src', blocked: 'https://acs.bank.example', page: 'shop.example/checkout', source: '', sample: '', enforced: false,
        n: 3, firstAt: '2026-12-01T09:00:00Z', lastAt: '2026-12-01T10:05:00Z' },
      { directive: 'img-src', blocked: '<img src=x onerror="window.__owned=1">', page: '<b>shop</b>/x', source: 'shop.example/assets/app.js:12',
        sample: '<script>', enforced: true, n: 1, firstAt: '2026-12-02T07:00:00Z', lastAt: '2026-12-02T07:00:00Z' },
    ];
    ({ ctx, page } = await open({ week: week({ verdict: 'reports', counts: [0, 0, 0, 0, 0, 3, 1], kinds }) }));
    t = await text(page, '#cspWeek');
    is(/^Not clean yet/.test(await text(page, '#cspWeek .csp-verdict')) && /4 reports in the last 7 days, listed below/.test(t),
       'reports: not clean, how many, and that they are listed', t.slice(0, 300));
    const days = await page.$$eval('#cspWeek .csp-day', (ls) => ls.map((l) => [l.className, l.querySelector('.csp-dc').textContent]));
    is(days.length === 7 && days[5][1] === '3' && days[6][1] === '1' && /has/.test(days[6][0]) && !/has/.test(days[0][0]),
       'the seven days, each with its count, the ones with reports marked', J(days));
    const rows = await page.$$eval('#cspWeek .csp-kinds tr', (rs) => rs.map((r) => r.innerText.replace(/\s+/g, ' ')));
    is(rows.length === 3 && /frame-src/.test(rows[1]) && /https:\/\/acs\.bank\.example/.test(rows[1]) && /shop\.example\/checkout/.test(rows[1]) &&
       /\b3\b/.test(rows[1]) && /1 Dec, 12:05/.test(rows[1]), 'each kind: what was refused, from where, on which page, how often, last seen (Lusaka)', J(rows));
    is(/img-src \(blocked\)/.test(rows[2]), 'one the browser blocked is marked as blocked', rows[2]);
    const owned = await page.evaluate(() => [window.__owned === 1, !!document.querySelector('#cspWeek .csp-kinds img'),
      !!document.querySelector('#cspWeek .csp-kinds b'), !!document.querySelector('#cspWeek .csp-kinds script')]);
    is(owned.every((x) => !x) && /<img src=x onerror="window\.__owned=1">/.test(rows[2]) && /<b>shop<\/b>\/x/.test(rows[2]),
       'a report carrying HTML is shown as words: nothing in it runs or becomes part of the page', J(owned) + ' ' + rows[2]);
    if (SHOTS) await page.locator('#cspWeek').screenshot({ path: path.join(SHOTS, 'security-policy-1-reports.png') }).catch(() => {});
    await ctx.close();

    ({ ctx, page } = await open({ week: week({ verdict: 'no_card_payment', cardPayments: 1, cardPaymentsPaid: 1, cardPaymentsLivePaid: 0, payMode: 'live' }) }));
    t = await text(page, '#cspWeek');
    is(/^Waiting for a card payment/.test(await text(page, '#cspWeek .csp-verdict')) &&
       /no card payment has gone through Lenco.s card window in Live mode this week/.test(t) && /3-D Secure step/.test(t),
       'nothing reported but no Live card payment through Lenco: waits, and says why (its window and 3-D Secure)', t.slice(0, 400));
    is(/Card payments through Lenco this week\s*0 paid in Live mode, 1 in Test mode, of 1 started/.test(t),
       'the week\'s card payments: Live and Test told apart (a Test one does not count)', t);
    await ctx.close();

    HEALTH = { policy: 'scripts enforced' };
    ({ ctx, page } = await open({ week: week() }));
    t = await text(page, '#cspWeek');
    is(/^A clean week/.test(await text(page, '#cspWeek .csp-verdict')) && /2 card payments went through Lenco.s card window/.test(t) &&
       /can now be enforced/.test(t), 'clean: said so, with the card payments that went through Lenco\'s window', t.slice(0, 300));
    await page.waitForFunction(() => /CSP_ENFORCE is not set/.test(document.querySelector('#cspWeek').innerText), null, { timeout: 5000 }).catch(() => {});
    t = await text(page, '#cspWeek');
    is(/Netlify.s setting, for the next deploy\s*the scripts part enforced, the rest watched \(CSP_ENFORCE is not set\)/.test(t),
       'what Netlify holds for the next deploy, from the health check', t);
    is(HEALTH_CALLS.length >= 1 && HEALTH_CALLS.every((a) => a === 'Bearer owner-session-token'), 'asked with the administrator\'s own sign-in', J(HEALTH_CALLS));
    await page.click('#cspWeek .csp-how summary');
    t = await text(page, '#cspWeek .csp-how');
    is(/Add a variable named CSP_ENFORCE with the value on/.test(t) && /Trigger deploy/.test(t) && /live-check\.cjs/.test(t) &&
       /delete CSP_ENFORCE in Netlify and deploy again/.test(t) && /CSP_SCRIPTS to report/.test(t),
       'the steps to enforce the whole policy, and both ways back', t);
    if (SHOTS) await page.locator('#cspWeek').screenshot({ path: path.join(SHOTS, 'security-policy-2-clean.png') }).catch(() => {});
    await ctx.close();

    ({ ctx, page } = await open({ week: week({ lencoCardOn: false, cardPayments: 0, cardPaymentsPaid: 0, cardPaymentsLivePaid: 0 }) }));
    t = await text(page, '#cspWeek');
    is(/^A clean week/.test(await text(page, '#cspWeek .csp-verdict')) && /Card payments through Lenco are not switched on, so its window was not part of the week/.test(t) &&
       /not on offer \(Lenco.s cards are switched off\)/.test(t), 'clean without Lenco\'s cards on offer: said that its window was not part of the week', t.slice(0, 400));
    is(/can now be enforced/.test(t) && /Before switching Lenco.s cards on later, delete CSP_ENFORCE in Netlify and deploy again, then enforce once more after a clean week with a card payment/.test(t),
       'and that before Lenco\'s cards are switched on later, the whole policy goes back to watching until a clean week with a card payment', t.slice(0, 600));
    await ctx.close();

    console.log('\nWhat Netlify holds, each way');
    for (const [policy, want] of [['whole policy enforced', /CSP_ENFORCE is on: the whole policy is enforced/],
                                  ['report-only', /everything report-only \(CSP_SCRIPTS = report\)/]]) {
      HEALTH = { policy };
      ({ ctx, page } = await open({ week: week() }));
      await page.waitForFunction((re) => new RegExp(re).test(document.querySelector('#cspWeek').innerText), want.source, { timeout: 5000 }).catch(() => {});
      is(want.test(await text(page, '#cspWeek')), policy + ': said as such');
      await ctx.close();
    }
    HEALTH = null;
    ({ ctx, page } = await open({ week: week() }));
    await page.waitForFunction(() => /not known/.test(document.querySelector('#cspWeek').innerText), null, { timeout: 5000 }).catch(() => {});
    is(/not known \(the health check did not answer\)/.test(await text(page, '#cspWeek')), 'the health check not answering: "not known", never a guess');
    await ctx.close();
    HEALTH = { policy: 'scripts enforced' };

    console.log('\nOn a phone');
    ({ ctx, page } = await open({ week: week({ verdict: 'reports', counts: [1, 2, 3, 4, 5, 6, 7], kinds }) }, { width: 390, height: 900 }));
    const wide = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    is(wide[0] <= wide[1], 'nothing is wider than the screen (the list of reports scrolls inside its card)', J(wide));
    await ctx.close();
    is(errors.length === 0, 'no errors on any page, and the browser\'s own boxes never appear', errors.join(' | '));
  } catch (e) { fail('the test itself broke', e && e.stack); }
  finally { await browser.close(); server.close(); }
  console.log(failures ? '\n  ✗ ' + failures + ' of ' + checks + ' checks FAILED' : '\n  the security policy\'s week: all ' + checks + ' checks passed');
  process.exit(failures ? 1 : 0);
})();
