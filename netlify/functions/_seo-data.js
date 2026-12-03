// Shared by robots.js and sitemap.js: the settings and the catalogue.
//
// Both read the website's own Supabase with the public anon key — the
// same key the storefront uses, and the same public-read rows. Nothing
// private is reachable from here, and the POS is not touched at all.
const fs = require('fs');
const path = require('path');

// config.js is deployed beside index.html, and netlify.toml puts it in
// the function bundle with it. Reading it means the URL and key live in
// exactly one place rather than being copied into the Netlify
// environment as well, where the two could drift apart.
//
// Where the bundler puts the running code, and so where the included
// file sits relative to it, is not a thing to depend on. The working
// directory is tried first because that is the root of the bundle, then
// the code's own directory and every directory above it. The first that
// parses wins.
function configPaths() {
  const out = [];
  const add = (p) => { if (p && out.indexOf(p) < 0) out.push(p); };
  add(path.join(process.cwd(), 'config.js'));
  let dir = __dirname;
  for (let i = 0; i < 6 && dir; i++) {
    add(path.join(dir, 'config.js'));
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return out;
}

// Read once and kept. It cannot change while the function is alive, and
// rows() would otherwise go back to the disk on every call. A failure is
// deliberately not kept: there is nothing to save, and re-reading keeps
// the answer honest if the deploy is put right underneath us.
let held = null;

function readConfig() {
  if (held) return held;

  /* WEB_SUPABASE_* is the one pair of names (build 77, plan 3.4).
     admin-users.js used to read SITE_SUPABASE_* instead, so either is
     still understood. Usually neither is set and config.js answers. */
  const env = {
    url: process.env.WEB_SUPABASE_URL || process.env.SITE_SUPABASE_URL || '',
    key: process.env.WEB_SUPABASE_ANON_KEY || process.env.SITE_SUPABASE_ANON_KEY || '',
  };
  if (env.url && env.key) { held = env; return held; }

  for (const p of configPaths()) {
    try {
      const src = fs.readFileSync(p, 'utf8');
      // The guard in front of each name is what stops POS_SUPABASE_URL,
      // if a site ever grows one, from being read as this site's own.
      const url = /(?:^|[^\w])SUPABASE_URL\s*:\s*['"]([^'"]+)['"]/m.exec(src);
      const key = /(?:^|[^\w])SUPABASE_ANON_KEY\s*:\s*['"]([^'"]+)['"]/m.exec(src);
      if (url && key) { held = { url: url[1], key: key[1] }; return held; }
    } catch (e) { /* try the next one */ }
  }
  return { url: '', key: '' };
}

// The website's own service key, for every function that needs one (build
// 77, plan 3.4). SETUP.md asks for SUPABASE_SERVICE_ROLE_KEY; the nightly
// clean-up, the product pulse and the visitor map used to read
// WEB_SUPABASE_SERVICE_KEY instead, so a shop that had set only one of the
// two names had half its functions quietly doing nothing. Every function
// asks here now, and either name works.
//
// BUILD 95 (D12) · SUPABASE_SECRET_KEY, Supabase's newer secret key
// (sb_secret_…), is used in place of either of those when it is set and is
// one. Deleting it goes back to the legacy key, which Supabase keeps valid
// until it is switched off there (KEYS.md, part 3). A value there that is not
// a secret key (a publishable key pasted by mistake) is not used: the admin's
// health check says so.
function serviceKey() {
  const newer = String(process.env.SUPABASE_SECRET_KEY || '').trim();
  if (/^sb_secret_/.test(newer)) return newer;
  return String(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.WEB_SUPABASE_SERVICE_KEY || '').trim();
}
/* Which Netlify setting the key in use came from, by name: never its value. */
function serviceKeyFrom() {
  if (/^sb_secret_/.test(String(process.env.SUPABASE_SECRET_KEY || '').trim())) return 'SUPABASE_SECRET_KEY';
  if (String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()) return 'SUPABASE_SERVICE_ROLE_KEY';
  if (String(process.env.WEB_SUPABASE_SERVICE_KEY || '').trim()) return 'WEB_SUPABASE_SERVICE_KEY';
  return null;
}
/* What SUPABASE_SECRET_KEY holds, by kind and never its value: for the
   health check, which says when it holds something it should not. */
function secretKeySetting() {
  const raw = String(process.env.SUPABASE_SECRET_KEY || '').trim();
  return { set: !!raw, kind: keyKind(raw), used: /^sb_secret_/.test(raw) };
}
/* Every database secret the website holds, the one in use first: for
   checking what an earlier one signed (the unsubscribe links, build 93). */
function serviceKeys() {
  const out = [];
  [serviceKey(), process.env.SUPABASE_SERVICE_ROLE_KEY, process.env.WEB_SUPABASE_SERVICE_KEY]
    .map((k) => String(k || '').trim())
    .forEach((k) => { if (k && out.indexOf(k) < 0) out.push(k); });
  return out;
}

/* ---- BUILD 95 (D12) · how a key travels -----------------------------------
   Supabase has two kinds of key. The legacy pair, the public anon key
   (config.js) and the service_role key (Netlify), are tokens (JWTs) signed
   with one project secret, so neither can be replaced on its own. The newer
   keys, a publishable key (sb_publishable_…) in place of anon and a secret
   key (sb_secret_…) in place of service_role, are made and ended one at a
   time. Both kinds work at once until the legacy pair is switched off in
   Supabase › Settings › API Keys.

   Supabase asks for the newer keys on the apikey header only: they are not
   tokens, and anything that tries to read one as a token fails. A legacy key
   goes on both headers, exactly as before; a signed-in person's own token
   goes on Authorization whatever the key. This is the one place that
   decides, so with the legacy pair every request is what it always was. */
const NEWER = /^sb_(publishable|secret)_/;
function isNewerKey(k) { return NEWER.test(String(k || '').trim()); }
function keyHeaders(key, token) {
  const h = { apikey: key };
  if (token) h.Authorization = 'Bearer ' + token;
  else if (!isNewerKey(key)) h.Authorization = 'Bearer ' + key;
  return h;
}
/* What kind of key this is, in words, never the key: for the health check. */
function keyKind(k) {
  k = String(k || '').trim();
  if (!k) return 'missing';
  if (/^sb_publishable_/.test(k)) return 'publishable';
  if (/^sb_secret_/.test(k)) return 'secret';
  try {
    const role = JSON.parse(Buffer.from(k.split('.')[1] || '', 'base64url').toString('utf8')).role;
    if (role === 'anon') return 'legacy anon';
    if (role === 'service_role') return 'legacy service_role';
  } catch (e) { /* not a token */ }
  return 'unknown';
}

async function rows(table, query) {
  const { url, key } = readConfig();
  if (!url || !key) return [];
  try {
    const res = await fetch(`${url.replace(/\/+$/, '')}/rest/v1/${table}?${query}`, {
      headers: Object.assign(keyHeaders(key), { Accept: 'application/json' }),
    });
    if (!res.ok) return [];
    return await res.json();
  } catch (e) {
    return [];
  }
}

async function settings(key) {
  const r = await rows('site_settings', `key=eq.${encodeURIComponent(key)}&select=data`);
  return (r && r[0] && r[0].data) || {};
}

// The site's own address, used when Settings > SEO has not stated one.
// A sitemap full of relative addresses is a sitemap nobody can follow.
function originFrom(event) {
  const proto = (event.headers && event.headers['x-forwarded-proto']) || 'https';
  const host = (event.headers && (event.headers.host || event.headers['x-forwarded-host'])) || '';
  return host ? `${proto}://${host}` : '';
}

// Whether a preview key is right (build 76). Since supabase-hardening.sql
// the key is in the private settings and only the database can say; on a
// database from before that, preview_ok still reads the public settings.
// Either way it is the same question, asked with the public key.
async function previewOk(preview) {
  const asked = String(preview || '').trim();
  if (!asked) return false;
  const { url, key } = readConfig();
  if (!url || !key) return false;
  try {
    const res = await fetch(`${url.replace(/\/+$/, '')}/rest/v1/rpc/preview_ok`, {
      method: 'POST',
      headers: Object.assign(keyHeaders(key), { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ p_key: asked }),
    });
    if (!res.ok) return false;
    return (await res.json()) === true;
  } catch (e) {
    return false;
  }
}

module.exports = { rows, settings, originFrom, readConfig, previewOk, serviceKey,
                   serviceKeyFrom, serviceKeys, secretKeySetting, keyHeaders, isNewerKey, keyKind };   // build 95 (D12)
