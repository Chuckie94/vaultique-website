/* =====================================================================
   Vaultique Boutique Point — HSTS: how long, and ready for the preload
   list (build 94)
   ---------------------------------------------------------------------
   Strict-Transport-Security tells a browser that has visited the shop to
   use only HTTPS for it, for max-age seconds. Netlify sends its own on a
   site with HTTPS; tools/build-site.cjs adds one only when Netlify holds
   HSTS_PRELOAD = on (step 10). tools/live-check.cjs (section 10) asks the
   live site through gather() and prints verdict().

   HOW LONG: at least a year (31536000 seconds), which is Netlify's own.

   THE PRELOAD LIST (hstspreload.org) is a list built into the browsers:
   a domain on it is HTTPS-only even on a first visit. It is optional,
   hard to leave (months), and binds every subdomain. Its requirements,
   each checked here on the shop's own domain without its "www.":
     1. http:// redirects to https:// on the same host first;
     2. https:// answers;
     3. exactly one Strict-Transport-Security header there (on the
        redirect itself, when the bare domain redirects to www);
     4. max-age at least a year;
     5. includeSubDomains;
     6. preload;
     7. www, when it exists, answers over HTTPS.

   Nothing here changes anything: two ordinary GETs and a DNS lookup.
   ===================================================================== */
'use strict';

const YEAR = 31536000;

/* One header as fetch() gives it: two arriving are joined with ", ".
   A browser obeys only the first (RFC 6797, 8.1). */
function parse(value) {
  const v = String(value == null ? '' : value);
  const count = (v.match(/max-age\s*=/gi) || []).length;
  const first = v.split(',')[0];
  const m = /(?:^|;)\s*max-age\s*=\s*"?(\d+)"?\s*(?:;|$)/i.exec(first);
  const has = (word) => new RegExp('(?:^|;)\\s*' + word + '\\s*(?:;|$)', 'i').test(first);
  return { present: count > 0, count, maxAge: m ? Number(m[1]) : null, sub: has('includesubdomains'), preload: has('preload') };
}

const days = (s) => Math.floor(Number(s) / 86400);

/* How long, on the page as visitors get it: 'none', 'long' or 'short'. */
function length(header) {
  const h = parse(header);
  if (!h.present || h.maxAge == null) return { verdict: 'none', days: null };
  return { verdict: h.maxAge >= YEAR ? 'long' : 'short', days: days(h.maxAge), twice: h.count > 1 };
}

/* The domain the preload list would take: the host without "www.", or
   null where the list does not apply (a netlify.app address, a computer
   on the network, an IP address). */
function domainOf(base) {
  let host;
  try { host = new URL(base).hostname.toLowerCase(); } catch (e) { return null; }
  if (/\.netlify\.app$/.test(host) || host === 'localhost' || !/\./.test(host) || /^[\d.]+$/.test(host) || /:/.test(host)) return null;
  return host.replace(/^www\./, '');
}

/* What the preload list would say, from what gather() saw. */
function preload(facts) {
  const f = facts || {};
  const wants = [];
  const unknown = [];
  const http = f.http || {};
  const https = f.https || {};
  if (http.error) unknown.push('http://' + f.domain + ' could not be asked (' + http.error + ')');
  else {
    let to = null;
    try { to = http.location ? new URL(http.location, 'http://' + f.domain + '/') : null; } catch (e) { to = null; }
    if (!(http.status >= 300 && http.status < 400 && to && to.protocol === 'https:' && to.hostname.toLowerCase() === f.domain)) {
      wants.push('http://' + f.domain + ' must redirect to https://' + f.domain + ' first' +
        (to ? ' (it goes to ' + to.protocol + '//' + to.host + ')' : ' (it answered ' + (http.status || 'nothing') + ')'));
    }
  }
  if (https.error) wants.push('https://' + f.domain + ' must answer (' + https.error + ')');
  else {
    const h = parse(https.header);
    const where = https.status >= 300 && https.status < 400 ? 'on https://' + f.domain + '\'s redirect' : 'on https://' + f.domain;
    if (!h.present) wants.push('a Strict-Transport-Security header ' + where);
    else {
      if (h.count > 1) wants.push('exactly one Strict-Transport-Security header ' + where + ' (' + h.count + ' arrive)');
      if (!(h.maxAge >= YEAR)) wants.push('max-age of at least a year ' + where + ' (it is ' + (h.maxAge == null ? 'missing' : days(h.maxAge) + ' days') + ')');
      if (!h.sub) wants.push('includeSubDomains ' + where);
      if (!h.preload) wants.push('preload ' + where);
    }
  }
  if (f.www && f.www.exists && f.www.error) wants.push('www.' + f.domain + ' must answer over HTTPS (' + f.www.error + ')');
  return { ready: wants.length === 0 && unknown.length === 0, wants, unknown };
}

/* One GET, without following a redirect. fetchFn is the built-in fetch,
   or a stand-in in the tests. */
async function ask(fetchFn, url, ms) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms || 15000);
  try {
    const r = await fetchFn(url, { redirect: 'manual', signal: ctl.signal, headers: { 'User-Agent': 'vaultique-live-check' } });
    try { if (r.body && r.body.cancel) await r.body.cancel(); } catch (e) { /* already done */ }
    return { status: r.status, location: r.headers.get('location') || '', header: r.headers.get('strict-transport-security') || '' };
  } catch (e) {
    const why = e && e.name === 'AbortError' ? 'no answer in ' + Math.round((ms || 15000) / 1000) + ' s'
      : String((e && e.cause && (e.cause.code || e.cause.message)) || (e && e.message) || e);
    return { error: why };
  } finally {
    clearTimeout(timer);
  }
}

/* Everything verdict() needs, asked of the live site. lookup is
   dns.promises.lookup, or a stand-in. */
async function gather(base, fetchFn, lookup) {
  const domain = domainOf(base);
  if (!domain) return { domain: null };
  const out = { domain };
  out.http = await ask(fetchFn, 'http://' + domain + '/');
  out.https = await ask(fetchFn, 'https://' + domain + '/');
  let exists = false;
  try { await lookup('www.' + domain); exists = true; } catch (e) { exists = false; }
  out.www = { exists };
  if (exists) {
    const w = await ask(fetchFn, 'https://www.' + domain + '/');
    if (w.error) out.www.error = w.error;
  }
  return out;
}

module.exports = { YEAR, parse, length, domainOf, preload, gather, _internals: { ask, days } };
