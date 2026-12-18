/* =====================================================================
   Vaultique Boutique Point — checking the live website from outside
   ---------------------------------------------------------------------
   From the website folder, with Node 18 or later:

     node tools/live-check.cjs https://YOUR-SITE

   It asks the live website, the way any visitor's browser could:

     1. FILES THAT MUST NOT BE HANDED OUT. The setup SQL, the notes, the
        tests and tools, and the serverless functions' own source. Each
        must answer 404, or with the shop's own page. Anything else is
        the file itself, readable by anybody who guesses its name.
     2. THE SAFETY HEADERS on the shop, the admin and a script, and the
        security policy (report-only since build 75).
     3. HOW THE REWARDS AND THE PRODUCT FEED READ THE PLATFORM, and
        whether the platform's secret key is still in Netlify.
     4. WHICH PAYMENT KEYS NETLIFY HOLDS: yes or no, never the keys.
     5. WHETHER THE FUNCTIONS CAN READ config.js, through the sitemap.
     6. WHETHER NETLIFY RAN THE BUILD STEP (build 75 on): the pages'
        fingerprinted script addresses, and the csp-report function.
     7. BUILD 76: the place-order and newsletter functions are there, the
        database has had supabase-hardening.sql, and the preview key is no
        longer in the settings every visitor downloads. Asked of the
        website's Supabase with the public key from the live config.js,
        exactly as the shop's own pages ask it.
     8. WHICH BUILD IS LIVE (build 77 on): what the live
        assets/version.js says, beside what this folder's says. A live
        site older than this folder was not uploaded, or Netlify refused
        to publish it: Netlify > Deploys says why, at the end of its log.
     9. THE HEALTH CHECK (build 84 on): /api/health says "working" or "not
        working", and whether the checks before each deploy are on or
        paused. It tells anybody nothing else, and this checks that too.
    10. HSTS (build 94): how long browsers keep to HTTPS after a visit (at
        least a year), and whether the shop's own domain is ready for the
        browsers' preload list, which is optional (tools/hsts.cjs; SETUP.md,
        "HSTS"). Run with the https:// address.
    11. THE TWO APPS (build 99): the Shop Desk's details (/manifest.webmanifest:
        "Shop Desk", reaching the admin page only), the customer app's
        (/customer-manifest.webmanifest: the shop's own pages, nothing that
        names the admin), the worker's version for this deploy, the offline
        page, and whether Settings > Shop app is on.

   READ ONLY. Ordinary GET requests to your own site; nothing is changed
   anywhere. The list of files comes from this folder, so it always checks
   the files this build actually has. A ✗ is something to fix; a ! is
   worth knowing. It ends non-zero when there is any ✗.
   ===================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const dns = require('dns');
const HSTS = require('./hsts.cjs');

const ROOT = path.resolve(__dirname, '..');
const BASE = String(process.argv[2] || '').trim().replace(/\/+$/, '');
const TIMEOUT_MS = 15000;
const AT_ONCE = 6;

if (!/^https?:\/\/[^/\s]+$/i.test(BASE)) {
  console.log('\nUsage: node tools/live-check.cjs https://YOUR-SITE\n' +
              '       (the address of the website, with nothing after it)\n');
  process.exit(2);
}
if (typeof fetch !== 'function') {
  console.log('\nThis needs Node 18 or later (it uses the built-in fetch).\n');
  process.exit(2);
}

let fails = 0, notes = 0;
const ok   = (m) => console.log('  ✓ ' + m);
const fail = (m) => { fails++; console.log('  ✗ ' + m); };
const note = (m) => { notes++; console.log('  ! ' + m); };
const plain = (m) => console.log('  - ' + m);

/* One GET. Reads the first part of the body only, so a big file costs a
   few hundred bytes rather than the whole download. */
async function peek(p) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(BASE + p, {
      signal: ctl.signal,
      headers: { 'User-Agent': 'vaultique-live-check', Accept: '*/*' },
    });
    let head = '';
    if (res.body && res.body.getReader) {
      const reader = res.body.getReader();
      const first = await reader.read();
      if (first.value) head = Buffer.from(first.value).toString('utf8', 0, Math.min(first.value.length, 400));
      try { await reader.cancel(); } catch (e) { /* already done */ }
    }
    return { status: res.status, headers: res.headers, head };
  } catch (e) {
    return { status: 0, headers: new Map(), head: '', error: e.name === 'AbortError' ? 'no answer in 15 s' : e.message };
  } finally {
    clearTimeout(timer);
  }
}

async function json(p) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(BASE + p, { signal: ctl.signal, headers: { 'User-Agent': 'vaultique-live-check' } });
    const text = await res.text();
    let body = null;
    try { body = JSON.parse(text); } catch (e) { body = null; }
    return { status: res.status, body, text };
  } catch (e) {
    return { status: 0, body: null, text: '', error: e.message };
  } finally {
    clearTimeout(timer);
  }
}

/* 404 is a rule doing its job. The shop's own page is the catch-all
   answering for a file that is not there at all. Anything else is the
   file. */
function verdict(r) {
  if (r.status === 404) return 'blocked';
  if (r.status === 200 && /^\s*(<!doctype html|<html)/i.test(r.head)) return 'page';
  if (r.status === 200) return 'readable';
  return 'other';
}

async function inTurn(items, work) {
  const out = new Array(items.length);
  let next = 0;
  async function lane() {
    while (next < items.length) { const i = next++; out[i] = await work(items[i]); }
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, lane));
  return out;
}

function list(dir, test) {
  try { return fs.readdirSync(path.join(ROOT, dir)).filter(test).sort(); } catch (e) { return []; }
}

async function checkFiles() {
  const groups = [
    { name: 'setup SQL files', paths: list('.', (f) => /^supabase-.*\.sql$/.test(f)).map((f) => '/' + f) },
    { name: 'notes and settings files',
      paths: ['/README.md', '/SETUP.md', '/LAUNCH.md', '/START-HERE.txt', '/HOW-TO-UPLOAD.txt', '/netlify.toml',
              // the Business Platform's working notes that builds before 74 carried
              '/DEFECT-FIX-PLAN-342.md', '/DEFECTS-342-ADDENDUM.md', '/PHASE-0-DECISIONS-342.md'] },
    { name: 'tests and tools',
      paths: list('tests', (f) => /\.(sql|cjs)$/.test(f)).slice(0, 4).map((f) => '/tests/' + f)
        .concat(list('tools', (f) => /\.cjs$/.test(f)).map((f) => '/tools/' + f))
        .concat(['/tools/phase-0-diagnose.cjs']) },
    { name: 'serverless function sources',
      paths: list(path.join('netlify', 'functions'), (f) => /\.(js|json)$/.test(f)).map((f) => '/netlify/functions/' + f) },
  ];

  console.log('\n1. Files that must not be handed out');
  for (const g of groups) {
    const seen = await inTurn(g.paths, async (p) => ({ p, r: await peek(p) }));
    const readable = seen.filter((s) => verdict(s.r) === 'readable');
    const odd = seen.filter((s) => verdict(s.r) === 'other');
    if (!readable.length && !odd.length) {
      ok(g.paths.length + ' ' + g.name + ': none readable');
      continue;
    }
    readable.forEach((s) => fail(s.p + ' is readable by anybody (200, begins "' +
      s.r.head.replace(/\s+/g, ' ').trim().slice(0, 40) + '")'));
    odd.forEach((s) => note(s.p + ' answered ' + (s.r.status || s.r.error)));
    const fine = seen.length - readable.length - odd.length;
    if (fine) ok(fine + ' other ' + g.name + ': not readable');
  }
}

async function checkHeaders() {
  console.log('\n2. Safety headers');
  const wanted = [
    ['x-content-type-options', (v) => /nosniff/i.test(v)],
    ['x-frame-options', (v) => /^\s*(deny|sameorigin)\s*$/i.test(v)],
    ['referrer-policy', (v) => !!v],
    ['permissions-policy', (v) => !!v],
  ];
  let noHsts = 0, pagesHaveThem = 0;
  for (const p of ['/', '/admin.html', '/shop']) {
    const r = await peek(p);
    if (!r.status) { fail(p + ' could not be reached: ' + r.error); continue; }
    const h = (k) => r.headers.get(k) || '';
    const lacks = wanted.filter(([k, good]) => !good(h(k))).map(([k]) => k);
    if (lacks.length) fail(p + ' does not send: ' + lacks.join(', ') + ' (netlify.toml, the [[headers]] rule for "/*")');
    else { ok(p + ' sends the four safety headers'); pagesHaveThem++; }

    const enforced = h('content-security-policy');
    const reportOnly = h('content-security-policy-report-only');
    const policy = enforced || reportOnly;
    if (!policy) fail(p + ' sends no security policy: dist/_headers is missing, so the build step did not run (part 6)');
    else if ((reportOnly.match(/default-src/g) || []).length > 1 || (enforced.match(/default-src/g) || []).length > 1) {
      fail(p + ' sends the security policy twice, joined into one');
    }
    else if (enforced && /default-src/.test(enforced)) ok(p + ' enforces the security policy');
    /* Build 88: the scripts part enforced, the rest report-only (tools/build-site.cjs, step 7). */
    else if (enforced && /script-src/.test(enforced)) {
      ok(p + ' enforces which scripts may run; the rest of the policy is report-only for now' +
         (/report-uri/.test(reportOnly) ? '' : ' (its reports are switched off)'));
    }
    else ok(p + ' sends the security policy, report-only for now' + (/report-uri/.test(reportOnly) ? '' : ' (its reports are switched off)'));
    if (!/max-age=\d+/i.test(h('strict-transport-security'))) noHsts++;
  }
  if (noHsts) note('no Strict-Transport-Security on ' + noHsts + ' of 3 pages. Netlify sends it itself on a site with HTTPS: ' +
                   'look at Domain management > HTTPS in Netlify.');

  /* A script matches two rules, "/*" for the safety headers and
     "/assets/*" for how long it is kept. Both have to arrive. */
  const a = await peek('/assets/app.js');
  if (!a.status) { note('/assets/app.js could not be reached: ' + a.error); return; }
  const nosniff = /nosniff/i.test(a.headers.get('x-content-type-options') || '');
  const kept = /max-age=3600/.test(a.headers.get('cache-control') || '');
  if (nosniff && kept) ok('a script gets both its safety headers and its hour in the browser\'s store');
  else if (!nosniff && !pagesHaveThem) fail('/assets/app.js has no safety headers either, like the pages above');
  else fail('/assets/app.js is missing ' + [nosniff ? '' : 'its safety headers', kept ? '' : 'its Cache-Control']
            .filter(Boolean).join(' and ') + ': Netlify applied only one of the two rules that match it');
}

async function checkPlatform() {
  console.log('\n3. Rewards and the product feed');
  const rc = await json('/api/rewards-check');
  if (!rc.body) {
    note('/api/rewards-check did not answer (' + (rc.status || rc.error) + ')');
  } else {
    const b = rc.body;
    if (b.source === 'door') ok('rewards read through the door');
    else if (b.source === 'row') fail('rewards still read the whole business with the secret key: ' + (b.why || b.next || ''));
    else note('rewards cannot be read: ' + (b.why || b.next || b.source));
    if (b.secretKeyStillSet === true) fail('POS_SUPABASE_KEY is still set in Netlify. Once both lines here say "door", delete it and redeploy.');
    else if (b.secretKeyStillSet === false) ok('POS_SUPABASE_KEY is gone from Netlify');
  }

  const pr = await json('/api/products');
  if (!pr.body) {
    fail('/api/products did not answer with the feed (' + (pr.status || pr.error) + ')');
  } else if (pr.body.closed) {
    note('the product feed is empty because the shop is closed');
  } else if (pr.body.sourceUnreadable) {
    fail('the product feed cannot read the platform at all');
  } else {
    const n = pr.body.count != null ? pr.body.count : (pr.body.products || []).length;
    if (pr.body.source === 'door') ok('product feed reads through the door (' + n + ' pieces)');
    else if (pr.body.source === 'row') fail('product feed still reads with the secret key (' + n + ' pieces)');
    else note('product feed answered without saying how it read (' + n + ' pieces)');
  }
}

async function checkPayments() {
  console.log('\n4. Keys the functions hold (yes or no)');
  const r = await json('/.netlify/functions/pay-status?check=1');
  if (!r.body) { note('pay-status did not answer (' + (r.status || r.error) + ')'); return; }
  const b = r.body;
  if (b.service) ok('the database\'s service key is set (SUPABASE_SERVICE_ROLE_KEY, or Supabase\'s newer SUPABASE_SECRET_KEY)');
  else fail('SUPABASE_SERVICE_ROLE_KEY is not set: online payment, staff logins, phone notifications and sign-up email all need it ' +
            '(or SUPABASE_SECRET_KEY, Supabase\'s newer secret key: KEYS.md, part 3)');
  if (b.formats === false) fail('assets/formats.js is not in the function bundle (netlify.toml included_files)');
  if (b.emails === false) fail('assets/admin/emails.js is not in the function bundle (netlify.toml included_files): ' +
                               'the website could not send any email');
  note('Flutterwave: test key ' + (b.test ? 'set' : 'not set') + ', live key ' + (b.live ? 'set' : 'not set') +
       ', webhook hash ' + (b.hash ? 'set' : 'not set') + '. Only matters if online payment is on.');
}

async function checkConfig() {
  console.log('\n5. Can the functions read config.js?');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(BASE + '/sitemap.xml', { signal: ctl.signal, headers: { 'User-Agent': 'vaultique-live-check' } });
    const xml = await res.text();
    const locs = (xml.match(/<loc>/g) || []).length;
    const policies = (xml.match(/<loc>[^<]*\/policies\/[^<]+<\/loc>/g) || []).length;
    if (!locs) note('/sitemap.xml has no addresses in it (' + res.status + ')');
    else if (policies) ok('the sitemap lists ' + policies + (policies === 1 ? ' individual policy' : ' individual policies') + ', so the functions read the settings');
    else note('the sitemap lists no individual policies: either the shop has none, or the functions cannot read config.js (README: "The website\'s own Supabase, as seen by the functions")');
  } catch (e) {
    note('/sitemap.xml could not be read: ' + e.message);
  } finally {
    clearTimeout(timer);
  }
}

async function checkBuild() {
  console.log('\n6. Did Netlify run the build step?');
  const r = await json('/');
  const stamped = (r.text.match(/<script[^>]+src="\/assets\/[^"?]+\?v=[0-9a-f]{10}"/g) || []).length;
  const plain = (r.text.match(/<script[^>]+src="\/assets\/[^"?]+"/g) || []).length;
  if (stamped && !plain) ok('the shop\'s ' + stamped + ' script addresses carry their fingerprints, so dist/ is what is published');
  else if (stamped) fail(plain + ' of the shop\'s script addresses have no fingerprint');
  else fail('the shop\'s script addresses have no fingerprints: Netlify published the folder without running ' +
            'tools/build-site.cjs. netlify.toml must say publish = "dist" and command = "node tools/build-site.cjs" ' +
            '(and the Netlify command line deploys with: netlify deploy --build --prod)');

  /* GET is the one thing it refuses: 405 means it is there. */
  const c = await peek('/.netlify/functions/csp-report');
  if (c.status === 405) ok('the csp-report function is there to receive the policy\'s reports');
  else if (c.status === 404) fail('/.netlify/functions/csp-report is missing: netlify/functions/csp-report.js was not uploaded');
  else note('/.netlify/functions/csp-report answered ' + (c.status || c.error));
}

/* The website's own Supabase, as any visitor's browser finds it: the
   address and the public (anon) key in the live config.js. */
async function webSupabase() {
  const r = await json('/config.js');
  const url = /SUPABASE_URL\s*:\s*['"]([^'"]+)['"]/.exec(r.text || '');
  const key = /SUPABASE_ANON_KEY\s*:\s*['"]([^'"]+)['"]/.exec(r.text || '');
  return url && key ? { url: url[1].replace(/\/+$/, ''), key: key[1] } : null;
}
async function askSupabase(sb, p) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(sb.url + '/rest/v1/' + p, {
      signal: ctl.signal,
      headers: { apikey: sb.key, Authorization: 'Bearer ' + sb.key, Accept: 'application/json', 'User-Agent': 'vaultique-live-check' },
    });
    const text = await res.text();
    let body = null;
    try { body = JSON.parse(text); } catch (e) { body = null; }
    return { status: res.status, body };
  } catch (e) {
    return { status: 0, body: null, error: e.name === 'AbortError' ? 'no answer in 15 s' : e.message };
  } finally {
    clearTimeout(timer);
  }
}

async function check76() {
  console.log('\n7. Build 76: orders, the newsletter, and the database');
  /* GET is the one thing each refuses: 405 means it is there. */
  for (const [fn, what] of [['place-order', 'WhatsApp orders are priced and recorded by the website'],
                            ['newsletter', 'rejoining the newsletter goes by a link to the person\'s own inbox']]) {
    const r = await peek('/.netlify/functions/' + fn);
    if (r.status === 405) ok('the ' + fn + ' function is there: ' + what);
    else if (r.status === 404) fail('/.netlify/functions/' + fn + ' is missing: netlify/functions/' + fn + '.js was not uploaded');
    else note('/.netlify/functions/' + fn + ' answered ' + (r.status || r.error));
  }

  const sb = await webSupabase();
  if (!sb) { note('could not read the Supabase address from /config.js, so the database was not asked'); return; }

  /* A question only signed-in staff may ask since the hardening. Asked as
     a visitor: refused means the hardening is in; "no such function"
     means it has not been run. Nothing is changed either way. */
  const g = await askSupabase(sb, 'rpc/admin_gate');
  const code = g.body && g.body.code;
  if ((g.status === 401 || g.status === 403) && code === '42501') ok('supabase-hardening.sql has been run (a visitor is refused the staff-only questions)');
  else if (g.status === 404 || code === 'PGRST202') fail('supabase-hardening.sql has not been run in the website\'s Supabase yet (START-HERE.txt, step B)');
  else if (g.status === 200) fail('a visitor can ask the database a staff-only question: run supabase-hardening.sql again and send its report');
  else note('the database answered ' + (g.status || g.error) + ' when asked whether the hardening is in');

  const s = await askSupabase(sb, 'site_settings?key=eq.general&select=data');
  if (!Array.isArray(s.body)) { note('the public settings could not be read (' + (s.status || s.error) + ')'); return; }
  const preview = s.body[0] && s.body[0].data && s.body[0].data.previewKey;
  if (preview) fail('the preview key is in the settings every visitor downloads: run supabase-hardening.sql (START-HERE.txt, step B)');
  else ok('the preview key is not in the public settings');
}

/* The build number in a version.js (the admin reads the same line). */
const buildIn = (text) => { const m = /\bbuild\s*:\s*(\d+)/.exec(text || ''); return m ? Number(m[1]) : 0; };

async function checkVersion() {
  console.log('\n8. Which build is live');
  let here = 0;
  try { here = buildIn(fs.readFileSync(path.join(ROOT, 'assets', 'version.js'), 'utf8')); } catch (e) { here = 0; }
  const r = await json('/assets/version.js');
  const live = r.status === 200 ? buildIn(r.text) : 0;
  if (!live) { note('/assets/version.js could not be read (' + (r.status || r.error) + '), so which build is live is not known'); return; }
  if (!here || live >= here) ok('the live site is build ' + live + (here && live > here ? ', newer than this folder (build ' + here + ')' : ''));
  else fail('the live site is still build ' + live + ', and this folder is build ' + here + '. Upload it (START-HERE.txt); if you ' +
            'have, open Netlify > Deploys: a deploy that says Failed ends its log with "BUILD STOPPED:" and the reason');
}

/* 9. BUILD 84: the health check (netlify/functions/health.js). */
async function checkHealth() {
  console.log('\n9. The health check (build 84 on)');
  const r = await json('/api/health');
  if (r.status === 404 || (r.status === 200 && !r.body)) {
    note('there is no health check yet: the live site is older than build 84');
    return;
  }
  if (r.status !== 200 || !r.body) { fail('/api/health answered ' + (r.status || r.error)); return; }
  if (r.body.status === 'working') ok('the health check says: working (build ' + r.body.build + ')');
  else fail('the health check says: NOT WORKING. The database did not answer, or Netlify has no service key ' +
            '(SETUP.md, "The health check")');
  if (r.body.deployChecks === 'paused') {
    fail('the checks before each deploy are PAUSED (VBP_DEPLOY_GATE in Netlify): delete that setting, then Trigger deploy');
  } else if (r.body.deployChecks === 'on') ok('the checks before each deploy: on');
  const extra = Object.keys(r.body).filter((k) => ['status', 'build', 'version', 'deployChecks', 'at'].indexOf(k) < 0);
  if (extra.length) fail('the health check tells anybody more than it should: ' + extra.join(', '));
  else ok('it tells anybody nothing more');
}

/* 11. BUILD 99: the two apps (netlify/functions/manifest.js, sw.js,
   offline.html) and Settings > Shop app. Read only, like the rest. */
async function checkApps() {
  console.log('\n11. The two apps: the Shop Desk and the customer app (build 99)');
  const v = await json('/assets/version.js');
  const live = v.status === 200 ? buildIn(v.text) : 0;
  if (!live) { note('which build is live is not known (section 8), so the two apps were not checked'); return; }
  if (live < 99) { note('the live site is build ' + live + ', older than build 99: there is no customer app yet'); return; }

  const desk = await json('/manifest.webmanifest');
  const d = desk.body || {};
  if (desk.status === 200 && d.short_name === 'Shop Desk' && d.scope === '/admin.html' && d.id === '/admin.html') {
    ok('the Shop Desk: "Shop Desk" on the home screen, reaching the admin page only (' + (d.name || 'no name') + ')');
  } else {
    fail('/manifest.webmanifest is not build 99\'s Shop Desk (short name ' + JSON.stringify(d.short_name) + ', reach ' +
         JSON.stringify(d.scope) + '): netlify/functions/manifest.js or netlify.toml was not uploaded with build 99');
  }

  const app = await json('/customer-manifest.webmanifest');
  const a = app.body;
  if (app.status === 200 && a && a.id === '/' && a.start_url === '/' && a.scope === '/') {
    ok('the customer app: "' + (a.short_name || '') + '", opening the shop\'s home page (' + (a.name || 'no name') + ')');
    if (/\/admin/i.test(JSON.stringify(a))) fail('the customer app\'s details name the admin: they must not (netlify/functions/manifest.js)');
    else ok('nothing in the customer app\'s details names the admin');
  } else if (app.status === 200 && /^\s*(<!doctype html|<html)/i.test(app.text || '')) {
    fail('/customer-manifest.webmanifest is answered with the shop\'s page: netlify.toml and customer-manifest.webmanifest ' +
         'were not uploaded with build 99');
  } else {
    fail('/customer-manifest.webmanifest answered ' + (app.status || app.error) + ' without the customer app\'s details');
  }

  const w = await json('/sw.js');
  const line = /^const BUILD = '([^'\n]*)';$/m.exec(w.text || '');
  if (w.status !== 200) fail('/sw.js answered ' + (w.status || w.error));
  else if (line && /^[0-9a-f]{10}$/.test(line[1])) ok('the worker carries this deploy\'s version (' + line[1] + '), so phones are told of each new upload');
  else if (line) fail('the worker says "' + line[1] + '" rather than a version: Netlify published the folder without running tools/build-site.cjs');
  else note('/sw.js is an older worker (build 98\'s, put back as RECOVERY.md describes?): the customer app keeps nothing until build 99\'s is back');

  const off = await json('/offline.html');
  if (off.status === 200 && /You are offline/.test(off.text || '')) ok('the offline page is there');
  else fail('/offline.html is not the offline page (answered ' + (off.status || off.error) + '): offline.html was not uploaded');

  const sb = await webSupabase();
  if (!sb) { note('could not read the Supabase address from /config.js, so Settings > Shop app was not asked'); return; }
  const st = await askSupabase(sb, 'site_settings?key=eq.app&select=data');
  if (!Array.isArray(st.body)) { note('Settings > Shop app could not be read (' + (st.status || st.error) + ')'); return; }
  const on = st.body[0] && st.body[0].data && st.body[0].data.enabled === true;
  if (on) plain('Settings > Shop app is on' + (st.body[0].data.installOffer === false ? ', without the invitation to install' : ', inviting returning customers to install it'));
  else plain('Settings > Shop app is off (as delivered): the shop is not offered as an app, and the worker keeps nothing');
}

/* 10. BUILD 94: HSTS, how long and the preload list (tools/hsts.cjs). */
async function checkHsts() {
  console.log('\n10. HSTS: how long browsers keep to HTTPS, and the preload list (build 94)');
  if (!/^https:/i.test(BASE)) {
    note('this address is http://, and HSTS only arrives over HTTPS: run the live check with the https:// address');
  } else {
    const r = await peek('/');
    const len = HSTS.length(r.headers.get ? r.headers.get('strict-transport-security') : '');
    if (len.verdict === 'long') ok('browsers keep to HTTPS for ' + len.days + ' days after each visit (at least a year)');
    else if (len.verdict === 'short') {
      fail('browsers keep to HTTPS for only ' + len.days + (len.days === 1 ? ' day' : ' days') + ' after a visit: it should be at least a year. Netlify\'s own ' +
           'is a year, so a shorter one was set somewhere (netlify.toml, or HSTS_PRELOAD)');
    } else plain('no Strict-Transport-Security to measure (section 2 says why)');
    if (len.twice) note('two Strict-Transport-Security headers arrive; browsers obey only the first');
  }
  const facts = await HSTS.gather(BASE, fetch, dns.promises.lookup);
  if (!facts.domain) {
    plain('the preload list: only for the shop\'s own domain, so nothing to check on ' + new URL(BASE).hostname);
    return;
  }
  const v = HSTS.preload(facts);
  const asked = HSTS.parse((facts.https || {}).header).preload;
  if (v.ready) {
    ok(facts.domain + ' is ready for the browsers\' preload list (hstspreload.org). Joining is optional and takes months ' +
       'to undo: SETUP.md, "HSTS"');
  } else if (v.unknown.length) {
    note('the preload list could not be judged: ' + v.unknown.join('; '));
  } else if (!asked) {
    plain('the preload list: not asked for (HSTS_PRELOAD is not set in Netlify), which is fine. It would want: ' + v.wants.join('; '));
  } else {
    note(facts.domain + ' asks for the preload list but is not ready: ' + v.wants.join('; ') + '. Do not submit it yet ' +
         '(SETUP.md, "HSTS")');
  }
}

(async () => {
  console.log('\nChecking ' + BASE + ' (read only)');
  const home = await peek('/');
  if (!home.status) {
    console.log('\n  The website could not be reached: ' + home.error +
                '\n  Check the address, and that this computer is online.\n');
    process.exit(2);
  }
  await checkFiles();
  await checkHeaders();
  await checkPlatform();
  await checkPayments();
  await checkConfig();
  await checkBuild();
  await check76();
  await checkVersion();
  await checkHealth();
  await checkHsts();
  await checkApps();
  console.log('\n  ' + (fails ? fails + ' to fix' : 'nothing to fix') + (notes ? ', ' + notes + ' worth knowing' : '') + '\n');
  process.exit(fails ? 1 : 0);
})();
