/* ===========================================================================
   ADMIN > INFRASTRUCTURE HEALTH (website build 95) -- in a real browser

   The real admin.html, shell.js and assets/admin/infra.js; Supabase, the
   health check, the keys check and the test alert answered here (the
   harness of tests/csp-week.browser.cjs). The jobs' states are made by the
   monitor's own rules (netlify/functions/_monitor.js, jobStates), as the
   health check makes them.

     - before supabase-monitor.sql: which SQL, and nothing to press
     - each verdict: everything working; problems now, the critical ones
       first; the monitor itself late; the health check or the database
       not answering
     - a problem's line: since when (Lusaka), how many checks found it,
       sent or not, and how; what was put right in the last seven days
     - the website and its database; Supabase's keys (D12): the kinds in
       use, never a key, what is wrong, the last check, "Check Supabase's
       keys" and its refusals
     - each gateway as it answers when asked, and as the website measured
     - the platform link, email, the jobs and the last failed runs, the
       backups and the drill, the security counts, the slowest requests
     - the alerts' settings: saved as typed, refused when wrong; the test
       alert and its refusals
     - a role without Settings: no tab, nothing read; with Settings: shown
     - words from the database are shown as words: HTML in them runs
       nothing; "Read again"; a phone's width; no errors

   SHOTS=<folder> keeps pictures.
   =========================================================================== */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const M = require(path.join(ROOT, 'netlify/functions/_monitor.js'));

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
  window.__reads = [];
  function copy(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
  var GONE = function (t) { return { data: null, error: { code: 'PGRST205', message: "Could not find the table 'public." + t + "' in the schema cache" } }; };
  function answer(st) {
    if (st.table === 'admins') return { data: [{ id: 'u1' }], error: null };
    if (st.op === 'select') window.__reads.push({ table: st.table, eq: st.eqs, or: st.or, sel: st.sel });
    if (st.table === 'site_settings' || st.table === 'site_settings_private') {
      var rows = DB[st.table];
      if (st.op === 'upsert') {
        if (S.refuseSave && st.table === 'site_settings_private') {
          return { data: null, error: { code: '42501', message: 'new row violates row-level security policy for table "site_settings_private"' } };
        }
        window.__writes.push({ table: st.table, row: copy(st.row) });
        rows[st.row.key] = st.row.data;
        return { data: null, error: null };
      }
      if (st.key) return { data: rows[st.key] ? { data: copy(rows[st.key]) } : null, error: null };
      return { data: Object.keys(rows).map(function (k) { return { key: k, data: rows[k] }; }), error: null };
    }
    if (st.op !== 'select') window.__writes.push({ table: st.table, op: st.op, row: copy(st.row) });
    if (st.table === 'monitor_alerts') return S.missing ? GONE('monitor_alerts') : { data: copy(S.alerts || []), error: null };
    if (st.table === 'job_runs') return S.missing ? GONE('job_runs') : { data: copy(S.failed || []), error: null };
    /* build 98: the newest copy's supabase-status.sql report, asked for apart from the runs */
    if (st.table === 'backup_runs' && /detail->status/.test(st.sel || '')) return S.backupMissing ? GONE('backup_runs') : { data: copy(S.statusRuns || []), error: null };
    if (st.table === 'backup_runs') return S.backupMissing ? GONE('backup_runs') : { data: copy(S.runs || []), error: null };
    return { data: st.one ? null : [], error: null, count: 0 };
  }
  function from(table) {
    var st = { table: table, op: 'select', key: null, row: null, one: false, eqs: [], or: null, sel: '' };
    var b = {};
    ['select','neq','gt','gte','lt','lte','order','limit','range','is','not','ilike','like','match','filter','contains','in']
      .forEach(function (k) { b[k] = function () { return b; }; });
    b.or = function (x) { st.or = x; return b; };
    b.select = function (c) { st.sel = String(c || ''); return b; };
    b.eq = function (col, val) { if (col === 'key') st.key = val; st.eqs.push([col, val]); return b; };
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
    if (n === 'monitor_incidents' || n === 'monitor_slow') {
      if (S.missing) return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.' + n + ' in the schema cache' } };
      return { data: copy(n === 'monitor_slow' ? S.slow : S.incidents), error: null };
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

/* ---- the website's functions, answered here --------------------------- */
let HEALTH = null, CALLS = [], KEYS_REPLIES = [], TEST_REPLIES = [];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
let base = '';
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const u = new URL(req.url, 'http://x'), p = u.pathname;
    const auth = req.headers.authorization || '';
    const json = (o, code) => { res.writeHead(code || 200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    const reply = (r) => {
      if (r.html != null) { res.writeHead(r.code, { 'Content-Type': 'text/html' }); return res.end(r.html); }
      return json(r.body, r.code);
    };
    if (p === '/.netlify/functions/health') {
      CALLS.push(['health', req.method, auth]);
      if (auth !== 'Bearer owner-session-token') return json({ error: 'Administrators only.' }, 403);
      if (!HEALTH) return reply({ code: 502, html: '<html><body>Bad gateway</body></html>' });
      return json(HEALTH);
    }
    if (p === '/.netlify/functions/supabase-keys') {
      CALLS.push(['keys', req.method, auth, body]);
      return reply(KEYS_REPLIES.shift() || { code: 500, body: { error: 'the test set no answer' } });
    }
    if (p === '/.netlify/functions/monitor-test') {
      CALLS.push(['test', req.method, auth, body]);
      return reply(TEST_REPLIES.shift() || { code: 500, body: { error: 'the test set no answer' } });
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
});

/* ---- what the database and the health check hold ----------------------- */
const MIN = 60000, HOUR = 3600000, DAY = 86400000;
const iso = (msAgo) => new Date(Date.now() - msAgo).toISOString();

/* job_health's rows: every job ran two minutes ago unless `over` says
   otherwise (null: it never ran). */
function jobRows(over, began) {
  const rows = [];
  Object.keys(M.JOBS).forEach((job) => {
    const o = over ? over[job] : undefined;
    if (o === null) return;
    rows.push(Object.assign({
      job, first_at: iso(began || 3 * DAY), last_at: iso(2 * MIN), last_ok_at: iso(2 * MIN), last_fail_at: null,
      last_result: 'ok', last_detail: null, last_ms: 640, fails_in_row: 0, runs: 288, fails: 0,
    }, o || {}));
  });
  return rows;
}
/* The health check's answer to an administrator (netlify/functions/health.js). */
function health(o) {
  o = Object.assign({}, o);
  const rows = o.jobRows, began = o.began;
  delete o.jobRows; delete o.began;
  return Object.assign({
    status: 'working', build: 95, version: '1.65.0', deployChecks: 'on', at: new Date().toISOString(),
    database: { answered: true, ms: 38, why: null },
    sql: [
      { file: 'supabase-limits.sql', build: 94, what: 'the limits on the open doors', run: true },
      { file: 'supabase-monitor.sql', build: 95, what: 'the monitor', run: true },
    ],
    payments: { known: true, online: true, mode: 'live', ready: true, gateways: { lenco: 'on', flutterwave: 'on' }, ways: [] },
    scripts: 'enforced', policy: 'scripts enforced',
    jobs: { known: true, list: M.jobStates(jobRows(rows, began), Date.now()) },
    keys: { public: 'publishable', service: 'secret', serviceFrom: 'SUPABASE_SECRET_KEY', pair: 'newer', wrong: [] },
    node: 'v22.12.0',                    // build 98
  }, o);
}
const OWNER = { is_admin: true, is_owner: true, active: true, must_change_password: false };
const STATUS_ALL = { at: iso(30 * MIN), files: 45, present: 45, missing: 0, partial: 0, realtime: [6, 6], rules: [9, 9], pgNet: 'present', lines: [] };
const MAIL_ON = { emailEnabled: true, smtpHost: 'smtp.example.com', senderEmail: 'shop@example.com' };
function setup(o) {
  return Object.assign({
    access: OWNER,
    pub: { notifications: MAIL_ON },
    priv: {},
    alerts: [], failed: [],
    runs: [{ at: iso(30 * MIN), kind: 'copy', ok: true, checked: 61, problems: [] },
           { at: iso(20 * DAY), kind: 'drill', ok: true, checked: 61, problems: [] }],
    /* build 98: what the newest copy found the database has (tools/backup/status.cjs) */
    statusRuns: [{ at: iso(30 * MIN), status: STATUS_ALL }],
    incidents: { days: 7, signins: 0, signinsNew: 0, signinsNewLast: null, riskHigh: 0, riskHeld: 0, riskWaiting: 0,
                 noticeErrors: 0, noticesNotOurs: 0, noticeErrorLast: null, policyReports: 0, policyReportLast: null },
    slow: { available: true, slowest: [], at: new Date().toISOString() },
  }, o || {});
}

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const errors = [];
  async function open(s, opts) {
    opts = opts || {};
    CALLS = [];
    const ctx = await browser.newContext({ viewport: opts.size || { width: 1100, height: 1400 }, deviceScaleFactor: SHOTS ? 2 : 1 });
    await ctx.addInitScript('window.__SETUP = ' + J(s) + ';');
    await ctx.route(/\/assets\/vendor\/supabase-js-[0-9.]+\.js(\?.*)?$/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: SUPA }));
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(String(e.message || e)));
    page.on('dialog', d => { errors.push('a browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
    await page.goto(base + '/admin.html#/health', { waitUntil: 'domcontentloaded' });
    if (opts.wait !== false) await page.waitForSelector('#tab-health .ih-verdict', { timeout: 10000 });
    await page.waitForTimeout(200);
    return { ctx, page };
  }
  /* Text inside the page, spaces collapsed; a card's facts as { name: [words, class] }. */
  const T = (page, sel) => page.evaluate(s => { const e = document.querySelector('#tab-health ' + s); return e ? e.innerText.replace(/\s+/g, ' ').trim() : ''; }, sel);
  const facts = (page, sel) => page.evaluate((s) => {
    const e = document.querySelector('#tab-health ' + s);
    const out = {};
    if (!e) return out;
    (e.tagName === 'DL' ? [e] : Array.from(e.querySelectorAll('dl.bk-facts'))).forEach((dl) => {
      Array.prototype.forEach.call(dl.children, (dt) => {
        if (dt.tagName !== 'DT' || dt.textContent in out) return;
        const dd = dt.nextElementSibling;
        out[dt.textContent] = [dd.textContent, dd.className || ''];
      });
    });
    return out;
  }, sel);
  const verdict = (page) => page.evaluate(() => { const e = document.querySelector('#tab-health .ih-verdict'); return e ? { text: e.textContent, cls: e.className } : {}; });
  const owned = (page) => page.evaluate(() => [window.__owned,
    document.querySelectorAll('#tab-health img, #tab-health script, #tab-health b, #tab-health iframe').length]);
  async function shot(page, sel, name) {
    if (!SHOTS) return;
    /* The admin's header stays at the top as the page scrolls, and would
       cover the top of a card in its picture. */
    await page.addStyleTag({ content: '.top{position:static !important}' }).catch(() => {});
    await page.locator('#tab-health ' + sel).screenshot({ path: path.join(SHOTS, name) }).catch((e) => console.log('    (picture ' + name + ' not kept: ' + e.message + ')'));
  }
  /* As Lusaka keeps time: "Tue 1 Dec, 10:00". A month is three letters,
     or four for September ("Tue 1 Sept, 00:41"), as en-GB writes it
     (build 98: the check of a drill 100 days old failed from 10 December). */
  const WHEN = /\w{3} \d{1,2} \w{3,4}, \d\d:\d\d/.source;
  let ctx, page, t, f, v;

  try {
    /* ------------------------------------------------------------------ */
    console.log('\nBefore supabase-monitor.sql');
    HEALTH = health({ jobs: { known: false, why: 'supabase-monitor.sql has not been run yet' } });
    ({ ctx, page } = await open(setup({ missing: true, runs: [] })));
    v = await verdict(page);
    is(v.text === 'The website answers. The monitor is not set up yet.' && /ih-warn/.test(v.cls), 'the verdict: the website answers, and the monitor is not set up yet', J(v));
    f = await facts(page, '.ih-overall');
    is(f['The monitor'] && f['The monitor'][0] === 'not set up: run supabase-monitor.sql (it is in the chat), then wait fifteen minutes',
       'the monitor\'s line: which SQL to run, where it is, and how long to wait', J(f));
    is(/Run supabase-monitor\.sql in this website’s Supabase SQL Editor \(it is in the chat\)/.test(await T(page, '.ih-problems')), 'what is wrong now: which SQL, and where to run it');
    is(await T(page, '.ih-jobs .an-note:last-child') === 'Not recorded: supabase-monitor.sql has not been run yet.', 'the jobs: not recorded, and why', await T(page, '.ih-jobs'));
    is(/Shown once supabase-monitor\.sql is run\./.test(await T(page, '.ih-security')) && /Shown once supabase-monitor\.sql is run\./.test(await T(page, '.ih-slow')) &&
       /Recorded once supabase-monitor\.sql is run\./.test(await T(page, '.ih-platform')), 'the security counts, the slowest requests and the platform link: shown once the SQL is run');
    let btns = await page.$$eval('#tab-health .ih-alerts button', bs => bs.map(b => [b.textContent, b.disabled]));
    is(btns.length === 2 && btns.every(b => b[1]) && await T(page, '.ih-alerts .rk-said') === 'Run supabase-monitor.sql first.',
       'the alerts: Save and Send a test alert cannot be pressed until the SQL is run, and it says so', J(btns));
    is(/No copy yet: the backups are not set up \(Settings > Backups says how\)\./.test(await T(page, '.ih-backups')), 'no backup yet: said so, and where they are set up');
    await shot(page, '.ih-overall', 'health-0-before-the-sql.png');
    await ctx.close();

    /* ------------------------------------------------------------------ */
    console.log('\nEverything working');
    HEALTH = health();
    const putRight = { id: 9, key: 'job-late:pay-reconcile', level: 'critical', title: 'The payment check-up has not run since Tue 1 Dec, 10:00',
      detail: 'It runs every 15 minutes.', first_at: '2026-12-01T08:00:00Z', last_at: '2026-12-01T08:30:00Z', times: 3,
      sent_at: '2026-12-01T08:00:20Z', sent_how: 'email and phone', resolved_at: '2026-12-01T08:45:00Z' };
    ({ ctx, page } = await open(setup({ alerts: [putRight] })));
    v = await verdict(page);
    is(v.text === 'Everything checked is working.' && /ih-ok/.test(v.cls), 'the verdict: everything checked is working', J(v));
    f = await facts(page, '.ih-overall');
    is(f['Live build'] && f['Live build'][0] === '95 (version 1.65.0)', 'the live build and its version, from the health check', J(f));
    is(f['The monitor'] && new RegExp('^last ran ' + WHEN + ' \\(2 minutes ago\\)$').test(f['The monitor'][0]) && !f['The monitor'][1],
       'the monitor: when it last ran, in Lusaka\'s time, and how long ago', J(f['The monitor']));
    is(f['Alerts'] && f['Alerts'][0] === 'off: watching only (switch on below)', 'the alerts: off, watching only, until switched on', J(f['Alerts']));
    is(/^Nothing\. The last check found every part working\./.test(await T(page, '.ih-problems > p')), 'what is wrong now: nothing');
    await page.click('#tab-health .ih-problems details summary');
    t = await T(page, '.ih-problems details');
    is(/^Put right in the last seven days \(1\)/.test(t) &&
       /The payment check-up has not run since Tue 1 Dec, 10:00 — from Tue 1 Dec, 10:00 to Tue 1 Dec, 10:45/.test(t),
       'put right in the last seven days: what, and from when to when (08:00 UTC is 10:00 in Lusaka)', t);
    const reads = await page.evaluate(() => window.__reads);
    const ma = reads.filter(r => r.table === 'monitor_alerts')[0];
    const wk = ma && /^resolved_at\.is\.null,resolved_at\.gt\.(.+)$/.exec(ma.or || '');
    is(!!wk && Math.abs(Date.now() - 7 * DAY - Date.parse(wk[1])) < 5 * MIN,
       'it asks the database for the problems still open, and those put right in the last seven days', J(ma));
    const jr = reads.filter(r => r.table === 'job_runs')[0];
    is(!!jr && J(jr.eq) === J([['result', 'failed']]), 'and for the failed runs of the jobs only', J(jr));
    let rpc = await page.evaluate(() => window.__rpc.map(x => x[0] + ' ' + JSON.stringify(x[1])));
    is(rpc.indexOf('monitor_incidents {"p_days":7}') > -1 && rpc.indexOf('monitor_slow {}') > -1, 'the security counts for seven days, and the slowest requests', J(rpc));
    const hc = CALLS.filter(c => c[0] === 'health');
    is(hc.length >= 1 && hc.every(c => c[1] === 'GET' && c[2] === 'Bearer owner-session-token'), 'the health check is asked with the administrator\'s own sign-in', J(CALLS));

    let jobsRows = await page.$$eval('#tab-health .ih-jobs table tr', rs => rs.map(r => Array.from(r.children).map(c => c.textContent)));
    is(jobsRows.length === 9 && J(jobsRows[0]) === J(['Job', 'Runs', 'Last run', 'Took', 'Now']), 'the scheduled jobs: a line for each of the eight', J(jobsRows));
    is(jobsRows.slice(1).every(r => r[4] === 'On time' && r[3] === '640 ms' && new RegExp('^' + WHEN + '$').test(r[2])),
       'each on time, when it last ran (Lusaka) and how long it took', J(jobsRows.slice(1)));
    const freq = {};
    jobsRows.slice(1).forEach(r => { freq[r[0]] = r[1]; });
    is(freq[M.JOBS['product-pulse'].label] === 'every 5 minutes' && freq[M.JOBS['pay-reconcile'].label] === 'every 15 minutes' &&
       freq[M.JOBS['product-alerts'].label] === 'every 30 minutes' && freq[M.JOBS['site-prune'].label] === 'once a day',
       'how often each runs, in words', J(freq));
    is(!(await page.$('#tab-health .ih-jobs details')), 'no failed runs: no list of them');

    f = await facts(page, '.ih-site');
    is(f['The website'] && f['The website'][0] === 'answering' && /ih-good/.test(f['The website'][1]) && f['The database'][0] === 'answered in 38 ms' &&
       f['SQL files'][0] === '2 of 2 run' && f['Checks before each deploy'][0] === 'on' && f['Security policy'][0] === 'scripts enforced',
       'the website and its database: answering, how fast, the SQL files, the checks before each deploy, the security policy', J(f));
    is(f['Node, for the functions'] && f['Node, for the functions'][0] === '22.12.0' && !/ih-bad/.test(f['Node, for the functions'][1] || ''),
       'build 98: the version of Node the functions run on', J(f['Node, for the functions']));
    is(f['Outside monitor'] && /watches the shop and \/api\/health from outside .*it is the one that can tell you the whole site is down/.test(f['Outside monitor'][0]),
       'and the outside monitor, the one that can tell when the whole site is down', J(f['Outside monitor']));
    is(f['All SQL files'] && new RegExp('^all 45 present; live updates 6 of 6, picture-storage rules 9 of 9, pg_net present · as the copy made ' + WHEN +
       ' \\(30 minutes ago\\) found \\(supabase-status\\.sql\\)$').test(f['All SQL files'][0]) && /ih-good/.test(f['All SQL files'][1]),
       'BUILD 98: every SQL file, as the newest backup copy found them (supabase-status.sql): all present, and when', J(f['All SQL files']));
    is(!(await page.$('#tab-health .ih-status')), 'BUILD 98: nothing missing, so no list of what to run');
    const sr = (await page.evaluate(() => window.__reads)).filter(r => r.table === 'backup_runs' && /detail->status/.test(r.sel || ''))[0];
    is(!!sr && J(sr.eq) === J([['kind', 'copy']]), 'BUILD 98: asked of the copies\' runs, apart from the list of runs', J(sr));
    f = await facts(page, '.ih-keys');
    is(f['In use'] && f['In use'][0] === 'Supabase\'s newer keys' && f['The pages (config.js)'][0] === 'a publishable key (sb_publishable_…)' &&
       f['The server (Netlify)'][0] === 'a secret key (sb_secret_…), from SUPABASE_SECRET_KEY' && !f['The pages (config.js)'][1] && !f['The server (Netlify)'][1],
       'Supabase\'s keys (D12): which kinds are in use, and where the server\'s comes from', J(f));
    is(!(await page.$('#tab-health .ih-keys .ih-why')) && await T(page, '.ih-keycheck') === '', 'nothing wrong with them to say, and no check run yet');

    f = await facts(page, '.ih-security');
    is(f['Staff sign-ins'] && f['Staff sign-ins'][0] === '0, none from a new device or place' &&
       f['The fraud check'][0] === '0 scored high or critical, 0 held; 0 waiting for a decision now' &&
       f['Lenco’s webhook'][0] === '0 unsigned or wrongly signed calls refused since the record began' &&
       f['Flutterwave’s webhook'][0] === 'no notice with the wrong secret hash recorded' &&
       f['Payment notices not processed'][0] === '0' && f['Security policy reports'][0] === '0 (Settings > Security says which)',
       'security, the last seven days: each count, all nothing', J(f));
    f = await facts(page, '.ih-backups');
    is(f['The last copy'] && new RegExp('^' + WHEN + ' \\(30 minutes ago\\), checked by restoring it$').test(f['The last copy'][0]) && /ih-good/.test(f['The last copy'][1]) &&
       /, passed$/.test(f['The last drill'][0]) && !f['Late'] && !(await page.$('#tab-health .ih-backups .bk-due')),
       'the backups: the last copy, checked by restoring it; the last drill passed; nothing due', J(f));
    is(/None yet: a kind of request appears after it has been made five times\./.test(await T(page, '.ih-slow')), 'the slowest requests: none yet, and when one appears');
    t = await T(page, '.ih-upkeep');
    is(/Nothing updates or changes the live shop by itself: no setting, price, order or payment is changed by any of this\. The monitor tells; a person decides\./.test(t) &&
       /kept 14 days/.test(t) && /kept 90 days/.test(t) && /never removed/.test(t),
       'what looks after itself, and that nothing changes the live shop by itself', t);
    await shot(page, '.ih-jobs', 'health-1-jobs.png');

    const before = CALLS.filter(c => c[0] === 'health').length;
    const slowAsked = () => page.evaluate(() => window.__rpc.filter(x => x[0] === 'monitor_slow').length);
    await page.click('#tab-health .ih-overall button');
    await page.waitForFunction(() => window.__rpc.filter(x => x[0] === 'monitor_slow').length >= 2, null, { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(300);
    const cards = await page.$$eval('#tab-health .ih-wrap > .card', cs => cs.length);
    is(CALLS.filter(c => c[0] === 'health').length === before + 1 && await slowAsked() === 2 && cards === 12 &&
       (await verdict(page)).text === 'Everything checked is working.' && await page.$$eval('#tab-health .ih-keys', b => b.length) === 1,
       '"Read again": everything read once more and drawn again in place (still twelve cards, one keys box)', J({ cards, health: CALLS.length }));
    await ctx.close();

    /* ------------------------------------------------------------------ */
    console.log('\nProblems now');
    const A1 = { id: 1, key: 'lenco-key-refused', level: 'critical', title: 'Lenco refused the shop\'s key',
      detail: 'Asked in Live mode, it answered 401. Check the Live key for Lenco in Netlify.', first_at: '2026-12-01T08:00:00Z', last_at: iso(5 * MIN),
      times: 3, sent_at: '2026-12-01T08:00:30Z', sent_how: 'email and phone', resolved_at: null };
    const A2 = { id: 2, key: 'email-failing', level: 'critical', title: 'Email is failing',
      detail: 'The last 3 emails did not go.', first_at: '2026-12-02T06:00:00Z', last_at: iso(5 * MIN), times: 2, sent_at: null, sent_how: null, resolved_at: null };
    const A3 = { id: 3, key: 'lenco-error', level: 'warning', title: 'Lenco answered with an error',
      detail: 'Lenco answered 502 (Bad gateway) when the payment check-up asked about a payment.', first_at: '2026-12-01T09:15:00Z', last_at: iso(5 * MIN), times: 1,
      sent_at: null, sent_how: null, resolved_at: null };
    HEALTH = health();
    ({ ctx, page } = await open(setup({ alerts: [A3, A2, A1], priv: { monitor: { send: true } } })));
    v = await verdict(page);
    is(v.text === 'Needs attention now: 2 problems.' && /ih-err/.test(v.cls), 'the verdict: needs attention now, and how many critical problems', J(v));
    const rows3 = await page.$$eval('#tab-health .ih-problems .ih-alert', rs => rs.map(r => ({
      badge: r.querySelector('.ih-badge').textContent, title: r.querySelector('.ih-alert-title').textContent,
      detail: (r.querySelector('.ih-alert-detail') || {}).textContent || '', meta: r.querySelector('.ih-alert-meta').textContent })));
    is(rows3.length === 3 && rows3[0].badge === 'Critical' && rows3[1].badge === 'Critical' && rows3[2].badge === 'Warning',
       'the critical ones first, then the warnings', J(rows3.map(r => r.badge + ': ' + r.title)));
    const sentRow = rows3.filter(r => r.title === 'Lenco refused the shop\'s key')[0];
    is(sentRow && sentRow.meta === 'Since Tue 1 Dec, 10:00; found by 3 checks. Sent Tue 1 Dec, 10:00 by email and phone.' &&
       sentRow.detail === A1.detail, 'a critical one: what, since when (Lusaka), how many checks found it, when and how it was sent', J(sentRow));
    const unsentRow = rows3.filter(r => r.title === 'Email is failing')[0];
    is(unsentRow && unsentRow.meta === 'Since Wed 2 Dec, 08:00; found by 2 checks. Not sent yet (the next check sends it).',
       'one not sent yet, with alerts on: the next check sends it', J(unsentRow));
    is(rows3[2].meta === 'Since Tue 1 Dec, 11:15; found by 1 check. In the daily summary.', 'a warning waits for the daily summary', rows3[2].meta);
    is(rows3[2].title === A3.title && rows3[2].detail === A3.detail, 'a warning: what, and the detail', J(rows3[2]));
    f = await facts(page, '.ih-overall');
    is(f['Alerts'] && f['Alerts'][0] === 'on: problems are sent at once by email and to the owner’s phone', 'the alerts: on, and how they are sent', J(f['Alerts']));
    await shot(page, '.ih-problems', 'health-2-problems.png');
    await ctx.close();

    ({ ctx, page } = await open(setup({ alerts: [A2] })));
    v = await verdict(page);
    is(v.text === 'Needs attention now: Email is failing.' && /ih-err/.test(v.cls), 'one critical problem: named in the verdict', J(v));
    is(await T(page, '.ih-problems .ih-alert-meta') === 'Since Wed 2 Dec, 08:00; found by 2 checks. Not sent: alerts are off.',
       'with alerts off: not sent, and why', await T(page, '.ih-problems .ih-alert-meta'));
    await ctx.close();

    /* ------------------------------------------------------------------ */
    console.log('\nThe monitor itself late, the health check or the database not answering');
    HEALTH = health({ jobRows: { monitor: { last_at: iso(70 * MIN), last_ok_at: iso(70 * MIN) } } });
    ({ ctx, page } = await open(setup()));
    v = await verdict(page);
    is(new RegExp('^The monitor itself has not run since ' + WHEN + ': what is shown may be out of date\\.$').test(v.text) && /ih-warn/.test(v.cls),
       'the monitor late: said first, because what is shown may be out of date', J(v));
    f = await facts(page, '.ih-overall');
    is(f['The monitor'] && /\(70 minutes ago\), LATE$/.test(f['The monitor'][0]) && /ih-bad/.test(f['The monitor'][1]), 'its line: when it last ran, LATE', J(f['The monitor']));
    jobsRows = await page.$$eval('#tab-health .ih-jobs table tr', rs => rs.map(r => [r.children[0].textContent, r.children[4].textContent, (r.querySelector('.ih-badge') || {}).className]));
    const monRow = jobsRows.filter(r => r[0] === M.JOBS.monitor.label)[0];
    is(monRow && monRow[1] === 'Late' && /ih-crit/.test(monRow[2]), 'and in the jobs: Late', J(monRow));
    await ctx.close();

    HEALTH = null;
    ({ ctx, page } = await open(setup()));
    v = await verdict(page);
    is(v.text === 'The health check did not answer.' && /ih-err/.test(v.cls), 'the health check not answering: said so', J(v));
    f = await facts(page, '.ih-overall');
    is(f['Live build'] && f['Live build'][0] === 'not known', 'the live build: not known, never a guess', J(f['Live build']));
    is(await T(page, '.ih-site > p') === 'The health check did not answer. Try again in a minute; if it still does not, look at Netlify > Logs > Functions > health.',
       'the website: what to do, and where to look', await T(page, '.ih-site'));
    is(/Not known: the health check did not answer\./.test(await T(page, '.ih-jobs')), 'the jobs: not known');
    const gw0 = [await facts(page, '.ih-gw-grid > .ih-gw:nth-child(1)'), await facts(page, '.ih-gw-grid > .ih-gw:nth-child(2)')];
    f = await facts(page, '.ih-gateways > dl.bk-facts');
    is(gw0.every(g => g['Switched on'] && g['Switched on'][0] === 'not known') && f['Customers can pay online'] && f['Customers can pay online'][0] === 'not known',
       'the gateways: whether they are switched on, and whether customers can pay, not known', J([gw0, f]));
    is(/^Nothing\. The last check found every part working\./.test(await T(page, '.ih-problems > p')), 'what the database holds is still shown');
    await ctx.close();

    HEALTH = health({ status: 'not working', database: { answered: false, ms: 5003, why: 'the database could not be reached' },
                      jobs: { known: false, why: 'the database did not answer' }, sql: [], payments: { known: false } });
    ({ ctx, page } = await open(setup()));
    v = await verdict(page);
    is(v.text === 'The website’s database did not answer the health check.' && /ih-err/.test(v.cls), 'the database not answering: said so', J(v));
    f = await facts(page, '.ih-site');
    is(f['The website'] && f['The website'][0] === 'NOT WORKING' && /ih-bad/.test(f['The website'][1]) &&
       f['The database'][0] === 'did not answer (the database could not be reached)' && /ih-bad/.test(f['The database'][1]) && f['SQL files'][0] === 'not known',
       'the website and its database: not working, and why', J(f));
    is(/Not recorded: the database did not answer\./.test(await T(page, '.ih-jobs')), 'the jobs: not recorded, and why');
    await ctx.close();

    /* ------------------------------------------------------------------ */
    console.log('\nSeveral things wrong at once');
    const W1 = 'SUPABASE_SECRET_KEY holds a publishable key, so it is not used: put the secret key (sb_secret_…) there, or delete it.';
    const W2 = 'The service key in Netlify is a public key, so the server cannot do its work: put the secret one there.';
    const busyHealth = () => health({
      deployChecks: 'paused', policy: 'whole policy enforced', node: 'v16.20.2',
      sql: [{ file: 'supabase-limits.sql', build: 94, what: 'the limits', run: false }, { file: 'supabase-monitor.sql', build: 95, what: 'the monitor', run: true }],
      keys: { public: 'legacy anon', service: 'publishable', serviceFrom: 'SUPABASE_SERVICE_ROLE_KEY', pair: 'mixed', wrong: [W1, W2] },
      began: 10 * MIN,
      jobRows: {
        'product-pulse': { last_at: iso(3 * MIN), last_ok_at: iso(25 * MIN), last_fail_at: iso(3 * MIN), last_result: 'failed', fails_in_row: 2,
                           last_detail: 'The platform did not answer (HTTP 502)' },
        'risk-watch': { last_ms: 2400 },
        'order-progress': { last_at: iso(50 * MIN), last_ok_at: iso(50 * MIN) },
        'site-prune': null,
      },
    });
    const KC = { at: iso(2 * HOUR), passed: 4, failed: 1, notTried: 1, checks: [
      { who: 'server', what: 'Write and read the shop\'s private records (orders, payments, email)', ok: true, why: 'wrote its row and read it back' },
      { who: 'server', what: 'Manage staff sign-ins (Admin › Users)', ok: true, why: 'the sign-in service took the key' },
      { who: 'server', what: 'Reach the file store (the backups\' pictures)', ok: false, why: 'Supabase refused this with that key (403)' },
      { who: 'pages', what: 'Read the shop\'s public settings, as every page does', ok: true, why: 'the database took the key' },
      { who: 'pages', what: 'Signing in (customers and staff)', ok: true, why: 'the sign-in service took the key' },
      { who: 'pages', what: 'The live connection (Live Chats, figures that move by themselves)', ok: null,
        why: 'not tried: this server has no WebSocket (it comes with Node 22 or later)' },
    ] };
    const busy = () => setup({
      pub: { notifications: MAIL_ON },
      priv: {
        'key-check': KC,
        'monitor-state': { probes: {
          lenco: { answer: 'refused', at: iso(20 * MIN), mode: 'live', ms: 812, misses: 0 },
          flutterwave: { answer: 'accepted', at: iso(20 * MIN), mode: 'live', ms: 640, misses: 0 } } },
        'pay-health': { lencoLastWebhookAt: iso(3 * HOUR), lencoRefused: 4, lencoLastRefusedAt: '2026-12-02T12:30:00Z',
          lencoLastErrorAt: '2026-12-02T12:31:00Z', lencoLastError: 'Lenco answered 401: the key was refused',
          lastWebhookAt: iso(5 * HOUR), lastRefusedAt: '2026-12-02T13:00:00Z',
          reconcileAt: iso(10 * MIN), reconcile: { checked: 12, paid: 9, failed: 1, review: 2 } },
        'mail-health': { lastOkAt: iso(2 * HOUR), lastFailAt: iso(30 * MIN), lastError: 'The email provider refused the sign-in.', failsInRow: 2 },
      },
      failed: [{ job: 'product-pulse', at: iso(3 * MIN), ms: 5000, result: 'failed', detail: 'The platform did not answer (HTTP 502)' },
               { job: 'product-pulse', at: iso(8 * MIN), ms: 5000, result: 'failed', detail: null }],
      runs: [{ at: iso(6 * HOUR), kind: 'copy', ok: true, checked: 61, problems: [] },
             { at: iso(100 * DAY), kind: 'drill', ok: true, checked: 61, problems: [] }],
      incidents: { days: 7, signins: 14, signinsNew: 2, signinsNewLast: '2026-12-02T18:20:00Z', riskHigh: 3, riskHeld: 1, riskWaiting: 1,
                   noticeErrors: 2, noticesNotOurs: 1, noticeErrorLast: '2026-12-02T07:45:00Z', policyReports: 1234, policyReportLast: iso(HOUR) },
      slow: { available: true, at: new Date().toISOString(), slowest: [
        { query: 'select * from public.orders where customer_id = $1 order by created_at desc limit $2', calls: 1234, mean_ms: 1450.4, total_ms: 1789794 },
        { query: 'select key, data from public.site_settings where key = $1', calls: 88, mean_ms: 230.2, total_ms: 20258 }] },
    });
    HEALTH = busyHealth();
    ({ ctx, page } = await open(busy()));
    f = await facts(page, '.ih-site');
    is(f['SQL files'] && f['SQL files'][0] === '1 of 2 run (not yet: supabase-limits.sql)', 'the SQL files: which is not run yet', J(f['SQL files']));
    is(f['Checks before each deploy'] && f['Checks before each deploy'][0] === 'PAUSED (VBP_DEPLOY_GATE is set in Netlify)' && /ih-bad/.test(f['Checks before each deploy'][1]) &&
       f['Security policy'][0] === 'whole policy enforced', 'the checks before each deploy paused: said so, and by what; the policy as Netlify holds it', J(f));
    is(f['Node, for the functions'] && f['Node, for the functions'][0] === '16.20.2 (TOO OLD: the website needs 18 or later)' &&
       /ih-bad/.test(f['Node, for the functions'][1]), 'build 98: a version of Node older than the website needs: said so, in red', J(f['Node, for the functions']));
    f = await facts(page, '.ih-keys');
    is(f['In use'] && f['In use'][0] === 'one of each, while changing over (KEYS.md, part 3)' && f['The pages (config.js)'][0] === 'the legacy anon key' &&
       f['The server (Netlify)'][0] === 'a publishable key (sb_publishable_…), from SUPABASE_SERVICE_ROLE_KEY' && /ih-bad/.test(f['The server (Netlify)'][1]),
       'the keys while changing over: the server holding a public key is marked', J(f));
    const whys = await page.$$eval('#tab-health .ih-keys .ih-why', ps => ps.map(p => [p.textContent, p.className]));
    is(whys.length === 2 && whys[0][0] === W1 && whys[1][0] === W2 && whys.every(w => /ih-bad/.test(w[1])), 'and what is wrong, in the health check\'s words', J(whys));
    t = await T(page, '.ih-keycheck > p');
    is(new RegExp('^Last checked ' + WHEN + ' \\(2 hours ago\\): 4 of 6 worked, 1 did not, 1 not tried\\.$').test(t) &&
       /ih-bad/.test(await page.$eval('#tab-health .ih-keycheck > p', p => p.className)), 'the last check of the keys: when, how many worked, did not, were not tried', t);
    let marks = await page.$$eval('#tab-health .ih-keycheck li', ls => ls.map(l => [l.querySelector('.ih-mark').textContent, l.className, l.textContent]));
    is(J(marks.map(m => m[0])) === J(['✓', '✓', '✗', '✓', '✓', '–']) && /^ih-no$/.test(marks[2][1]) && /^ih-skip$/.test(marks[5][1]) &&
       /^✗Server: Reach the file store \(the backups' pictures\) — Supabase refused this with that key \(403\)$/.test(marks[2][2]) && /^✓Pages: /.test(marks[3][2]),
       'each check: ✓, ✗ or –, whose key (server or pages), what it is for, and why', J(marks));
    t = await page.evaluate(() => document.body.innerText);
    is(!/sb_(secret|publishable)_[A-Za-z0-9]|eyJ[A-Za-z0-9]/.test(t), 'no key anywhere on the page: only which kind is in use');
    await shot(page, '.ih-site', 'health-3-website-and-keys.png');

    KEYS_REPLIES = [{ code: 200, body: { at: new Date().toISOString(), passed: 6, failed: 0, notTried: 0,
      checks: KC.checks.slice(0, 6).map(c => Object.assign({}, c, { ok: true, why: 'took the key' })) } }];
    await page.click('#tab-health .ih-keys button');
    await page.waitForFunction(() => /^Just now/.test((document.querySelector('#tab-health .ih-keycheck > p') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => {});
    t = await T(page, '.ih-keycheck > p');
    marks = await page.$$eval('#tab-health .ih-keycheck li .ih-mark', ls => ls.map(l => l.textContent));
    const kc = CALLS.filter(c => c[0] === 'keys');
    is(t === 'Just now: 6 of 6 worked.' && marks.length === 6 && marks.every(m => m === '✓') &&
       /ih-good/.test(await page.$eval('#tab-health .ih-keycheck > p', p => p.className)),
       '"Check Supabase\'s keys": the answer shown in place of the last one', t + ' ' + J(marks));
    is(kc.length === 1 && kc[0][1] === 'POST' && kc[0][2] === 'Bearer owner-session-token' && kc[0][3] === '{}', 'asked with the administrator\'s own sign-in, and nothing else sent', J(kc));
    is(!(await page.$eval('#tab-health .ih-keys button', b => b.disabled)), 'the button can be pressed again');
    KEYS_REPLIES = [{ code: 429, body: { error: 'The keys have been checked a lot in the last hour. Please wait a little.' } },
                    { code: 502, html: '<html><body>Bad gateway</body></html>' }];
    await page.click('#tab-health .ih-keys button');
    await page.waitForFunction(() => /err/.test((document.querySelector('#tab-health .ih-keys .rk-said') || {}).className || ''), null, { timeout: 5000 }).catch(() => {});
    is(await T(page, '.ih-keys .rk-said') === 'The keys have been checked a lot in the last hour. Please wait a little.' && await T(page, '.ih-keycheck > p') === 'Just now: 6 of 6 worked.',
       'too often: the limit\'s words, and the last answer stays', await T(page, '.ih-keys .rk-said'));
    await page.click('#tab-health .ih-keys button');
    await page.waitForFunction(() => /could not be checked/.test((document.querySelector('#tab-health .ih-keys .rk-said') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => {});
    is(await T(page, '.ih-keys .rk-said') === 'The keys could not be checked.', 'an answer that is not the function\'s own (a gateway\'s page): "could not be checked", nothing invented', await T(page, '.ih-keys .rk-said'));

    const lenco = await facts(page, '.ih-gw-grid > .ih-gw:nth-child(1)');
    const flw = await facts(page, '.ih-gw-grid > .ih-gw:nth-child(2)');
    is(lenco['Switched on'] && lenco['Switched on'][0] === 'yes' && lenco['Answer'][0] === 'REFUSED the shop’s key' && /ih-bad/.test(lenco['Answer'][1]) &&
       new RegExp('^' + WHEN + ' \\(20 minutes ago\\), Live mode, answered in 812 ms$').test(lenco['Asked'][0]),
       'Lenco, as it answers when asked: refused the shop\'s key; when, in which mode, how fast', J(lenco));
    is(new RegExp('^' + WHEN + ' \\(3 hours ago\\)$').test(lenco['Last notice from Lenco'][0]) && lenco['Refused calls'][0] === '4, the last Wed 2 Dec, 14:30' &&
       lenco['Last error from Lenco'][0] === 'Wed 2 Dec, 14:31: Lenco answered 401: the key was refused',
       'Lenco, as the website measured: the last notice, the calls refused, the last error', J(lenco));
    is(flw['Answer'] && flw['Answer'][0] === 'Answered, and accepted the shop’s key' && /ih-good/.test(flw['Answer'][1]) &&
       new RegExp('^' + WHEN + ' \\(5 hours ago\\)$').test(flw['Last notice from Flutterwave'][0]) && flw['Wrong secret hash'][0] === 'the last Wed 2 Dec, 15:00',
       'Flutterwave: accepted the shop\'s key; the last notice; the last notice with the wrong secret hash', J(flw));
    f = await facts(page, '.ih-gateways > dl.bk-facts');
    is(f['The payment check-up'] && new RegExp('^last ran ' + WHEN + ' \\(10 minutes ago\\): 12 asked about, 9 paid, 1 failed, 2 to look at$').test(f['The payment check-up'][0]) &&
       f['Customers can pay online'][0] === 'yes, in Live mode', 'the payment check-up\'s last run, and whether customers can pay online', J(f));
    await shot(page, '.ih-gateways', 'health-4-gateways.png');

    f = await facts(page, '.ih-platform');
    is(f['Last read the platform'] && new RegExp('^' + WHEN + ' \\(25 minutes ago\\)$').test(f['Last read the platform'][0]) &&
       f['Now'][0] === 'FAILING: 2 runs in a row (The platform did not answer (HTTP 502))' && /ih-bad/.test(f['Now'][1]),
       'the platform link: when it last read the platform; failing, how many times, and why', J(f));
    f = await facts(page, '.ih-email');
    is(f['Set up'] && f['Set up'][0] === 'yes (Settings > Notifications)' && /ih-good/.test(f['Set up'][1]) &&
       new RegExp('^' + WHEN + ' \\(2 hours ago\\)$').test(f['Last sent'][0]) &&
       new RegExp('^' + WHEN + ' \\(30 minutes ago\\): The email provider refused the sign-in\\.$').test(f['Last failure'][0]) &&
       f['Now'][0] === 'FAILING: the last 2 did not go' && /ih-bad/.test(f['Now'][1]), 'email: set up; the last sent; the last failure and why; failing now', J(f));

    jobsRows = await page.$$eval('#tab-health .ih-jobs table tr', rs => rs.slice(1).map(r => ({
      label: r.children[0].textContent, last: r.children[2].textContent, took: r.children[3].textContent, now: r.children[4].textContent,
      badge: (r.querySelector('.ih-badge') || {}).className })));
    const byLabel = {};
    jobsRows.forEach(r => { byLabel[r.label] = r; });
    const pulseRow = byLabel[M.JOBS['product-pulse'].label], late = byLabel[M.JOBS['order-progress'].label];
    const never = byLabel[M.JOBS['site-prune'].label], risky = byLabel[M.JOBS['risk-watch'].label];
    is(pulseRow && pulseRow.now === 'Failing 2 in a row: The platform did not answer (HTTP 502)' && /ih-crit/.test(pulseRow.badge),
       'a job failing: how many runs in a row, and why', J(pulseRow));
    is(late && late.now === 'Late' && /ih-crit/.test(late.badge) && never && never.now === 'Not run yet' && /ih-quiet/.test(never.badge) && never.last === '—' && never.took === '',
       'a job late; one that has not run yet (the nightly one, ten minutes after the SQL)', J([late, never]));
    is(risky && risky.took === '2.4 s', 'a run over a second: in seconds', J(risky));
    await page.click('#tab-health .ih-jobs details summary');
    t = await T(page, '.ih-jobs details');
    is(new RegExp('^The last failed runs \\(2\\) ' + WHEN + ' — product-pulse: The platform did not answer \\(HTTP 502\\) ' + WHEN + ' — product-pulse: no reason given$').test(t),
       'the last failed runs: when, which job, and why (or that none was given)', t);
    await shot(page, '.ih-jobs', 'health-5-jobs-failing.png');

    f = await facts(page, '.ih-backups');
    is(f['The last copy'] && new RegExp('^' + WHEN + ' \\(6 hours ago\\), checked by restoring it$').test(f['The last copy'][0]) && /ih-bad/.test(f['The last copy'][1]) &&
       f['Late'] && f['Late'][0] === 'no copy for more than five hours (one is made every two hours)' && /ih-bad/.test(f['Late'][1]) &&
       new RegExp('^' + WHEN + ' \\(100 days ago\\), passed$').test(f['The last drill'][0]),
       'the backups late: said so, and how often one is made', J(f));
    is(await T(page, '.ih-backups .bk-due') === 'A drill is due: every three months, open a copy with your key and restore it (RECOVERY.md, “The drill”).',
       'a drill due: what to do, and where the steps are', await T(page, '.ih-backups'));

    f = await facts(page, '.ih-security');
    is(f['Staff sign-ins'] && f['Staff sign-ins'][0] === '14, 2 from a new device or place (the last Wed 2 Dec, 20:20)' && /ih-warn/.test(f['Staff sign-ins'][1]) &&
       f['The fraud check'][0] === '3 scored high or critical, 1 held; 1 waiting for a decision now' &&
       f['Lenco’s webhook'][0] === '4 unsigned or wrongly signed calls refused since the record began (the last Wed 2 Dec, 14:30)' &&
       f['Flutterwave’s webhook'][0] === 'the last notice with the wrong secret hash: Wed 2 Dec, 15:00' &&
       f['Payment notices not processed'][0] === '2 (the last Wed 2 Dec, 09:45)' && /ih-warn/.test(f['Payment notices not processed'][1]) &&
       f['Security policy reports'][0] === '1,234 (Settings > Security says which)',
       'security, the last seven days: the counts, when the last of each was, and where the details are', J(f));
    is(!/@/.test(await T(page, '.ih-security')), 'counts only: no address or name of anybody');

    const slowRows = await page.$$eval('#tab-health .ih-slow table tr', rs => rs.map(r => [r.className, Array.from(r.children).map(c => c.textContent)]));
    is(slowRows.length === 3 && slowRows[1][0] === 'ih-slow-row' && J(slowRows[1][1].slice(1)) === J(['1450 ms', '1,234']) &&
       slowRows[2][0] === '' && J(slowRows[2][1].slice(1)) === J(['230 ms', '88']) && slowRows[2][1][0] === 'select key, data from public.site_settings where key = $1',
       'the slowest requests: the kind of request, its average and how many times; one over a second marked', J(slowRows));
    await ctx.close();

    console.log('\nWords from outside the page are shown as words');
    const H = (n) => '<img src=x onerror="window.__owned=' + n + '"><b>bold</b><script>window.__owned=' + n + '</script>';
    HEALTH = health({ jobRows: { 'product-pulse': { fails_in_row: 1, last_result: 'failed', last_fail_at: iso(MIN), last_detail: 'pulse ' + H(1) } } });
    ({ ctx, page } = await open(setup({
      alerts: [
        { id: 1, key: 'x', level: 'critical', title: 'title ' + H(2), detail: 'detail ' + H(3), first_at: iso(HOUR), last_at: iso(MIN), times: 1, sent_at: null, resolved_at: null },
        { id: 2, key: 'y', level: 'warning', title: 'put right ' + H(4), detail: null, first_at: iso(DAY), last_at: iso(DAY), times: 1, sent_at: null, resolved_at: iso(HOUR) }],
      failed: [{ job: 'product-pulse ' + H(5), at: iso(MIN), ms: 1, result: 'failed', detail: 'run ' + H(6) }],
      priv: {
        'pay-health': { lencoLastErrorAt: iso(HOUR), lencoLastError: 'lenco ' + H(7) },
        'mail-health': { lastFailAt: iso(HOUR), lastError: 'mail ' + H(8), failsInRow: 1 },
        'key-check': { at: iso(HOUR), passed: 0, failed: 1, notTried: 0, checks: [{ who: 'server', what: 'what ' + H(9), ok: false, why: 'why ' + H(10) }] } },
      slow: { available: true, at: new Date().toISOString(), slowest: [{ query: 'select ' + H(11), calls: 5, mean_ms: 10, total_ms: 50 }] },
    })));
    await page.$$eval('#tab-health details', ds => ds.forEach(d => { d.open = true; }));
    const o8 = await owned(page);
    t = await page.evaluate(() => document.querySelector('#tab-health').innerText);
    const shownAll = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].filter(n => t.indexOf('__owned=' + n + '"><b>bold</b><script>') > -1);
    is(o8[0] === undefined && o8[1] === 0 && shownAll.length === 11,
       'HTML in a problem, one put right, a job\'s reason, a failed run, Lenco\'s error, the email error, the keys check and the statistics: shown as words, every one; none runs or becomes part of the page',
       J([o8, shownAll]));
    await ctx.close();

    console.log('\nOn a phone');
    HEALTH = busyHealth();
    ({ ctx, page } = await open(busy(), { size: { width: 390, height: 900 } }));
    const wide = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    is(wide[0] <= wide[1], 'nothing is wider than the screen', J(wide));
    const gwCols = await page.$eval('#tab-health .ih-gw-grid', g => getComputedStyle(g).gridTemplateColumns.split(' ').length);
    is(gwCols === 1, 'the two gateways one above the other', String(gwCols));
    await page.click('#tab-health .ih-jobs details summary');
    await shot(page, '.ih-jobs', 'health-6-phone-jobs.png');
    await ctx.close();

    /* ------------------------------------------------------------------ */
    console.log('\nOlder functions, a gateway switched off, email not set up, a copy that did not check out');
    const older = health({ payments: { known: true, online: true, mode: 'test', ready: true, gateways: { lenco: 'on', flutterwave: 'off' }, ways: [] } });
    delete older.keys;
    HEALTH = older;
    ({ ctx, page } = await open(setup({
      pub: { notifications: { emailEnabled: false, smtpHost: '', senderEmail: '' } },
      priv: { 'monitor-state': { probes: {} } },
      runs: [{ at: iso(HOUR), kind: 'copy', ok: false, checked: 0, problems: ['the copy could not be opened'] }],
    })));
    is(/Not shown by this health check: the website's functions are older than build 95\./.test(await T(page, '.ih-keys')) && !(await page.$('#tab-health .ih-keys button')),
       'a health check older than build 95: the keys are not shown, and nothing to press', await T(page, '.ih-keys'));
    const l2 = await facts(page, '.ih-gw-grid > .ih-gw:nth-child(1)');
    const f2 = await facts(page, '.ih-gw-grid > .ih-gw:nth-child(2)');
    is(l2['Switched on'] && l2['Switched on'][0] === 'yes' && l2['Answer'][0] === 'not asked yet (the monitor asks once an hour)' && !l2['Asked'] &&
       f2['Switched on'][0] === 'no (Settings > Payments)' && f2['Answer'][0] === 'not asked while switched off',
       'a gateway not asked yet; one switched off, and where it is switched on', J([l2, f2]));
    f = await facts(page, '.ih-gateways > dl.bk-facts');
    is(f['Customers can pay online'] && f['Customers can pay online'][0] === 'yes, in Test mode' && f['The payment check-up'][0] === 'has not recorded a run yet',
       'Test mode said as such; the check-up not run yet', J(f));
    f = await facts(page, '.ih-email');
    is(f['Set up'] && f['Set up'][0] === 'NO: Settings > Notifications needs your email provider’s details' && /ih-bad/.test(f['Set up'][1]) &&
       f['Last sent'][0] === 'not recorded yet (recorded from this build)' && f['Last failure'][0] === 'none recorded' && f['Now'][0] === 'working, as far as the last send shows',
       'email not set up: said so, and where', J(f));
    f = await facts(page, '.ih-backups');
    is(f['The last copy'] && new RegExp('^' + WHEN + ' \\(60 minutes ago\\), which DID NOT CHECK OUT$').test(f['The last copy'][0]) && /ih-bad/.test(f['The last copy'][1]) &&
       f['The last drill'][0] === 'not yet' && /A drill is due/.test(await T(page, '.ih-backups .bk-due')),
       'a copy that did not check out; no drill yet, so one is due', J(f));
    await ctx.close();

    HEALTH = health();
    ({ ctx, page } = await open(setup({
      priv: { 'monitor-state': { probes: {
        lenco: { answer: 'unreachable', at: iso(15 * MIN), mode: 'live', ms: 8004, misses: 2 },
        flutterwave: { answer: 'missing', at: iso(15 * MIN), mode: 'live', ms: 0, misses: 0 } } } },
      backupMissing: true,
      slow: { available: false, why: 'Supabase\'s query statistics (pg_stat_statements) are not switched on in this project.' },
    })));
    const l3 = await facts(page, '.ih-gw-grid > .ih-gw:nth-child(1)');
    const f3 = await facts(page, '.ih-gw-grid > .ih-gw:nth-child(2)');
    is(l3['Answer'] && l3['Answer'][0] === 'Did not answer' && /ih-bad/.test(l3['Answer'][1]) &&
       new RegExp('^' + WHEN + ' \\(15 minutes ago\\), Live mode, no answer after 8,004 ms$').test(l3['Asked'][0]),
       'a gateway that did not answer: waited for, not "answered in"', J(l3));
    is(f3['Answer'] && f3['Answer'][0] === 'No key in Netlify for this mode' && !f3['Asked'] &&
       new RegExp('^' + WHEN + ' \\(15 minutes ago\\), Live mode; nothing was sent$').test(f3['Checked'][0]),
       'no key in Netlify for the mode: nothing was sent, and it does not say it was answered', J(f3));
    is(await T(page, '.ih-backups > p') === 'Run supabase-backup.sql, then set the backups up (Settings > Backups).', 'before the backups\' SQL: which one to run', await T(page, '.ih-backups'));
    is(/Supabase's query statistics \(pg_stat_statements\) are not switched on in this project\./.test(await T(page, '.ih-slow')), 'the statistics not switched on: the database\'s own words');
    await ctx.close();

    /* ------------------------------------------------------------------ */
    console.log('\nThe alerts\' settings, and the test alert');
    HEALTH = health();
    ({ ctx, page } = await open(setup({ priv: { monitor: { send: false, email: true, phone: false, to: 'owner@shop.test', summary: true, quietHours: 4 } } })));
    const ins = page.locator('#tab-health .ih-alerts input');
    const form = () => page.$$eval('#tab-health .ih-alerts input', is_ => is_.map(i => i.type === 'checkbox' ? i.checked : i.value));
    const said = () => page.evaluate(() => { const e = document.querySelector('#tab-health .ih-alerts .rk-said'); return [e.textContent, e.className]; });
    const save = page.locator('#tab-health .ih-alerts button', { hasText: 'Save' });
    const test = page.locator('#tab-health .ih-alerts button', { hasText: 'Send a test alert' });
    const writes = () => page.evaluate(() => window.__writes.filter(w => w.table === 'site_settings_private'));
    const logged = () => page.evaluate(() => window.__writes.filter(w => w.table === 'activity_log').map(w => w.row));
    is(J(await form()) === J([false, true, 'owner@shop.test', false, true, '4']), 'the settings as saved: send, by email, to, the phone, the daily summary, the quiet time', J(await form()));
    await ins.nth(2).fill('owner@shop.test, not-an-address');
    await save.click();
    let s = await said();
    is(s[0] === 'Not an email address: not-an-address' && /err/.test(s[1]), 'not an address: refused, naming it', J(s));
    await ins.nth(2).fill('a@shop.test, b@shop.test, c@shop.test, d@shop.test, e@shop.test, f@shop.test');
    await save.click();
    s = await said();
    is(s[0] === 'Five addresses at most.', 'six addresses: refused', J(s));
    await ins.nth(2).fill('owner@shop.test;  ops@shop.test');
    for (const q of ['0', '49']) {
      await ins.nth(5).fill(q);
      await save.click();
      s = await said();
      is(s[0] === 'The quiet time is between 1 and 48 hours.', 'a quiet time of ' + q + ' hours: refused', J(s));
    }
    is((await writes()).length === 0, 'nothing refused was written');
    await ins.nth(5).fill('3');
    await ins.nth(0).check();
    await ins.nth(3).check();
    await save.click();
    await page.waitForFunction(() => /^Saved/.test(document.querySelector('#tab-health .ih-alerts .rk-said').textContent), null, { timeout: 5000 }).catch(() => {});
    s = await said();
    let w = await writes();
    is(s[0] === 'Saved. Alerts are on.' && /ok/.test(s[1]), 'saved, and said: alerts are on', J(s));
    is(w.length === 1 && w[0].table === 'site_settings_private' && w[0].row.key === 'monitor' &&
       J(w[0].row.data) === J({ send: true, email: true, phone: true, to: 'owner@shop.test, ops@shop.test', summary: true, quietHours: 3 }) && !!w[0].row.updated_at,
       'one write, to the private settings the server reads: the addresses as a list, the quiet time as a number', J(w));
    const lines = (await logged()).filter(r => /Infrastructure Health/.test(r.module || ''));
    is(lines.length === 1 && lines[0].module === 'Infrastructure Health · Alerts' && lines[0].record === 'Private details' &&
       J(lines[0].changes.map(c => c.field).sort()) === J(['phone', 'quietHours', 'send', 'to']) &&
       lines[0].changes.every(c => c.hidden === true && !('from' in c) && !('to' in c)) && !/@|shop\.test/.test(J(lines[0].changes)),
       'the activity log says which of the alerts\' settings changed, never the addresses or the values', J(lines));
    await shot(page, '.ih-alerts', 'health-7-alerts.png');
    await ins.nth(0).uncheck();
    await save.click();
    await page.waitForFunction(() => /off/.test(document.querySelector('#tab-health .ih-alerts .rk-said').textContent), null, { timeout: 5000 }).catch(() => {});
    s = await said();
    w = await writes();
    is(s[0] === 'Saved. Alerts are off: the monitor only watches.' && w.length === 2 && w[1].row.data.send === false, 'switched off again: saved, and said what that means', J([s, w.length]));

    const testSaid = async (want) => {
      await test.click();
      await page.waitForFunction((re) => new RegExp(re).test(document.querySelector('#tab-health .ih-alerts .rk-said').textContent), want, { timeout: 5000 }).catch(() => {});
      return said();
    };
    TEST_REPLIES = [{ code: 200, body: { email: 'sent to 2 addresses', phone: 'sent to 1 device', alertsOn: false } }];
    s = await testSaid('^Email');
    is(s[0] === 'Email: sent to 2 addresses. Phone: sent to 1 device. (Alerts themselves are still off until "Send alerts" is ticked and saved.)' && /ok/.test(s[1]),
       'a test alert: what was sent each way, and that alerts themselves are still off', J(s));
    const tc = CALLS.filter(c => c[0] === 'test');
    is(tc.length === 1 && tc[0][1] === 'POST' && tc[0][2] === 'Bearer owner-session-token' && tc[0][3] === '{}', 'asked with the administrator\'s own sign-in, and nothing else sent', J(tc));
    TEST_REPLIES = [{ code: 200, body: { email: 'not sent: there is no address to send it to', phone: 'off', alertsOn: true } }];
    s = await testSaid('^Email: not sent');
    is(s[0] === 'Email: not sent: there is no address to send it to. Phone: off.' && /err/.test(s[1]), 'nothing sent: said so, and why', J(s));
    TEST_REPLIES = [{ code: 429, body: { error: 'That is a lot of test alerts in an hour. Please wait a little.' } }];
    s = await testSaid('a lot of test alerts');
    is(s[0] === 'That is a lot of test alerts in an hour. Please wait a little.' && /err/.test(s[1]), 'too many in an hour: the limit\'s words', J(s));
    TEST_REPLIES = [{ code: 502, html: '<html><body>Bad gateway</body></html>' }];
    s = await testSaid('could not be sent');
    is(s[0] === 'The test could not be sent.' && /err/.test(s[1]), 'an answer that is not the function\'s own: "could not be sent", nothing invented', J(s));
    is(!(await test.isDisabled()) && !(await save.isDisabled()), 'both can be pressed again');
    await ctx.close();

    ({ ctx, page } = await open(setup({ refuseSave: true })));
    await page.locator('#tab-health .ih-alerts input').nth(0).check();
    await page.locator('#tab-health .ih-alerts button', { hasText: 'Save' }).click();
    await page.waitForFunction(() => /^Not saved/.test(document.querySelector('#tab-health .ih-alerts .rk-said').textContent), null, { timeout: 5000 }).catch(() => {});
    s = await page.evaluate(() => { const e = document.querySelector('#tab-health .ih-alerts .rk-said'); return [e.textContent, e.className]; });
    is(s[0] === 'Not saved: new row violates row-level security policy for table "site_settings_private"' && /err/.test(s[1]),
       'the database refusing the save: "Not saved", in its words, never "Saved"', J(s));
    await ctx.close();

    /* ------------------------------------------------------------------ */
    console.log('\nWhat the database has (build 98: supabase-status.sql, as the newest copy found it)');
    const STATUS_GAPS = { at: iso(90 * MIN), files: 45, present: 44, missing: 1, partial: 0, realtime: [5, 6], rules: [9, 9], pgNet: 'present',
      lines: [
        { n: '17', area: 'supabase-chat-photos.sql', item: 'Live chat: customers may send a photo', status: 'MISSING',
          todo: 'It refuses to run now that supabase-hardening.sql has. Only if it was never run here, or only in an older version: paste it and Run; it stops, and its HINT gives one line to run first. Run that line, then supabase-chat-photos.sql, then supabase-hardening.sql again.' },
        { n: '', area: 'Live updates', item: 'chat_messages: Live chat: a new message shows at once, on both sides', status: 'MISSING',
          todo: 'In a new query, run:  alter publication supabase_realtime add table public.chat_messages;' }] };
    ({ ctx, page } = await open(setup({ statusRuns: [{ at: iso(90 * MIN), status: STATUS_GAPS }] })));
    f = await facts(page, '.ih-site');
    is(f['All SQL files'] && f['All SQL files'][0].indexOf('44 of 45 present: 1 missing, 0 part missing; live updates 5 of 6, picture-storage rules 9 of 9, pg_net present · as the copy made ') === 0 &&
       /ih-bad/.test(f['All SQL files'][1]), 'one file missing, one live-update table missing: said, in red', J(f['All SQL files']));
    t = await T(page, '.ih-status');
    is(/^Not present \(2\): what to run, in this order/.test(t) &&
       t.indexOf('17. supabase-chat-photos.sql — Live chat: customers may send a photo — MISSING') > -1 &&
       t.indexOf(STATUS_GAPS.lines[0].todo) > -1 && t.indexOf('Live updates — chat_messages: Live chat: a new message shows at once, on both sides — MISSING') > -1 &&
       t.indexOf('In a new query, run: alter publication supabase_realtime add table public.chat_messages;') > -1,   // T() folds spaces
       'each line that is not present, word for word, with what to run', t);
    is(await page.$eval('#tab-health .ih-status', d => d.open), 'the list is open, not folded away');
    await shot(page, '.ih-site', 'health-8-database-files.png');
    await ctx.close();
    ({ ctx, page } = await open(setup({ statusRuns: [] })));
    f = await facts(page, '.ih-site');
    is(f['All SQL files'] && f['All SQL files'][0] === 'asked by each backup copy, once the backups are set up (Settings > Backups). Until then, run supabase-status.sql in the SQL Editor: it only reads.',
       'no copy has asked yet: where it will come from, and what to run meanwhile', J(f['All SQL files']));
    await ctx.close();
    ({ ctx, page } = await open(setup({ statusRuns: [{ at: iso(2 * 60 * MIN), status: { at: iso(2 * 60 * MIN), error: 'A question to the database failed: permission denied' } }] })));
    f = await facts(page, '.ih-site');
    is(f['All SQL files'] && new RegExp('^the copy made ' + WHEN + ' \\(2 hours ago\\) could not ask: A question to the database failed: permission denied\\. Run supabase-status\\.sql in the SQL Editor\\.$').test(f['All SQL files'][0]) &&
       /ih-bad/.test(f['All SQL files'][1]), 'a copy that could not ask: said, with why, in red', J(f['All SQL files']));
    await ctx.close();

    /* ------------------------------------------------------------------ */
    console.log('\nWho sees it');
    const CLERK = { is_admin: true, is_owner: false, active: true, must_change_password: false, permissions: { orders: true } };
    ({ ctx, page } = await open(setup({ access: CLERK }), { wait: false }));
    await page.waitForSelector('.tab.active', { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(800);
    const seen = await page.evaluate(() => ({
      tab: !!document.querySelector('.tab[data-tab="health"]'),
      active: (document.querySelector('.tab.active') || { getAttribute: () => null }).getAttribute('data-tab'),
      host: document.getElementById('tab-health').children.length,
      reads: window.__reads.filter(x => /^(monitor_alerts|job_runs|backup_runs)$/.test(x.table) || (x.table === 'site_settings_private')).length,
      rpc: window.__rpc.filter(x => /^monitor_/.test(x[0])).length }));
    is(!seen.tab && seen.active === 'orders' && seen.host === 0 && seen.reads === 0 && seen.rpc === 0 && !CALLS.some(c => c[0] === 'health'),
       'a role without Settings: no Infrastructure Health tab; its address opens the first page the role may see; nothing of the monitor is asked for',
       J(seen) + ' ' + J(CALLS));
    await ctx.close();
    const SETTINGS_ROLE = { is_admin: true, is_owner: false, active: true, must_change_password: false, permissions: { settings: true } };
    ({ ctx, page } = await open(setup({ access: SETTINGS_ROLE })));
    is(!!(await page.$('.tab[data-tab="health"]')) && (await verdict(page)).text === 'Everything checked is working.', 'a role with Settings ticked: the tab, and the page');
    await ctx.close();

    is(errors.length === 0, 'no errors on any page, and the browser\'s own boxes never appear', errors.join(' | '));
  } catch (e) { fail('the test itself broke', e && e.stack); }
  finally { await browser.close(); server.close(); }
  console.log(failures ? '\n  ✗ ' + failures + ' of ' + checks + ' checks FAILED' : '\n  Infrastructure Health: all ' + checks + ' checks passed');
  process.exit(failures ? 1 : 0);
})();
