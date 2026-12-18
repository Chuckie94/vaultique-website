/* =====================================================================
   Vaultique Boutique Point — the words of an email, on the server (build 102)
   ---------------------------------------------------------------------
   Every function that sends an email asks here for its words. They come
   from assets/admin/emails.js, the same file Settings > Emails uses for its
   preview (netlify.toml includes it in every function's bundle), with the
   shop's own words from Settings > Emails (site_settings, key 'emails')
   or Settings > Newsletter (key 'newsletter') where the shop has written
   some, and the original words everywhere else.

   NEVER STOPS AN EMAIL. Settings that cannot be read, or saved words
   that do not check out, mean the original words: the log says which.
   ===================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { settings } = require('./_seo-data');

let LIB = null;
function libPaths() {
  const out = [];
  const add = (p) => { if (p && out.indexOf(p) < 0) out.push(p); };
  add(path.join(process.cwd(), 'assets', 'admin', 'emails.js'));
  let dir = __dirname;
  for (let i = 0; i < 6 && dir; i++) {
    add(path.join(dir, 'assets', 'admin', 'emails.js'));
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return out;
}
function lib() {
  if (LIB) return LIB;
  for (const p of libPaths()) {
    try {
      const src = fs.readFileSync(p, 'utf8');
      const sandbox = { window: {} };
      vm.runInNewContext(src, sandbox, { filename: 'emails.js', timeout: 1000 });
      if (sandbox.window.VBP_EMAILS && sandbox.window.VBP_EMAILS.render) {
        LIB = sandbox.window.VBP_EMAILS;
        return LIB;
      }
    } catch (e) { /* try the next one */ }
  }
  /* A second route: Netlify's bundler follows this require and puts the
     file inside the function itself (robots.js does the same with
     assets/seo.js), so the words are there even if included_files in
     netlify.toml were ever edited. */
  try {
    const m = require('../../assets/admin/emails.js');
    if (m && m.render) { LIB = m; return LIB; }
  } catch (e) { /* said below */ }
  throw new Error('assets/admin/emails.js is not in the function bundle');
}

/* The shop's saved words, read once a minute at most: a run that sends
   twenty emails reads them once. */
const CACHE = {};
const KEEP_MS = 60000;
async function savedRows(key) {
  const c = CACHE[key];
  if (c && Date.now() - c.at < KEEP_MS) return c.data;
  let data = {};
  try { data = (await settings(key)) || {}; } catch (e) { data = {}; }
  CACHE[key] = { at: Date.now(), data };
  return data;
}
function forget() { Object.keys(CACHE).forEach((k) => { delete CACHE[k]; }); }

/* The email `id`, filled in with `values`: { subject, lines, text }.
   lines are its paragraphs, as _mail.js's shopMail takes them. */
async function compose(id, values) {
  const E = lib();
  const w = E.where(id);
  if (!w) throw new Error('No email called ' + id + '.');
  const rows = {};
  rows[w.key] = await savedRows(w.key);
  const r = E.render(id, values || {}, E.savedFrom(id, rows));
  if (r.problems.length) {
    console.error('[emails] ' + id + ': the saved words do not check out, so the original words were used: ' +
                  r.problems.map((p) => p.say).join(' ').slice(0, 300));
  }
  return r;
}

/* The same, synchronously, with the saved words given (tests, previews). */
function render(id, values, saved) { return lib().render(id, values || {}, saved || {}); }

/* BUILD 104 · The phone message that goes with the email `id`: { title,
   text }, in the shop's words where it wrote some (Settings > Emails, "On
   the phone"), the original words everywhere else; null for an email with
   no phone message. Never more than one line, never longer than a lock
   screen shows. */
async function composePush(id, values) {
  const E = lib();
  const w = E.where(id);
  if (!w) throw new Error('No email called ' + id + '.');
  const rows = {};
  rows[w.key] = await savedRows(w.key);
  const r = E.renderPush(id, values || {}, E.savedPushFrom(id, rows));
  if (r && r.problems.length) {
    console.error('[emails] ' + id + ' (phone): the saved words do not check out, so the original words were used: ' +
                  r.problems.map((p) => p.say).join(' ').slice(0, 300));
  }
  return r;
}

/* BUILD 104 · Out of the 'emails' settings: whether phone messages about
   orders are on, whether each step's message is on, and each step's name
   as customers read it. */
function switchesFrom(row) {
  const E = lib();
  const by = { emails: row || {} };
  return {
    phones: E.phonesOn(by),
    on: (id) => E.isOn(id, by),
    stepName: (kind) => E.stepName(kind, row || {})
  };
}

module.exports = { compose, render, lib, forget, savedRows, composePush, switchesFrom };
