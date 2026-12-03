/* ===========================================================================
   THE WEBSITE'S COPIES ARE NPM'S OWN FILES (website build 94)
   assets/vendor/ against tests/node_modules/

   Where npm ci has been run in tests/ (GitHub's Tests workflow, or by
   hand), each library the website serves is compared with the file npm
   gives for the version tests/package.json names:
     - supabase-js: dist/umd/supabase.js, byte for byte, and its licence;
     - Leaflet: dist/leaflet.js with only its last line, the source-map
       address, taken off; its stylesheet, pictures and licence byte for
       byte, but for line endings (build 95: npm's stylesheet and licence
       have Windows ones, CR LF, which the copies keep plain, because Git
       on Windows changes them as it commits); nothing else in its folder.
   tests/dependencies.test.cjs checks the same copies against the sha256
   in assets/vendor/README.txt everywhere, Netlify's deploy step included,
   which never installs tests/node_modules: there this file says it was
   skipped, and why.
   =========================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let checks = 0, failures = 0;
const ok = (m) => { checks++; console.log('  ✓ ' + m); };
const fail = (m, x) => { checks++; failures++; console.log('  ✗ ' + m + (x ? '\n      ' + String(x).replace(/\n/g, '\n      ') : '')); };
const is = (c, m, x) => (c ? ok(m) : fail(m, x));

const ROOT = path.resolve(__dirname, '..');
const NM = path.join(ROOT, 'tests', 'node_modules');
const VENDOR = path.join(ROOT, 'assets', 'vendor');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const bytes = (p) => { try { return fs.readFileSync(p); } catch (e) { return null; } };
const same = (a, b) => !!a && !!b && a.equals(b);
/* A text file with its Windows line endings (CR LF) made plain (LF): the
   only difference allowed between a copy and npm's stylesheet or licence. */
const plain = (b) => (b ? Buffer.from(b.toString('latin1').replace(/\r\n/g, '\n'), 'latin1') : b);

if (!fs.existsSync(NM)) {
  console.log('  (skipped: npm\'s own files are not installed here (npm ci in tests/), so the copies in assets/vendor/ were not compared with them)');
  process.exit(0);
}

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'package.json'), 'utf8'));
const dev = pkg.devDependencies || {};
const installed = (name) => { try { return JSON.parse(fs.readFileSync(path.join(NM, name, 'package.json'), 'utf8')); } catch (e) { return null; } };

console.log('\nWhat npm installed');
for (const name of Object.keys(dev)) {
  const p = installed(name);
  is(!!p && p.version === dev[name], name + ' ' + dev[name] + ' is installed',
     (p ? 'installed: ' + p.version : 'not installed') + '. Run npm ci in tests/ (package.json changed since).');
}

console.log('\nsupabase-js, which runs inside the admin');
const sb = installed('@supabase/supabase-js');
if (sb) {
  const mine = path.join(VENDOR, 'supabase-js-' + sb.version + '.js');
  /* The file the CDNs serve for the package (its own package.json says
     which), so a move inside the package is followed, not guessed. */
  const theirs = path.join(NM, '@supabase', 'supabase-js', String(sb.jsdelivr || sb.unpkg || 'dist/umd/supabase.js'));
  const a = bytes(mine), b = bytes(theirs);
  is(same(a, b), 'assets/vendor/supabase-js-' + sb.version + '.js is npm\'s ' + path.relative(path.join(NM, '@supabase', 'supabase-js'), theirs) + ', byte for byte',
     !a ? 'there is no assets/vendor/supabase-js-' + sb.version + '.js: copy ' + path.relative(ROOT, theirs) + ' there (assets/vendor/README.txt, "To upgrade one")'
        : 'the copy is ' + sha(a) + ', npm\'s is ' + (b ? sha(b) : '(missing)'));
  is(same(bytes(path.join(VENDOR, 'LICENSE-supabase-js.txt')), bytes(path.join(NM, '@supabase', 'supabase-js', 'LICENSE'))),
     'its licence is the one npm gives');
}

console.log('\nLeaflet, the maps in the shop and the admin');
const lf = installed('leaflet');
if (lf) {
  const dir = path.join(VENDOR, 'leaflet-' + lf.version);
  const dist = path.join(NM, 'leaflet', 'dist');
  is(fs.existsSync(dir), 'assets/vendor/leaflet-' + lf.version + '/ is there', 'copy ' + path.relative(ROOT, dist) + ' there (assets/vendor/README.txt, "To upgrade one")');
  if (fs.existsSync(dir)) {
    const js = String(bytes(path.join(dist, 'leaflet.js')) || '');
    const off = js.replace(/\/\/# sourceMappingURL=\S*\s*$/, '');
    is(js.length > 0 && off.length < js.length && off.length > js.length - 80, 'npm\'s leaflet.js ends with its source-map address, and only that is taken off',
       'the last 80 characters: ' + JSON.stringify(js.slice(-80)));
    const mine = bytes(path.join(dir, 'leaflet.js'));
    is(same(mine, Buffer.from(off, 'utf8')), 'leaflet.js is npm\'s dist/leaflet.js less that line',
       'the copy is ' + (mine ? sha(mine) : '(missing)') + ', npm\'s less the line is ' + sha(Buffer.from(off, 'utf8')));
    is(same(plain(bytes(path.join(dir, 'leaflet.css'))), plain(bytes(path.join(dist, 'leaflet.css')))), 'leaflet.css is npm\'s, byte for byte but for its line endings');
    const pics = fs.readdirSync(path.join(dist, 'images')).sort();
    const minePics = fs.existsSync(path.join(dir, 'images')) ? fs.readdirSync(path.join(dir, 'images')).sort() : [];
    is(JSON.stringify(pics) === JSON.stringify(minePics) && pics.every((p) => same(bytes(path.join(dir, 'images', p)), bytes(path.join(dist, 'images', p)))),
       'its ' + pics.length + ' pictures are npm\'s, byte for byte, and no others', 'npm: ' + pics.join(', ') + '\ncopy: ' + minePics.join(', '));
    is(same(plain(bytes(path.join(dir, 'LICENSE.txt'))), plain(bytes(path.join(NM, 'leaflet', 'LICENSE')))), 'its licence is the one npm gives, but for its line endings');
    const extra = fs.readdirSync(dir).filter((f) => ['leaflet.js', 'leaflet.css', 'LICENSE.txt', 'images'].indexOf(f) < 0);
    is(extra.length === 0, 'nothing else is in its folder', extra.join(', '));
  }
}

console.log(failures ? '\n  ✗ ' + failures + ' of ' + checks + ' checks FAILED' : '\n  The copies are npm\'s: all ' + checks + ' checks passed');
process.exit(failures ? 1 : 0);
