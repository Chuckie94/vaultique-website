/* ===========================================================================
   WHAT MUST NEVER BE PUBLISHED, AND WHICH SCRIPTS MAY RUN (website build 88)

   The security advice the owner passed on: keep every secret key on the
   server, never in what a browser can read; never take card details on the
   website itself; and send a policy that stops other sites' scripts running
   on the checkout. tools/build-site.cjs now refuses to publish a build that
   holds a secret key or a card field (step 8), and sends the scripts part of
   the policy enforced (step 7).

   Each drill puts the fault in on purpose, in a copy of the website in a
   temporary folder (this folder is never touched), runs the build exactly
   as Netlify does, and checks it is caught, naming the file and the
   setting, never the key itself.
   =========================================================================== */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const BUILD = path.join(ROOT, 'tools', 'build-site.cjs');
let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x ? '\n      ' + x : '')); } };

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vbp-secure-'));
const SITE = path.join(TMP, 'site');
const DIST = path.join(SITE, 'dist');
const jwt = (payload) => [{ alg: 'HS256', typ: 'JWT' }, payload].map((o) => Buffer.from(JSON.stringify(o)).toString('base64url')).join('.') +
  '.c2lnbmF0dXJlLW9mLXRoZS10b2tlbg';
const ANON = jwt({ iss: 'supabase', ref: 'abcdefghijklmnop', role: 'anon', iat: 1700000000, exp: 2000000000 });
const SERVICE = jwt({ iss: 'supabase', ref: 'abcdefghijklmnop', role: 'service_role', iat: 1700000000, exp: 2000000000 });
const config = (key) => "window.VBP_CONFIG = {\n  SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co',\n" +
                        "  SUPABASE_ANON_KEY: '" + key + "',\n  IMAGE_BUCKET: 'product-images'\n};\n";

function copy(from, to) {
  const st = fs.statSync(from);
  if (st.isDirectory()) {
    fs.mkdirSync(to, { recursive: true });
    for (const n of fs.readdirSync(from)) copy(path.join(from, n), path.join(to, n));
  } else {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
  }
}
function freshSite() {
  fs.rmSync(SITE, { recursive: true, force: true });
  fs.mkdirSync(SITE, { recursive: true });
  for (const n of ['index.html', 'admin.html', 'offline.html', 'sw.js', 'manifest.webmanifest', 'customer-manifest.webmanifest', 'assets', 'images']) copy(path.join(ROOT, n), path.join(SITE, n));
  copy(BUILD, path.join(SITE, 'tools', 'build-site.cjs'));
  fs.writeFileSync(path.join(SITE, 'config.js'), config(ANON));
}
const SECRETS = { FLW_SECRET_KEY_LIVE: 'FLWSECK-livekey0123456789abcdef-X', LENCO_SECRET_KEY_LIVE: 'lenco-live-api-token-0123456789',
                  SUPABASE_SERVICE_ROLE_KEY: SERVICE, LENCO_PUBLIC_KEY_LIVE: 'pub-live-key-shown-to-browsers' };
function build(env) {
  const r = spawnSync(process.execPath, [path.join(SITE, 'tools', 'build-site.cjs'), '--root', SITE, '--out', DIST],
    { cwd: SITE, encoding: 'utf8', env: Object.assign({}, process.env, { CSP_REPORTS: '', CSP_SCRIPTS: '', VBP_IN_GATE: '1' }, SECRETS, env || {}) });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}
const leaks = (out) => Object.keys(SECRETS).filter((k) => k !== 'LENCO_PUBLIC_KEY_LIVE' && out.indexOf(SECRETS[k]) > -1);

try {
  console.log('\nThe website as it is: published, with the scripts part enforced');
  freshSite();
  let r = build();
  is(r.code === 0, 'it builds, with the secret keys set in the environment as Netlify sets them', r.out.split('\n').slice(-4).join(' | '));
  is(/Checked: no secret key and no card field in anything published/.test(r.out), 'the log says what was checked');
  is(/Scripts: enforced/.test(r.out), 'and that only this site, its inline scripts and Lenco\'s window may run scripts');
  const headers = fs.readFileSync(path.join(DIST, '_headers'), 'utf8');
  is(/^\s+Content-Security-Policy: script-src 'self' 'sha256-[^;]+https:\/\/pay\.lenco\.co https:\/\/pay\.sandbox\.lenco\.co; object-src 'none'; base-uri 'self'; frame-ancestors 'none'/m.test(headers),
     'dist/_headers: the scripts part, enforced', headers.split('\n').filter((l) => /Content-Security-Policy:/.test(l))[0]);
  is(/^\s+Content-Security-Policy-Report-Only: default-src/m.test(headers), 'beside the whole policy, still report-only');

  console.log('\nCSP_SCRIPTS = report: the scripts part back to report-only, said loudly');
  r = build({ CSP_SCRIPTS: 'report' });
  const h2 = fs.readFileSync(path.join(DIST, '_headers'), 'utf8');
  is(r.code === 0 && !/^\s+Content-Security-Policy:/m.test(h2) && /^\s+Content-Security-Policy-Report-Only:/m.test(h2),
     'no enforced line, the report-only policy as before');
  is(/! Scripts: report-only too, because Netlify holds CSP_SCRIPTS = report/.test(r.out), 'and the log says why, with a !');

  console.log('\nDrills: a secret key in what would be published');
  freshSite();
  fs.writeFileSync(path.join(SITE, 'assets', 'extra-pay.js'), "var k = '" + SECRETS.LENCO_SECRET_KEY_LIVE + "';\n");
  r = build();
  is(r.code !== 0 && /BUILD STOPPED: assets\/extra-pay\.js holds the value of LENCO_SECRET_KEY_LIVE, a secret key/.test(r.out),
     'Lenco\'s API token in a script: stopped, naming the file and the setting', r.out.split('\n').filter((l) => /STOPPED/.test(l)).join(' | '));
  is(leaks(r.out).length === 0, 'and the log never shows the key itself', leaks(r.out).join(', '));

  freshSite();
  fs.writeFileSync(path.join(SITE, 'index.html'), fs.readFileSync(path.join(SITE, 'index.html'), 'utf8')
    .replace('</body>', '<!-- ' + SECRETS.FLW_SECRET_KEY_LIVE + ' -->\n</body>'));
  r = build();
  is(r.code !== 0 && /index\.html holds the value of FLW_SECRET_KEY_LIVE/.test(r.out), 'Flutterwave\'s live secret key in a page, even in a comment: stopped');

  freshSite();
  fs.writeFileSync(path.join(SITE, 'assets', 'old-test.js'), "var flw = 'FLWSECK_TEST-0123456789abcdef-X';\n");
  r = build();
  is(r.code !== 0 && /assets\/old-test\.js holds what looks like a Flutterwave secret key/.test(r.out),
     'a Flutterwave secret key Netlify does not even hold (an old test key): stopped by its shape');

  freshSite();
  fs.writeFileSync(path.join(SITE, 'config.js'), config(SERVICE));
  r = build({ SUPABASE_SERVICE_ROLE_KEY: '' });
  is(r.code !== 0 && /config\.js holds a Supabase service key \(its role is service_role\)/.test(r.out),
     'the service key pasted into config.js instead of the public one: stopped by what it is, even with Netlify not holding it');

  freshSite();
  fs.writeFileSync(path.join(SITE, 'assets', 'pub.js'), "var lencoPublic = '" + SECRETS.LENCO_PUBLIC_KEY_LIVE + "';\n");
  r = build();
  is(r.code === 0, 'a PUBLIC key (Lenco\'s, for its window) is not a secret: the build goes ahead');
  r = build({ FLW_WEBHOOK_HASH: 'Vaultique Boutique' });
  is(r.code === 0 && /has the words of FLW_WEBHOOK_HASH in it/.test(r.out),
     'a webhook phrase that is also words on the page: named in the log, never a stop', r.out.split('\n').filter((l) => /FLW_WEBHOOK_HASH/.test(l)).join(' | '));

  /* Build 95 (D12): Supabase's newer keys. The secret one says what it is
     (sb_secret_...), so it is stopped by its shape wherever it turns up;
     the value Netlify holds is stopped by name; the publishable one is
     what config.js is meant to hold. */
  console.log('\nDrills: Supabase\'s newer keys (build 95, D12)');
  const NEW_SECRET = ['sb', 'secret', 'StandInMadeUpForTests1', 'NotAKey1'].join('_');   // made up, put together here (see the end)
  freshSite();
  fs.writeFileSync(path.join(SITE, 'config.js'), config(NEW_SECRET));
  r = build({ SUPABASE_SECRET_KEY: '' });
  is(r.code !== 0 && /config\.js holds a Supabase secret key \(sb_secret_\.\.\.\)/.test(r.out) && r.out.indexOf(NEW_SECRET) < 0,
     'the newer secret key pasted into config.js: stopped by its shape, even with Netlify not holding it, and never printed', r.out.slice(-600));
  freshSite();
  fs.writeFileSync(path.join(SITE, 'assets', 'svc.js'), "var k = '" + NEW_SECRET + "';\n");
  r = build({ SUPABASE_SECRET_KEY: NEW_SECRET });
  is(r.code !== 0 && /SUPABASE_SECRET_KEY/.test(r.out) && /assets\/svc\.js/.test(r.out) && r.out.indexOf(NEW_SECRET) < 0,
     'the value Netlify holds as SUPABASE_SECRET_KEY, in a page script: stopped, naming the setting and the file, never the key', r.out.slice(-600));
  freshSite();
  fs.writeFileSync(path.join(SITE, 'config.js'), config('sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH'));
  r = build({ SUPABASE_SECRET_KEY: NEW_SECRET });
  is(r.code === 0, 'the publishable key (sb_publishable_...) in config.js, with the secret one in Netlify: the build goes ahead', r.out.slice(-600));

  console.log('\nDrills: a card field on the website');
  freshSite();
  fs.writeFileSync(path.join(SITE, 'index.html'), fs.readFileSync(path.join(SITE, 'index.html'), 'utf8')
    .replace('</body>', '<input type="text" autocomplete="cc-number">\n</body>'));
  r = build();
  is(r.code !== 0 && /BUILD STOPPED: index\.html has a box for a card number, expiry or security code/.test(r.out),
     'a card number box in a page: stopped');
  freshSite();
  fs.writeFileSync(path.join(SITE, 'assets', 'pay-form.js'), "box.innerHTML = '<input id=\"cvv\" maxlength=\"4\">';\n");
  r = build();
  is(r.code !== 0 && /assets\/pay-form\.js has a box for a card number/.test(r.out), 'a security-code box written by a script: stopped');
  freshSite();
  r = build();
  is(r.code === 0, 'and the website as it is has none: Lenco\'s window takes the card, never this site');
} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
}

/* BUILD 95, SENT AGAIN: NOTHING IN THE FOLDER IN THE SHAPE OF A REAL KEY.
   The first upload of build 95 was stopped by GitHub's push protection:
   tests/supabase-keys.test.cjs held the example secret key that Supabase's
   local tool prints for everybody. Not the shop's key, but in a real key's
   shape, and neither GitHub nor anyone reading the folder can tell the
   difference. The tests' stand-in keys are now put together as they run;
   this reads every file an upload carries (not npm's own, not the built
   copy) for the shapes of the keys this website deals in. */
console.log('\nNothing in the folder in the shape of a real key (build 95, sent again)');
const SHAPES = [
  ['a Supabase secret key (sb_secret_...)', /sb_secret_[A-Za-z0-9_-]{31}(?![A-Za-z0-9_-])/],
  ['a Supabase access token (sbp_...)', /sbp_[0-9a-f]{40}(?![0-9a-f])/],
  ['a Flutterwave secret key (FLWSECK...)', /FLWSECK(?:_TEST)?-[0-9a-fA-F]{32}-X/],
  ['a private key', /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----\s*[A-Za-z0-9+/=\s]{60,}-----END/],
];
const shapesIn = (text) => SHAPES.filter(([, re]) => re.test(text)).map(([name]) => name);
const NOT_CARRIED = new Set(['node_modules', 'dist', '.git']);
function filesOf(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (NOT_CARRIED.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) filesOf(p, out);
    else if (e.isFile()) out.push(p);
  }
  return out;
}
const found = [];
let read = 0;
for (const f of filesOf(ROOT, [])) {
  read++;
  const hit = shapesIn(fs.readFileSync(f).toString('latin1'));
  if (hit.length) found.push(path.relative(ROOT, f).split(path.sep).join('/') + ': ' + hit.join(', '));
}
is(read > 300 && found.length === 0,
   'no file an upload carries (' + read + ' read) holds a key in a real one\'s shape: a Supabase secret key or access token, a Flutterwave secret key, a private key',
   found.join('\n'));
// Each shape is found: in text made up here, put together as the test runs,
// so that this file holds none either.
const part = (...p) => p.join('');
const SAMPLES = [
  ['a Supabase secret key (sb_secret_...)', part('sb_', 'secret_', 'AbCdEfGhIjKlMnOpQrStUv', '_', 'WxYz0123')],
  ['a Supabase access token (sbp_...)', part('sbp_', '0123456789abcdef', '0123456789abcdef', '01234567')],
  ['a Flutterwave secret key (FLWSECK...)', part('FLWSECK', '_TEST-', '0123456789abcdef', '0123456789abcdef', '-X')],
  ['a private key', part('-----BEGIN ', 'PRIVATE KEY-----\n', 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASC'.repeat(3), '\n-----END ', 'PRIVATE KEY-----')],
];
for (const [name, text] of SAMPLES) {
  is(shapesIn('var x = "' + text + '";').indexOf(name) > -1, 'and it finds ' + name + ', one made up here');
}

console.log(failures ? '\n  ✗ ' + failures + ' of ' + checks + ' checks FAILED'
                     : '\n  what must never be published: all ' + checks + ' checks passed');
process.exit(failures ? 1 : 0);
