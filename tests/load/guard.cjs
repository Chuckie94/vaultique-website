/* ===========================================================================
   WHERE A LOAD TEST MAY BE SENT, AND NOWHERE ELSE (build 96)

   A load test sends thousands of requests. Sent to the wrong address it is
   an attack on a real shop, a real payment company or a real database, so
   this decides, before a single request goes out, whether the address is
   one of the two places a load test is for:

     1. THE STAND-IN on this computer (127.0.0.1, ::1 or localhost): the
        website's own functions, run here, in front of a stand-in for every
        outside service (tests/load/site.cjs and upstream.cjs).

     2. A STAGING COPY of the website: a Netlify branch deploy or deploy
        preview (an address of the form  name--site.netlify.app), named in
        LOAD_STAGING_URL, and only with LOAD_STAGING_OWN_DATABASES=yes, which
        is the owner saying that copy reads its own Supabase and its own copy
        of the platform, never the shop's.

   EVERYTHING ELSE IS REFUSED, and these always, whatever is set:
     - the live shop (vaultiqueboutique.com and anything under it);
     - a site's main Netlify address (site.netlify.app, which IS the live
       site), as against a branch copy (branch--site.netlify.app);
     - Supabase (*.supabase.co, *.supabase.com), where the shop's and the
       platform's databases live;
     - Lenco (*.lenco.co) and Flutterwave (*.flutterwave.com), live or test.
   A load test is never sent to any of these without the owner's yes, and
   this file has no way to give it.
   =========================================================================== */
'use strict';

const NEVER = [
  [/(^|\.)vaultiqueboutique\.com$/i, 'the live shop'],
  [/(^|\.)supabase\.(co|com|in)$/i, 'Supabase, where the shop\'s and the platform\'s databases are'],
  [/(^|\.)lenco\.co$/i, 'Lenco, the payment gateway'],
  [/(^|\.)flutterwave\.com$/i, 'Flutterwave, the payment gateway'],
  [/(^|\.)f4b-flutterwave\.com$/i, 'Flutterwave, the payment gateway'],
];

function hostOf(address) {
  let u;
  try { u = new URL(String(address || '')); } catch (e) { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  return u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
}

function loopback(host) {
  return host === 'localhost' || host === '::1' || /^127(\.\d{1,3}){3}$/.test(host);
}

/* { ok: true, kind: 'stand-in' | 'staging' }  or  { ok: false, why } */
function check(address, env) {
  env = env || process.env;
  const host = hostOf(address);
  if (!host) return { ok: false, why: 'that is not an http(s) address: ' + String(address).slice(0, 80) };
  for (const [re, what] of NEVER) {
    if (re.test(host)) return { ok: false, why: host + ' is ' + what + '. A load test is never sent there.' };
  }
  if (loopback(host)) return { ok: true, kind: 'stand-in', host };

  const staging = hostOf(env.LOAD_STAGING_URL);
  if (!staging) {
    return { ok: false, why: host + ' is not the stand-in on this computer, and no staging copy is named (LOAD_STAGING_URL).' };
  }
  if (staging !== host) {
    return { ok: false, why: host + ' is not the staging copy named in LOAD_STAGING_URL (' + staging + ').' };
  }
  /* Netlify gives a branch deploy name--site.netlify.app and a deploy
     preview deploy-preview-N--site.netlify.app. The site's own address,
     site.netlify.app, serves the live shop. */
  if (!/^[a-z0-9-]+--[a-z0-9-]+\.netlify\.app$/.test(host)) {
    return { ok: false, why: host + ' is not a Netlify branch deploy or deploy preview (name--site.netlify.app). ' +
      'The site\'s own address, site.netlify.app, is the live shop.' };
  }
  if (String(env.LOAD_STAGING_OWN_DATABASES || '').toLowerCase() !== 'yes') {
    return { ok: false, why: 'LOAD_STAGING_OWN_DATABASES is not "yes". The staging copy must read its own Supabase and its own ' +
      'copy of the platform: otherwise the load lands on the shop\'s real databases.' };
  }
  return { ok: true, kind: 'staging', host };
}

/* Throws, with the reason, unless the address may be used. */
function assertAllowed(address, env) {
  const r = check(address, env);
  if (!r.ok) {
    const e = new Error('REFUSED: ' + r.why);
    e.refused = true;
    throw e;
  }
  return r;
}

module.exports = { check, assertAllowed, NEVER, _internals: { hostOf, loopback } };
