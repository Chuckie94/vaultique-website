/* ===========================================================================
   THE LIVE CHECK READS THE TWO APPS (website build 99) · tools/live-check.cjs, section 11

   tools/live-check.cjs is run by hand after a deploy, against the live site.
   Here it is run against a stand-in site on this computer, made from this
   folder's own files, seven ways. Only its section 11 is judged:

     1. build 99 as delivered: the Shop Desk, the customer app, nothing in it
        naming the admin, the worker's version and the offline page all
        ticked; Settings > Shop app reported off;
     2. the same with Settings > Shop app on;
     3. a site older than build 99: a note, never a cross;
     4. the worker not stamped by the build step ('dev'): a cross;
     5. netlify.toml not uploaded with build 99 (the customer app's address
        answered with the shop's page, the desk as before): two crosses;
     6. build 98's worker put back, as RECOVERY.md describes: a note;
     7. the customer app's details naming the admin: a cross.
   =========================================================================== */
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

let checks = 0, failures = 0;
const ok = (m) => { checks++; console.log('  ✓ ' + m); };
const fail = (m, x) => { checks++; failures++; console.log('  ✗ ' + m + (x ? '\n      ' + String(x).replace(/\n/g, '\n      ') : '')); };
const is = (c, m, x) => (c ? ok(m) : fail(m, x));

const ROOT = path.resolve(__dirname, '..');
const LIVE = path.join(ROOT, 'tools', 'live-check.cjs');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SW99 = read('sw.js').replace(/^const BUILD = 'dev';$/m, "const BUILD = 'a1b2c3d4e5';");
const SW98 = read('tests/sw-build98.js');
const DESK = read('manifest.webmanifest');
const APP = read('customer-manifest.webmanifest');
const DESK98 = JSON.stringify(Object.assign(JSON.parse(DESK), { short_name: 'Vaultique', scope: '/' }));
const SHOP = '<!doctype html><title>The shop</title>';

let M = {};
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const send = (type, body) => { res.writeHead(200, { 'Content-Type': type }); res.end(body); };
  switch (u.pathname) {
    case '/assets/version.js': return send('text/javascript', 'window.VBP_VERSION = { build: ' + M.build + ', version: "1.0.0" };');
    case '/config.js': return send('text/javascript', 'window.VBP_CONFIG={SUPABASE_URL:"' + BASE + '/sb",SUPABASE_ANON_KEY:"anon"};');
    case '/manifest.webmanifest': return send('application/manifest+json', M.desk);
    case '/customer-manifest.webmanifest': return M.app ? send('application/manifest+json', M.app) : send('text/html', SHOP);
    case '/sw.js': return send('text/javascript', M.sw);
    case '/offline.html': return send('text/html', M.build >= 99 ? read('offline.html') : SHOP);
    case '/sb/rest/v1/site_settings':
      return send('application/json', JSON.stringify(u.searchParams.get('key') === 'eq.app' && M.setting ? [{ data: M.setting }] : []));
  }
  if (u.pathname.indexOf('/sb/') === 0) { res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end('{}'); }
  send('text/html', SHOP);                                   // the catch-all, as on Netlify
});
let BASE = '';

function run() {
  return new Promise((done) => {
    const p = spawn(process.execPath, [LIVE, BASE], { env: process.env });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    const t = setTimeout(() => p.kill(), 120000);
    p.on('close', () => { clearTimeout(t); done(out); });
  });
}
const section11 = (out) => (/\n11\. The two apps[^\n]*\n([\s\S]*?)(\n\s*\n|$)/.exec(out) || [])[1] || '';
const crosses = (s) => (s.match(/✗/g) || []).length;

(async function main() {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  BASE = 'http://127.0.0.1:' + server.address().port;

  console.log('\nBuild 99 as delivered');
  M = { build: 99, desk: DESK, app: APP, sw: SW99, setting: null };
  let s = section11(await run());
  is(/✓ the Shop Desk: "Shop Desk" on the home screen, reaching the admin page only/.test(s), 'the Shop Desk is ticked', s);
  is(/✓ the customer app: "Vaultique", opening the shop's home page/.test(s), 'the customer app is ticked, by its name', s);
  is(/✓ nothing in the customer app's details names the admin/.test(s), 'and nothing in it names the admin', s);
  is(/✓ the worker carries this deploy's version \(a1b2c3d4e5\)/.test(s), 'the worker\'s version is read', s);
  is(/✓ the offline page is there/.test(s), 'the offline page is there', s);
  is(/- Settings > Shop app is off \(as delivered\)/.test(s) && crosses(s) === 0, 'Settings > Shop app off, said plainly, and no cross', s);

  console.log('\nSettings > Shop app switched on');
  M.setting = { enabled: true, installOffer: true };
  s = section11(await run());
  is(/- Settings > Shop app is on, inviting returning customers to install it/.test(s) && crosses(s) === 0, 'said so', s);
  M.setting = { enabled: true, installOffer: false };
  s = section11(await run());
  is(/- Settings > Shop app is on, without the invitation to install/.test(s), 'and the invitation turned off, said so', s);

  console.log('\nA site older than build 99');
  M = { build: 98, desk: DESK98, app: null, sw: SW98, setting: null };
  s = section11(await run());
  is(/! the live site is build 98, older than build 99: there is no customer app yet/.test(s) && crosses(s) === 0, 'a note, never a cross', s);

  console.log('\nThe worker not stamped by the build step');
  M = { build: 99, desk: DESK, app: APP, sw: read('sw.js'), setting: null };
  s = section11(await run());
  is(/✗ the worker says "dev" rather than a version: Netlify published the folder without running tools\/build-site\.cjs/.test(s), 'a cross, saying why', s);

  console.log('\nnetlify.toml not uploaded with build 99');
  M = { build: 99, desk: DESK98, app: null, sw: SW99, setting: null };
  s = section11(await run());
  is(/✗ \/manifest\.webmanifest is not build 99's Shop Desk \(short name "Vaultique", reach "\/"\)/.test(s), 'the desk as before: a cross', s);
  is(/✗ \/customer-manifest\.webmanifest is answered with the shop's page: netlify\.toml and customer-manifest\.webmanifest were not uploaded/.test(s),
     'the customer app\'s address answered with the shop\'s page: a cross, saying what to upload', s);

  console.log('\nBuild 98\'s worker put back (RECOVERY.md)');
  M = { build: 99, desk: DESK, app: APP, sw: SW98, setting: null };
  s = section11(await run());
  is(/! \/sw\.js is an older worker \(build 98's, put back as RECOVERY\.md describes\?\)/.test(s) && crosses(s) === 0, 'a note, not a cross', s);

  console.log('\nThe customer app\'s details naming the admin');
  const bad = JSON.parse(APP);
  bad.shortcuts.push({ name: 'Admin', url: '/admin.html' });
  M = { build: 99, desk: DESK, app: JSON.stringify(bad), sw: SW99, setting: null };
  s = section11(await run());
  is(/✗ the customer app's details name the admin: they must not/.test(s), 'a cross', s);

  server.close();
  console.log('\nthe live check reads the two apps: ' + (failures === 0 ? 'all ' + checks + ' checks passed' : (checks - failures) + ' passed, ' + failures + ' failed'));
  process.exit(failures === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
