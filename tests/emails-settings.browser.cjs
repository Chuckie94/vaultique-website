/* ===========================================================================
   EVERY EMAIL IN THE SHOP'S OWN WORDS -- Settings > Emails and Settings >
   Newsletter, in a real browser (website 102)

   The owner: "add sections to edit newsletter or any other email/messages
   in settings", and "All, even automated ones should be editable".

   The real admin.html, settings-ui.js, settings-store.js, emails.js and the
   two settings pages. Supabase is a stand-in that keeps the shop's settings
   rows in memory and records every write; the test sender is a stand-in
   that records what it was asked to send. What is checked is what would
   reach the database and the mail sender: every email listed, the original
   words untouched until somebody types, the preview, every refusal, the
   save, the test, the newsletter's two emails, Subscribers > Email all
   using the saved words, and who may open the page.
   =========================================================================== */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const E = require(path.join(ROOT, 'assets', 'admin', 'emails.js'));

let checks = 0, failures = 0;
const ok = m => { checks++; console.log('  ✓ ' + m); };
const fail = (m, x) => { checks++; failures++; console.log('  ✗ ' + m + (x ? '\n      ' + x : '')); };
const is = (c, m, x) => c ? ok(m) : fail(m, x);
const J = o => JSON.stringify(o);

/* supabase-js, as far as the admin uses it (as tests/layby-settings.browser.cjs),
   with the subscribers list too. */
const SUPA = `
(function () {
  var S = window.__SETUP || {};
  var DB = { site_settings: S.pub || {}, site_settings_private: S.priv || {} };
  window.__writes = [];
  function answer(st) {
    if (st.table === 'admins') return { data: [{ id: 'u1' }], error: null };
    if (st.table === 'subscribers' && st.op === 'select') return { data: S.subs || [], error: null };
    if (st.table === 'site_settings' || st.table === 'site_settings_private') {
      var rows = DB[st.table];
      if (st.op === 'upsert') {
        window.__writes.push({ table: st.table, row: JSON.parse(JSON.stringify(st.row)) });
        if (S.refuse) return { data: null, error: { message: 'new row violates row-level security policy for table "' + st.table + '"' } };
        rows[st.row.key] = st.row.data;
        return { data: null, error: null };
      }
      if (st.key) return { data: rows[st.key] ? { data: rows[st.key] } : null, error: null };
      return { data: Object.keys(rows).map(function (k) { return { key: k, data: rows[k] }; }), error: null };
    }
    if (st.op !== 'select') window.__writes.push({ table: st.table, op: st.op });
    return { data: st.one ? null : [], error: null, count: 0 };
  }
  function from(table) {
    var st = { table: table, op: 'select', key: null, row: null, one: false };
    var b = {};
    ['select','neq','gt','gte','lt','lte','order','limit','range','in','is','or','not','ilike','like','match','filter','contains']
      .forEach(function (k) { b[k] = function () { return b; }; });
    b.eq = function (col, val) { if (col === 'key') st.key = val; return b; };
    b.single = b.maybeSingle = function () { st.one = true; return b; };
    b.upsert = function (row) { st.op = 'upsert'; st.row = row; return b; };
    b.insert = function (row) { st.op = 'insert'; st.row = row; return b; };
    b.update = function (row) { st.op = 'update'; st.row = row; return b; };
    b.delete = function () { st.op = 'delete'; return b; };
    b.then = function (ok, bad) { return Promise.resolve(answer(st)).then(ok, bad); };
    return b;
  }
  window.supabase = { createClient: function () {
    var session = { access_token: 'tok-owner', user: { id: 'u1', email: 'owner@example.com', email_confirmed_at: 'x' } };
    return {
      auth: {
        getSession: function () { return Promise.resolve({ data: { session: session } }); },
        getUser: function () { return Promise.resolve({ data: { user: session.user } }); },
        onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; },
        signOut: function () { return Promise.resolve({ error: null }); },
        mfa: {
          getAuthenticatorAssuranceLevel: function () { return Promise.resolve({ data: { currentLevel: 'aal1', nextLevel: 'aal1' }, error: null }); },
          listFactors: function () { return Promise.resolve({ data: { totp: [], all: [] }, error: null }); }
        }
      },
      from: from,
      rpc: function (n) {
        var r = n === 'my_access' ? { data: S.access, error: null } : { data: null, error: null };
        var t = from('rpc'); t.then = function (ok, bad) { return Promise.resolve(r).then(ok, bad); }; return t;
      },
      channel: function () { var ch = { on: function () { return ch; }, subscribe: function () { return ch; } }; return ch; },
      removeChannel: function () {},
      storage: { from: function () { return { list: function () { return Promise.resolve({ data: [] }); },
        getPublicUrl: function () { return { data: { publicUrl: '' } }; } }; } }
    };
  } };
})();`;

/* The test sender: what it was asked, and what it answers. */
let SENT = [];
let SENDER = { sent: true };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
let base = '';
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (p === '/.netlify/functions/send-email' && req.method === 'POST') {
    let b = '';
    req.on('data', c => { b += c; });
    req.on('end', () => { SENT.push({ auth: req.headers.authorization || '', body: JSON.parse(b || '{}') }); json(SENDER); });
    return;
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
const SHOP = { general: { businessName: 'Vaultique Boutique Point' }, notifications: { signature: 'With love,\nVaultique' } };
const HERE = E.LIST.filter(e => E.where(e.id).key === 'emails');

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const errors = [];

  async function open(setup, hash, viewport, wait) {
    const ctx = await browser.newContext({ viewport: viewport || { width: 1100, height: 1400 } });
    await ctx.addInitScript('window.__SETUP = ' + J(setup) + ';');
    await ctx.route('**/cdn.jsdelivr.net/**', r => {
      if (/supabase-js/.test(r.request().url())) return r.fulfill({ status: 200, contentType: 'text/javascript', body: SUPA });
      return r.fulfill({ status: 200, contentType: 'text/javascript', body: '' });
    });
    await ctx.route('**/fonts.googleapis.com/**', r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    await ctx.route('**/cdnjs.cloudflare.com/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
    await ctx.route('**/assets/vendor/supabase-js-*', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: SUPA }));
    await ctx.route('**/assets/vendor/leaflet-*/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(String(e.message || e)));
    await page.goto(base + '/admin.html' + (hash || '#/settings/emails'), { waitUntil: 'domcontentloaded' });
    if (wait) await page.waitForSelector(wait, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(1500);
    return { ctx, page };
  }
  const val = (page, id) => page.evaluate(i => { const e = document.getElementById(i); return e ? e.value : null; }, id);
  const errOf = (page, id) => page.evaluate(i => {
    const e = document.getElementById(i);
    const f = e && e.closest('.field');
    return f ? (f.querySelector('.err-txt') || {}).textContent || '' : null;
  }, id);
  const status = page => page.evaluate(() => (document.querySelector('.save-bar .stat') || {}).textContent || '');
  const writes = page => page.evaluate(() => window.__writes);
  /* One email's card: its title, note, whether it is folded, its preview. */
  const card = (page, id) => page.evaluate(i => {
    const x = document.querySelector('.mail-extras[data-email="' + i + '"]');
    const c = x && x.closest('.card');
    if (!c) return null;
    const fold = c.querySelector('.grp-fold');
    return {
      title: (c.querySelector('h3') || {}).textContent || '',
      note: (c.querySelector(':scope > .grp-note') || {}).textContent || '',
      folded: !!(fold && fold.classList.contains('hide')),
      btn: (c.querySelector('.grp-fold-btn') || {}).textContent || '',
      keys: Array.from(x.querySelectorAll('.mail-key-list code')).map(k => k.textContent),
      needs: Array.from(x.querySelectorAll('.mail-keys > .grp-note')).map(n => n.textContent).filter(t => /must keep/.test(t)),
      preview: (x.querySelector('.mail-preview') || {}).textContent || '',
      msg: (x.querySelector('.sec-msg') || {}).textContent || '',
      startOff: x.querySelector('.mail-start').disabled,
      backOff: x.querySelector('.mail-back').disabled
    };
  }, id);
  const showCard = (page, id) => page.evaluate(i => {
    const c = document.querySelector('.mail-extras[data-email="' + i + '"]').closest('.card');
    const fold = c.querySelector('.grp-fold');
    if (fold.classList.contains('hide')) c.querySelector('.grp-fold-btn').click();
  }, id);
  const press = (page, id, cls) => page.click('.mail-extras[data-email="' + id + '"] ' + cls);
  const save = async page => { await page.click('.save-bar .btn-gold'); await page.waitForTimeout(500); };

  try {
    /* ================================================================== */
    console.log('\nSettings lists Emails');
    let { ctx, page } = await open({ access: OWNER, pub: SHOP }, '#/settings');
    const items = await page.$$eval('.set-item .t', els => els.map(e => e.textContent));
    is(items.indexOf('Emails') > -1 && items.indexOf('Newsletter') > -1, 'Settings has an "Emails" section beside Newsletter', J(items));
    await ctx.close();

    /* ================================================================== */
    console.log('\nThe owner opens Settings > Emails');
    ({ ctx, page } = await open({ access: OWNER, pub: SHOP }));
    const all = await page.$$eval('.mail-extras', els => els.map(e => e.getAttribute('data-email')));
    is(all.length === HERE.length && HERE.length === 52 && HERE.every(e => all.indexOf(e.id) > -1),
       'every one of the 52 emails kept here has its own card (the newsletter\'s two are in Settings > Newsletter)', all.length + ' ' + HERE.length);
    const heads = await page.$$eval('.card > h3', els => els.map(e => e.textContent));
    const groups = E.GROUPS.filter(g => HERE.some(e => e.group === g.id)).map(g => g.title);
    is(groups.length === 9 && groups.every(t => heads.indexOf(t) > -1) && heads.indexOf('Every email, in your words') > -1 &&
       heads.indexOf('Tests') > -1 && heads.indexOf('The newsletter’s emails') > -1,
       'under their headings (to customers, to the shop), with the rules first, the test address, and the way to the newsletter\'s', J(heads));
    const c1 = await card(page, 'orderOnItsWay');
    is(c1 && c1.title === 'On its way' && /^To the customer, when /.test(c1.note) && c1.folded && c1.btn === 'Show',
       'each folded under its name, saying who it goes to and when', J(c1));
    const boxes = await page.evaluate(ids => ids.map(i => {
      const s = document.getElementById('f_' + i + 'Subject'), b = document.getElementById('f_' + i + 'Body');
      return { id: i, s: s && s.value, b: b && b.value, sp: s && s.placeholder, bp: b && b.placeholder };
    }), HERE.map(e => e.id));
    const wrong = boxes.filter(x => {
      const e = E.find(x.id);
      return x.s !== '' || x.b !== '' || x.sp !== e.subject || x.bp !== e.body;
    });
    is(!wrong.length, 'every box empty, with the original words in grey: nothing changes until somebody types', J(wrong.slice(0, 2)));
    is(c1 && c1.keys.join(' ') === E.keysOf('orderOnItsWay').map(k => '{' + k.k + '}').join(' ') && c1.keys.indexOf('{ref}') > -1,
       'each lists the placeholders it can fill in', J(c1 && c1.keys));
    is(c1 && c1.preview === 'Subject: Your order VB-3F9K is on its way\n\nHello Chanda,\n\nYour order VB-3F9K is on its way to you.' +
       '\nSent with Yango; the driver will call you.\n\nCourier: Zampost\nTracking number: ZP123456789ZM' +
       '\nTrack it: https://track.example.com/ZP123456789ZM\n\nOnce it has arrived, please press Confirm delivery on your order. ' +
       'If it has not arrived by Monday 21 December, 10:30, press Ask for more time; otherwise it will be marked delivered then.' +
       '\n\nYour order: https://vaultiqueboutique.com/order/VB-3F9K?t=8c1f2a\n\nWith love,\nVaultique',
       'and how it will read, with made-up details and the shop\'s signature', J(c1 && c1.preview));
    const paid = await card(page, 'shopPaidOnline');
    const alert = await card(page, 'alertBackInStock');
    const conf = await card(page, 'accountConfirm');
    is(paid && !/With love/.test(paid.preview) && alert && /\n\nStop all your alerts in one press, without signing in: /.test(alert.preview),
       'one the shop gets is shown unsigned, as it is sent; a product alert with the line always added', J([paid && paid.preview, alert && alert.preview]));
    is(conf && conf.needs.length === 1 && /must keep \{link\}/.test(conf.needs[0]),
       'one that cannot do without a placeholder says so', J(conf && conf.needs));
    is(await val(page, 'mail_test_to') === 'owner@example.com', 'tests go to the signed-in address unless changed');

    /* ================================================================== */
    console.log('\nWriting one');
    await showCard(page, 'orderOnItsWay');
    await page.fill('#f_orderOnItsWaySubject', 'On the road: {ref}');
    await page.waitForTimeout(150);
    let c = await card(page, 'orderOnItsWay');
    is(!c.folded && c.btn === 'Hide' && /^Subject: On the road: VB-3F9K\n\nHello Chanda,/.test(c.preview) && !c.backOff,
       'the preview follows the typing; "Back to the original words" can be pressed', J(c));
    await press(page, 'orderOnItsWay', '.mail-start');
    is(await val(page, 'f_orderOnItsWaySubject') === 'On the road: {ref}' && await val(page, 'f_orderOnItsWayBody') === E.find('orderOnItsWay').body,
       '"Start from the current words" puts the grey words in the empty box, keeping what was typed', await val(page, 'f_orderOnItsWayBody'));
    await press(page, 'orderOnItsWay', '.mail-back');
    c = await card(page, 'orderOnItsWay');
    is(await val(page, 'f_orderOnItsWaySubject') === '' && await val(page, 'f_orderOnItsWayBody') === '' && c.backOff &&
       /^Subject: Your order VB-3F9K is on its way/.test(c.preview),
       '"Back to the original words" empties both again', J(c));

    /* ================================================================== */
    console.log('\nWhat it will not save');
    const refusals = [
      ['orderOnItsWay', 'Body', 'Hello {first_name}, {nope}', /\{nope\} is not a placeholder this email can fill in\. It can fill in: \{shop\}/],
      ['orderOnItsWay', 'Body', 'Hello [[{first_name}', /not closed/],
      ['orderOnItsWay', 'Subject', 'On the road {ref}]]', /closes nothing/],
      ['accountConfirm', 'Body', 'Welcome to {shop}!', /needs \{link\}/],
      ['rewardsCode', 'Body', 'Here is your code.', /needs \{code\}/],
      ['orderRefund', 'Body', '[[Just a thank you.]]', /no placeholder in it/]
    ];
    for (const [id, field, text, want] of refusals) {
      await page.evaluate(() => { document.querySelectorAll('.mail-back').forEach(b => { if (!b.disabled) b.click(); }); });
      await showCard(page, id);
      await page.fill('#f_' + id + field, text);
      await save(page);
      const said = await errOf(page, 'f_' + id + field);
      is(want.test(said) && /fix the highlighted/.test(await status(page)), id + ' with "' + text + '": "' + said + '"', said);
    }
    /* A problem in a card somebody folded shut: opened, so it can be seen. */
    await page.evaluate(() => { document.querySelectorAll('.mail-back').forEach(b => { if (!b.disabled) b.click(); }); });
    await showCard(page, 'accountConfirm');
    await page.fill('#f_accountConfirmBody', 'Welcome!');
    await page.click('.mail-extras[data-email="accountConfirm"] >> xpath=ancestor::div[contains(@class,"card")][1]//button[contains(@class,"grp-fold-btn")]');
    is((await card(page, 'accountConfirm')).folded, '(folded shut again with the mistake inside)');
    await save(page);
    c = await card(page, 'accountConfirm');
    is(!c.folded && /needs \{link\}/.test(await errOf(page, 'f_accountConfirmBody')),
       'a mistake in a folded card: the card is opened to show it', J(c));
    const toEmails = (await writes(page)).filter(x => x.row && x.row.key === 'emails');
    is(toEmails.length === 0, 'and not one of those reached the database', J(toEmails));

    /* ================================================================== */
    console.log('\nThe test, before saving');
    SENT = [];
    await press(page, 'accountConfirm', '.mail-test');
    await page.waitForTimeout(200);
    is(/Save your changes first/.test((await card(page, 'accountConfirm')).msg) && !SENT.length,
       'with changes not saved, "Send me a test" says to save first (the test is of what is saved)', (await card(page, 'accountConfirm')).msg);

    /* ================================================================== */
    console.log('\nWhat it saves');
    await press(page, 'accountConfirm', '.mail-back');
    await showCard(page, 'orderOnItsWay');
    await page.fill('#f_orderOnItsWaySubject', 'On the road: {ref}');
    await page.fill('#f_orderOnItsWayBody', 'Dear {first_name},\n\nIt is coming.\n\n[[Note: {shop_note}]]\n\n{your_order}');
    await save(page);
    let w = (await writes(page)).filter(x => x.table === 'site_settings' && x.row.key === 'emails').pop();
    is(/Saved ✓ The next emails use these words/.test(await status(page)) && w &&
       w.row.data.orderOnItsWaySubject === 'On the road: {ref}' &&
       w.row.data.orderOnItsWayBody === 'Dear {first_name},\n\nIt is coming.\n\n[[Note: {shop_note}]]\n\n{your_order}',
       'saved, in the "emails" row the functions read', J(w && w.row.data.orderOnItsWayBody));
    const others = w ? Object.keys(w.row.data).filter(k => !/^orderOnItsWay/.test(k) && w.row.data[k] !== '') : ['none'];
    is(w && Object.keys(w.row.data).length === HERE.length * 2 && !others.length,
       'every other email\'s boxes saved empty: still the original words', J(others));
    is(!(await writes(page)).some(x => x.table === 'site_settings_private'), 'nothing of it is private: no write to the private table');
    const saved = w && w.row.data;

    console.log('\nThe test, once saved');
    SENT = [];
    await press(page, 'orderOnItsWay', '.mail-test');
    await page.waitForTimeout(500);
    c = await card(page, 'orderOnItsWay');
    is(SENT.length === 1 && J(SENT[0].body) === J({ kind: 'template', id: 'orderOnItsWay', to: 'owner@example.com' }) &&
       SENT[0].auth === 'Bearer tok-owner',
       'asks the website to send THIS email as saved, to the address at the top, as the signed-in person; no words of its own', J(SENT));
    is(/Sent, as saved, with made-up details\. Check owner@example\.com/.test(c.msg), 'and says where to look', c.msg);
    SENDER = { error: 'Your role does not include Settings.' };
    await press(page, 'orderOnItsWay', '.mail-test');
    await page.waitForTimeout(500);
    is(/Your role does not include Settings/.test((await card(page, 'orderOnItsWay')).msg), 'a refusal is shown as the website gave it');
    SENDER = { sent: true };
    SENT = [];
    await page.fill('#mail_test_to', '');
    await press(page, 'orderOnItsWay', '.mail-test');
    await page.waitForTimeout(200);
    is(/Enter the address to send the test to/.test((await card(page, 'orderOnItsWay')).msg) && !SENT.length,
       'no address to send it to: says so, sends nothing');
    await page.fill('#mail_test_to', 'friend@mail.test');
    await press(page, 'orderOnItsWay', '.mail-test');
    await page.waitForTimeout(500);
    is(SENT.length === 1 && SENT[0].body.to === 'friend@mail.test', 'another address typed at the top: the test goes there', J(SENT));
    await ctx.close();

    /* ================================================================== */
    console.log('\nThe same words on another device');
    ({ ctx, page } = await open({ access: OWNER, pub: Object.assign({ emails: saved }, SHOP) }, '#/settings/emails', { width: 390, height: 900 }));
    c = await card(page, 'orderOnItsWay');
    is(await val(page, 'f_orderOnItsWaySubject') === 'On the road: {ref}' &&
       /^Subject: On the road: VB-3F9K\n\nDear Chanda,\n\nIt is coming\.\n\nNote: Sent with Yango; the driver will call you\.\n\nYour order: /.test(c.preview),
       'read back from the database on a phone: the saved words, and how they read', J(c.preview));
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    is(over <= 1, 'the page fits a phone\'s width, nothing sideways', String(over));
    if (process.env.SHOT_DIR) {
      await showCard(page, 'orderOnItsWay');
      await page.locator('.mail-extras[data-email="orderOnItsWay"]').evaluate(x => x.closest('.card').scrollIntoView());
      await page.locator('.mail-extras[data-email="orderOnItsWay"] >> xpath=ancestor::div[contains(@class,"card")][1]')
        .screenshot({ path: path.join(process.env.SHOT_DIR, 'emails-settings-phone.png') });
    }
    await ctx.close();

    /* ================================================================== */
    console.log('\nSettings > Newsletter: the newsletter itself, and asking somebody back');
    const NEWS = { enabled: true, heading: 'Join our list', footer: 'You are receiving this because you joined our list at ' +
                   'vaultiqueboutique.com. To stop these emails: vaultiqueboutique.com/unsubscribe' };
    ({ ctx, page } = await open({ access: OWNER, pub: Object.assign({ newsletter: NEWS }, SHOP) }, '#/settings/newsletter'));
    const nh = await page.$$eval('.card h3', els => els.map(e => e.textContent));
    const nb = await page.evaluate(() => ['draftSubject', 'draftBody', 'rejoinSubject', 'rejoinBody'].map(n => {
      const e = document.getElementById('f_' + n); return e ? [e.value, e.placeholder] : null; }));
    is(nh.indexOf('The newsletter itself') > -1 && nh.indexOf('Asking somebody back') > -1 &&
       J(nb) === J([['', E.find('newsletter').subject], ['', E.find('newsletter').body], ['', E.find('rejoin').subject], ['', E.find('rejoin').body]]),
       'two new parts, each box empty with the original words in grey', J([nh, nb]));
    const np = await card(page, 'newsletter');
    const rp = await card(page, 'rejoin');
    is(np && /^Subject: New arrivals at Vaultique Boutique Point\n\nHello,\n\nWe have new pieces in store\.\n\nVaultique Boutique Point\n\n--\nYou are receiving this/.test(np.preview) &&
       !/With love/.test(np.preview) && rp && /\n\nWith love,\nVaultique$/.test(rp.preview),
       'previews: the newsletter as Email all opens it (its footer, no signature); the rejoin email signed', J([np && np.preview, rp && rp.preview]));
    await page.fill('#f_draftBody', 'Dear all,\n\nNew things.');
    await save(page);
    is(/needs \{footer\}/.test(await errOf(page, 'f_draftBody')), 'a newsletter without {footer} (the way off the list) is refused', await errOf(page, 'f_draftBody'));
    await page.fill('#f_draftBody', 'Dear all,\n\nNew things at {shop}.\n\n--\n{footer}');
    await page.fill('#f_rejoinBody', 'Come back!');
    await save(page);
    is(/needs \{link\}/.test(await errOf(page, 'f_rejoinBody')), 'asking somebody back without {link} is refused', await errOf(page, 'f_rejoinBody'));
    is(!(await writes(page)).some(x => x.row && x.row.key === 'newsletter'), 'and neither reached the database');
    await page.fill('#f_rejoinBody', 'Come back! Press: {link}');
    await page.fill('#f_draftSubject', 'Fresh in at {shop}');
    await save(page);
    w = (await writes(page)).filter(x => x.table === 'site_settings' && x.row.key === 'newsletter').pop();
    is(w && w.row.data.draftSubject === 'Fresh in at {shop}' && w.row.data.draftBody === 'Dear all,\n\nNew things at {shop}.\n\n--\n{footer}' &&
       w.row.data.rejoinBody === 'Come back! Press: {link}' && w.row.data.rejoinSubject === '' &&
       w.row.data.heading === 'Join our list' && w.row.data.footer === NEWS.footer,
       'saved in the newsletter\'s own row, beside everything else on that page, unchanged', J(w && w.row.data));
    const draft = w && w.row.data;
    await ctx.close();

    console.log('\nSubscribers > Email all uses the saved newsletter');
    const SUBS = [{ email: 'stay@mail.test', created_at: new Date(Date.now() - 86400000).toISOString(), unsubscribed_at: null }];
    const emailAll = async (pub) => {
      ({ ctx, page } = await open({ access: OWNER, pub: pub, subs: SUBS }, '#/subscribers', null, '.sub-row'));
      await page.evaluate(() => { window.VBP_ADMIN.openMail = (u) => { window.__mail = u; }; });
      await page.click('#subEmail');
      await page.waitForTimeout(500);
      const u = await page.evaluate(() => window.__mail || '');
      await ctx.close();
      const q = new URLSearchParams(u.replace(/^mailto:\?/, ''));
      return { bcc: q.get('bcc'), subject: q.get('subject'), body: q.get('body') };
    };
    let m = await emailAll(Object.assign({}, SHOP, { newsletter: draft }));
    is(m.bcc === 'stay@mail.test' && m.subject === 'Fresh in at Vaultique Boutique Point' &&
       m.body === 'Dear all,\n\nNew things at Vaultique Boutique Point.\n\n--\n' + NEWS.footer,
       'the shop\'s words, with its name and the way off the list', J(m));
    m = await emailAll({ newsletter: NEWS });
    is(m.subject === 'New arrivals at Vaultique Boutique Point' &&
       m.body === 'Hello,\n\nWe have new pieces in store.\n\nVaultique Boutique Point\n\n--\n' + NEWS.footer,
       'nothing saved: exactly what build 101 opens (checked by running build 101 the same way)', J(m));

    /* ================================================================== */
    console.log('\nWho can change them');
    ({ ctx, page } = await open({ access: { is_admin: true, is_owner: false, active: true, permissions: { orders: true, products: true } }, pub: SHOP }));
    const seen = await page.evaluate(() => ({
      tab: Array.from(document.querySelectorAll('.tab')).filter(t => t.getAttribute('data-tab') === 'settings' && t.offsetParent !== null).length,
      form: !!document.getElementById('f_orderOnItsWayBody')
    }));
    is(seen.tab === 0 && !seen.form, 'staff whose role has no Settings tick: no Settings tab, and the address alone does not open it', J(seen));
    await ctx.close();
    ({ ctx, page } = await open({ access: OWNER, refuse: true, pub: SHOP }));
    await showCard(page, 'orderDelivered');
    await page.fill('#f_orderDeliveredSubject', 'Delivered: {ref}');
    await save(page);
    is(/Could not save/.test(await status(page)) && /row-level security/.test(await status(page)),
       'and when the database refuses (anybody not an administrator), the page says so: "' + (await status(page)).slice(0, 60) + '…"');
    await ctx.close();

    is(errors.length === 0, 'no script error anywhere', errors.slice(0, 3).join(' | '));
  } catch (e) {
    fail('threw', e && e.stack);
  }
  await browser.close();
  server.close();
  console.log(failures ? '\n  ✗ ' + failures + ' of ' + checks + ' checks FAILED'
                       : '\n  every email in Settings: all ' + checks + ' checks passed');
  process.exit(failures ? 1 : 0);
})();
