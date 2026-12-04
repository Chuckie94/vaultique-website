/* ===========================================================================
   THE LIBRARIES THE WEBSITE SHIPS, AND THE DEPENDENCY WATCH (website build 94)
   assets/vendor/, tests/package.json, .github/dependabot.yml, the workflows

   Runs everywhere, Netlify's deploy step included: it needs nothing
   installed. tests/vendor-npm.test.cjs compares the same copies with npm's
   own files where npm ci has been run.

     1. each library file in assets/vendor/ is the one its README names:
        the sha256 written there. supabase-js runs inside the admin, which
        holds full access to the database: a changed copy stops the deploy.
        And none has Windows line endings (build 95): Git on Windows changes
        those as it commits, so GitHub and Netlify would hold another file
        than the one named, and the deploy would stop (it did, in build 94);
     2. one copy of each library, at the version tests/package.json and its
        lock ask for, and every page that loads one names a file that is
        there. A Dependabot proposal for a newer version stays red here
        until a person copies the new file in;
     3. Dependabot watches tests/package.json and the workflows, every week;
     4. nothing in the repository merges a pull request by itself, and the
        workflow that runs on pull requests can only read.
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
const VENDOR = path.join(ROOT, 'assets', 'vendor');
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const read = (p) => { try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch (e) { return null; } };
const json = (p) => { try { return JSON.parse(read(p)); } catch (e) { return null; } };
function walk(dir, rel) {
  let out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) out = out.concat(walk(path.join(dir, e.name), r));
    else out.push(r);
  }
  return out;
}

/* The libraries the website serves from its own folder, and the name each
   has in tests/package.json (where Dependabot sees it). */
const LIBS = [
  { pkg: '@supabase/supabase-js', name: /^supabase-js-(\d+\.\d+\.\d+)\.js$/, what: 'supabase-js' },
  { pkg: 'leaflet', name: /^leaflet-(\d+\.\d+\.\d+)$/, what: 'Leaflet' }
];
const UPGRADE = 'If this is a Dependabot proposal: copy the new file in (assets/vendor/README.txt, "To upgrade one"), or close the proposal.';

/* The sha256 lines of assets/vendor/README.txt: an entry starts two spaces
   in ("  supabase-js-2.120.0.js", "  leaflet-1.9.4/  (…)"), and its lines
   beneath say "sha256 <hex>" or "<file> sha256 <hex>". */
function readmeHashes(text) {
  const out = {};
  let entry = null;
  for (const line of String(text || '').split('\n')) {
    const e = /^ {2}(\S+)/.exec(line);
    if (e) { entry = e[1].replace(/\/$/, ''); continue; }
    if (!/^\s/.test(line)) { entry = null; continue; }
    const h = /^\s+(?:(\S+)\s+)?sha256\s+([0-9a-f]{64})\s*$/.exec(line);
    if (h && entry) out[h[1] ? entry + '/' + h[1] : entry] = h[2];
  }
  return out;
}

/* A workflow or dependabot.yml without its comment lines: the rules are
   about what runs, and the comments explain them in words. */
const uncommented = (t) => String(t || '').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

const MERGING = [
  [/auto-?merge/i, 'auto-merge'],
  [/\bgh\s+pr\s+merge\b/i, 'gh pr merge'],
  [/pulls\/.{0,80}?\/merge\b/i, 'the merge API'],
  [/mergePullRequest/i, 'the mergePullRequest mutation'],
  [/\bgh\s+pr\s+review\b[^\n]*--approve/i, 'an automatic approval'],
  [/dependabot\/fetch-metadata/i, 'dependabot/fetch-metadata (the usual first step of an automatic merge)']
];

console.log('\n1. Each library file is the one its README names');
const readme = read('assets/vendor/README.txt');
const hashes = readmeHashes(readme);
/* BUILD 96 · AN OLDER COPY LEFT BY AN UPLOAD. Pasting a new build over the
   repository replaces files and never deletes one, so after the upgrade to
   supabase-js 2.120.0 the repository still holds 2.118.0. A copy of a
   library at a version README.txt does not list is not checked here as a
   library, and the deploy does not publish it (tools/build-site.cjs). A
   page that names it still fails (section 2, last check). Without this,
   the old file alone stopped every deploy, as build 94's did. */
const LISTED = (String(readme || '').match(/^ {2}\S+/gm) || []).map((l) => l.trim().replace(/\/$/, ''));
const LIBRARY_COPY = /^(supabase-js-\d+\.\d+\.\d+\.js|leaflet-\d+\.\d+\.\d+)$/;
const leftover = (top) => LIBRARY_COPY.test(top) && LISTED.indexOf(top) < 0;
const files = (fs.existsSync(VENDOR) ? walk(VENDOR, '') : []).filter((f) => !leftover(f.split('/')[0]));
const code = files.filter((f) => /\.(js|css|mjs)$/.test(f));
is(code.length >= 3, 'assets/vendor/ holds the libraries (' + code.join(', ') + ')');
for (const f of code) {
  if (!hashes[f]) { fail(f + ' has a sha256 in assets/vendor/README.txt', 'add its line there: sha256 ' + sha(path.join(VENDOR, f))); continue; }
  const got = sha(path.join(VENDOR, f));
  is(got === hashes[f], f + ' is the file its README names (sha256 ' + hashes[f].slice(0, 12) + '…)',
     'README.txt says ' + hashes[f] + ', the file is ' + got + '. A library copy is never edited: put npm\'s file back, or record a new version\'s sha256 when upgrading.');
}
const stale = Object.keys(hashes).filter((k) => files.indexOf(k) < 0);
is(stale.length === 0, 'every file README.txt names is there', 'named but missing: ' + stale.join(', '));
const texts = files.filter((f) => !/\.(png|jpe?g|gif|webp|ico|woff2?|ttf|eot)$/i.test(f));
const crlf = texts.filter((f) => fs.readFileSync(path.join(VENDOR, f)).indexOf(13) > -1);
is(texts.length >= 5 && crlf.length === 0, 'none of its ' + texts.length + ' text files has Windows line endings, so Git on Windows commits each as it is',
   'Windows line endings (CR LF) in: ' + crlf.join(', ') + '. Git on Windows (GitHub Desktop) makes them plain as it commits, so GitHub and Netlify ' +
   'would hold another file and stop the deploy. Make them plain (LF), then write the new sha256 in README.txt.');

console.log('\n2. One copy of each, at the version tests/package.json asks for');
const pkg = json('tests/package.json') || {};
const dev = pkg.devDependencies || {};
const lock = json('tests/package-lock.json') || {};
const lockRoot = ((lock.packages || {})[''] || {}).devDependencies || {};
const loose = Object.keys(dev).filter((k) => !/^\d+\.\d+\.\d+$/.test(dev[k]));
is(Object.keys(dev).length > 0 && loose.length === 0, 'tests/package.json names exact versions (' + Object.keys(dev).map((k) => k + ' ' + dev[k]).join(', ') + ')',
   'not exact: ' + loose.map((k) => k + ' ' + dev[k]).join(', '));
is(JSON.stringify(Object.keys(lockRoot).sort().map((k) => k + '@' + lockRoot[k])) === JSON.stringify(Object.keys(dev).sort().map((k) => k + '@' + dev[k])),
   'package-lock.json asks for the same', 'run npm install in tests/, so package-lock.json matches package.json');
const lockOff = Object.keys(dev).filter((k) => ((lock.packages || {})['node_modules/' + k] || {}).version !== dev[k]);
is(lockOff.length === 0, 'and installs those versions', 'package-lock.json installs another version of ' + lockOff.join(', ') + ': run npm install in tests/');
const allTop = fs.existsSync(VENDOR) ? fs.readdirSync(VENDOR) : [];
const top = allTop.filter((n) => !leftover(n));
for (const lib of LIBS) {
  const found = top.map((n) => [n, lib.name.exec(n)]).filter((x) => x[1]);
  is(found.length === 1, 'one copy of ' + lib.what + ' is served' + (found.length === 1 ? ' (assets/vendor/' + found[0][0] + ')' : ''),
     found.length ? 'found ' + found.map((x) => x[0]).join(', ') + ': delete the old one once nothing names it (an old copy stays downloadable)' : 'none found');
  if (found.length !== 1) continue;
  const v = found[0][1][1];
  is(dev[lib.pkg] === v, lib.what + ' ' + v + ' is the version tests/package.json asks for, so Dependabot watches the one served',
     'tests/package.json asks for ' + lib.pkg + ' ' + (dev[lib.pkg] || '(nothing)') + ', and the website serves ' + found[0][0] + '. ' + UPGRADE);
}

/* Every page that loads a library names a file that is there. */
const SKIP_DIRS = /^(tests|tools|node_modules|dist|\.git|\.github|\.netlify)$/;
function served(dir, rel) {
  let out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) { if (!(rel === '' && SKIP_DIRS.test(e.name)) && r !== 'assets/vendor') out = out.concat(served(path.join(dir, e.name), r)); }
    else if (/\.(html|js|css|webmanifest|toml)$/.test(e.name)) out.push(r);
  }
  return out;
}
const named = [];
for (const f of served(ROOT, '')) {
  const t = read(f) || '';
  const re = /assets\/vendor\/[A-Za-z0-9_.\/-]+/g;
  let m;
  while ((m = re.exec(t))) {
    const ref = m[0].replace(/\.+$/, '');          // a full stop ending a sentence in a comment
    if (!/\*/.test(ref) && !/\/$/.test(ref)) named.push({ f, ref });
  }
}
const missing = named.filter((n) => !fs.existsSync(path.join(ROOT, n.ref)));
const where = (re) => named.filter((n) => re.test(n.ref)).map((n) => n.f).filter((f, i, a) => a.indexOf(f) === i);
is(where(/supabase-js-/).length >= 3 && where(/leaflet-/).length >= 2,
   'the pages that load them were found (supabase-js: ' + where(/supabase-js-/).join(', ') + '; Leaflet: ' + where(/leaflet-/).join(', ') + ')');
is(missing.length === 0, 'every one of them (' + named.length + ' mentions) names a file that is there',
   missing.map((n) => n.f + ' names ' + n.ref).join('\n') + '\nAn upgrade changes each place a library is named (assets/vendor/README.txt).');
const left = allTop.filter(leftover);
const leftNamed = named.filter((n) => left.some((l) => n.ref === 'assets/vendor/' + l || n.ref.indexOf('assets/vendor/' + l + '/') === 0));
is(leftNamed.length === 0,
   left.length ? 'an older copy left by an earlier upload (assets/vendor/' + left.join(', assets/vendor/') + ') is named by no page, and is not published; delete it from the repository when you can'
               : 'no older copy of a library is left in assets/vendor',
   leftNamed.map((n) => n.f + ' names ' + n.ref).join('\n') + '\nA page must load the version assets/vendor/README.txt lists.');

console.log('\n3. Dependabot watches them, every week');
const dbRaw = read('.github/dependabot.yml');
is(!!dbRaw, '.github/dependabot.yml is there', 'upload the .github folder too (HOW-TO-UPLOAD.txt)');
const db = uncommented(dbRaw);
is(/^version:\s*2\s*$/m.test(db), 'it is version 2 of the file\'s format');
const entries = db.split(/\n(?=\s*-\s+package-ecosystem:)/).slice(1).map((e) => ({
  eco: (/package-ecosystem:\s*"?([\w-]+)"?/.exec(e) || [])[1],
  dir: (/\bdirectory:\s*"?([^"\n]+?)"?\s*$/m.exec(e) || [])[1],
  every: (/\binterval:\s*"?(\w+)"?/.exec(e) || [])[1],
  limit: (/open-pull-requests-limit:\s*(\d+)/.exec(e) || [])[1]
}));
const entry = (eco, dir) => entries.filter((e) => e.eco === eco && e.dir === dir)[0];
const npmE = entry('npm', '/tests');
const ghE = entry('github-actions', '/');
is(!!npmE && /^(daily|weekly|monthly)$/.test(npmE.every || ''), 'it watches tests/package.json (the libraries and the test tools), ' + (npmE ? npmE.every : '?'), JSON.stringify(entries));
is(!!ghE && /^(daily|weekly|monthly)$/.test(ghE.every || ''), 'and the GitHub actions the workflows use, ' + (ghE ? ghE.every : '?'), JSON.stringify(entries));
is(entries.every((e) => e.limit !== '0'), 'neither is switched off (an open-pull-requests-limit of 0 would)');

console.log('\n4. Nothing merges by itself, and pull requests are tested with read access only');
const WF = path.join(ROOT, '.github', 'workflows');
const flows = fs.existsSync(WF) ? fs.readdirSync(WF).filter((f) => /\.ya?ml$/.test(f)).sort() : [];
is(flows.indexOf('tests.yml') > -1, 'the workflows are there (' + flows.join(', ') + ')');
const merging = [];
for (const [f, t] of [['dependabot.yml', db]].concat(flows.map((f) => [f, uncommented(read('.github/workflows/' + f))]))) {
  for (const [re, what] of MERGING) if (re.test(t)) merging.push(f + ': ' + what);
}
is(merging.length === 0, 'no workflow, and not dependabot.yml, merges or approves a pull request (' + MERGING.map((x) => x[1].split(' (')[0]).join(', ') + ')',
   merging.join('\n') + '\nA proposal is merged by a person, after its checks: .github/dependabot.yml.');
const target = flows.filter((f) => /pull_request_target/.test(uncommented(read('.github/workflows/' + f))));
is(target.length === 0, 'no workflow runs on pull_request_target (a pull request\'s code with the repository\'s write access)', target.join(', '));
const onPr = (t) => /^\s{2}pull_request:\s*$/m.test(t) || /^on:\s*\[[^\]]*\bpull_request\b/m.test(t) || /^on:\s*pull_request\s*$/m.test(t);
const prFlows = flows.filter((f) => onPr(uncommented(read('.github/workflows/' + f))));
is(prFlows.indexOf('tests.yml') > -1, 'tests.yml runs on every pull request, so each proposal is tested before anyone merges it', prFlows.join(', '));
const tests = uncommented(read('.github/workflows/tests.yml'));
is(/npm ci/.test(tests) && /run-tests\.js|test:node/.test(tests) && /test:browser/.test(tests) && /sql-tests\.sh/.test(tests),
   'and installs what tests/package.json names before the Node, browser and database checks');
const writing = prFlows.filter((f) => {
  const t = uncommented(read('.github/workflows/' + f));
  return /:\s*write\b/.test(t) || /permissions:\s*write-all/.test(t) || !/^permissions:/m.test(t);
});
is(writing.length === 0, 'a workflow that runs on pull requests holds read access only (' + prFlows.join(', ') + ')',
   writing.join(', ') + ' asks for write access, or does not say (then the repository\'s default applies)');

console.log(failures ? '\n  ✗ ' + failures + ' of ' + checks + ' checks FAILED' : '\n  Dependencies: all ' + checks + ' checks passed');
process.exit(failures ? 1 : 0);
