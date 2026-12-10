/* ===========================================================================
   WHO MAY CALL EACH FUNCTION (website build 98) · CALLERS.md, held to

   CALLERS.md lists each of the 39 functions once, with who may call it and
   the code that checks. tools/build-site.cjs (step 11) stops a deploy that
   does not agree with it. Here:

     1. The list and the functions agree, read exactly as the deploy reads
        them (tools/callers.cjs).
     2. Each kind of mistake is caught, on a copy: a function left off the
        list; a line for a function that does not exist; a check taken out
        of a function; a check that is not the one its kind needs; a kind
        nobody explained; a schedule missing, or one not on the list; a
        scheduled function that reads the request; a function listed as
        writing nothing that writes; a function anyone may call with no
        limit; a broken line; the list missing.
     3. Without what it asks for, each function refuses. Every function
        that needs a sign-in, a right, a signature, a door key or a secret
        is called without it, or with the wrong one (a stranger's sign-in,
        a customer's, a signature made with another key), against a
        stand-in for the website's Supabase: each answers 401 or 403,
        writes nothing (asking the database's own questions, and counting
        the refusal where Settings > Payments shows it, are all it does),
        and calls nobody outside.
     4. The deploy itself (tools/build-site.cjs, step 11), on a copy of the
        website: it goes ahead as things are; it stops for a function that
        is not on the list, publishing nothing and leaving the last deploy
        as it was; and a copy built by one of the checks skips the step.
   =========================================================================== */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const C = require(path.join(ROOT, 'tools', 'callers.cjs'));

let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x ? '\n      ' + String(x).slice(0, 900) : '')); } };

/* ------------------------------------------------------------ 1. the list */
console.log('1. The list and the functions agree (as the deploy reads them)');
const real = C.check(ROOT);
is(real.functions.length === 39 && real.rows.length === 39, 'CALLERS.md lists ' + real.rows.length + ' functions; netlify/functions/ has ' + real.functions.length);
is(real.problems.length === 0, 'every function listed once, each check found in it, each kind\'s own check in its own file, schedules and writes as listed',
   real.problems.join('\n      '));
const byKind = {};
real.rows.forEach((r) => r.kinds.forEach((k) => { byKind[k] = (byKind[k] || 0) + 1; }));
console.log('      ' + C.KINDS.map((k) => k + ' ' + (byKind[k] || 0)).join(', '));
is(real.rows.filter((r) => r.nothing).map((r) => r.name).join() === 'manifest,robots,sitemap,social-image',
   'four functions anyone may call need no check: they write nothing (manifest, robots, sitemap, social-image)');
const toml = fs.readFileSync(path.join(ROOT, 'netlify.toml'), 'utf8');
is([...C.scheduled(toml)].sort().join() === real.rows.filter((r) => r.kinds.indexOf('schedule') > -1).map((r) => r.name).sort().join(),
   'the ' + C.scheduled(toml).size + ' scheduled in netlify.toml are exactly those marked schedule');

/* -------------------------------------------------- 2. mistakes, caught */
console.log('\n2. Each kind of mistake is caught (on a copy)');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vbp-callers-'));
const copyTree = (from, to) => {
  fs.mkdirSync(to, { recursive: true });
  for (const n of fs.readdirSync(from)) {
    const a = path.join(from, n), b = path.join(to, n);
    if (fs.statSync(a).isDirectory()) copyTree(a, b); else fs.copyFileSync(a, b);
  }
};
copyTree(path.join(ROOT, 'netlify', 'functions'), path.join(TMP, 'netlify', 'functions'));
fs.copyFileSync(path.join(ROOT, 'CALLERS.md'), path.join(TMP, 'CALLERS.md'));
fs.copyFileSync(path.join(ROOT, 'netlify.toml'), path.join(TMP, 'netlify.toml'));
const at = (f) => path.join(TMP, f);
const read = (f) => fs.readFileSync(at(f), 'utf8');
/* One change to the copy, checked, then put back. */
function caught(what, change, want) {
  const kept = {};
  const edit = (f, from, to) => {
    if (!(f in kept)) kept[f] = fs.existsSync(at(f)) ? read(f) : null;
    const s = read(f);
    if (s.indexOf(from) < 0) throw new Error('the copy has no "' + from.slice(0, 60) + '" in ' + f);
    fs.writeFileSync(at(f), s.replace(from, to));
  };
  const add = (f, text) => { if (!(f in kept)) kept[f] = fs.existsSync(at(f)) ? read(f) : null; fs.writeFileSync(at(f), text); };
  const remove = (f) => { if (!(f in kept)) kept[f] = read(f); fs.unlinkSync(at(f)); };
  let got;
  try { change({ edit, add, remove }); got = C.check(TMP).problems; }
  catch (e) { got = ['the change could not be made: ' + e.message]; }
  Object.keys(kept).forEach((f) => { if (kept[f] === null) { if (fs.existsSync(at(f))) fs.unlinkSync(at(f)); } else fs.writeFileSync(at(f), kept[f]); });
  is(got.some((p) => want.test(p)), what + ': ' + ((got.filter((p) => want.test(p))[0]) || '(not caught)'), got.join('\n      '));
}
is(C.check(TMP).problems.length === 0, 'the copy, as it is: agrees');
caught('a new function, not on the list', ({ add }) => add('netlify/functions/gift-wrap.js', "exports.handler = async () => ({ statusCode: 200, body: '' });\n"),
  /^gift-wrap: not in CALLERS\.md/);
caught('a function left off the list', ({ edit }) => edit('CALLERS.md', /\n\| `places` \|[^\n]*/.exec(read('CALLERS.md'))[0], ''),
  /^places: not in CALLERS\.md/);
caught('a line for a function that does not exist', ({ remove }) => remove('netlify/functions/places.js'),
  /^places: in CALLERS\.md \(line \d+\), but there is no netlify\/functions\/places\.js/);
caught('the check taken out of a function (risk-release asks nobody)', ({ edit }) => edit('netlify/functions/risk-release.js',
  "if (!(await P.callerMay(token, 'may_risk'))) return P.json(403", "if (false) return P.json(403"),
  /^risk-release \(CALLERS\.md, line \d+\): does not contain the check `if \(!\(await P\.callerMay\(token, 'may_risk'\)\)\) return P\.json\(403`/);
caught('a check that is not the one its kind needs (risk-release listed as owner)', ({ edit }) => edit('CALLERS.md',
  '| `risk-release` | staff |', '| `risk-release` | owner |'),
  /^risk-release \(CALLERS\.md, line \d+\): for "owner", none of its listed checks in its own file is the check for that kind/);
caught('a kind nobody explained', ({ edit }) => edit('CALLERS.md', '| `rewards` | customer |', '| `rewards` | member |'),
  /^rewards \(CALLERS\.md, line \d+\): kind "member" is not one of/);
caught('a scheduled function with no schedule', ({ edit }) => edit('netlify.toml', '[functions."monitor"]\n  schedule = "*/15 * * * *"', '[functions."monitor"]'),
  /^monitor \(CALLERS\.md, line \d+\): marked schedule, but netlify\.toml has no schedule for it/);
caught('a schedule the list does not mark', ({ edit }) => edit('CALLERS.md', '| `site-prune` | schedule |', '| `site-prune` | anyone |'),
  /^site-prune \(CALLERS\.md, line \d+\): netlify\.toml runs it on a schedule, but CALLERS\.md does not mark it schedule/);
caught('a scheduled function that reads the request', ({ edit }) => edit('netlify/functions/staff-watch.js',
  "recorded('staff-watch', async function () {", "recorded('staff-watch', async function (event) {"),
  /^staff-watch \(CALLERS\.md, line \d+\): a scheduled function's handler is recorded\('staff-watch', async function \(\) \{\.\.\.\}\): written down each run, and reading nothing from the request/);
caught('a scheduled function with no least gap', ({ edit }) => edit('netlify/functions/risk-watch.js', "tooSoon('risk-watch')", "tooSoon('risk-watch-x')"),
  /^risk-watch \(CALLERS\.md, line \d+\): a scheduled function runs no sooner than its least gap/);
caught('a function listed as writing nothing that writes', ({ add }) => add('netlify/functions/robots.js',
  "const note = () => fetch('https://example.invalid/x', { method: 'POST' });\n" + read('netlify/functions/robots.js')),
  /^robots \(CALLERS\.md, line \d+\): listed as writing nothing, but it contains 'POST'/);
caught('a function anyone may call, with no limit listed', ({ edit }) => edit('CALLERS.md',
  "`if (await LIM.over(event, 'places')) return LIM.refused('places');`", "`if (q.list === 'countries')`"),
  /^places \(CALLERS\.md, line \d+\): for "anyone", none of its listed checks in its own file is a limit/);
caught('a line with no check at all', ({ edit }) => edit('CALLERS.md', "`if (event && await LIM.over(event, 'rewards_check')) return LIM.refused('rewards_check');`", 'Limited.'),
  /^rewards-check \(CALLERS\.md, line \d+\): no check listed/);
caught('a line broken by a | inside a check', ({ edit }) => edit('CALLERS.md', "`P.callerMay(token, 'may_monitor')` · `if (await LIM.over(event, 'monitor_test')) {`",
  "`if (!token || !(await P.callerMay(token, 'may_monitor')))` · `if (await LIM.over(event, 'monitor_test')) {`"),
  /^CALLERS\.md, line \d+: \d+ columns, not 4/);
caught('the list missing', ({ remove }) => remove('CALLERS.md'), /^CALLERS\.md is missing from the website folder/);
fs.rmSync(TMP, { recursive: true, force: true });

/* --------------------------------- 3. without what it asks for, refused */
console.log('\n3. Without what it asks for, each function refuses');
const HOOK = 'the-chat-hook-secret-for-this-test-0123';
const CUSTOMER = { id: '00000000-0000-0000-0000-0000000000c1', email: 'customer@example.test' };
let CALLS = [], OUTSIDE = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const u = new URL(req.url, 'http://x');
    const p = u.pathname;
    CALLS.push({ method: req.method, path: p, query: u.search, body });
    const send = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(o === undefined ? '' : JSON.stringify(o)); };
    if (p === '/auth/v1/user') {
      return req.headers.authorization === 'Bearer customer-jwt' ? send(200, CUSTOMER) : send(401, { msg: 'invalid JWT' });
    }
    const rpc = /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(p);
    if (rpc) {
      if (rpc[1] === 'throttle') return send(204);
      return send(200, false);           // may, may_monitor, may_risk, is_admin, is_shop_owner, pos_door_key_ok
    }
    if (req.method === 'GET' && p === '/rest/v1/site_settings_private' && /key=eq\.chat_push/.test(u.search)) {
      return send(200, [{ data: { secret: HOOK, vapidPrivate: 'stand-in', vapidPublic: 'stand-in' } }]);
    }
    if (req.method === 'GET') return send(200, []);
    return send(req.method === 'POST' ? 201 : 204);
  });
});

/* What a refusal may do on the way: read, ask the database's own questions,
   count against a limit; and, for the two gateways' notices, count the
   refusal for Settings > Payments. Nothing else. */
const QUESTIONS = /^\/rest\/v1\/rpc\/(throttle|may|may_[a-z_]+|is_admin|is_shop_owner|pos_door_key_ok)$/;
function wrote(calls, counts) {
  return calls.filter((c) => c.method !== 'GET' && !QUESTIONS.test(c.path) &&
    !(counts && c.path === '/rest/v1/site_settings_private' && /"key":"pay-health"/.test(c.body)));
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  Object.assign(process.env, {
    WEB_SUPABASE_URL: base, WEB_SUPABASE_ANON_KEY: 'anon-key-for-this-test',
    SUPABASE_SERVICE_ROLE_KEY: 'service-key-for-this-test',
    LENCO_SECRET_KEY_TEST: 'lenco-test-token-for-this-test', FLW_WEBHOOK_HASH: 'flutterwave-hash-for-this-test',
  });
  ['SUPABASE_SECRET_KEY', 'WEB_SUPABASE_SERVICE_KEY', 'LENCO_SECRET_KEY_LIVE', 'FLW_SECRET_KEY_LIVE', 'FLW_SECRET_KEY_TEST',
   'POS_REWARDS_KEY', 'SITE_SUPABASE_URL', 'SITE_SUPABASE_ANON_KEY'].forEach((k) => { delete process.env[k]; });
  const realFetch = global.fetch;
  global.fetch = async (url, opts) => {
    const u = new URL(String(url && url.url ? url.url : url));
    if (u.origin !== base) { OUTSIDE.push(u.origin + u.pathname); throw new Error('nobody outside is called in this test'); }
    return realFetch(url, opts);
  };

  const bearer = (t) => ({ authorization: 'Bearer ' + t });
  const ip = { 'x-nf-client-connection-ip': '198.51.100.7' };
  const post = (body, headers, query) => ({ httpMethod: 'POST', headers: Object.assign({}, ip, headers || {}), body: JSON.stringify(body || {}),
                                            queryStringParameters: query || {}, isBase64Encoded: false });
  const raw = (text, headers) => ({ httpMethod: 'POST', headers: Object.assign({}, ip, headers || {}), body: text, queryStringParameters: {}, isBase64Encoded: false });
  const get = (headers) => ({ httpMethod: 'GET', headers: Object.assign({}, ip, headers || {}), queryStringParameters: {}, isBase64Encoded: false });
  const notice = JSON.stringify({ event: 'collection.successful', data: { reference: 'VB-TEST-1', status: 'successful', amount: '100' } });
  const otherKey = crypto.createHmac('sha512', crypto.createHash('sha256').update('a-different-token').digest('hex')).update(notice).digest('hex');
  const CASE_ID = '11111111-2222-3333-4444-555555555555';

  const CASES = [
    ['account-delete', 'no sign-in', post({}), 401],
    ['account-delete', 'a sign-in Supabase does not know', post({}, bearer('a-stranger-jwt')), 401],
    ['account-portal', 'no sign-in', post({ action: 'data' }), 401],
    ['account-portal', 'a sign-in Supabase does not know', post({ action: 'refunds' }, bearer('a-stranger-jwt')), 401],
    ['admin-users', 'no sign-in', post({ action: 'list' }), 403],
    ['admin-users', 'a signed-in customer', post({ action: 'list' }, bearer('customer-jwt')), 403],
    ['after-restore', 'no sign-in', post({ action: 'check' }), 403],
    ['after-restore', 'a signed-in customer', post({ action: 'check' }, bearer('customer-jwt')), 403],
    ['chat-push', 'no secret', post({ conversation: 'c-1' }), 403],
    ['chat-push', 'a wrong secret', post({ conversation: 'c-1' }, { 'x-chat-hook': HOOK.replace(/.$/, 'X') }), 403],
    ['health', 'the whole answer, for a signed-in customer', get(bearer('customer-jwt')), 403],
    ['lenco-webhook', 'no signature', raw(notice), 401, true],
    ['lenco-webhook', 'a signature made with another token', raw(notice, { 'x-lenco-signature': otherKey }), 401, true],
    ['monitor-test', 'no sign-in', post({}), 403],
    ['monitor-test', 'a signed-in customer', post({}, bearer('customer-jwt')), 403],
    ['pay-refund', 'no door key', post({ id: 'refund-1' }), 401],
    ['pay-refund', 'a wrong door key', post({ id: 'refund-1' }, { 'x-door-key': 'k'.repeat(48) }), 401],
    ['pay-status', 'trying the gateway\'s keys, no sign-in', post({ action: 'test-keys' }, {}, { check: '1' }), 403],
    ['pay-status', 'trying the gateway\'s keys, a signed-in customer', post({ action: 'test-keys' }, bearer('customer-jwt'), { check: '1' }), 403],
    ['pay-webhook', 'no hash', raw(notice), 401],
    ['pay-webhook', 'a wrong hash', raw(notice, { 'verif-hash': 'not-the-hash' }), 401, true],
    ['rewards', 'no sign-in', post({ action: 'status' }), 401],
    ['risk-release', 'no sign-in', post({ id: CASE_ID }), 403],
    ['risk-release', 'a signed-in customer', post({ id: CASE_ID }, bearer('customer-jwt')), 403],
    ['send-email', 'a test email, no sign-in', post({ kind: 'test', to: 'someone@example.test' }), 403],
    ['send-email', 'a welcome email, a signed-in customer', post({ kind: 'welcome', to: 'someone@example.test' }, bearer('customer-jwt')), 403],
    ['send-email', 'email details tried, no sign-in', post({ smtpHost: 'mail.example.test', senderEmail: 'shop@example.test', to: 'someone@example.test' }), 403],
    ['staff-signin', 'the check-in, no sign-in', post({ event: 'signin' }), 401],
    ['staff-signin', 'the check-in, a signed-in customer', post({ event: 'signin' }, bearer('customer-jwt')), 403],
    ['supabase-keys', 'no sign-in', post({}), 403],
    ['supabase-keys', 'a signed-in customer', post({}, bearer('customer-jwt')), 403],
  ];

  /* Every function that needs something, and each such part of a function
     anyone may call, is among them. */
  const needs = real.rows.filter((r) => r.kinds.some((k) => ['customer', 'staff', 'owner', 'gateway', 'platform', 'database'].indexOf(k) > -1)).map((r) => r.name);
  const tried = new Set(CASES.map((c) => c[0]));
  is(needs.every((n) => tried.has(n)), 'all ' + needs.length + ' functions with a sign-in, a right, a signature, a key or a secret are called below',
     needs.filter((n) => !tried.has(n)).join(', '));

  for (const [name, why, event, want, counts] of CASES) {
    CALLS = []; OUTSIDE = [];
    let got;
    try {
      const fn = require(path.join(ROOT, 'netlify', 'functions', name + '.js'));
      got = await fn.handler(event, {});
    } catch (e) { got = { statusCode: 'threw: ' + (e && e.message) }; }
    const w = wrote(CALLS, counts);
    is(got && got.statusCode === want && w.length === 0 && OUTSIDE.length === 0,
       name + ', ' + why + ': ' + (got && got.statusCode) + (counts && CALLS.some((c) => /pay-health/.test(c.body)) ? ', the refusal counted' : '') +
       ', nothing written, nobody outside called',
       'answer ' + JSON.stringify(got && { status: got.statusCode, body: String(got.body || '').slice(0, 160) }) +
       (w.length ? '; wrote ' + JSON.stringify(w.map((c) => c.method + ' ' + c.path)) : '') + (OUTSIDE.length ? '; called ' + OUTSIDE.join(', ') : ''));
  }

  /* And the right caller still gets through the same door, so the refusals
     above are the checks working, not the functions broken: one each. */
  CALLS = []; OUTSIDE = [];
  const okLenco = crypto.createHmac('sha512', crypto.createHash('sha256').update(process.env.LENCO_SECRET_KEY_TEST).digest('hex')).update(notice).digest('hex');
  let r = await require(path.join(ROOT, 'netlify', 'functions', 'lenco-webhook.js')).handler(raw(notice, { 'x-lenco-signature': okLenco }), {});
  is(r && r.statusCode !== 401 && r.statusCode !== 403, 'lenco-webhook, signed with the right token: not refused (' + (r && r.statusCode) + ')');
  CALLS = []; OUTSIDE = [];
  r = await require(path.join(ROOT, 'netlify', 'functions', 'pay-webhook.js')).handler(raw(notice, { 'verif-hash': process.env.FLW_WEBHOOK_HASH }), {});
  is(r && r.statusCode !== 401 && r.statusCode !== 403, 'pay-webhook, with the right hash: not refused (' + (r && r.statusCode) + ')');
  CALLS = []; OUTSIDE = [];
  r = await require(path.join(ROOT, 'netlify', 'functions', 'account-portal.js')).handler(post({ action: 'refunds' }, bearer('customer-jwt')), {});
  is(r && r.statusCode === 200 && CALLS.some((c) => c.path === '/auth/v1/user'), 'account-portal, the customer signed in: answered (' + (r && r.statusCode) + '), after asking Supabase who they are');

  global.fetch = realFetch;
  server.close();

  /* ------------------------------------------- 4. the deploy, step 11 */
  console.log('\n4. The deploy itself (tools/build-site.cjs, step 11), on a copy');
  const SITE = fs.mkdtempSync(path.join(os.tmpdir(), 'vbp-callers-site-'));
  for (const n of ['index.html', 'admin.html', 'offline.html', 'sw.js', 'manifest.webmanifest', 'customer-manifest.webmanifest', 'netlify.toml', 'CALLERS.md']) fs.copyFileSync(path.join(ROOT, n), path.join(SITE, n));
  for (const d of ['assets', 'images', path.join('netlify', 'functions')]) copyTree(path.join(ROOT, d), path.join(SITE, d));
  fs.mkdirSync(path.join(SITE, 'tools'), { recursive: true });
  for (const f of ['build-site.cjs', 'callers.cjs']) fs.copyFileSync(path.join(ROOT, 'tools', f), path.join(SITE, 'tools', f));
  fs.writeFileSync(path.join(SITE, 'config.js'),
    "window.VBP_CONFIG = {\n  SUPABASE_URL: 'https://standin-project.supabase.co',\n  SUPABASE_ANON_KEY: 'standin-public-key'\n};\n");
  const deploy = (extra) => {
    const env = Object.assign({}, process.env, extra || {});
    ['VBP_IN_GATE', 'VBP_DEPLOY_GATE', 'POS_SUPABASE_KEY', 'CSP_ENFORCE', 'CSP_SCRIPTS', 'HSTS_PRELOAD'].forEach((k) => { if (!(extra && k in extra)) delete env[k]; });
    const d = spawnSync(process.execPath, [path.join(SITE, 'tools', 'build-site.cjs'), '--root', SITE, '--out', path.join(SITE, 'dist')],
      { cwd: SITE, env, encoding: 'utf8', timeout: 120000 });
    return { code: d.status, out: (d.stdout || '') + (d.stderr || '') };
  };
  let d = deploy();
  is(d.code === 0 && /Who may call each function: all 39 check their callers as CALLERS\.md lists\./.test(d.out),
     'as things are: it goes ahead, and says all 39 check their callers as listed', d.out.slice(-600));
  fs.writeFileSync(path.join(SITE, 'dist', 'the-last-deploy.txt'), 'kept');
  fs.writeFileSync(path.join(SITE, 'netlify', 'functions', 'gift-wrap.js'), "exports.handler = async () => ({ statusCode: 200, body: '' });\n");
  d = deploy();
  is(d.code === 1 && /BUILD STOPPED: the functions do not agree with CALLERS\.md/.test(d.out) && /- gift-wrap: not in CALLERS\.md/.test(d.out) &&
     /Nothing was published/.test(d.out), 'a function not on the list: BUILD STOPPED, naming it, and nothing published', d.out.slice(-600));
  is(fs.existsSync(path.join(SITE, 'dist', 'the-last-deploy.txt')), 'the last deploy\'s files left exactly where they were');
  d = deploy({ VBP_DEPLOY_GATE: 'paused' });
  is(d.code === 1 && /BUILD STOPPED: the functions do not agree/.test(d.out), 'VBP_DEPLOY_GATE = paused does not pause it: it reads files only', d.out.slice(-400));
  d = deploy({ VBP_IN_GATE: '1' });
  is(d.code === 0 && !/Who may call each function/.test(d.out), 'a copy built by one of the checks (VBP_IN_GATE) skips it, as it skips step 6', d.out.slice(-400));
  fs.rmSync(SITE, { recursive: true, force: true });

  console.log(failures ? '\n  ✗ ' + failures + ' of ' + checks + ' checks FAILED' : '\n  Who may call each function: all ' + checks + ' checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.log('  ✗ the test itself failed: ' + (e && e.stack)); process.exit(1); });
