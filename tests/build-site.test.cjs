/* ===========================================================================
   WHAT NETLIFY PUBLISHES -- tools/build-site.cjs and netlify.toml
   The build copies the website and nothing else into dist/, stops without a
   real config.js, fingerprints the script and stylesheet addresses, and
   writes a security policy that names every inline script by its contents.
   Each run works on a copy of this folder in a temporary directory; this
   folder is never touched.
   =========================================================================== */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const BUILD = path.join(ROOT, 'tools', 'build-site.cjs');
let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x ? '\n      ' + x : '')); } };

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vbp-build-'));
const SITE = path.join(TMP, 'site');
const DIST = path.join(SITE, 'dist');
const CONFIG = "window.VBP_CONFIG = {\n  SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co',\n" +
               "  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiJ9.test.key',\n  IMAGE_BUCKET: 'product-images'\n};\n";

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
function walk(dir, base, out) {
  out = out || []; base = base || dir;
  for (const n of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, n);
    if (fs.statSync(p).isDirectory()) walk(p, base, out); else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
}
const sha = (buf) => crypto.createHash('sha256').update(buf).digest();
const read = (p) => fs.readFileSync(p, 'utf8');

/* The website folder as the shop's repository holds it, with its own
   config.js and the things a repository collects over time. */
function freshSite() {
  fs.rmSync(SITE, { recursive: true, force: true });
  fs.mkdirSync(SITE, { recursive: true });
  for (const n of ['index.html', 'admin.html', 'offline.html', 'sw.js', 'manifest.webmanifest', 'customer-manifest.webmanifest', 'assets', 'images',
                   'netlify.toml', 'README.md', 'START-HERE.txt', 'HOW-TO-UPLOAD.txt', 'supabase-setup.sql',
                   'supabase-safety-check.sql']) copy(path.join(ROOT, n), path.join(SITE, n));
  copy(BUILD, path.join(SITE, 'tools', 'build-site.cjs'));
  copy(path.join(ROOT, 'netlify', 'functions', 'robots.js'), path.join(SITE, 'netlify', 'functions', 'robots.js'));
  copy(__filename, path.join(SITE, 'tests', path.basename(__filename)));
  fs.writeFileSync(path.join(SITE, 'config.js'), CONFIG);
  fs.writeFileSync(path.join(SITE, '.env'), 'SECRET=never-publish-me\n');
  fs.writeFileSync(path.join(SITE, 'notes-to-self.txt'), 'private\n');
  fs.writeFileSync(path.join(SITE, 'google0123456789abcdef.html'), 'google-site-verification: google0123456789abcdef.html');
  fs.mkdirSync(path.join(SITE, '.well-known'));
  fs.writeFileSync(path.join(SITE, '.well-known', 'security.txt'), 'Contact: mailto:shop@example.com\n');
  fs.writeFileSync(path.join(SITE, 'assets', '.DS_Store'), 'junk');
}

/* VBP_IN_GATE: the checks-first step (build 84) is not this file's to
   test, and this copy of the site carries no checks to run. It has its
   own file, tests/deploy-gate.test.cjs. */
function build(extraEnv, args) {
  const r = spawnSync(process.execPath, [path.join(SITE, 'tools', 'build-site.cjs')].concat(args || []),
    { cwd: SITE, encoding: 'utf8', env: Object.assign({}, process.env, { CSP_REPORTS: '', CSP_SCRIPTS: '', CSP_ENFORCE: '', HSTS_PRELOAD: '', POS_SUPABASE_KEY: '', VBP_IN_GATE: '1',
      NODE_VERSION: '' /* build 98: Netlify may set it while these checks run in a deploy */,
      VBP_WORKER: '' /* build 99: the same, for the way back */ }, extraEnv || {}) });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

/* What a browser would hash: the text between <script> and </script>. */
function inlineHashes(html) {
  const out = [];
  html.replace(/<!--[\s\S]*?-->|<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, (all, attrs, body) => {
    if (attrs === undefined || /\bsrc\s*=/i.test(attrs) || /type\s*=\s*["']?application\/ld\+json/i.test(attrs)) return all;
    out.push("'sha256-" + sha(Buffer.from(body.replace(/\r\n?/g, '\n'), 'utf8')).toString('base64') + "'");
    return all;
  });
  return out;
}
function policyOf(headers) {
  const m = /^\s+Content-Security-Policy-Report-Only:\s*(.+)$/m.exec(headers);
  return m ? m[1] : '';
}
const directive = (policy, name) => {
  const d = policy.split(';').map((s) => s.trim()).filter((s) => s.indexOf(name + ' ') === 0)[0];
  return d ? d.slice(name.length + 1).split(/\s+/) : null;
};

try {
  /* ------------------------------------------------------------- config */
  console.log('\nNo deploy without a real config.js');
  freshSite();
  fs.unlinkSync(path.join(SITE, 'config.js'));
  let r = build();
  is(r.code === 1, 'config.js missing: the build stops', 'exit ' + r.code);
  is(/config\.js is not in the repository/.test(r.out) && /still live/.test(r.out),
     'and says so, and that the live site is untouched', r.out.trim().split('\n').slice(0, 3).join(' | '));
  is(!fs.existsSync(DIST), 'nothing was made to publish');

  fs.writeFileSync(path.join(SITE, 'config.js'),
    "window.VBP_CONFIG = { SUPABASE_URL: 'https://YOUR-PROJECT.supabase.co', SUPABASE_ANON_KEY: 'your-anon-public-key' };");
  r = build();
  is(r.code === 1 && /placeholders/.test(r.out), 'the example\'s placeholders: stops', r.out.trim().split('\n')[1]);

  fs.writeFileSync(path.join(SITE, 'config.js'), "window.VBP_CONFIG = { SUPABASE_URL: 'https://abc.supabase.co' };");
  r = build();
  is(r.code === 1 && /SUPABASE_ANON_KEY/.test(r.out), 'no key: stops, naming what is missing');

  fs.writeFileSync(path.join(SITE, 'config.js'),
    "window.VBP_CONFIG = { POS_SUPABASE_URL: 'https://pos.supabase.co', SUPABASE_ANON_KEY: 'k' };");
  r = build();
  is(r.code === 1 && /SUPABASE_URL/.test(r.out), 'the platform\'s address is not mistaken for the website\'s');

  fs.writeFileSync(path.join(SITE, 'config.js'), "window.VBP_CONFIG = { SUPABASE_URL: 'abc.supabase.co', SUPABASE_ANON_KEY: 'k' };");
  r = build();
  is(r.code === 1 && /not a web address/.test(r.out), 'an address without https:// stops too');

  /* Read the way the pages read it: a config.js a browser accepts is never
     refused, even where the functions' simpler reading misses it. */
  fs.writeFileSync(path.join(SITE, 'config.js'),
    'window.VBP_CONFIG = {\n  "SUPABASE_URL": "https://abcdefghijklmnop.supabase.co",\n  "SUPABASE_ANON_KEY": "k"\n};\n');
  r = build();
  is(r.code === 0 && /the functions cannot read it/.test(r.out),
     'names in quotes: published, with a warning that the functions cannot read it', r.out.trim().split('\n').slice(0, 4).join(' | '));
  r = build({ WEB_SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co', WEB_SUPABASE_ANON_KEY: 'k' });
  is(r.code === 0 && !/the functions cannot read it/.test(r.out),
     'no warning when Netlify gives the functions the address and key itself');
  fs.writeFileSync(path.join(SITE, 'config.js'),
    "window.VBP_CONFIG = { SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co', SUPABASE_ANON_KEY: 'k' };\n" +
    'document.documentElement.dataset.cfg = "1";\n');
  r = build();
  is(r.code === 0 && !/!/.test(r.out.split('\n').filter((l) => /^\s+!/.test(l)).join('')),
     'a config.js that does more than a sandbox allows is still read, as the functions read it');

  /* ------------------------------------------ the platform's secret key */
  console.log('\nNo deploy while Netlify still holds the platform\'s secret key (build 77)');
  freshSite();
  const tokenFor = (role) => 'eyJhbGciOiJIUzI1NiJ9.' +
    Buffer.from(JSON.stringify({ iss: 'supabase', role })).toString('base64url') + '.c2lnbmF0dXJl';
  r = build({ POS_SUPABASE_KEY: 'sb_secret_abcdefghijklmnopqrstuvwxyz' });
  is(r.code === 1, 'a secret key (sb_secret_…): the build stops', 'exit ' + r.code);
  is(/POS_SUPABASE_KEY/.test(r.out) && /"source":"door"/.test(r.out) && /\/api\/products/.test(r.out) &&
     /\/api\/rewards-check/.test(r.out) && /still live/.test(r.out),
     'and says what to check on the live site before deleting it, and that the live site is untouched',
     r.out.trim().split('\n').slice(0, 3).join(' | '));
  is(!fs.existsSync(DIST), 'nothing was made to publish');
  is(!/abcdefghijklmnop(?!\.supabase)/.test(r.out.replace(/https:\/\/abcdefghijklmnop\.supabase\.co/g, '')) &&
     r.out.indexOf('sb_secret_abc') === -1, 'and the key itself is never written in the log');
  r = build({ POS_SUPABASE_KEY: tokenFor('service_role') });
  is(r.code === 1 && /POS_SUPABASE_KEY/.test(r.out), 'an older secret key (a service_role token): stops too');
  r = build({ POS_SUPABASE_KEY: 'not-a-key-anybody-knows' });
  is(r.code === 1, 'a key it cannot tell: treated as secret, stops');
  r = build({ POS_SUPABASE_KEY: 'sb_publishable_abcdefghijklmnop' });
  is(r.code === 0 && fs.existsSync(DIST), 'the publishable key (public, harmless): published', r.out.trim().split('\n').slice(0, 3).join(' | '));
  r = build({ POS_SUPABASE_KEY: tokenFor('anon') });
  is(r.code === 0, 'an older public key (an anon token): published');
  r = build({ POS_SUPABASE_KEY: '  ' });
  is(r.code === 0, 'empty: published');

  /* ------------------------------------- build 96: the [images] line */
  console.log('\nPhotos at the size shown: the deploy log says whether netlify.toml names this project (build 96)');
  freshSite();
  /* The repository's own line may already name the shop's project (START-HERE
     step Z); this copy is given the line as delivered, so that the same
     three cases are tried whatever the repository holds. */
  const DELIVERED_LINE = "  remote_images = ['https://YOUR-PROJECT-REF\\.supabase\\.co/storage/v1/object/public/product-images/.*']";
  const tomlAt = path.join(SITE, 'netlify.toml');
  const tomlNow = read(tomlAt);
  fs.writeFileSync(tomlAt, /^[ \t]*remote_images[ \t]*=.*$/m.test(tomlNow)
    ? tomlNow.replace(/^[ \t]*remote_images[ \t]*=.*$/m, () => DELIVERED_LINE)
    : tomlNow.replace(/\s*$/, '\n\n[images]\n' + DELIVERED_LINE + '\n'));
  r = build();
  is(r.code === 0 && /\[images\] line does not name abcdefghijklmnop\.supabase\.co/.test(r.out),
     'the placeholder as delivered: said in the log, and the deploy goes ahead', r.out.split('\n').filter((l) => /images/.test(l)).join(' | '));
  fs.writeFileSync(tomlAt, read(tomlAt).split("'https://YOUR-PROJECT-REF").join("'https://abcdefghijklmnop"));
  r = build();
  is(r.code === 0 && /\[images\] line names this website's Supabase \(abcdefghijklmnop\.supabase\.co\)/.test(r.out),
     'the line filled in with config.js\'s project: said so', r.out.split('\n').filter((l) => /images/.test(l)).join(' | '));
  fs.writeFileSync(tomlAt, read(tomlAt).split("'https://abcdefghijklmnop").join("'https://someoneelsesproject"));
  r = build();
  is(r.code === 0 && /does not name abcdefghijklmnop\.supabase\.co/.test(r.out), 'another project\'s address: said, not accepted');
  /* The repository's own line: as delivered, or with the shop's project
     written in place of YOUR-PROJECT-REF and nothing else changed. A
     pattern in place of the name (any Supabase project) would let anybody
     resize their pictures with this site's Netlify allowance: that stops
     the deploy, and the site stays as it was. */
  const ownToml = read(path.join(ROOT, 'netlify.toml'));
  const ownLine = (/^[ \t]*remote_images[ \t]*=.*$/m.exec(ownToml) || [''])[0].trim();
  const entries = ((toml) => {          // the addresses in the list, or null if it is not a plain list of them
    const m = /^[ \t]*remote_images[ \t]*=[ \t]*\[/m.exec(toml);
    if (!m) return null;
    const out = [];
    for (let i = m.index + m[0].length; ;) {
      while (i < toml.length && /[\s,]/.test(toml[i])) i++;
      if (toml[i] === ']') return out;
      if (toml[i] !== "'" && toml[i] !== '"') return null;
      const end = toml.indexOf(toml[i], i + 1);
      if (end < 0) return null;
      out.push(toml.slice(i + 1, end));
      i = end + 1;
    }
  })(ownToml);
  is(entries !== null && entries.length === 1 &&
     /^https:\/\/[A-Za-z0-9-]+\\\.supabase\\\.co\/storage\/v1\/object\/public\/product-images\/\.\*$/.test(entries[0]),
     'and the line, as delivered or with your project written in, allows one project\'s product photos only, never any Supabase project',
     (ownLine ? 'netlify.toml holds: ' + ownLine : 'netlify.toml has no remote_images line') +
       ' -- write it as HOW-TO-UPLOAD.txt (build 96) says, changing only YOUR-PROJECT-REF');

  /* --------------------- build 96: an older library copy left by an upload */
  console.log('\nAn older copy of a library, left in the repository by pasting a build over it (build 96)');
  freshSite();
  const OLD = path.join(SITE, 'assets', 'vendor', 'supabase-js-2.118.0.js');
  fs.writeFileSync(OLD, '/* supabase-js 2.118.0, as an earlier upload left it */\n');
  r = build();
  is(r.code === 0 && fs.existsSync(path.join(DIST, 'index.html')), 'the deploy goes ahead', r.out.trim().split('\n').slice(-4).join(' | '));
  is(!fs.existsSync(path.join(DIST, 'assets', 'vendor', 'supabase-js-2.118.0.js')) &&
     fs.readdirSync(path.join(DIST, 'assets', 'vendor')).some((n) => /^supabase-js-\d+\.\d+\.\d+\.js$/.test(n)),
     'the old copy is not published; the one the pages load is', fs.readdirSync(path.join(DIST, 'assets', 'vendor')).join(', '));
  is(/Not published: assets\/vendor\/supabase-js-2\.118\.0\.js, an older copy of a library left in the repository/.test(r.out),
     'and the log names it, and says to delete it when convenient', r.out.split('\n').filter((l) => /Not published/.test(l)).join(' | '));
  /* The same copy through the library check that runs before every deploy. */
  copy(path.join(ROOT, 'tests', 'dependencies.test.cjs'), path.join(SITE, 'tests', 'dependencies.test.cjs'));
  for (const n of ['package.json', 'package-lock.json']) copy(path.join(ROOT, 'tests', n), path.join(SITE, 'tests', n));
  copy(path.join(ROOT, '.github'), path.join(SITE, '.github'));
  let d = spawnSync(process.execPath, [path.join(SITE, 'tests', 'dependencies.test.cjs')], { cwd: SITE, encoding: 'utf8' });
  is(d.status === 0 && /an older copy left by an earlier upload \(assets\/vendor\/supabase-js-2\.118\.0\.js\) is named by no page/.test(d.stdout),
     'the library check passes over it, saying so (before build 96 it failed, and stopped the deploy)', (d.stdout || '').split('\n').filter((l) => /✗|older/.test(l)).join(' | '));
  fs.writeFileSync(path.join(SITE, 'index.html'), read(path.join(SITE, 'index.html')).replace('</body>', '<script src="assets/vendor/supabase-js-2.118.0.js"></script>\n</body>'));
  d = spawnSync(process.execPath, [path.join(SITE, 'tests', 'dependencies.test.cjs')], { cwd: SITE, encoding: 'utf8' });
  is(d.status !== 0 && /index\.html names assets\/vendor\/supabase-js-2\.118\.0\.js/.test(d.stdout),
     'but a page that loads the old copy is caught', (d.stdout || '').split('\n').filter((l) => /✗/.test(l)).join(' | '));

  /* ------------------------------------------------------- what goes out */
  console.log('\nOnly the website is published');
  freshSite();
  r = build();
  is(r.code === 0, 'a real config.js: the build finishes', r.out.trim().split('\n').slice(-6).join(' | '));
  const top = fs.readdirSync(DIST).sort();
  // Build 99: the customer app's offline page and its own manifest.
  const expected = ['.well-known', '_headers', 'admin.html', 'assets', 'config.js', 'customer-manifest.webmanifest',
                    'google0123456789abcdef.html', 'images', 'index.html', 'manifest.webmanifest', 'offline.html', 'sw.js'];
  is(JSON.stringify(top) === JSON.stringify(expected), 'dist/ holds the website and nothing else', top.join(' '));
  const all = walk(DIST);
  is(!all.some((f) => /\.(sql|md)$|^tools\/|^tests\/|^netlify|START-HERE|HOW-TO-UPLOAD|\.env$|notes-to-self/.test(f)),
     'no setup SQL, notes, tests, tools, function sources or stray files',
     all.filter((f) => /\.(sql|md)$|^tools\/|^tests\/|^netlify|\.env$|notes-to-self/.test(f)).join(' '));
  is(/Left out, as not part of the website: \.env, notes-to-self\.txt/.test(r.out),
     'the two stray files are named in the deploy log, so nothing is dropped silently', (r.out.match(/Left out.*/) || [''])[0]);
  is(/also published: \.well-known\//.test(r.out) && /also published: google0123456789abcdef\.html/.test(r.out),
     'an ownership file for Google and .well-known/ still go out, as before');
  is(!all.some((f) => /(^|\/)\.DS_Store$/.test(f)), 'system junk inside assets/ is not copied');

  /* An older copy of a library that an upload left in the repository
     (build 96: pasting never deletes, so supabase-js-2.118.0.js stays after
     2.120.0 arrives) is passed over by the build, by the rule of
     tools/build-site.cjs's vendorLeftovers(): a supabase-js or Leaflet copy
     that assets/vendor/README.txt does not list. Such a copy is not expected
     in dist/, and must not be there. Found by pasting build 96 over build 95
     before it was sent: without this, the deploy stopped here. */
  const LIBRARY_COPY = /^(supabase-js-\d+\.\d+\.\d+\.js|leaflet-\d+\.\d+\.\d+)$/;
  const listedLibs = (read(path.join(SITE, 'assets', 'vendor', 'README.txt')).match(/^ {2}\S+/gm) || [])
    .map((l) => l.trim().replace(/\/$/, ''));
  const leftovers = fs.readdirSync(path.join(SITE, 'assets', 'vendor')).filter((n) => LIBRARY_COPY.test(n) && listedLibs.indexOf(n) < 0);
  const isLeftover = (f) => leftovers.some((n) => f === 'assets/vendor/' + n || f.indexOf('assets/vendor/' + n + '/') === 0);
  const srcFiles = walk(path.join(SITE, 'assets')).filter((f) => !/(^|\/)\./.test(f)).map((f) => 'assets/' + f)
    .filter((f) => !isLeftover(f))
    .concat(walk(path.join(SITE, 'images')).map((f) => 'images/' + f))
    .concat(['config.js', 'sw.js', 'manifest.webmanifest', 'customer-manifest.webmanifest']);
  /* Build 99: sw.js goes out with its version written in (below), and is
     otherwise the file as it is in the folder. */
  const asPublished = (f, buf) => f === 'sw.js'
    ? Buffer.from(buf.toString('utf8').replace(/^const BUILD = '[0-9a-f]{10}';$/m, "const BUILD = 'dev';"), 'utf8') : buf;
  const same = srcFiles.filter((f) => fs.existsSync(path.join(DIST, f)) &&
    sha(asPublished(f, fs.readFileSync(path.join(DIST, f)))).equals(sha(fs.readFileSync(path.join(SITE, f)))));
  const leftOutToo = leftovers.filter((n) => fs.existsSync(path.join(DIST, 'assets', 'vendor', n)));
  is(same.length === srcFiles.length && leftOutToo.length === 0,
     'every file of assets/ and images/, config.js, sw.js (apart from its version line) and both manifests, byte for byte' +
       (leftovers.length ? ' (passed over, and not published: ' + leftovers.join(', ') + ', an older library copy left by an upload)' : ''),
     same.length + ' of ' + srcFiles.length + (leftOutToo.length ? '; published although passed over: ' + leftOutToo.join(', ') : ''));

  /* --------------------------------------------------------- fingerprints */
  console.log('\nScript and stylesheet addresses carry a fingerprint of the file');
  let stamps = 0, wrong = [];
  for (const page of ['index.html', 'admin.html', 'offline.html']) {
    const html = read(path.join(DIST, page));
    html.replace(/<(?:script|link)\b[^>]*?\s(?:src|href)="([^"]+)"/g, (all, v) => {
      if (!/^\/?assets\//.test(v)) return all;
      const m = /^(\/?assets\/[^?#]+)\?v=([0-9a-f]{10})$/.exec(v);
      if (!m) { wrong.push(page + ': ' + v); return all; }
      const want = sha(fs.readFileSync(path.join(DIST, m[1].replace(/^\//, '')))).toString('hex').slice(0, 10);
      if (want !== m[2]) wrong.push(page + ': ' + v + ' (file says ' + want + ')');
      stamps++;
      return all;
    });
  }
  // 60 since build 80: the shop page loads assets/progress.js (an order's steps).
  // 63 since build 90: the shop page loads assets/shopping.js, the admin
  // assets/admin/policies.js and assets/admin/questions.js.
  // 65 since build 91: the admin loads assets/admin/risk.js (Fraud & Risk) and
  // assets/admin/settings/risk.js (its settings).
  // 66 since build 92: the admin loads assets/admin/settings/backups.js.
  // 67 since build 95: the admin loads assets/admin/infra.js (Infrastructure Health).
  // 72 since build 99: both pages load assets/app-window.js, the shop
  // assets/shop-app.js, the admin assets/admin/settings/shop-app.js, and the
  // new offline page assets/offline.js.
  // 74 since build 102: the admin loads assets/admin/emails.js (the words of
  // every email) and assets/admin/settings/emails.js (Settings > Emails).
  is(stamps === 74 && wrong.length === 0, 'all 74 in the three pages, each matching its file', stamps + ' / ' + wrong.slice(0, 3).join(', '));
  is(/74 script and stylesheet addresses fingerprinted/.test(r.out), 'and the deploy log says how many');
  const unstamp = (s) => s.replace(/\?v=[0-9a-f]{10}"/g, '"');
  is(unstamp(read(path.join(DIST, 'index.html'))) === read(path.join(SITE, 'index.html')),
     'index.html: nothing else in the page is changed');
  is(unstamp(read(path.join(DIST, 'admin.html'))) === read(path.join(SITE, 'admin.html')),
     'admin.html: nothing else either');
  is(unstamp(read(path.join(DIST, 'offline.html'))) === read(path.join(SITE, 'offline.html')),
     'offline.html (build 99): nor there');

  /* -------------------------------------------- build 99: the worker's version */
  console.log('\nBuild 99: the worker carries the version of the shop\'s side of the website');
  const versionOf = () => (/^const BUILD = '([^']*)';$/m.exec(read(path.join(DIST, 'sw.js'))) || [])[1];
  const v1 = versionOf();
  is(/^[0-9a-f]{10}$/.test(v1 || ''), 'dist/sw.js names its version, ten characters of a fingerprint', v1);
  is(/const BUILD = 'dev';/.test(read(path.join(SITE, 'sw.js'))), 'the folder\'s own copy still says dev');
  const shopSide = walk(DIST).filter((f) => f !== 'sw.js' && f !== '_headers' && f !== 'admin.html' && f.indexOf('assets/admin/') !== 0).sort();
  const hv = crypto.createHash('sha256');
  for (const f of shopSide) { hv.update(f + '\0'); hv.update(fs.readFileSync(path.join(DIST, f))); hv.update('\0'); }
  is(hv.digest('hex').slice(0, 10) === v1, 'worked out from every file published for the shop\'s side (' + shopSide.length + ' files)');
  is(new RegExp('Worker: version ' + v1).test(r.out), 'and the deploy log says it');
  fs.appendFileSync(path.join(SITE, 'assets', 'admin', 'shell.js'), '\n/* an admin-only change */\n');
  r = build();
  is(r.code === 0 && versionOf() === v1, 'an upload that changes only the admin keeps the version: no customer is told of a new one', versionOf());
  fs.appendFileSync(path.join(SITE, 'assets', 'app.js'), '\n/* a change on the shop\'s side */\n');
  r = build();
  const v2 = versionOf();
  is(r.code === 0 && /^[0-9a-f]{10}$/.test(v2 || '') && v2 !== v1, 'a change on the shop\'s side gives a new one', v1 + ' -> ' + v2);
  fs.writeFileSync(path.join(SITE, 'sw.js'), read(path.join(SITE, 'sw.js')).replace(/^const BUILD = 'dev';$/m, '// no version line'));
  r = build();
  is(r.code === 0 && read(path.join(DIST, 'sw.js')) === read(path.join(SITE, 'sw.js')) && /has no version line/.test(r.out),
     'a worker without the line (build 98\'s, put back) is published as it is, and the log says so', r.out.trim().split('\n').slice(-4).join(' | '));

  /* Build 99: the way back for a day when the worker itself is at fault
     (RECOVERY.md, case 11). The checks go on testing the folder's sw.js;
     only what is published changes. */
  console.log('\nBuild 99: the way back, build 98\'s worker published in place of sw.js (VBP_WORKER = 98)');
  freshSite();
  const SW98_FILE = path.join(ROOT, 'tests', 'sw-build98.js');
  copy(SW98_FILE, path.join(SITE, 'tests', 'sw-build98.js'));
  r = build({ VBP_WORKER: '98' });
  is(r.code === 0 && sha(fs.readFileSync(path.join(DIST, 'sw.js'))).equals(sha(fs.readFileSync(SW98_FILE))) &&
     /^const BUILD = 'dev';$/m.test(read(path.join(SITE, 'sw.js'))),
     'VBP_WORKER = 98: build 98\'s worker is published, byte for byte, and the folder\'s own sw.js is left as it is',
     r.out.trim().split('\n').slice(-3).join(' | '));
  is(/! Worker: build 98's, put back \(VBP_WORKER = 98\)\. .*Delete VBP_WORKER/.test(r.out), 'and the log says so, with how to end it');
  fs.appendFileSync(path.join(SITE, 'tests', 'sw-build98.js'), '\n// changed\n');
  r = build({ VBP_WORKER: '98' });
  is(r.code === 1 && /BUILD STOPPED: VBP_WORKER = 98, but tests\/sw-build98\.js is not build 98's worker/.test(r.out),
     'a changed copy is never published as build 98\'s worker: the deploy stops', r.out.trim().split('\n').slice(0, 3).join(' | '));
  fs.unlinkSync(path.join(SITE, 'tests', 'sw-build98.js'));
  r = build({ VBP_WORKER: '98' });
  is(r.code === 1 && /tests\/sw-build98\.js is missing/.test(r.out), 'and nor is a missing one taken for it', r.out.trim().split('\n').slice(0, 3).join(' | '));
  r = build({ VBP_WORKER: 'yes' });
  is(r.code === 0 && /! VBP_WORKER = yes is not understood/.test(r.out) && /^const BUILD = '[0-9a-f]{10}';$/m.test(read(path.join(DIST, 'sw.js'))),
     'a word it does not understand: the folder\'s worker is published, with its version, and a ! says so');
  freshSite();
  r = build();
  is(/<script src="\/config\.js"><\/script>/.test(read(path.join(DIST, 'index.html'))),
     'config.js is left as it is: it is never stored, so it needs no fingerprint');

  /* ------------------------------------------------------------- policy */
  console.log('\nThe security policy');
  const headers = read(path.join(DIST, '_headers'));
  const policy = policyOf(headers);
  is(/^\/\*\n  Content-Security-Policy-Report-Only: /m.test(headers), 'dist/_headers sets it for every address, as report-only');
  /* Build 88: beside it, the scripts part of the same policy, enforced
     (tools/build-site.cjs, step 7), and nothing else. */
  const set = headers.split('\n').filter((l) => /^\s+\S+:/.test(l)).map((l) => l.trim().split(':')[0]);
  is(set.length === 2 && set[0] === 'Content-Security-Policy-Report-Only' && set[1] === 'Content-Security-Policy',
     'and sets nothing else but the scripts part, enforced, so nothing doubles up with netlify.toml', set.join(', '));
  const want = inlineHashes(read(path.join(SITE, 'index.html'))).concat(inlineHashes(read(path.join(SITE, 'admin.html'))));
  const scripts = directive(policy, 'script-src') || [];
  is(want.length === 6 && want.every((h) => scripts.indexOf(h) > -1),
     'index.html\'s six inline scripts are each allowed by their exact contents', want.length + ' found');
  is(inlineHashes(read(path.join(SITE, 'admin.html'))).length === 0, 'admin.html has none left to allow');
  is(scripts.indexOf("'unsafe-inline'") < 0 && scripts.indexOf("'unsafe-eval'") < 0 && policy.indexOf('unsafe-eval') < 0,
     'no script may be written into a page, and no text run as code', scripts.join(' '));
  /* Build 88: the one other place a script may come from is Lenco's card
     window, live and sandbox. The libraries are still this site's own. */
  const away = scripts.filter((s) => /^https?:/.test(s));
  is(away.length === 2 && away.indexOf('https://pay.lenco.co') > -1 && away.indexOf('https://pay.sandbox.lenco.co') > -1,
     'and no script comes from another site but Lenco\'s card window: the libraries are this site\'s own', away.join(' '));
  const connect = directive(policy, 'connect-src') || [];
  is(connect.indexOf('https://abcdefghijklmnop.supabase.co') > -1 && connect.indexOf('wss://abcdefghijklmnop.supabase.co') > -1,
     'data goes only to this shop\'s own Supabase (taken from config.js), and its live updates', connect.join(' '));
  is(!/\*\.supabase\.co/.test(policy), 'not to every Supabase project there is');
  is((directive(policy, 'frame-ancestors') || []).join() === "'none'" && (directive(policy, 'object-src') || []).join() === "'none'",
     'no framing, no plugins');
  is((directive(policy, 'report-uri') || []).join() === '/.netlify/functions/csp-report', 'reports go to the csp-report function');

  /* ------------------------------------------------------------ settings */
  console.log('\nRun again, and with the reports switched off');
  const before = walk(DIST).map((f) => f + ':' + sha(fs.readFileSync(path.join(DIST, f))).toString('hex')).join('\n');
  r = build();
  const after = walk(DIST).map((f) => f + ':' + sha(fs.readFileSync(path.join(DIST, f))).toString('hex')).join('\n');
  is(r.code === 0 && before === after, 'a second run makes exactly the same dist/');
  r = build({ CSP_REPORTS: 'off' });
  is(r.code === 0 && !/report-uri/.test(read(path.join(DIST, '_headers'))) && /reports switched off/.test(r.out),
     'CSP_REPORTS = off: the policy stays, the reports stop');

  /* ------------------------------------------------- build 94: step 9 */
  console.log('\nBuild 94: the whole policy enforced, once Netlify says so (CSP_ENFORCE)');
  const named = (h) => h.split('\n').filter((l) => /^\s+\S+:/.test(l)).map((l) => l.trim().split(':')[0]);
  const valueOf = (h, n) => ((new RegExp('^\\s+' + n + ':\\s*(.+)$', 'm')).exec(h) || [])[1] || '';
  r = build();
  const whole = valueOf(read(path.join(DIST, '_headers')), 'Content-Security-Policy-Report-Only');
  r = build({ CSP_ENFORCE: 'on' });
  let h94 = read(path.join(DIST, '_headers'));
  is(r.code === 0 && named(h94).join() === 'Content-Security-Policy',
     'CSP_ENFORCE = on: one header, Content-Security-Policy, and no report-only line any more', named(h94).join(', '));
  is(valueOf(h94, 'Content-Security-Policy') === whole && /default-src 'self'/.test(whole) && /report-uri \/\.netlify\/functions\/csp-report$/.test(whole),
     'it is the whole policy, word for word as the report-only one was, reports and all');
  is(r.out.indexOf('Node: ' + process.version + '. Admin > Infrastructure Health shows the version the functions run on.') > -1,
     'build 98: the deploy log names the version of Node it ran on', r.out.split('\n').filter((l) => /Node:/.test(l)).join(' | '));
  is(build({ NODE_VERSION: '22' }).out.indexOf('Node: ' + process.version + ' (NODE_VERSION = 22).') > -1,
     'and the NODE_VERSION Netlify holds, when it holds one');
  is(/Security policy: ENFORCED, the whole of it \(CSP_ENFORCE\)/.test(r.out) && /delete CSP_ENFORCE in Netlify and deploy again/.test(r.out),
     'and the log says so, and how to go back', r.out.split('\n').filter((l) => /policy|CSP/.test(l)).join(' | '));
  const misread = ['yes', 'TRUE', '1', 'all', 'enforce', ' On '].filter((word) => {
    build({ CSP_ENFORCE: word });
    return named(read(path.join(DIST, '_headers'))).join() !== 'Content-Security-Policy';
  });
  is(misread.length === 0, 'yes, true, 1, all, enforce and " On " are understood the same', misread.join(', '));
  r = build({ CSP_ENFORCE: 'maybe' });
  h94 = read(path.join(DIST, '_headers'));
  is(r.code === 0 && named(h94).join() === 'Content-Security-Policy-Report-Only,Content-Security-Policy' &&
     /! CSP_ENFORCE = maybe is not understood/.test(r.out), 'a word it does not understand: nothing changes, and a ! says so',
     named(h94).join(', '));
  r = build({ CSP_ENFORCE: 'off' });
  is(r.code === 0 && named(read(path.join(DIST, '_headers'))).join() === 'Content-Security-Policy-Report-Only,Content-Security-Policy' &&
     !/not understood/.test(r.out), 'off: as before, without a warning');
  r = build({ CSP_ENFORCE: 'on', CSP_SCRIPTS: 'report' });
  h94 = read(path.join(DIST, '_headers'));
  is(r.code === 0 && named(h94).join() === 'Content-Security-Policy-Report-Only' &&
     /CSP_SCRIPTS = report outranks it: everything is report-only/.test(r.out),
     'CSP_SCRIPTS = report outranks it: everything back to report-only, the way furthest back', named(h94).join(', '));
  r = build({ CSP_ENFORCE: 'on', CSP_REPORTS: 'off' });
  h94 = read(path.join(DIST, '_headers'));
  is(r.code === 0 && named(h94).join() === 'Content-Security-Policy' && !/report-uri/.test(h94), 'enforced with the reports off: no reports, still enforced');

  /* ------------------------------------------------ build 94: step 10 */
  console.log('\nBuild 94: HSTS for the preload list, only when Netlify says so (HSTS_PRELOAD)');
  r = build();
  is(named(read(path.join(DIST, '_headers'))).indexOf('Strict-Transport-Security') < 0, 'not set: no HSTS here; Netlify\'s own is left alone');
  r = build({ HSTS_PRELOAD: 'on' });
  h94 = read(path.join(DIST, '_headers'));
  is(r.code === 0 && valueOf(h94, 'Strict-Transport-Security') === 'max-age=63072000; includeSubDomains; preload' &&
     named(h94).filter((n) => n === 'Strict-Transport-Security').length === 1,
     'HSTS_PRELOAD = on: one header, two years, every subdomain, preload', named(h94).join(', '));
  is(/Run tools\/live-check\.cjs: it says whether exactly one header arrives/.test(r.out), 'and the log says to run the live check');
  r = build({ HSTS_PRELOAD: 'please' });
  is(r.code === 0 && !/Strict-Transport-Security/.test(read(path.join(DIST, '_headers'))) && /! HSTS_PRELOAD = please is not understood/.test(r.out),
     'a word it does not understand: no header, and a ! says so');
  r = build();

  /* ------------------------------------------------------------- windows */
  console.log('\nA copy saved on Windows');
  const lf = read(path.join(SITE, 'index.html'));
  fs.writeFileSync(path.join(SITE, 'index.html'), lf.replace(/\n/g, '\r\n'));
  r = build();
  const crlf = directive(policyOf(read(path.join(DIST, '_headers'))), 'script-src') || [];
  is(r.code === 0 && want.every((h) => crlf.indexOf(h) > -1),
     'line endings of \\r\\n give the same allowances, as a browser reads them as \\n');
  fs.writeFileSync(path.join(SITE, 'index.html'), lf);

  /* -------------------------------------------------------- left behind */
  console.log('\nA page that points at something the build did not publish');
  fs.writeFileSync(path.join(SITE, 'extra.js'), 'window.x = 1;');
  fs.writeFileSync(path.join(SITE, 'index.html'), lf.replace('</body>', '<script src="/extra.js"></script>\n</body>'));
  r = build();
  is(r.code === 1 && /extra\.js, which this build did not\s+publish/.test(r.out), 'a file left out of the list: stops, naming it',
     r.out.trim().split('\n')[1]);
  fs.writeFileSync(path.join(SITE, 'index.html'), lf.replace('</body>', '<script src="/assets/gone.js"></script>\n</body>'));
  r = build();
  is(r.code === 0 && /points at \/assets\/gone\.js, which does not exist/.test(r.out),
     'a file that exists nowhere: published, with a warning (an old mistake, not a new one)');
  fs.writeFileSync(path.join(SITE, 'index.html'), lf.replace('<button class="to-top"', '<button onclick="go()" class="to-top"'));
  r = build();
  is(r.code === 0 && /on…= handler written into a <button>/.test(r.out), 'an onclick= in the page: a warning, since the policy would block it');
  fs.writeFileSync(path.join(SITE, 'index.html'), lf);
  fs.unlinkSync(path.join(SITE, 'extra.js'));

  /* --------------------------------------------------------- the outputs */
  console.log('\nWhere it may write');
  r = build({}, ['--out', SITE]);
  is(r.code === 1 && !fs.existsSync(path.join(SITE, 'dist', 'nothing')) && fs.existsSync(path.join(SITE, 'index.html')),
     'never into the website folder itself');
  r = build({}, ['--out', TMP]);
  is(r.code === 1 && fs.existsSync(path.join(SITE, 'index.html')), 'nor into a folder that holds it');
  r = build({}, ['--out', path.join(TMP, 'public')]);
  is(r.code === 1 && /has to be called dist/.test(r.out), 'and only into a folder called dist');

  const local = path.join(TMP, 'local', 'dist');
  fs.writeFileSync(path.join(SITE, 'config.js'), "window.VBP_CONFIG = { SUPABASE_URL: 'http://127.0.0.1:54321', SUPABASE_ANON_KEY: 'k' };");
  r = build({}, ['--out', local]);
  const lc = directive(policyOf(read(path.join(local, '_headers'))), 'connect-src') || [];
  is(r.code === 0 && lc.indexOf('ws://127.0.0.1:54321') > -1, 'a local Supabase (http) gets ws:, not wss:', lc.join(' '));

  /* ------------------------------------------------------- netlify.toml */
  console.log('\nnetlify.toml');
  const toml = read(path.join(ROOT, 'netlify.toml'));
  const buildBlock = /\n\[build\]\n([\s\S]*?)\n\[/.exec(toml);
  is(buildBlock && /^\s*command\s*=\s*"node tools\/build-site\.cjs"\s*$/m.test(buildBlock[1]) &&
     /^\s*publish\s*=\s*"dist"\s*$/m.test(buildBlock[1]), 'Netlify runs the build and publishes dist/');
  const included = (/included_files\s*=\s*\[([^\]]*)\]/.exec(toml) || [])[1] || '';
  is(/"config\.js"/.test(included) && /"assets\/formats\.js"/.test(included), 'the functions still take config.js and formats.js with them');
  is(/"assets\/version\.js"/.test(included), 'and assets/version.js, for the health check (build 84)');
  is(/"assets\/admin\/emails\.js"/.test(included), 'and assets/admin/emails.js, the words of every email (build 102)');

  /* Build 98: the version of Node, written down, and the same as the checks'. */
  const envBlock = /\n\[build\.environment\]\n([\s\S]*?)(\n\[|$)/.exec(toml);
  const nodeSet = envBlock && /^\s*NODE_VERSION\s*=\s*"(\d+)"\s*$/m.exec(envBlock[1]);
  is(!!nodeSet && nodeSet[1] === '22', 'build 98: netlify.toml names the version of Node the site is built on: 22, as before (build 97\'s deploy log)',
     envBlock ? envBlock[1].trim() : 'no [build.environment]');
  const testsYml = read(path.join(ROOT, '.github', 'workflows', 'tests.yml'));
  const checksOn = (testsYml.match(/^\s*node-version:\s*['"]?(\d+)/gm) || []).map((l) => /(\d+)/.exec(l)[1]);
  is(checksOn.length === 3 && checksOn.every((v) => nodeSet && v === nodeSet[1]),
     'the same version each of the checks on GitHub runs on (tests.yml: ' + checksOn.join(', ') + ')', checksOn.join(', '));

  /* Each [[headers]] block: the address it is for, and the headers it sets. */
  const rules = toml.split(/\n\[\[headers\]\]\n/).slice(1).map((b) => ({
    for: (/^\s*for\s*=\s*"([^"]+)"/m.exec(b) || [])[1],
    names: (b.split(/\n\[\[|\n# /)[0].match(/^\s{4}([A-Za-z-]+)\s*=/gm) || []).map((s) => s.trim().replace(/\s*=$/, '').toLowerCase()),
  }));
  const star = rules.filter((x) => x.for === '/*')[0];
  is(star && ['x-content-type-options', 'x-frame-options', 'referrer-policy', 'permissions-policy'].every((h) => star.names.indexOf(h) > -1),
     'the four safety headers are set on every address', star ? star.names.join(', ') : 'no /* rule');
  is(/X-Content-Type-Options = "nosniff"/.test(toml) && /X-Frame-Options = "DENY"/.test(toml),
     'nosniff, and no framing');
  is(/Permissions-Policy = "camera=\(\), microphone=\(\), geolocation=\(\), payment=\(\), usb=\(\)"/.test(toml),
     'camera, microphone, location, payment sheet and USB refused (the site uses none of them)');
  const twice = [];
  rules.forEach((a, i) => rules.forEach((b, j) => {
    if (j <= i) return;
    const overlap = a.for === b.for || a.for === '/*' || b.for === '/*';
    if (overlap) a.names.forEach((n) => { if (b.names.indexOf(n) > -1) twice.push(n + ' (' + a.for + ', ' + b.for + ')'); });
  }));
  is(twice.length === 0, 'no header is set by two rules that match the same address', twice.join('; '));
  is(star && star.names.indexOf('content-security-policy-report-only') < 0 && star.names.indexOf('content-security-policy') < 0 &&
     star.names.indexOf('strict-transport-security') < 0,
     'nor in both netlify.toml and dist/_headers (the policy is only in _headers), and Netlify\'s own HSTS is left alone');
} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
}

console.log(failures ? '\n  ✗ ' + failures + ' of ' + checks + ' checks FAILED' : '\n  what Netlify publishes: all ' + checks + ' checks passed');
process.exit(failures ? 1 : 0);
