/* ===========================================================================
   STAFF ACCOUNTS AND LEAVING THE LIST, IN THE ADMIN (website build 93) --
   in a real browser

   The real admin.html, shell.js, settings/users.js, settings/security.js
   and the Subscribers tab; Supabase and staff-signin answered here (the
   harness of tests/backups-admin.browser.cjs).

     - Users & Roles: each person's last sign-in (device, where, whether the
       admin page was opened), and Sign out everywhere, for the owner
     - Settings > Security: two factor for everybody (D9), the owner's
       switch; turning your own two factor off asks your password first;
       signing the other devices out ends them in the database too
     - the sign-in page: wrong passwords counted for the account across
       devices (the wait the website asks for), the check-in once inside,
       a sign-in ended everywhere told so, and Log out for this device only
     - Subscribers: how each person left, and Email all (BCC) carrying the
       way off the list
     - a phone's width; the admin's own dialogs only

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
// The dialog's own OK: gold, or red for something that cannot be undone.
const OKB = '.ask-back.in .ask-card .ask-row .btn-gold, .ask-back.in .ask-card .ask-row .btn-danger';

const SUPA = `
(function () {
  var S = window.__SETUP || {};
  var DB = { site_settings: S.pub || {}, site_settings_private: S.priv || {} };
  window.__writes = []; window.__rpc = []; window.__signOut = []; window.__signIn = []; window.__unenroll = 0;
  function answer(st) {
    if (st.table === 'admins') return { data: [{ id: S.meId || 'u1' }], error: null };
    if (st.table === 'site_settings' || st.table === 'site_settings_private') {
      var rows = DB[st.table];
      if (st.op === 'upsert') { rows[st.row.key] = st.row.data; return { data: null, error: null }; }
      if (st.key) return { data: rows[st.key] ? { data: rows[st.key] } : null, error: null };
      return { data: Object.keys(rows).map(function (k) { return { key: k, data: rows[k] }; }), error: null };
    }
    if (st.op !== 'select') window.__writes.push({ table: st.table, op: st.op, row: st.row ? JSON.parse(JSON.stringify(st.row)) : null, eq: st.eqs });
    if (st.table === 'staff_security') {
      if (S.noAccountsSql) return { data: null, error: { message: 'Could not find the table public.staff_security in the schema cache' } };
      return { data: { two_factor_all: !!S.twoAll }, error: null };
    }
    if (st.table === 'staff_signins') return { data: S.signins || [], error: null };
    if (st.table === 'subscribers') {
      if (st.op === 'update') return { data: [{ email: st.eqs.email }], error: null };
      return { data: S.subs || [], error: null };
    }
    return { data: st.one ? null : [], error: null, count: 0 };
  }
  function from(table) {
    var st = { table: table, op: 'select', key: null, row: null, one: false, eqs: {} };
    var b = {};
    ['select','neq','gt','gte','lt','lte','order','limit','range','is','or','not','ilike','like','match','filter','contains','in']
      .forEach(function (k) { b[k] = function () { return b; }; });
    b.eq = function (col, val) { if (col === 'key') st.key = val; st.eqs[col] = val; return b; };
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
    if (n === 'admin_gate') return { data: S.gate || { staff: true, owner: S.owner !== false, active: true, required: S.owner !== false,
                                                        enrolled: true, aal: 'aal2', signedOut: false, ok: true }, error: null };
    if (n === 'my_access') return { data: S.access, error: null };
    if (n === 'is_shop_owner') return { data: S.owner !== false, error: null };
    if (n === 'users_list') return { data: S.users || [], error: null };
    if (n === 'staff_sign_out') return { data: S.signOutAnswer || { ok: true, at: new Date().toISOString() }, error: null };
    if (n === 'staff_sign_out_others') return { data: { ok: true }, error: null };
    if (n === 'staff_security_set') { S.twoAll = !!a.p_two_factor_all; return { data: { ok: true, twoFactorAll: S.twoAll }, error: null }; }
    if (n === 'may') return { data: true, error: null };
    return { data: null, error: null };
  }
  window.supabase = { createClient: function () {
    var signedIn = S.signedIn !== false;
    function sess() {
      return signedIn ? { access_token: 'tok-' + (S.meId || 'u1'),
                          user: { id: S.meId || 'u1', email: S.meEmail || 'owner@example.com', email_confirmed_at: 'x' } } : null;
    }
    return {
      auth: {
        getSession: function () { return Promise.resolve({ data: { session: sess() } }); },
        getUser: function () { return Promise.resolve({ data: { user: sess() && sess().user } }); },
        onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; },
        signInWithPassword: function (c) {
          window.__signIn.push(c.email);
          if (c.password === (S.password || 'right-password')) { signedIn = true; return Promise.resolve({ data: { session: sess() }, error: null }); }
          return Promise.resolve({ data: {}, error: { message: 'Invalid login credentials' } });
        },
        signOut: function (o) {
          var scope = (o && o.scope) || 'global';
          window.__signOut.push(scope);
          // kept across the reload that follows Log out
          try { var kept = JSON.parse(sessionStorage.getItem('__so') || '[]'); kept.push(scope); sessionStorage.setItem('__so', JSON.stringify(kept)); } catch (e) {}
          signedIn = false; return Promise.resolve({ error: null });
        },
        mfa: {
          getAuthenticatorAssuranceLevel: function () { return Promise.resolve({ data: { currentLevel: 'aal2', nextLevel: 'aal2' }, error: null }); },
          listFactors: function () {
            var f = S.factors || [];
            return Promise.resolve({ data: { totp: f, all: f }, error: null });
          },
          unenroll: function () { window.__unenroll++; S.factors = []; return Promise.resolve({ error: null }); }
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

let STAFF_CALLS = [], FAIL_WAIT = 0, SEND_CALLS = [], WELCOME_ANSWER = {};
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
let base = '';
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname;
  const json = (o, code) => { res.writeHead(code || 200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (p === '/.netlify/functions/staff-signin') {
    let b = ''; req.on('data', c => b += c);
    return req.on('end', () => {
      const body = b ? JSON.parse(b) : {};
      STAFF_CALLS.push({ auth: req.headers.authorization || '', body });
      if (body.event === 'failed') return json({ wait: FAIL_WAIT });
      return json({ recorded: true, alerted: false });
    });
  }
  if (p === '/api/products') return json({ products: [], version: 't' });
  if (p.startsWith('/web/')) return json([]);
  // build 97: Send welcome, answered as netlify/functions/send-email.js answers
  if (p === '/.netlify/functions/send-email') {
    let b = ''; req.on('data', c => b += c);
    return req.on('end', () => { SEND_CALLS.push({ auth: req.headers.authorization || '', body: b ? JSON.parse(b) : {} }); json(WELCOME_ANSWER); });
  }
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
const AGENT_ACCESS = { is_admin: true, is_owner: false, active: true, must_change_password: false,
                       permissions: { chats: true, settings: true, subscribers: true } };
const now = Date.now();
const iso = (ms) => new Date(now - ms).toISOString();
const USERS = [
  { id: 'u1', email: 'owner@example.com', role: 'owner', active: true, replies: 3 },
  { id: 'u2', email: 'agent@example.com', role: 'agent', active: true, replies: 12 },
  { id: 'u3', email: 'clerk@example.com', role: 'agent', active: true, replies: 0 },
  { id: 'u4', email: 'co-owner@example.com', role: 'owner', active: true, replies: 0 },
];
const SIGNINS = [
  { user_id: 'u2', at: iso(20 * 60000), device: 'Chrome on Windows', country: 'ZM', city: 'Lusaka', network: '41.72.10.x', seen_by: 'admin' },
  { user_id: 'u2', at: iso(5 * 86400000), device: 'Safari on iPhone', country: 'ZM', city: 'Kitwe', network: '41.72.11.x', seen_by: 'admin' },
  { user_id: 'u3', at: iso(3 * 3600000), device: 'a program (python-requests)', country: null, city: null, network: '185.220.101.x', seen_by: 'watch' },
];
const SUBS = [
  { email: 'here@mail.test', created_at: iso(30 * 86400000), unsubscribed_at: null },
  { email: 'stay@mail.test', created_at: iso(20 * 86400000), unsubscribed_at: null },
  { email: 'link@mail.test', created_at: iso(30 * 86400000), unsubscribed_at: iso(86400000), unsubscribed_via: 'link' },
  { email: 'page@mail.test', created_at: iso(30 * 86400000), unsubscribed_at: iso(86400000), unsubscribed_via: 'page' },
  { email: 'acct@mail.test', created_at: iso(30 * 86400000), unsubscribed_at: iso(86400000), unsubscribed_via: 'account' },
  { email: 'old@mail.test', created_at: iso(300 * 86400000), unsubscribed_at: iso(200 * 86400000) },
];

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const errors = [];
  async function open(setup, hash, wait, size) {
    STAFF_CALLS = [];
    const ctx = await browser.newContext({ viewport: size || { width: 1100, height: 1300 }, deviceScaleFactor: SHOTS ? 2 : 1 });
    await ctx.addInitScript('window.__SETUP = ' + J(Object.assign({ access: OWNER, pub: {}, priv: {}, users: USERS, signins: SIGNINS, subs: SUBS }, setup || {})) + ';');
    await ctx.route(/\/assets\/vendor\/supabase-js-[0-9.]+\.js(\?.*)?$/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: SUPA }));
    await ctx.route('**/fonts.googleapis.com/**', r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(String(e.message || e)));
    await page.goto(base + '/admin.html' + (hash || ''), { waitUntil: 'domcontentloaded' });
    if (wait) await page.waitForSelector(wait, { timeout: 10000 });
    await page.waitForTimeout(400);
    return { ctx, page };
  }
  const text = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ') : ''; }, sel);
  const rpcs = (page, name) => page.evaluate(n => window.__rpc.filter(x => x[0] === n), name);
  const dialogOk = async (page) => {
    await page.waitForSelector('.ask-back.in .ask-card', { timeout: 3000 });
    await page.click(OKB);
    await page.waitForTimeout(300);
  };

  try {
    console.log('\nUsers & Roles: the last sign-in, and Sign out everywhere');
    const ROLES = { roles: { agent: { label: 'Chats', permissions: { chats: true } },
                             full: { label: 'Administrator', permissions: { orders: true, settings: true, subscribers: true, chats: true } } } };
    let { ctx, page } = await open({ pub: ROLES }, '#/settings/users', '.staff-row');
    const rows = await page.$$eval('.staff-row', els => els.map(e => e.innerText.replace(/\s+/g, ' ')));
    const agent = rows.find(r => /agent@example\.com/.test(r)) || '';
    const clerk = rows.find(r => /clerk@example\.com/.test(r)) || '';
    const owner = rows.find(r => /^owner@example\.com|[^-]owner@example\.com/.test(r)) || '';
    const coOwner = rows.find(r => /co-owner@example\.com/.test(r)) || '';
    is(/Last sign-in .* · Chrome on Windows · Lusaka, ZM/.test(agent) && !/Safari on iPhone/.test(agent),
       'each person\'s latest sign-in: the device and where', agent);
    is(/a program \(python-requests\) · network 185\.220\.101\.x · the admin page was not opened/.test(clerk),
       'one found by the watch says the admin page was not opened, and where it can: the network', clerk);
    is(/Sign out everywhere/.test(agent) && /Sign out everywhere/.test(clerk) && !/Sign out everywhere/.test(owner) &&
       !!coOwner && !/Sign out everywhere/.test(coOwner),
       'Sign out everywhere for each member of staff, never for an owner (another one included) or yourself', J(rows));
    const btn = await page.$$('.staff-row');
    let agentRow = null;
    for (const r of btn) if (/agent@example\.com/.test(await r.innerText())) agentRow = r;
    await (await agentRow.$('button:has-text("Sign out everywhere")')).click();
    await page.waitForSelector('.ask-back.in .ask-card', { timeout: 3000 });
    is(/every device/.test(await text(page, '.ask-back.in .ask-card')) && /new one as well/.test(await text(page, '.ask-back.in .ask-card')),
       'it asks first, and says to give a new password too if the old one may be known');
    await page.click(OKB);
    await page.waitForTimeout(400);
    const so = await rpcs(page, 'staff_sign_out');
    is(so.length === 1 && so[0][1].p_user === 'u2' && /agent@example\.com is signed out of the admin everywhere/.test(await text(page, '.staff-msg')),
       'pressed: the database signs that person out, and the page says so', J(so));
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'accounts-1-users.png'), fullPage: false });
    await ctx.close();
    ({ ctx, page } = await open({ signOutAnswer: { ok: false, why: 'not_allowed' } }, '#/settings/users', '.staff-row'));
    agentRow = null;
    for (const r of await page.$$('.staff-row')) if (/agent@example\.com/.test(await r.innerText())) agentRow = r;
    await (await agentRow.$('button:has-text("Sign out everywhere")')).click();
    await dialogOk(page);
    is(/Only the owner, signed in with two factor, can do this/.test(await text(page, '.staff-msg')),
       'refused by the database: said plainly, nothing pretended');
    await ctx.close();

    console.log('\nSettings > Security: two factor for everybody');
    ({ ctx, page } = await open({ factors: [{ id: 'f0', status: 'verified' }] }, '#/settings/security', '.sec-all:not(.hide)'));
    let all = await text(page, '.sec-all');
    is(/Two factor for everybody on the staff/.test(all) && /Off: only the roles above must use it/.test(all) && /chat-only roles included/.test(all),
       'the owner sees the switch, off, and what it does', all);
    await page.click('.sec-all button');
    await dialogOk(page);
    const sw = await rpcs(page, 'staff_security_set');
    all = await text(page, '.sec-all');
    is(sw.length === 1 && sw[0][1].p_two_factor_all === true && /On: everybody on the staff signs in with a code/.test(all) && /Switch it off/.test(all),
       'switched on after asking: the database keeps it, and the page says so', J(sw) + ' ' + all);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'accounts-2-security.png'), fullPage: false });
    await ctx.close();
    ({ ctx, page } = await open({ owner: false, access: AGENT_ACCESS, meId: 'u2', meEmail: 'agent@example.com',
                                  gate: { staff: true, owner: false, active: true, required: false, enrolled: true, aal: 'aal2', signedOut: false, ok: true },
                                  factors: [{ id: 'f1', status: 'verified' }] }, '#/settings/security', '.card h3'));
    await page.waitForTimeout(500);
    is(await page.$('.sec-all.hide') !== null, 'somebody who is not the owner does not see the switch');

    console.log('\nTurning your own two factor off asks your password');
    await page.click('button:has-text("Turn two factor off")');
    await page.waitForSelector('.ask-back.in .ask-card input', { timeout: 3000 });
    is(await page.$eval('.ask-back.in .ask-card input', e => e.type) === 'password', 'the password box hides what is typed');
    await page.fill('.ask-back.in .ask-card input', 'wrong-password');
    await page.click(OKB);
    await page.waitForTimeout(500);
    is(await page.evaluate(() => window.__unenroll) === 0 && /That password is not right/.test(await text(page, '.ask-back.in .ask-card')),
       'a wrong password: two factor stays on, and it says so');
    await page.click(OKB).catch(() => {});
    await page.waitForTimeout(300);
    await page.click('button:has-text("Turn two factor off")');
    await page.waitForSelector('.ask-back.in .ask-card input', { timeout: 3000 });
    await page.fill('.ask-back.in .ask-card input', 'right-password');
    await page.click(OKB);
    await page.waitForTimeout(500);
    is(await page.evaluate(() => window.__unenroll) === 1, 'the right password: turned off');

    console.log('\nSigning the other devices out');
    await page.click('button:has-text("Sign out every other device")');
    await dialogOk(page);
    await page.waitForTimeout(300);
    const order = await page.evaluate(() => ({ rpc: window.__rpc.map(x => x[0]).filter(n => n === 'staff_sign_out_others'), out: window.__signOut }));
    is(order.rpc.length === 1 && order.out.indexOf('others') > -1,
       'the database ends them at once, then Supabase ends them for good', J(order));
    await ctx.close();

    console.log('\nThe sign-in page');
    FAIL_WAIT = 900;
    ({ ctx, page } = await open({ signedIn: false }, '', '#loginBtn'));
    await page.fill('#email', 'agent@example.com');
    await page.fill('#password', 'wrong-password');
    await page.click('#loginBtn');
    await page.waitForTimeout(600);
    const reported = STAFF_CALLS.filter(c => c.body.event === 'failed');
    is(reported.length === 1 && reported[0].body.email === 'agent@example.com' && !/password/.test(J(reported[0].body).replace(/"event"/, '')),
       'a wrong password is reported for the account, without the password', J(reported));
    is(/Too many wrong passwords for this account\. Try again in about 15 minutes/.test(await text(page, '#loginMsg')),
       'the website says that account waits: the page says how long', await text(page, '#loginMsg'));
    const tries = await page.evaluate(() => window.__signIn.length);
    await page.fill('#password', 'right-password');
    await page.click('#loginBtn');
    await page.waitForTimeout(400);
    is(await page.evaluate(() => window.__signIn.length) === tries, 'until then this page does not try that account at all');
    FAIL_WAIT = 0;
    await page.fill('#email', 'owner@example.com');
    await page.fill('#password', 'right-password');
    await page.click('#loginBtn');
    await page.waitForSelector('#admin:not(.hide)', { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(600);
    const inside = STAFF_CALLS.filter(c => c.body.event === 'signin');
    is(inside.length === 1 && inside[0].auth === 'Bearer tok-u1', 'once inside, the sign-in checks in, with its own token', J(inside));
    await page.click('#logoutBtn');
    await page.waitForTimeout(400);
    const outs = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__so') || '[]'));
    is(J(outs) === '["local"]', 'Log out signs out this device only', J(outs));
    await ctx.close();
    ({ ctx, page } = await open({ gate: { staff: true, owner: false, active: true, required: false, enrolled: false, aal: 'aal1', signedOut: true, ok: false } },
                                '', '#loginMsg'));
    await page.waitForTimeout(600);
    is(/signed out of the admin on every device/.test(await text(page, '#loginMsg')) &&
       J(await page.evaluate(() => window.__signOut)) === '["local"]' && await page.$('#admin.hide') !== null,
       'a sign-in that was ended everywhere: told why, signed out here, the admin stays shut', await text(page, '#loginMsg'));
    await ctx.close();

    console.log('\nSubscribers: how each person left, and the way off in every newsletter');
    ({ ctx, page } = await open({ access: OWNER }, '#/subscribers', '.sub-row'));
    const subs = await page.$$eval('.sub-row', els => els.map(e => e.innerText.replace(/\s+/g, ' ')));
    const row = (who) => subs.find(s => s.indexOf(who) > -1) || '';
    is(/by the link in an email/.test(row('link@mail.test')) && /on the website's unsubscribe page/.test(row('page@mail.test')) &&
       /in their account/.test(row('acct@mail.test')), 'each one who left says how', J(subs));
    is(/left /.test(row('old@mail.test')) && !/ · /.test(row('old@mail.test').replace(/^.*left [^·]*$/, '')),
       'one who left before this build: just when', row('old@mail.test'));
    let rowEl = null;
    for (const r of await page.$$('.sub-row')) if (/here@mail\.test/.test(await r.innerText())) rowEl = r;
    await (await rowEl.$('button:has-text("Unsubscribe")')).click();
    await dialogOk(page);
    // The shop's own words for somebody taken off, ready to send back: closed.
    if (await page.$('.ask-back.in .ask-card')) await dialogOk(page);
    is(/taken off by the shop/.test(await text(page, '.sub-row')) || (await page.$$eval('.sub-row', els => els.some(e => /here@mail\.test/.test(e.innerText) && /taken off by the shop/.test(e.innerText)))),
       'taken off here: it says the shop took them off');
    await page.evaluate(() => { window.VBP_ADMIN.openMail = (u) => { window.__mail = u; }; });
    await page.click('#subEmail');
    await page.waitForTimeout(400);
    const mail = decodeURIComponent((await page.evaluate(() => window.__mail || '')).replace(/^mailto:\?/, ''));
    is(/To stop these emails: vaultiqueboutique\.com\/unsubscribe/.test(mail) && /stay@mail\.test/.test(mail.split('&subject')[0]) &&
       !/here@mail\.test/.test(mail.split('&subject')[0]),
       'Email all (BCC) carries the way off the list (the footer as it starts), and only to those still on it', mail);
    await ctx.close();
    ({ ctx, page } = await open({ access: OWNER, pub: { newsletter: { footer: 'You joined at our website.' } } }, '#/subscribers', '.sub-row'));
    await page.evaluate(() => { window.VBP_ADMIN.openMail = (u) => { window.__mail = u; }; });
    await page.click('#subEmail');
    await page.waitForTimeout(400);
    const added = decodeURIComponent(await page.evaluate(() => window.__mail || ''));
    is(/You joined at our website\.\nTo stop these emails: http:\/\/127\.0\.0\.1:\d+\/unsubscribe/.test(added),
       'a footer the shop wrote without the way off: the line is added under it, with this website\'s own page', added);
    await ctx.close();
    ({ ctx, page } = await open({ access: OWNER, pub: { newsletter: { footer: 'You joined us. Unsubscribe any time at our website.' } } }, '#/subscribers', '.sub-row'));
    await page.evaluate(() => { window.VBP_ADMIN.openMail = (u) => { window.__mail = u; }; });
    await page.click('#subEmail');
    await page.waitForTimeout(400);
    const own = decodeURIComponent(await page.evaluate(() => window.__mail || ''));
    is(/You joined us\. Unsubscribe any time at our website\./.test(own) && !/To stop these emails/.test(own),
       'a footer that already says how to leave is used as the shop wrote it', own);
    await ctx.close();

    console.log('\nBuild 97 · the welcome email, on each subscriber');
    const SUBS97 = [
      { email: 'sent@mail.test', created_at: iso(3 * 86400000), unsubscribed_at: null, welcomed_at: iso(3 * 86400000 - 4000),
        welcome_tried_at: iso(3 * 86400000 - 4000), welcome_error: null, welcome_tries: 1 },
      { email: 'retry@mail.test', created_at: iso(2 * 3600000), unsubscribed_at: null, welcomed_at: null,
        welcome_tried_at: iso(2 * 3600000), welcome_error: 'connect', welcome_tries: 1 },
      { email: 'login@mail.test', created_at: iso(2 * 3600000), unsubscribed_at: null, welcomed_at: null,
        welcome_tried_at: iso(2 * 3600000), welcome_error: 'login', welcome_tries: 1 },
      { email: 'maybe@mail.test', created_at: iso(2 * 3600000), unsubscribed_at: null, welcomed_at: null,
        welcome_tried_at: iso(2 * 3600000), welcome_error: 'unconfirmed', welcome_tries: 1 },
      { email: 'before@mail.test', created_at: iso(90 * 86400000), unsubscribed_at: null },
    ];
    ({ ctx, page } = await open({ access: OWNER, subs: SUBS97 }, '#/subscribers', '.sub-row'));
    const rows97 = async () => page.$$eval('.sub-row', els => els.map(e => e.innerText.replace(/\s+/g, ' ')));
    let r97 = await rows97();
    const on97 = (who) => r97.find(s => s.indexOf(who) > -1) || '';
    is(/welcome sent /.test(on97('sent@mail.test')) && /Send welcome again/.test(on97('sent@mail.test')),
       'sent: it says when, and the button says "Send welcome again"', on97('sent@mail.test'));
    is(/welcome not sent [^:]+: the mail server could not be reached; it is tried again by itself/.test(on97('retry@mail.test')),
       'not sent: when, why, and that it is tried again by itself', on97('retry@mail.test'));
    is(/refused the username or password/.test(on97('login@mail.test')) && !/tried again by itself/.test(on97('login@mail.test')),
       'one that needs a setting changed: says which, and is not tried again by itself', on97('login@mail.test'));
    is(/welcome may have arrived [^:]+: the mail server did not confirm it in time/.test(on97('maybe@mail.test')),
       'one the mail server did not confirm: it may have arrived', on97('maybe@mail.test'));
    is(!/welcome (sent|not sent|may)/.test(on97('before@mail.test')) && /Send welcome$/.test(on97('before@mail.test').replace(/ Unsubscribe.*$/, '')),
       'one who joined before the record: nothing said, the button as it was', on97('before@mail.test'));
    const button97 = async (who, label) => {
      for (const r of await page.$$('.sub-row')) {
        if ((await r.innerText()).indexOf(who) > -1) {
          for (const b of await r.$$('button')) if ((await b.innerText()).trim() === label) return b;
        }
      }
      return null;
    };
    SEND_CALLS = [];
    await (await button97('sent@mail.test', 'Send welcome again')).click();
    await page.waitForSelector('.ask-back.in .ask-card', { timeout: 3000 });
    const asked97 = await text(page, '.ask-back.in .ask-card');
    await page.click('.ask-back.in .ask-card .ask-row .btn-out');
    await page.waitForTimeout(300);
    is(/sent@mail\.test was sent the welcome email on .+\. Send it again\?/.test(asked97) && SEND_CALLS.length === 0,
       'Send welcome again asks first, in the admin\'s own box, and Cancel sends nothing', asked97);
    WELCOME_ANSWER = { sent: true, welcomedAt: new Date().toISOString(), recorded: true };
    await (await button97('sent@mail.test', 'Send welcome again')).click();
    await dialogOk(page);
    await page.waitForSelector('.ask-back.in .ask-card', { timeout: 3000 }).catch(() => {});
    const told97 = await text(page, '.ask-back.in .ask-card');
    if (await page.$('.ask-back.in .ask-card')) await dialogOk(page);
    is(SEND_CALLS.length === 1 && SEND_CALLS[0].body.kind === 'welcome' && SEND_CALLS[0].body.to === 'sent@mail.test' &&
       J(Object.keys(SEND_CALLS[0].body).sort()) === J(['kind', 'to']) && /^Bearer tok-/.test(SEND_CALLS[0].auth) && /Sent to sent@mail\.test/.test(told97),
       'yes: sent through the website, which writes it and holds the mail password; only the address goes from here', J([SEND_CALLS, told97]));
    WELCOME_ANSWER = { sent: false, reason: 'slow', triedAt: new Date().toISOString(), recorded: true,
                       error: 'The mail server took too long to answer, so the email was not sent. Please try again in a little while.' };
    SEND_CALLS = [];
    await (await button97('retry@mail.test', 'Send welcome')).click();
    await page.waitForSelector('.ask-back.in .ask-card', { timeout: 3000 }).catch(() => {});
    const failed97 = await text(page, '.ask-back.in .ask-card');
    if (await page.$('.ask-back.in .ask-card')) await dialogOk(page);
    r97 = await rows97();
    is(SEND_CALLS.length === 1 && /too long to answer/.test(failed97) && !/Send it again\?/.test(failed97),
       'Send welcome where none went: sent without a question; a failure is said in words', failed97);
    is(/the mail server was too slow to answer; it is tried again by itself/.test(on97('retry@mail.test')),
       'and the row shows that try at once', on97('retry@mail.test'));
    await ctx.close();

    console.log('\nOn a phone');
    ({ ctx, page } = await open({}, '#/settings/users', '.staff-row', { width: 390, height: 900 }));
    const wide = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    is(wide[0] <= wide[1], 'nothing is wider than the screen', J(wide));
    is(await page.evaluate(() => window.NATIVE.length) === 0, 'the browser\'s own boxes never appear');
    await ctx.close();
    is(errors.length === 0, 'no errors on any page', errors.join(' | '));
  } catch (e) {
    fail('the test itself failed', e && e.stack || String(e));
  } finally {
    await browser.close();
    server.close();
  }
  console.log('\n  ' + (failures ? failures + ' of ' + checks + ' checks FAILED' : 'staff accounts in the admin: all ' + checks + ' checks passed'));
  process.exit(failures ? 1 : 0);
})();
