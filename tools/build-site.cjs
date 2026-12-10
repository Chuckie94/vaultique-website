/* =====================================================================
   Vaultique Boutique Point — putting the website together for Netlify
   ---------------------------------------------------------------------
   Netlify runs this on every deploy, before it publishes anything
   (netlify.toml, [build]). Nobody has to run it by hand.

   WHAT IT DOES

     1. COPIES THE WEBSITE, AND ONLY THE WEBSITE, INTO dist/. Netlify
        publishes dist/ and nothing else. Until build 75 it published the
        whole folder, so every setup file, note and test could be read by
        anybody who asked for it by name, unless netlify.toml had a rule
        for it, and 33 files had none. A file that is not on the list
        below cannot be handed out now, whatever it is called and however
        it got into the repository.

     2. REFUSES TO PUBLISH WITHOUT A REAL config.js. A site deployed
        without it, or with the example's placeholders still in it, opens
        to an empty shop. A deploy that stops here leaves the site that was
        already live exactly as it was.

     3. PUTS A FINGERPRINT ON EVERY SCRIPT AND STYLESHEET ADDRESS in the
        two pages: /assets/app.js becomes /assets/app.js?v=3f9c2a1b7e. The
        fingerprint is taken from the file itself, so it changes when the
        file does and not otherwise. A browser keeps its copy of a file for
        an hour (netlify.toml), and until now it could go on using an old
        one for that long after a deploy, beside the new page. A changed
        file now has a new address and is fetched at once; an unchanged one
        keeps its address and its stored copy.

     4. WRITES THE CONTENT SECURITY POLICY (dist/_headers). It names the
        places the pages may load scripts, pictures and data from. The
        Supabase address comes from config.js, and the six small scripts
        written into index.html are allowed by their exact contents, so an
        edited one is noticed. In this build the policy is REPORT-ONLY: the
        browser blocks nothing, and tells netlify/functions/csp-report.js
        what it would have blocked. That record is what decides when the
        policy is switched on.

     5. REFUSES TO PUBLISH WHILE NETLIFY STILL HOLDS POS_SUPABASE_KEY, the
        business platform's SECRET key (build 77, W-24). Nothing in the
        website uses it any more: the products and the rewards are read
        only through the platform's doors. A shop whose doors are not
        working yet must not lose its catalogue to an upload, so the
        deploy stops here, the site that was live stays live, and the
        log says what to check before deleting the key.

     6. REFUSES TO PUBLISH A BUILD WHOSE OWN CHECKS FAIL (build 84). Until
        now GitHub ran the checks and Netlify published whatever was
        uploaded, pass or fail. The node checks (tests/run-tests.js node:
        the server jobs and this step; under a minute; nothing to install)
        now run here first, before anything is copied. One failure and the
        deploy stops, and the site that was live stays live. The browser
        and database checks need Chromium and PostgreSQL, which Netlify's
        build machine does not have: they stay on GitHub.

        The checks run with none of Netlify's settings. They never need a
        real key, and a check that saw the shop's service key or
        Flutterwave's could reach the real shop with it. Each check makes
        its own stand-ins, as on GitHub.

        Netlify environment variable, for a day when a check is wrong
        rather than the website:
          VBP_DEPLOY_GATE = paused   publish without running them. Never
                                     quietly: the log says so first and
                                     last, and the health check
                                     (/.netlify/functions/health) says so
                                     to anybody who asks, until the
                                     setting is deleted.

     7. BUILD 88 · ENFORCES THE SCRIPTS PART OF THE POLICY. The whole policy
        stays report-only, as in step 4, and beside it the part that decides
        which scripts may run (script-src, with object-src, base-uri and
        frame-ancestors) is enforced: a script from anywhere not on the list
        (this site, the inline scripts by their contents, and Lenco's card
        window at pay.lenco.co) is blocked by the browser, on the checkout as
        everywhere. tests/csp.browser.cjs walks the shop and the admin with
        the whole policy enforced, so the scripts part breaks nothing today.

          CSP_SCRIPTS = report   back to report-only for scripts too, for a
                                 day when something the reports did not see
                                 is blocked. The health check says so.
                                 It also outranks CSP_ENFORCE (step 9).

     8. BUILD 88 · REFUSES TO PUBLISH A SECRET, OR A CARD FIELD. Every file
        about to be published is read before anything goes out:
          - no secret key: the value of any secret Netlify holds (the
            service key, Flutterwave's and Lenco's secret keys and webhook
            hash, the platform's keys), and nothing shaped like one (a
            Flutterwave secret key, a Supabase key whose role is
            service_role, and from build 95 Supabase's newer secret key,
            sb_secret_…). Public keys are public, and may be there.
          - no card field: no box for a card number, expiry or security
            code. Cards are typed only into the gateway's own window or page.
        Either found, and the deploy stops, naming the file, never the key.

     9. BUILD 94 · ENFORCES THE WHOLE POLICY, WHEN NETLIFY SAYS SO. Until
        then everything stays as in steps 4 and 7. Admin > Settings >
        Security shows the week of reports (kept by csp-report.js) and says
        when a whole week has been clean, Lenco's card window included.
        Then, in Netlify:
          CSP_ENFORCE = on   the whole policy is sent as Content-Security-
                             Policy, enforced, with its reports; there is no
                             report-only line any more. Takes effect at the
                             next deploy.
        Back, if anything breaks: delete CSP_ENFORCE and deploy again (or,
        if that is not enough, set CSP_SCRIPTS = report, which puts
        everything back to report-only, scripts included). A value it does not understand
        changes nothing, and the log says so.

    10. BUILD 94 · HSTS FOR THE PRELOAD LIST, ONLY WHEN NETLIFY SAYS SO.
        Netlify sends its own Strict-Transport-Security on a site with
        HTTPS: a year, for the address itself. That is enough, and
        tools/live-check.cjs (section 10) measures it. The browsers'
        preload list asks for more (includeSubDomains and preload), and
        binds every subdomain of the shop's domain to HTTPS, for good:
          HSTS_PRELOAD = on   adds Strict-Transport-Security: max-age=
                              63072000; includeSubDomains; preload here.
        Then run the live check: it says whether exactly one header
        arrives and whether the domain is ready. Others have reported that
        Netlify can send its own beside this one, and that its redirect
        between the bare domain and www keeps its own; the live check sees
        both. Back: delete HSTS_PRELOAD and deploy again (browsers that saw
        it keep to HTTPS until its max-age runs out). SETUP.md, "HSTS".

    11. BUILD 98 · REFUSES TO PUBLISH A FUNCTION THAT DOES NOT CHECK ITS
        CALLERS AS CALLERS.md SAYS. CALLERS.md lists each function in
        netlify/functions/ once, with who may call it and the code that
        checks. The deploy stops, publishing nothing, if a function is not
        on it, does not contain each check listed for it, or is scheduled
        other than as listed (tools/callers.cjs; tests/callers.test.cjs
        also calls each function that needs a sign-in, a signature or a key
        without one). It reads files only, so VBP_DEPLOY_GATE does not pause
        it. A copy of the site built by one of the checks (VBP_IN_GATE) is
        not a deploy, and skips it, as it skips step 6.

    12. BUILD 99 · GIVES THE WORKER ITS VERSION, AND PUBLISHES THE CUSTOMER
        APP'S FILES. dist/sw.js gets a version worked out from every file
        published for the shop's side (the folder's own copy says 'dev'),
        so the customer app's offline stores change with every upload that
        changes one of them, and the worker empties the old ones when it
        takes over. offline.html (the page the app shows with no network)
        is prepared like the other two pages, and
        customer-manifest.webmanifest is published beside
        manifest.webmanifest. A worker without the line keeps nothing, and
        the log says so.

        Netlify environment variable, for a day when the customer app's
        worker itself is at fault (RECOVERY.md, case 11):
          VBP_WORKER = 98   publish build 98's worker in place of sw.js. It
                            is kept in tests/sw-build98.js and published
                            only if its SHA-256 is that of build 98's
                            sw.js; otherwise the deploy stops. It keeps
                            nothing and answers no request, so the customer
                            app's copies are no longer used. Never quietly:
                            every deploy's log says so until the setting is
                            deleted. The checks still test the folder's
                            own sw.js.

   It changes nothing outside dist/, reads nothing from the internet, and
   needs nothing installed but Node itself. From build 98 the deploy log
   names the version of Node it ran on ("Node: v22.12.0"); Admin >
   Infrastructure Health shows the one the functions run on.

   By hand, from the website folder:   node tools/build-site.cjs
   The tests point it elsewhere:       --root <folder> --out <folder>/dist
   (and then the checks of step 6 run only when asked: --gate)

   Netlify environment variable, optional:
     CSP_REPORTS = off   stop the reports (the policy itself stays). For
                         if the csp-report function is ever called more
                         often than is worth paying for.
   ===================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');
const { spawnSync } = require('child_process');

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i > -1 && process.argv[i + 1] ? path.resolve(process.argv[i + 1]) : fallback;
}

const ROOT = arg('--root', path.resolve(__dirname, '..'));
const OUT = arg('--out', path.join(ROOT, 'dist'));
/* Step 6 runs for the real website (no --root: Netlify, or by hand), and
   for a copy only when a check asks for it with --gate. */
const GATE = process.argv.indexOf('--root') < 0 || process.argv.indexOf('--gate') > -1;

/* THE WEBSITE. Nothing else is published. A new page or a new top-level
   folder has to be added here, and the build says so (see "left out"
   below) rather than leaving it to be found missing on the live site. */
const PAGES = ['index.html', 'admin.html', 'offline.html'];   // build 99: the customer app's offline page
const FILES = PAGES.concat(['config.js', 'sw.js', 'manifest.webmanifest',
  'customer-manifest.webmanifest']);                              // build 99: the customer app's details
const FOLDERS = ['assets', 'images'];

/* Files another service sometimes asks a shop to put at the top of its
   website, to prove the shop owns it: Google, Bing and Yandex, and the
   .well-known folder that Apple Pay and others read. None of them ships
   with this folder. If one has been added to the repository, it goes out
   exactly as it did before. */
const EXTRA_FILES = [/^google[0-9a-f]{16}\.html$/, /^BingSiteAuth\.xml$/, /^yandex_[0-9a-f]{16}\.html$/];
const EXTRA_FOLDERS = ['.well-known'];

/* What the folder carries that is not the website. Anything at the top of
   the repository that is neither the website nor on this list is named in
   the deploy log, so that a file somebody meant to publish is not silently
   dropped. */
const NOT_SITE = [/^supabase-.*\.sql$/i, /\.md$/i, /^START-HERE\.txt$/, /^HOW-TO-UPLOAD\.txt$/,
  /^netlify\.toml$/, /^\.gitignore$/, /^\.gitattributes$/, /^\.git$/, /^\.github$/, /^\.netlify$/,
  /^netlify$/, /^tests$/, /^tools$/, /^dist$/, /^node_modules$/,
  /^\.DS_Store$/, /^Thumbs\.db$/i, /^desktop\.ini$/i];

/* Never copied from inside assets/ or images/ either. */
const JUNK = /^(\.|Thumbs\.db$|desktop\.ini$)/i;

/* The places the pages reach that are not this site and not its Supabase.
   Every one is in use today:
     fonts        the shop's typefaces (index.html, admin.html) and
                  Settings > Branding's choices (assets/theme.js)
     nominatim    Settings > General finding the shop's address on the map
                  (assets/admin/settings/general.js)
     google maps  the map in the visit panel (index.html, assets/app.js)
   Pictures and videos may come from any https address, because product
   photos can be hosted anywhere the business platform keeps them. A
   picture cannot run code; scripts and data are the parts kept tight. */
const POLICY = {
  'default-src': ["'self'"],
  'script-src': ["'self'"],                       // + the inline scripts' hashes
  'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
  'font-src': ["'self'", 'https://fonts.gstatic.com'],
  'img-src': ["'self'", 'data:', 'blob:', 'https:'],
  'media-src': ["'self'", 'data:', 'blob:', 'https:'],
  'connect-src': ["'self'", 'https://nominatim.openstreetmap.org'],  // + Supabase
  'frame-src': ['https://www.google.com', 'https://maps.google.com'],
  // build 88 · Lenco's card window: its script, and the window it opens
  // (https://pay.lenco.co/js/v1/inline.js and the sandbox's).
  'worker-src': ["'self'"],
  'manifest-src': ["'self'"],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'form-action': ["'self'"],
  'frame-ancestors': ["'none'"],
};
const LENCO_ORIGINS = ['https://pay.lenco.co', 'https://pay.sandbox.lenco.co'];
POLICY['frame-src'] = POLICY['frame-src'].concat(LENCO_ORIGINS);
const REPORT_TO = '/.netlify/functions/csp-report';

/* BUILD 88 · step 8: what must never be published. The names of the
   secrets Netlify may hold; their values are looked for in every file. */
const SECRET_NAMES = ['SUPABASE_SERVICE_ROLE_KEY', 'WEB_SUPABASE_SERVICE_KEY', 'FLW_SECRET_KEY_LIVE', 'FLW_SECRET_KEY_TEST',
  'LENCO_SECRET_KEY_LIVE', 'LENCO_SECRET_KEY_TEST', 'POS_REWARDS_KEY', 'POS_SUPABASE_KEY', 'VBP_WEB_ORDERS_KEY',
  'SUPABASE_SECRET_KEY'];   // build 95 (D12): Supabase's newer secret key
/* A phrase the shop chose itself, which could be an ordinary word on a page
   (the shop's own name, say): found, it is named in the log, not a stop. */
const SECRET_PHRASES = ['FLW_WEBHOOK_HASH'];
const TEXT_FILE = /\.(html?|js|cjs|mjs|css|json|webmanifest|txt|svg|xml|map)$/i;

let warnings = 0;
const say = (m) => console.log('  ' + m);
const warn = (m) => { warnings++; console.log('  ! ' + m); };
function stop(m) {
  console.log('\nBUILD STOPPED: ' + m + '\n\nNothing was published. The site that was live before this deploy is still live.\n');
  process.exit(1);
}

/* ---------------------------------------------------------------- config */

/* config.js is read twice, because it is read two ways on the live site.
   The pages run it, so it is run here too, in an empty sandbox that can
   reach nothing. The functions read it as text (netlify/functions/
   _seo-data.js), so that reading is tried as well: where only the pages
   can read it, the deploy goes ahead, and the log says what the functions
   will be missing. */
function readConfig() {
  const file = path.join(ROOT, 'config.js');
  if (!fs.existsSync(file)) {
    stop('config.js is not in the repository.\n' +
         'It holds the shop\'s Supabase address and public key (SETUP.md, step 4), and\n' +
         'every build leaves it out of the zip on purpose so that yours is never\n' +
         'overwritten. Put your config.js back at the top of the repository, beside\n' +
         'index.html, and deploy again.');
  }
  const src = fs.readFileSync(file, 'utf8');

  let ran = null;
  try {
    const box = { window: {} };
    vm.runInNewContext(src, box, { timeout: 1000 });
    ran = box.window.VBP_CONFIG || null;
  } catch (e) { ran = null; }
  const text = (name) => {
    const m = new RegExp('(?:^|[^\\w])' + name + '\\s*:\\s*[\'"]([^\'"]+)[\'"]', 'm').exec(src);
    return m ? m[1] : '';
  };
  const asText = { url: text('SUPABASE_URL'), key: text('SUPABASE_ANON_KEY') };
  const pick = (v, fallback) => (typeof v === 'string' && v.trim() ? v.trim() : fallback);
  const url = pick(ran && ran.SUPABASE_URL, asText.url);
  const key = pick(ran && ran.SUPABASE_ANON_KEY, asText.key);

  if (!url || !key) {
    stop('config.js has no ' + (!url ? 'SUPABASE_URL' : 'SUPABASE_ANON_KEY') + ' in it.\n' +
         'Compare it with the example in SETUP.md, step 4.');
  }
  if (/YOUR-PROJECT/i.test(url) || /^your-anon-public-key$/i.test(key)) {
    stop('config.js still has the example\'s placeholders in it, not your project\'s\n' +
         'address and key. SETUP.md, step 4, says where to copy them from.');
  }
  let u;
  try { u = new URL(url); } catch (e) { u = null; }
  if (!u || !/^https?:$/.test(u.protocol)) {
    stop('config.js\'s SUPABASE_URL is not a web address: "' + url + '".');
  }
  if ((!asText.url || !asText.key) && !(process.env.WEB_SUPABASE_URL && process.env.WEB_SUPABASE_ANON_KEY)) {
    warn('config.js works for the pages, but the functions cannot read it: they look for\n' +
         '    SUPABASE_URL: \'…\' and SUPABASE_ANON_KEY: \'…\' written as in SETUP.md, step 4.\n' +
         '    Until it is written that way, robots.txt, the sitemap and the admin\'s email go without.');
  }
  return {
    origin: u.origin,
    socket: (u.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + u.host,  // Realtime
  };
}

/* ------------------------------------- BUILD 96 · netlify.toml's [images] line */

/* Settings > Shopping > "Photos at the size the shop shows them" sends the
   shop's photos through Netlify's image service, which fetches only from
   the addresses netlify.toml's [images] line names. That line has to name
   this website's own Supabase project, the one in config.js: anything
   else, and every photo is shown at full size, as before. Said here, in
   the deploy log, never a stop: the setting is off until it is switched on. */
function checkImagesLine(origin) {
  let toml = '';
  try { toml = fs.readFileSync(path.join(ROOT, 'netlify.toml'), 'utf8'); } catch (e) { return 'no netlify.toml'; }
  const m = /^\s*remote_images\s*=\s*\[([^\]]*)\]/m.exec(toml);
  let host = '';
  try { host = new URL(origin).host; } catch (e) { host = ''; }
  const want = 'https://' + host.replace(/\./g, '\\.') + '/storage/v1/object/public/';
  if (m && host && m[1].indexOf(want) > -1) {
    say('photos at the size shown: netlify.toml\'s [images] line names this website\'s Supabase (' + host + ')');
    return 'names this project';
  }
  say('photos at the size shown (Settings > Shopping): netlify.toml\'s [images] line does not name ' +
      (host || 'this website\'s Supabase') + ',\n    so with that setting on, every photo is still shown at full size. ' +
      'HOW-TO-UPLOAD.txt, build 96, says what to write there.');
  return m && /YOUR-PROJECT-REF/.test(m[1]) ? 'the placeholder' : 'another address';
}

/* ------------------------------------------------- the platform's secret key */

/* A secret key, as opposed to the publishable one (which is public, in every
   page the platform serves, and harmless here). New keys say which they are;
   an older key is a token whose role says so. */
function isSecretKey(k) {
  k = String(k || '').trim();
  if (!k || /^sb_publishable_/.test(k)) return false;
  if (/^sb_secret_/.test(k)) return true;
  try {
    const role = JSON.parse(Buffer.from(k.split('.')[1] || '', 'base64url').toString('utf8')).role;
    if (role === 'anon') return false;
  } catch (e) { /* not a token: treat as secret */ }
  return true;
}
function checkPlatformKey() {
  if (!isSecretKey(process.env.POS_SUPABASE_KEY)) return;
  stop('Netlify still holds POS_SUPABASE_KEY, the business platform\'s SECRET key.\n' +
       'It opens the whole business, and since build 77 nothing in the website uses it:\n' +
       'the products and the rewards are read only through the platform\'s doors.\n\n' +
       'Before deleting it, check the site that is live now (it is still the old build):\n' +
       '  https://YOUR-SITE/api/products        must say  "source":"door"   (near the end)\n' +
       '  https://YOUR-SITE/api/rewards-check   must say  "source":"door"\n' +
       'Both say "door": Netlify > Site configuration > Environment variables >\n' +
       'POS_SUPABASE_KEY > Delete, then Deploys > Trigger deploy.\n' +
       'Either says anything else: do not delete it, keep the old build, and send\n' +
       'what they say to whoever looks after the website.');
}

/* ------------------------------------------------- step 6: the checks first */

/* What the checks are given of the machine they run on: enough to run
   Node and write their scratch files, and none of Netlify's settings. */
const GATE_KEEP = ['PATH', 'HOME', 'TMPDIR', 'TMP', 'TEMP', 'LANG', 'LC_ALL', 'TZ', 'SYSTEMROOT', 'COMSPEC', 'PATHEXT'];
function gateEnv() {
  const env = {};
  for (const k of GATE_KEEP) if (process.env[k] !== undefined) env[k] = process.env[k];
  env.VBP_IN_GATE = '1';          // a check that builds a copy of the site does not start them again
  return env;
}
function gatePaused() {
  return /^(paused|pause|off|no|false|0)$/i.test(String(process.env.VBP_DEPLOY_GATE || '').trim());
}
const PAUSED_WORDS = 'THE CHECKS WERE NOT RUN: VBP_DEPLOY_GATE is set to "' +
  String(process.env.VBP_DEPLOY_GATE || '').trim() + '" in Netlify, so this deploy was published\n' +
  '  without them. Delete that setting (Site configuration > Environment variables) and\n' +
  '  Trigger deploy as soon as the reason has gone: until then the health check says so too.';

function runChecks() {
  if (!GATE) return 'not asked';
  if (process.env.VBP_IN_GATE === '1') {
    say('Checks: not started again (this is one of them, building a copy of the site).');
    return 'inside';
  }
  if (gatePaused()) {
    console.log('\n  !!! ' + PAUSED_WORDS + '\n');
    warnings++;
    return 'paused';
  }
  const runner = path.join(ROOT, 'tests', 'run-tests.js');
  if (!fs.existsSync(runner)) {
    stop('the website\'s own checks (tests/run-tests.js) are not in the repository.\n' +
         'Every build carries them in its tests/ folder, and this step runs them before\n' +
         'it publishes anything. Upload the whole build folder again, tests/ included.');
  }
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [runner, 'node'], {
    cwd: ROOT, env: gateEnv(), encoding: 'utf8', timeout: 10 * 60 * 1000, maxBuffer: 64 * 1024 * 1024
  });
  const out = ((r.stdout || '') + (r.stderr || '')).replace(/\s+$/, '');
  const lines = out.split('\n');
  const summary = lines.filter((l) => /^\s*node: /.test(l)).pop() || '';
  const secs = Math.round((Date.now() - t0) / 1000);
  if (r.status !== 0 || r.error) {
    console.log('\nThe website\'s own checks, before publishing:\n');
    /* The files that failed and what they found, then the count: the
       runner prints exactly that, beneath each file it names with a cross. */
    const shown = [];
    lines.forEach((l, i) => {
      if (/^\s*✗ /.test(l)) {
        shown.push(l);
        for (let j = i + 1; j < lines.length && /^\s{8,}\S/.test(lines[j]); j++) shown.push(lines[j]);
      }
    });
    (shown.length ? shown : lines.slice(-12))
      .filter((l, i, all) => i === 0 || l !== all[i - 1])
      .forEach((l) => console.log(l));
    if (summary) console.log('\n' + summary);
    stop((r.error && r.error.code === 'ETIMEDOUT'
           ? 'the website\'s own checks did not finish within 10 minutes.'
           : 'the website\'s own checks failed, above.') + '\n' +
         'A build that fails its own checks is not published. The same checks run on\n' +
         'GitHub (the Actions tab says which and why).');
  }
  say('Checks: ' + (summary.trim() || 'all passed') + ' (' + secs + ' s), before publishing.');
  return 'passed';
}

/* ------------------------- step 11 (build 98): who may call each function */

function checkCallers() {
  if (process.env.VBP_IN_GATE === '1') return 'inside';
  if (!fs.existsSync(path.join(ROOT, 'netlify', 'functions'))) {
    say('Who may call each function: there is no netlify/functions/ folder here, so nothing to check.');
    return 'none';
  }
  const tool = path.join(ROOT, 'tools', 'callers.cjs');
  if (!fs.existsSync(tool)) {
    stop('tools/callers.cjs is missing from the repository. It checks every function against\n' +
         'CALLERS.md, the list of who may call each one. Upload the whole build folder again.');
  }
  const r = require(tool).check(ROOT);
  if (r.problems.length) {
    stop('the functions do not agree with CALLERS.md, the list of who may call each function:\n' +
         r.problems.map((p) => '    - ' + p).join('\n') + '\n' +
         'Each function is on that list once, with the code that checks who is calling. A change\n' +
         'to a function\'s check comes with the change to its line there, in the same upload.');
  }
  say('Who may call each function: all ' + r.rows.length + ' check their callers as CALLERS.md lists.');
  return 'checked';
}

/* ----------------------------------------------------------------- files */

function removeTree(dir) {
  if (!fs.existsSync(dir)) return;
  if (fs.rmSync) fs.rmSync(dir, { recursive: true, force: true });
  else fs.rmdirSync(dir, { recursive: true });
}

let copied = 0, bytes = 0;
function copyFile(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  copied++;
  bytes += fs.statSync(from).size;
}
function copyTree(from, to, skip) {
  for (const name of fs.readdirSync(from).sort()) {
    if (JUNK.test(name)) continue;
    const a = path.join(from, name);
    if (skip && skip(a)) continue;
    const st = fs.lstatSync(a);
    if (st.isSymbolicLink()) continue;            // nothing outside the folder gets in
    if (st.isDirectory()) copyTree(a, path.join(to, name), skip);
    else if (st.isFile()) copyFile(a, path.join(to, name));
  }
}

/* BUILD 96 · AN OLDER COPY OF A LIBRARY, LEFT BY AN UPLOAD. Pasting a new
   build over the repository replaces files and never deletes one, so after
   build 96 brought supabase-js 2.120.0 the repository still holds 2.118.0.
   Such a copy -- a supabase-js or Leaflet version that assets/vendor/
   README.txt does not list -- is not published: no page loads it, and a
   library nobody uses should not stay downloadable. The log names it, and
   tests/dependencies.test.cjs passes over it the same way (a page that
   names it still fails there). */
const LIBRARY_COPY = /^(supabase-js-\d+\.\d+\.\d+\.js|leaflet-\d+\.\d+\.\d+)$/;
function vendorLeftovers() {
  const dir = path.join(ROOT, 'assets', 'vendor');
  let readme = '', names = [];
  try { readme = fs.readFileSync(path.join(dir, 'README.txt'), 'utf8'); names = fs.readdirSync(dir); } catch (e) { return []; }
  const listed = (readme.match(/^ {2}\S+/gm) || []).map((l) => l.trim().replace(/\/$/, ''));
  return names.filter((n) => LIBRARY_COPY.test(n) && listed.indexOf(n) < 0).sort();
}

function fingerprint(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 10);
}

/* ----------------------------------------------------------------- pages */

function attr(attrs, name) {
  const m = new RegExp('(?:^|\\s)' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s"\'>]+))', 'i').exec(attrs);
  return m ? (m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]) : null;
}
function setAttr(attrs, name, value) {
  return attrs.replace(new RegExp('((?:^|\\s)' + name + '\\s*=\\s*)(?:"[^"]*"|\'[^\']*\'|[^\\s"\'>]+)', 'i'),
                       (all, lead) => lead + '"' + value + '"');
}

/* A local address in a page, as a path inside the website, or null for
   anything that is not a file of this site (other sites, data:, #, …). */
function localPath(value) {
  const v = String(value || '').trim();
  if (!v || v[0] === '#' || v.slice(0, 2) === '//' || /^[a-z][a-z0-9+.-]*:/i.test(v)) return null;
  const bare = v.split(/[?#]/)[0];
  let rel = bare[0] === '/' ? bare.slice(1) : bare;   // both pages sit at the top
  try { rel = decodeURIComponent(rel); } catch (e) { /* leave it as written */ }
  return path.posix.normalize(rel);
}

/* Executable scripts only: a JSON-LD block is data, not code, and the
   policy does not apply to it. */
function runs(type) {
  return !type || /^\s*(module|(text|application)\/(x-)?(java|ecma)script)\s*$/i.test(type);
}

function lineOf(html, at) { return html.slice(0, at).split('\n').length; }

const hashes = [];
let stamped = 0;

function preparePage(page) {
  const file = path.join(OUT, page);
  const html = fs.readFileSync(file, 'utf8');
  const TOKEN = /<!--[\s\S]*?-->|<script\b([^>]*)>([\s\S]*?)<\/script\s*>|<(link|img|source|video|audio|iframe)\b([^>]*)>/gi;

  /* Every file a page points at has to be in dist/. One that exists in
     the repository but not in dist/ was left behind by the list at the
     top of this file, and publishing would break the page: stop. One that
     exists nowhere is an old mistake rather than a new one: say so. */
  function check(value, at) {
    const rel = localPath(value);
    if (rel === null || rel === '.' || rel === '') return;
    if (fs.existsSync(path.join(OUT, rel))) return;
    if (fs.existsSync(path.join(ROOT, rel))) {
      stop(page + ' (line ' + lineOf(html, at) + ') uses ' + value + ', which this build did not\n' +
           'publish. Add it to the website list at the top of tools/build-site.cjs.');
    }
    warn(page + ' (line ' + lineOf(html, at) + ') points at ' + value + ', which does not exist.');
  }

  function stamp(attrs, name, at) {
    const value = attr(attrs, name);
    check(value, at);
    const rel = localPath(value);
    if (rel === null || !/^assets\//.test(rel) || /[?#]/.test(value)) return attrs;
    const target = path.join(OUT, rel);
    if (!fs.existsSync(target)) return attrs;
    stamped++;
    return setAttr(attrs, name, value.trim() + '?v=' + fingerprint(target));
  }

  const out = html.replace(TOKEN, (all, sAttrs, body, tag, tAttrs, at) => {
    if (all.slice(0, 4) === '<!--') return all;
    if (sAttrs !== undefined) {
      if (attr(sAttrs, 'src') !== null) {
        return '<script' + stamp(sAttrs, 'src', at) + '>' + body + all.slice(all.lastIndexOf('</'));
      }
      if (runs(attr(sAttrs, 'type'))) {
        /* What a browser hashes is the text between the tags as it reads
           it, and a browser reads every line ending as \n. A copy saved
           on Windows would otherwise get a policy its own scripts fail. */
        const text = body.replace(/\r\n?/g, '\n');
        const h = "'sha256-" + crypto.createHash('sha256').update(text, 'utf8').digest('base64') + "'";
        if (hashes.indexOf(h) < 0) hashes.push(h);
      }
      return all;
    }
    const t = tag.toLowerCase();
    if (/\son[a-z]+\s*=/i.test(tAttrs)) {
      warn(page + ' (line ' + lineOf(html, at) + ') has an on…= handler written into a <' + t +
           '>, which the policy would block once it is switched on.');
    }
    if (t === 'link') return '<' + tag + stamp(tAttrs, 'href', at) + '>';
    check(attr(tAttrs, 'src'), at);
    if (t === 'video') check(attr(tAttrs, 'poster'), at);
    return all;
  });

  /* Handlers written straight into any other element (<button onclick=…>)
     are code the policy would block when switched on. There are none
     today; this says so if one ever appears. */
  const handler = /<(?!script\b|link\b|img\b|source\b|video\b|audio\b|iframe\b)([a-z][a-z0-9-]*)\b[^>]*\son[a-z]+\s*=/gi;
  const stripped = html.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, (s) => s.replace(/[^\n]/g, ' '));
  let m;
  while ((m = handler.exec(stripped))) {
    warn(page + ' (line ' + lineOf(stripped, m.index) + ') has an on…= handler written into a <' +
         m[1].toLowerCase() + '>, which the policy would block once it is switched on.');
  }
  if (/\shref\s*=\s*["']?\s*javascript:/i.test(stripped)) {
    warn(page + ' has a javascript: link, which the policy would block once it is switched on.');
  }

  fs.writeFileSync(file, out);
}

/* ------------------------------------------ build 99: the worker's version */
/* sw.js keeps the customer app's offline copies (pages, scripts, the
   product list and pictures) in stores named after the build they came
   from, and empties every other store when it takes over, so a new upload
   never serves anything kept from an old one. The version is worked out
   here from every file this deploy publishes for the shop's side, so it
   changes whenever one of them changes and at no other time. The admin's
   files (admin.html and assets/admin/) are left out: the app never keeps
   them, and an upload that changes only the admin should not tell every
   customer's phone that a new version is ready. The folder's own sw.js
   says 'dev'. A worker without the line (build 98's, put back) keeps
   nothing, and the build goes on. */
const WORKER_LINE = /^const BUILD = '[^'\n]*';$/m;
function shopSide(rel) {
  return rel !== 'sw.js' && rel !== '_headers' && rel !== 'admin.html' && rel.indexOf('assets/admin/') !== 0;
}
/* The way back (RECOVERY.md, case 11). VBP_WORKER = 98 publishes build
   98's worker, kept in tests/sw-build98.js, in place of sw.js: the exact
   file, checked by its SHA-256, or the deploy stops. Any other word is
   named and ignored. */
const SW98_SHA256 = '0cd04f2532cc4695e89b53ed084f26871f6afc13677adb7efacd4eaad507f4a0';
function workerPutBack() {
  const word = String(process.env.VBP_WORKER || '').trim();
  if (!word) return false;
  if (word !== '98') {
    warn('VBP_WORKER = ' + word.slice(0, 20) + ' is not understood (98, or delete it). The worker in the folder is published.');
    return false;
  }
  const from = path.join(ROOT, 'tests', 'sw-build98.js');
  const buf = fs.existsSync(from) ? fs.readFileSync(from) : null;
  if (!buf || crypto.createHash('sha256').update(buf).digest('hex') !== SW98_SHA256) {
    stop('VBP_WORKER = 98, but tests/sw-build98.js is ' + (buf ? 'not build 98\'s worker' : 'missing') +
         '. Put the file back as it came in the zip, or delete VBP_WORKER in Netlify.');
  }
  fs.writeFileSync(path.join(OUT, 'sw.js'), buf);
  return true;
}

function stampWorker() {
  const file = path.join(OUT, 'sw.js');
  const text = fs.readFileSync(file, 'utf8');
  if (!WORKER_LINE.test(text)) return null;
  const h = crypto.createHash('sha256');
  const rels = filesUnder(OUT).map((f) => path.relative(OUT, f).split(path.sep).join('/'))
    .filter(shopSide).sort();
  for (const rel of rels) {
    h.update(rel + '\0');
    h.update(fs.readFileSync(path.join(OUT, rel)));
    h.update('\0');
  }
  const v = h.digest('hex').slice(0, 10);
  fs.writeFileSync(file, text.replace(WORKER_LINE, "const BUILD = '" + v + "';"));
  return v;
}

/* --------------------------------------------- step 8: secrets, card fields */
function filesUnder(dir) {
  const out = [];
  (function walk(d) {
    for (const name of fs.readdirSync(d)) {
      const p = path.join(d, name);
      const st = fs.lstatSync(p);
      if (st.isDirectory()) walk(p);
      else if (st.isFile()) out.push(p);
    }
  }(dir));
  return out;
}
function jwtRole(token) {
  try {
    return JSON.parse(Buffer.from(String(token).split('.')[1] || '', 'base64url').toString('utf8')).role || '';
  } catch (e) { return ''; }
}
function noSecretsNoCardFields(dir) {
  const secrets = SECRET_NAMES
    .map((n) => [n, String(process.env[n] || '').trim()])
    .filter(([, v]) => v.length >= 12);
  const phrases = SECRET_PHRASES
    .map((n) => [n, String(process.env[n] || '').trim()])
    .filter(([, v]) => v.length >= 8);
  const CARD_FIELD = /autocomplete\s*=\s*\\?["']cc-(number|csc|exp|exp-month|exp-year)\\?["']|<input\b[^>]*\b(name|id)\s*=\s*\\?["'][^"'\\]*(card-?number|cardnumber|cvv|cvc|card-?code|security-?code)/i;
  for (const file of filesUnder(dir)) {
    if (!TEXT_FILE.test(file)) continue;
    const rel = path.relative(dir, file).split(path.sep).join('/');
    const text = fs.readFileSync(file, 'utf8');
    for (const [name, value] of secrets) {
      if (text.indexOf(value) > -1) {
        stop(rel + ' holds the value of ' + name + ', a secret key.\n' +
             'Secret keys live in Netlify\'s environment variables and nowhere else: a key in a published file\n' +
             'can be read by anybody. Take it out of that file, then change the key itself where it was made\n' +
             '(it has to be treated as seen), put the new one in Netlify, and deploy again.');
      }
    }
    for (const [name, value] of phrases) {
      if (text.indexOf(value) > -1) {
        warn(rel + ' has the words of ' + name + ' in it. Anybody can read that file: choose a new phrase in ' +
             'Flutterwave (Settings > Webhooks) and put the same one in Netlify.');
      }
    }
    if (/FLWSECK(_TEST)?-[A-Za-z0-9]{8,}/.test(text)) {
      stop(rel + ' holds what looks like a Flutterwave secret key (FLWSECK...).\n' +
           'Secret keys live in Netlify\'s environment variables and nowhere else. Take it out, change the key\n' +
           'in Flutterwave, and deploy again.');
    }
    /* BUILD 95 (D12): Supabase's newer secret key says what it is. */
    if (/sb_secret_[A-Za-z0-9_-]{8,}/.test(text)) {
      stop(rel + ' holds a Supabase secret key (sb_secret_...), which opens the whole database.\n' +
           'Only the publishable key (sb_publishable_...) or the anon key belongs in config.js. Take it out, delete\n' +
           'that secret key in Supabase (Settings > API Keys) and make a new one, put the new one in Netlify as\n' +
           'SUPABASE_SECRET_KEY, and deploy again.');
    }
    const jwts = text.match(/eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g) || [];
    if (jwts.some((t) => jwtRole(t) === 'service_role')) {
      stop(rel + ' holds a Supabase service key (its role is service_role), which opens the whole database.\n' +
           'Only the public (anon) key belongs in config.js. Take it out, roll the service key in Supabase\n' +
           '(Project Settings > API), put the new one in Netlify as SUPABASE_SERVICE_ROLE_KEY, and deploy again.');
    }
    if (/\.(html?|js)$/i.test(file) && CARD_FIELD.test(text)) {
      stop(rel + ' has a box for a card number, expiry or security code.\n' +
           'Cards are typed only into the payment gateway\'s own secure window or page, never into this\n' +
           'website (build 88). Take the field out and deploy again.');
    }
  }
}

/* ----------------------------------------------------------------- build */

(function build() {
  /* dist/ is emptied first, so it must never be the website itself or a
     folder the website sits in. */
  const up = path.relative(OUT, ROOT);
  if (up === '' || (up.split(path.sep)[0] !== '..' && !path.isAbsolute(up))) {
    stop('the output folder cannot be the website folder, or a folder that holds it: ' + OUT);
  }
  if (path.basename(OUT) !== 'dist') stop('the output folder has to be called dist: ' + OUT);

  console.log('\nPutting the website together in ' + OUT);
  const supabase = readConfig();
  checkImagesLine(supabase.origin);
  checkPlatformKey();
  checkCallers();
  const checks = runChecks();

  removeTree(OUT);
  fs.mkdirSync(OUT, { recursive: true });

  for (const f of FILES) {
    const from = path.join(ROOT, f);
    if (!fs.existsSync(from)) stop(f + ' is missing from the repository. Upload the whole build folder again.');
    copyFile(from, path.join(OUT, f));
  }
  const oldCopies = vendorLeftovers().map((n) => path.join(ROOT, 'assets', 'vendor', n));
  for (const d of FOLDERS) {
    const from = path.join(ROOT, d);
    if (!fs.existsSync(from) || !fs.statSync(from).isDirectory()) stop('the ' + d + '/ folder is missing from the repository.');
    copyTree(from, path.join(OUT, d), (p) => oldCopies.indexOf(p) > -1);
  }
  if (oldCopies.length) {
    say('Not published: ' + oldCopies.map((p) => path.relative(ROOT, p).split(path.sep).join('/')).join(', ') +
        ', an older copy of a library left in the repository by an earlier upload. No page loads it. ' +
        'Delete it from the repository when you can (HOW-TO-UPLOAD.txt, build 96); nothing waits for it.');
  }

  const leftOut = [];
  for (const name of fs.readdirSync(ROOT).sort()) {
    const from = path.join(ROOT, name);
    if (FILES.indexOf(name) > -1 || FOLDERS.indexOf(name) > -1) continue;
    const st = fs.lstatSync(from);
    if (EXTRA_FOLDERS.indexOf(name) > -1 && st.isDirectory()) {
      copyTree(from, path.join(OUT, name)); say('also published: ' + name + '/'); continue;
    }
    if (EXTRA_FILES.some((re) => re.test(name)) && st.isFile()) {
      copyFile(from, path.join(OUT, name)); say('also published: ' + name); continue;
    }
    if (!NOT_SITE.some((re) => re.test(name))) leftOut.push(name);
  }
  if (leftOut.length) {
    say('Left out, as not part of the website: ' + leftOut.join(', '));
    say('(If one of these belongs on the live site, add it to the list at the top of tools/build-site.cjs.)');
  }

  for (const p of PAGES) preparePage(p);
  const putBack = workerPutBack();
  const workerVersion = putBack ? null : stampWorker();
  noSecretsNoCardFields(OUT);

  POLICY['script-src'] = POLICY['script-src'].concat(hashes, LENCO_ORIGINS);   // build 88: Lenco's card window, after the hashes
  POLICY['connect-src'] = ["'self'", supabase.origin, supabase.socket].concat(POLICY['connect-src'].slice(1));
  const reports = !/^(off|no|false|0)$/i.test(String(process.env.CSP_REPORTS || '').trim());
  const policy = Object.keys(POLICY).map((k) => k + ' ' + POLICY[k].join(' '))
    .concat(reports ? ['report-uri ' + REPORT_TO] : []).join('; ');

  /* Step 7 (build 88): the scripts part, enforced beside the whole policy. */
  const scriptsReport = /^(report|report-only|off|no|false|0)$/i.test(String(process.env.CSP_SCRIPTS || '').trim());
  const scripts = ['script-src ' + POLICY['script-src'].join(' '), "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'"]
    .concat(reports ? ['report-uri ' + REPORT_TO] : []).join('; ');

  /* Step 9 (build 94): the whole policy, enforced, once Netlify says so.
     CSP_SCRIPTS = report outranks it: that is the way back in a hurry. */
  const enforceWord = String(process.env.CSP_ENFORCE || '').trim();
  const enforceAsked = /^(on|yes|true|1|all|enforce|enforced)$/i.test(enforceWord);
  if (enforceWord && !enforceAsked && !/^(off|no|false|0)$/i.test(enforceWord)) {
    warn('CSP_ENFORCE = ' + enforceWord.slice(0, 20) + ' is not understood (on, or delete it). The whole policy stays report-only.');
  }
  const enforceAll = enforceAsked && !scriptsReport;

  /* Step 10 (build 94): HSTS for the preload list, only when asked. */
  const hstsWord = String(process.env.HSTS_PRELOAD || '').trim();
  const hstsPreload = /^(on|yes|true|1)$/i.test(hstsWord);
  if (hstsWord && !hstsPreload && !/^(off|no|false|0)$/i.test(hstsWord)) {
    warn('HSTS_PRELOAD = ' + hstsWord.slice(0, 20) + ' is not understood (on, or delete it). Netlify\'s own HSTS stays as it is.');
  }

  fs.writeFileSync(path.join(OUT, '_headers'),
    '# Written by tools/build-site.cjs on every deploy. Change that file, not this one.\n' +
    '# Every other header is in netlify.toml, and no header is set in both places.\n' +
    '/*\n' +
    (enforceAll
      ? '  Content-Security-Policy: ' + policy + '\n'
      : '  Content-Security-Policy-Report-Only: ' + policy + '\n' +
        (scriptsReport ? '' : '  Content-Security-Policy: ' + scripts + '\n')) +
    (hstsPreload ? '  Strict-Transport-Security: max-age=63072000; includeSubDomains; preload\n' : ''));

  say(copied + ' files published (' + (bytes / 1048576).toFixed(1) + ' MB); nothing else in the folder is published.');
  say(stamped + ' script and stylesheet addresses fingerprinted.');
  if (putBack) {
    warn('Worker: build 98\'s, put back (VBP_WORKER = 98). It keeps nothing, so the customer app\'s offline copies are ' +
         'no longer used. Delete VBP_WORKER in Netlify and deploy again to end this.');
  } else {
    say(workerVersion
      ? 'Worker: version ' + workerVersion + '. The customer app\'s offline copies follow it (Settings > Shop app).'
      : 'Worker: sw.js has no version line, so it keeps nothing for offline use (an older worker).');
  }
  say('Security policy: ' + (enforceAll ? 'ENFORCED, the whole of it (CSP_ENFORCE)' : 'report-only') + ', ' +
      hashes.length + ' inline scripts allowed by their contents, ' +
      (reports ? 'reports to ' + REPORT_TO : 'reports switched off (CSP_REPORTS)') + '.');
  if (enforceAsked && scriptsReport) {
    say('! CSP_ENFORCE is set, but CSP_SCRIPTS = ' + process.env.CSP_SCRIPTS + ' outranks it: everything is report-only.');
  } else if (enforceAll) {
    say('Back to report-only, if anything breaks: delete CSP_ENFORCE in Netlify and deploy again.');
  } else {
    say(scriptsReport ? '! Scripts: report-only too, because Netlify holds CSP_SCRIPTS = ' + process.env.CSP_SCRIPTS + '.'
                      : 'Scripts: enforced. Only this site, its own inline scripts and Lenco\'s card window may run scripts.');
  }
  if (hstsPreload) {
    say('HSTS: two years, every subdomain, and preload (HSTS_PRELOAD). Run tools/live-check.cjs: it says whether exactly ' +
        'one header arrives, and whether the domain is ready for the preload list.');
  }
  say('Checked: no secret key and no card field in anything published.');
  say('Supabase: ' + supabase.origin);
  /* Build 98: the version of Node this deploy ran on, and where it came from. */
  const nodeSet = String(process.env.NODE_VERSION || '').trim().slice(0, 20);
  say('Node: ' + process.version + (nodeSet ? ' (NODE_VERSION = ' + nodeSet + ')' : '') +
      '. Admin > Infrastructure Health shows the version the functions run on.');
  if (warnings) say(warnings + ' thing' + (warnings === 1 ? '' : 's') + ' worth knowing, above. None stops the deploy.');
  if (checks === 'paused') console.log('\n  !!! ' + PAUSED_WORDS);
  console.log('');
}());
