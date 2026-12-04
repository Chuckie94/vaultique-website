/* ===========================================================================
   THE LOAD TEST: WHERE IT MAY BE SENT, AND A SHORT RUN ON THE STAND-IN
   (build 96)

   tests/load/ sends thousands of requests. These checks keep it pointed
   where it belongs (tests/load/guard.cjs) and run it briefly on the
   stand-in, so the gate notices if the product list's protection from
   made-up addresses is ever undone:

     - refused, always: the live shop, a site's main Netlify address,
       Supabase, Lenco and Flutterwave; any other address unless it is the
       staging copy named in LOAD_STAGING_URL, is a branch deploy or deploy
       preview, and LOAD_STAGING_OWN_DATABASES is yes;
     - run.cjs refuses before sending anything (exit 3);
     - on the stand-in, made-up parameters collapse onto the kept copy
       (Netlify-Vary), made-up since= values meet the limit of 300, and
       nothing leaves this computer.
   =========================================================================== */
const path = require('path');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const G = require('./load/guard.cjs');

let checks = 0, failures = 0;
const ok = (m) => { checks++; console.log('  ✓ ' + m); };
const fail = (m, x) => { checks++; failures++; console.log('  ✗ ' + m + (x ? '\n      ' + x : '')); };
const is = (c, m, x) => (c ? ok(m) : fail(m, x));

const STAGING = 'https://load-test--vaultique-site.netlify.app';
const both = { LOAD_STAGING_URL: STAGING, LOAD_STAGING_OWN_DATABASES: 'yes' };

console.log('\nRefused, always, whatever is set');
for (const [address, what] of [
  ['https://vaultiqueboutique.com/api/products', 'the live shop'],
  ['https://www.vaultiqueboutique.com', 'the live shop (www)'],
  ['https://abcdefghijklmnop.supabase.co/rest/v1/', 'a Supabase project'],
  ['https://api.supabase.com', 'Supabase\'s own API'],
  ['https://api.lenco.co/access/v2', 'Lenco'],
  ['https://sandbox.lenco.co', 'Lenco\'s sandbox'],
  ['https://api.flutterwave.com/v3', 'Flutterwave'],
  ['https://checkout.f4b-flutterwave.com', 'Flutterwave\'s checkout'],
]) {
  const r = G.check(address, { LOAD_STAGING_URL: address, LOAD_STAGING_OWN_DATABASES: 'yes' });
  is(!r.ok, what + ' is refused, even named as staging', JSON.stringify(r));
}

console.log('\nA staging copy only with both settings, and only a branch copy');
is(!G.check(STAGING, {}).ok, 'a branch copy with nothing named: refused');
is(!G.check(STAGING, { LOAD_STAGING_URL: STAGING }).ok, 'named, but not said to read its own databases: refused');
is(!G.check('https://other--vaultique-site.netlify.app', both).ok, 'another branch copy than the one named: refused');
is(!G.check('https://vaultique-site.netlify.app', { LOAD_STAGING_URL: 'https://vaultique-site.netlify.app', LOAD_STAGING_OWN_DATABASES: 'yes' }).ok,
   'a site\'s main Netlify address (the live shop): refused');
is(!G.check('https://example.org', both).ok, 'anywhere else: refused');
is(!G.check('ftp://127.0.0.1', both).ok && !G.check('not an address', both).ok, 'not an http(s) address: refused');
const staged = G.check(STAGING + '/api/products', both);
is(staged.ok && staged.kind === 'staging', 'the named branch copy, reading its own databases: allowed', JSON.stringify(staged));
for (const a of ['http://127.0.0.1:8080', 'http://localhost:9999', 'http://[::1]:7000']) {
  const r = G.check(a, {});
  is(r.ok && r.kind === 'stand-in', a + ': the stand-in on this computer');
}
let threw = '';
try { G.assertAllowed('https://vaultiqueboutique.com'); } catch (e) { threw = e.message; }
is(/^REFUSED/.test(threw), 'assertAllowed throws, saying REFUSED', threw);

console.log('\nOn GitHub: started by hand only, and only where the guard allows');
const WF = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'load.yml'), 'utf8');
const onBlock = (WF.split(/^on:\s*$/m)[1] || '').split(/^\S/m)[0];
const triggers = (onBlock.match(/^ {2}([a-z_]+):/gm) || []).map((t) => t.trim().replace(':', ''));
is(triggers.length === 1 && triggers[0] === 'workflow_dispatch',
   'load.yml runs only when started by hand (workflow_dispatch): no push, schedule or pull request', JSON.stringify(triggers));
const where = (WF.match(/target:[\s\S]*?options:\s*\n((?:\s+- .+\n)+)/) || [])[1] || '';
is(/- stand-in/.test(where) && /- staging/.test(where) && where.trim().split('\n').length === 2,
   'where it may be sent is chosen from two words, the stand-in or the staging copy, never typed in', where);
is(!/vaultiqueboutique\.com|supabase\.co\b|lenco\.co\b|flutterwave\.com/i.test(WF.replace(/^#.*$/gm, '')) && /tests\/load\/run\.cjs/.test(WF),
   'and it names no live address itself: every run goes through run.cjs and its guard');

console.log('\nThe runner refuses before sending anything');
const RUN = path.join(__dirname, 'load', 'run.cjs');
const out = path.join(os.tmpdir(), 'vbp-load-guard-' + process.pid + '.json');
let r = spawnSync(process.execPath, [RUN, '--target', 'https://vaultiqueboutique.com', '--scenario', 'browse', '--out', out],
  { encoding: 'utf8', env: Object.assign({}, process.env, { LOAD_STAGING_URL: '', LOAD_STAGING_OWN_DATABASES: '' }), timeout: 60000 });
is(r.status === 3 && /REFUSED/.test(r.stderr + r.stdout) && !fs.existsSync(out),
   'the live shop as the target: exit 3, REFUSED, and no results written', 'exit ' + r.status + ' ' + (r.stderr + r.stdout).slice(0, 200));

console.log('\nA short run on the stand-in: made-up addresses');
r = spawnSync(process.execPath, [RUN, '--scenario', 'misses', '--misses', '400', '--out', out],
  { encoding: 'utf8', env: Object.assign({}, process.env, { LOAD_STAGING_URL: '', LOAD_STAGING_OWN_DATABASES: '' }), timeout: 120000 });
let res = null;
try { res = JSON.parse(fs.readFileSync(out, 'utf8')); } catch (e) { res = null; }
try { fs.unlinkSync(out); } catch (e) {}
const m = res && res.results && res.results[0];
const reqs = (m && m.requests) || {};
const x = reqs['feed, a made-up parameter (?x=)'] || {};
const since = reqs['feed, a made-up since='] || {};
const behind = (m && m.behind) || {};
is(r.status === 0 && res && res.target === 'stand-in', 'the run finishes on the stand-in, every limit kept', 'exit ' + r.status + ' ' + (r.stdout || '').slice(-300));
is(x.sent === 400 && x.ok === 400 && x.limited === 0, '400 requests with a made-up parameter: all answered', JSON.stringify(x));
const ran = (behind.site && behind.site.invocations && behind.site.invocations.products) || 0;
const xRan = ran - (since.sent || 0);          // every since= request reaches the function, answered or refused
is(xRan >= 1 && xRan <= 20,
   'and the function ran for the first few of them only (those before the first copy was kept): the rest were given that copy',
   'products ran ' + ran + ', of which for ?x= ' + xRan);
is(since.sent === 400 && since.ok === 300 && since.limited === 100,
   'made-up since= values: 300 answered, then the limit (429)', JSON.stringify(since));
is(behind.site && behind.site.escaped === 0 && behind.site.emails === 0, 'nothing left this computer, and no email was sent', JSON.stringify(behind.site || {}));
is(behind.upstream && behind.upstream['platform: the products door'] <= 320,
   'the platform was read at most 320 times, not 800 (build 95: 800)', JSON.stringify(behind.upstream || {}));

console.log(failures ? ('\n  ✗ ' + failures + ' of ' + checks + ' checks FAILED') : ('\n  the load test\'s guard, and the product list\'s protection: all ' + checks + ' checks passed'));
process.exit(failures ? 1 : 0);
