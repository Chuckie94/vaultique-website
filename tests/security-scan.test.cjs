/* ===========================================================================
   THE SECURITY REVIEW'S STANDING CHECKS (website build 94) · SECURITY-REVIEW.md

   Read, not run: every server function, every page script and every tool,
   as they are in this folder. Each check is one the security review made by
   hand, kept here so that a later change cannot quietly undo it.

     1. INJECTION THROUGH AN ADDRESS. Every request a server function makes
        to the website's database (P.svc and the like) is an address with a
        query in it. A value joined into that address is encoded
        (encodeURIComponent, enc, quoted), a fixed word of the code, or one
        reviewed by hand below and found to come from the website's own
        database or to be checked first. A value from a request, joined in
        unencoded, could add a filter of its own.
     2. REQUESTS TO OTHER ADDRESSES (SSRF). Every address a server function
        or tool sends a request to is on the reviewed list below: the
        website's own Supabase, the platform's, a payment gateway, a
        browser push service (checked first, build 94), and this site's own
        feed. A new one fails this test until it is reviewed.
     3. NO CODE MADE FROM TEXT: no eval, new Function or setTimeout with a
        string, anywhere but the vendored libraries.
     4. NO UNESCAPED ATTRIBUTE. Where a page builds HTML as text, a value
        put inside an attribute (src="…", href="…", alt="…") goes through
        the page's escaping (esc, escapeHtml) or a reviewed builder of
        addresses. Build 94 found and fixed two picture addresses that did
        not.
     5. NOTHING SECRET IN THE BROWSER'S FILES: no service key, no secret
        key of a gateway, no private key, in anything a browser downloads.
   =========================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');

let checks = 0, failures = 0;
const ok = (m) => { checks++; console.log('  ✓ ' + m); };
const fail = (m, x) => { checks++; failures++; console.log('  ✗ ' + m + (x ? '\n      ' + String(x).replace(/\n/g, '\n      ') : '')); };
const is = (c, m, x) => (c ? ok(m) : fail(m, x));

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const code = (p) => blankComments(read(p));
const list = (dir, re) => fs.readdirSync(path.join(ROOT, dir)).filter((n) => re.test(n)).map((n) => dir + '/' + n);
const FUNCTIONS = list('netlify/functions', /\.js$/);
const TOOLS = list('tools', /\.c?js$/).concat(fs.existsSync(path.join(ROOT, 'tools/backup')) ? list('tools/backup', /\.c?js$/) : []);
const PAGES = list('assets', /\.js$/).concat(list('assets/admin', /\.js$/), list('assets/admin/settings', /\.js$/));

/* ---- a small reader of JavaScript: strings, comments, regexes, brackets */
function skipString(s, i) {
  const q = s[i];
  for (let j = i + 1; j < s.length; j++) {
    if (s[j] === '\\') { j++; continue; }
    if (q === '`' && s[j] === '$' && s[j + 1] === '{') { j = matchBracket(s, j + 1); continue; }
    if (s[j] === q) return j;
  }
  return s.length;
}
function skipRegex(s, i) {
  let cls = false;
  for (let j = i + 1; j < s.length; j++) {
    if (s[j] === '\\') { j++; continue; }
    if (s[j] === '[') cls = true; else if (s[j] === ']') cls = false;
    else if (s[j] === '/' && !cls) return j;
    else if (s[j] === '\n') return i;
  }
  return i;
}
function regexAllowed(s, i) {
  let k = i - 1;
  while (k >= 0 && /\s/.test(s[k])) k--;
  return k < 0 || /[(,=:[!&|?{};+]/.test(s[k]) || /\breturn$/.test(s.slice(Math.max(0, k - 6), k + 1));
}
/* The index of the bracket closing the one at i. */
function matchBracket(s, i) {
  const open = s[i], close = { '(': ')', '[': ']', '{': '}' }[open];
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (c === '\'' || c === '"' || c === '`') { j = skipString(s, j); continue; }
    if (c === '/' && s[j + 1] === '/') { j = s.indexOf('\n', j); if (j < 0) return s.length; continue; }
    if (c === '/' && s[j + 1] === '*') { j = s.indexOf('*/', j + 2) + 1; if (j <= 0) return s.length; continue; }
    if (c === '/' && regexAllowed(s, j)) { j = skipRegex(s, j); continue; }
    if (c === open) depth++;
    else if (c === close) { depth--; if (depth === 0) return j; }
  }
  return s.length;
}
/* Split at a top-level character (',' or '+'), outside strings and brackets. */
function splitTop(s, sep) {
  const out = [];
  let last = 0;
  for (let j = 0; j < s.length; j++) {
    const c = s[j];
    if (c === '\'' || c === '"' || c === '`') { j = skipString(s, j); continue; }
    if (c === '(' || c === '[' || c === '{') { j = matchBracket(s, j); continue; }
    if (c === '/' && s[j + 1] === '/') { j = s.indexOf('\n', j); if (j < 0) break; continue; }
    if (c === '/' && s[j + 1] === '*') { j = s.indexOf('*/', j + 2) + 1; continue; }
    if (c === '/' && regexAllowed(s, j)) { j = skipRegex(s, j); continue; }
    if (c === sep && !(sep === '+' && (s[j + 1] === '+' || s[j - 1] === '+' || s[j + 1] === '='))) { out.push(s.slice(last, j)); last = j + 1; }
  }
  out.push(s.slice(last));
  return out.map((x) => x.trim()).filter(Boolean);
}
/* Every call of `name(` in a file: its line and its arguments as text. */
function calls(src, nameRe) {
  const out = [];
  const re = new RegExp('(^|[^A-Za-z0-9_$])(' + nameRe + ')\\s*\\(', 'g');
  let m;
  while ((m = re.exec(src))) {
    const at = m.index + m[0].length - 1;
    const end = matchBracket(src, at);
    const before = src.slice(Math.max(0, m.index - 30), m.index + 1);
    if (/function\s*$|async\s*$/.test(before.trim().replace(/[A-Za-z0-9_$]*$/, ''))) continue;
    out.push({ line: src.slice(0, at).split('\n').length, args: splitTop(src.slice(at + 1, end), ','), text: src.slice(m.index, end + 1) });
  }
  return out;
}
/* The pieces of a joined-up string, a template's ${...} parts included. */
function pieces(expr) {
  const out = [];
  splitTop(expr, '+').forEach((p) => {
    if (p[0] === '`') {
      const inner = p.slice(1, -1);
      for (let j = 0; j < inner.length; j++) {
        if (inner[j] === '\\') { j++; continue; }
        if (inner[j] === '$' && inner[j + 1] === '{') {
          const e = matchBracket(inner, j + 1);
          out.push(inner.slice(j + 2, e).trim());
          j = e;
        }
      }
    } else out.push(p);
  });
  return out;
}
const literal = (p) => /^'(?:[^'\\]|\\.)*'$|^"(?:[^"\\]|\\.)*"$|^`[^`$]*`$|^-?\d+$/.test(p);
/* A piece wholly inside brackets, without them: (a || b) is a || b. */
function strip(p) {
  let x = p.trim();
  while (x[0] === '(' && matchBracket(x, 0) === x.length - 1) x = x.slice(1, -1).trim();
  return x.replace(/\s+/g, ' ');
}
/* The source with every comment turned to spaces (lines kept), so that a
   word in a comment is never taken for code. */
function blankComments(src) {
  let out = '';
  for (let j = 0; j < src.length; j++) {
    const c = src[j];
    if (c === '\'' || c === '"' || c === '`') { const e = skipString(src, j); out += src.slice(j, e + 1); j = e; continue; }
    if (c === '/' && src[j + 1] === '/') { let e = src.indexOf('\n', j); if (e < 0) e = src.length; out += ' '.repeat(e - j); j = e - 1; continue; }
    if (c === '/' && src[j + 1] === '*') { let e = src.indexOf('*/', j + 2); e = e < 0 ? src.length : e + 2; out += src.slice(j, e).replace(/[^\n]/g, ' '); j = e - 1; continue; }
    if (c === '/' && regexAllowed(src, j)) { const e = skipRegex(src, j); out += src.slice(j, e + 1); j = e; continue; }
    out += c;
  }
  return out;
}

/* =========================================================================
   1. What goes into an address to the website's database.
   ========================================================================= */
const ENCODED = /^(enc|encR|encodeURIComponent|quoted|P\.enc)\(/;
const MAPPED = /\.map\((enc|encR|encodeURIComponent)\)\.join\(|\.map\(\(?\w+\)? => (enc|encR|encodeURIComponent)\(/;
/* Reviewed by hand for build 94, each as it is written in the code: where
   the value comes from, and why it needs no encoding. */
const REVIEWED_IN_ADDRESS = {
  'pay.order_id': 'a payment row read from the website\'s own database (a uuid)',
  'row.order_id': 'a payment or refund row read from the website\'s own database (a uuid)',
  'prev.order_id': 'a payment row read from the website\'s own database (a uuid)',
  'order.id': 'an order row read from the website\'s own database (a uuid)',
  'now.id': 'an order row read from the website\'s own database (a uuid)',
  'placed.id': 'the order the database has just made (place_order\'s answer, a uuid)',
  'orderId': 'an order id read from the website\'s own database',
  'key': 'account-signup: an HMAC fingerprint in hexadecimal (fp), never the address itself',
  'id': 'account-delete: encodeURIComponent(who.id) just above',
  'span': 'pay-reconcile: a time window built from Date and enc()',
  'notYet': '_pay.js: a fixed condition of the code',
  'open': '_refund.js: a fixed condition of the code',
  'by': '_refund.js: built from enc() just above',
  'turn': '_pay.js: built from encodeURIComponent just above, or a fixed condition',
  'moment': '_risk.js: one of the four fixed moments (payment_start, payment_paid, refund, order_placed)',
  'col': '_risk.js and order-progress.js: a fixed column name chosen by the code',
  "guard || ''": "order-progress.js: a fixed condition ('&status=eq.dispatched') or nothing",
  'cols': 'order-progress.js ask(): the fixed column lists COLS, SHIP_COLS and HOLD_COLS, joined by the code (build 103)',
  "hold ? '&tracking_hold_at=is.null' : ''": "order-progress.js: a fixed condition (not held, once supabase-tracking.sql is there) or nothing (build 103)",
  "lower ? ',risk_level.in.(' + lower + ')' : ''": '_risk.js: the fixed risk levels below this one',
  "sid ? '&or=(session_id.is.null,session_id.neq.' + enc(sid) + ')' : ''": '_staff.js: enc() inside',
  'mine': "rewards.js: 'rewards_codes?user_id=eq.' + encodeURIComponent(me.id), built just above",
  'Number(seen.tries)': 'rewards.js: a number',
  "OPEN.join(',')": '_refund.js: the fixed open states',
  'user.id': "admin-users: the id Supabase gave the login it has just made",
  'who.id': 'admin-users: an administrator row read back by adminRow, its id checked to be a uuid first',
  'encodeURIComponent(id)': 'encoded',
  'encodeURIComponent(who.id)': 'encoded',
  /* Helpers that pass on the address their caller gave: each caller is
     read on its own above. */
  'pathAndQuery': 'account-portal rows(): passes on its caller\'s address',
  'urlPath': 'admin-users svc(): passes on its caller\'s address',
  'path': "chat-push db(): passes on its caller's address; the one built in the file uses encodeURIComponent",
  'q': "health.js: the fixed probes of the LATER list; order-progress.js: built from ids.map(enc) just above",
  'table': "chat-push: one of two fixed table names (chat_push, chat_reply_push)",
  'sub.id': 'chat-push: a subscription row\'s own id, read from the database',
  "msgs ? ',customer_id' : ''": "order-progress.js: a fixed column, once supabase-tracking-messages.sql is there (build 104), or nothing",
  'this.cols': '_order-messages.js: the fixed column lists of order-progress.js (COLS, SHIP_COLS, HOLD_COLS, customer_id), given by the code (build 104)',
};
const SVC_NAMES = 'svc|P\\.svc|P\\(\\)\\.svc|db';
/* Which argument is the address: the second, but the third for admin-users'
   own helper svc(site, serviceKey, path) and chat-push's db(url, key, path). */
const ADDRESS_ARG = { 'netlify/functions/admin-users.js': 2, 'netlify/functions/chat-push.js': 2 };
const unknownSvc = [];
let svcCalls = 0;
FUNCTIONS.forEach((f) => {
  const src = code(f);
  calls(src, SVC_NAMES).forEach((c) => {
    const name = c.text.replace(/^[^A-Za-z]/, '');
    const where = c.args[/^db\(/.test(name) || /^svc\(site,/.test(name) ? (ADDRESS_ARG[f] || 1) : 1];
    if (!where || /^\{/.test(where)) return;
    svcCalls++;
    pieces(where).forEach((p) => {
      const x = strip(p);
      if (literal(x) || ENCODED.test(x) || MAPPED.test(x) || /^[A-Z][A-Z0-9_]*$/.test(x)) return;
      if (Object.prototype.hasOwnProperty.call(REVIEWED_IN_ADDRESS, x)) return;
      unknownSvc.push(f + ':' + c.line + '  ' + x);
    });
  });
});
console.log('\n1. What goes into an address to the website\'s database');
is(svcCalls > 150, 'every request to the database was read (' + svcCalls + ' of them)', svcCalls);
is(unknownSvc.length === 0, 'every value joined into one is encoded, a fixed word of the code, or reviewed (from the website\'s own database)',
   unknownSvc.join('\n'));
/* The two places build 94 fixed: values from a gateway, quoted and encoded. */
const ar = read('netlify/functions/after-restore.js');
is(/tx_ref=in\.\(' \+ quoted\(part\) \+ '\)/.test(ar) && /provider_tx_id=in\.\(' \+ quoted\(ids\) \+ '\)/.test(ar) &&
   /const quoted = \(list\) => list\.map\(\(v\) => '"' \+ enc\(String\(v\)\.replace\(\/\[\\\\"\]\/g, '\\\\\$&'\)\) \+ '"'\)/.test(ar),
   'after-restore: a gateway\'s references are quoted, escaped and encoded (build 94; before, a reference holding & or # could split the address)');
{
  const enc = encodeURIComponent;
  const quoted = (lst) => lst.map((v) => '"' + enc(String(v).replace(/[\\"]/g, '\\$&')) + '"').join(',');
  const back = decodeURIComponent(quoted(['VB-1', 'a"b', 'c\\d', 'e,f&g#h)']));
  is(back === '"VB-1","a\\"b","c\\\\d","e,f&g#h)"' && !/[&#]/.test(quoted(['e,f&g#h)'])),
     'and quoting keeps each value one value: & and # encoded, quotes and backslashes escaped as PostgREST reads them', back);
}

/* =========================================================================
   2. Requests to other addresses.
   ========================================================================= */
/* Reviewed by hand for build 94: the start of every address a request goes
   to, by file. A request to anything else fails this test until reviewed. */
const REVIEWED_FETCH = {
  'netlify/functions/_lenco.js': ['base + p'],                                         // Lenco's API, base from Netlify (LENCO_API_BASE_*) or Lenco's own
  'netlify/functions/_pay.js': ["url.replace(/\\/+$/, '') + '/rest/v1/' + pathAndQuery", 'flwBase() + p',
    "url.replace(/\\/+$/, '') + '/rest/v1/rpc/is_admin'", "url.replace(/\\/+$/, '') + '/rest/v1/rpc/' + fn",
    "url.replace(/\\/+$/, '') + '/auth/v1/user'"],                                     // the website's Supabase (config.js); Flutterwave
  'netlify/functions/_refund.js': ['P.flwBase() + p'],
  'netlify/functions/_rewards.js': ["platformUrl() + '/rest/v1/rpc/' + fn"],            // the platform's Supabase
  'netlify/functions/_seo-data.js': ["`${url.replace(/\\/+$/, '')}/rest/v1/${table}?${query}`", "`${url.replace(/\\/+$/, '')}/rest/v1/rpc/preview_ok`"],
  'netlify/functions/account-delete.js': ["authBase() + '/user'", "authBase() + '/admin/users/' + encodeURIComponent(id)"],
  'netlify/functions/account-portal.js': ["url.replace(/\\/+$/, '') + '/auth/v1/user'"],
  'netlify/functions/account-signup.js': ['authBase() + path'],
  'netlify/functions/admin-users.js': ['`${site.url}/rest/v1/rpc/is_shop_owner`', '`${site.url}${urlPath}`', '`${site.url}/auth/v1/user`'],
  'netlify/functions/chat-push.js': ['`${cfgUrl}/rest/v1/${path}`', 'sub.endpoint'],    // sub.endpoint: only after pushAllowed (checked below)
  'netlify/functions/product-pulse.js': ['`${POS_URL}/rest/v1/rpc/${DOOR}_stamp`', '`${POS_URL}/rest/v1/app_state?id=eq.${STATE_ROW}&select=updated_at`',
    '`${url}/rest/v1/${PULSE_TABLE}?id=eq.${PULSE_ID}&select=*`', '`${url}/rest/v1/${PULSE_TABLE}?on_conflict=id`'],
  'netlify/functions/products.js': ['`${POS_URL}/rest/v1/rpc/${DOOR}`', '`${POS_URL}/rest/v1/app_state?id=eq.${STATE_ROW}&select=*`'],
  'netlify/functions/rewards.js': ["site.url.replace(/\\/+$/, '') + '/auth/v1/user'",
    "site.url.replace(/\\/+$/, '') + '/auth/v1/admin/users/' + encodeURIComponent(userId)", "site.url.replace(/\\/+$/, '') + '/rest/v1/rpc/' + fnName"],
  'netlify/functions/send-email.js': ["`${url.replace(/\\/+$/, '')}/rest/v1/rpc/${fn}`"],
  'netlify/functions/site-prune.js': ["url + '/rest/v1/rpc/site_prune'"],
  'netlify/functions/supabase-keys.js': ['siteBase() + path'],                         // the website's Supabase (config.js), at paths fixed in check() (build 95, D12)
  'netlify/functions/sitemap.js': ['`${base}/api/products`'],                            // this site's own feed, its address checked first (build 94)
  'netlify/functions/visit-where.js': ["url + '/rest/v1/site_events?select=id&limit=1&session=eq.' + encodeURIComponent(session) + '&at=gt.' + encodeURIComponent(since)",
    "url + '/rest/v1/site_places?on_conflict=session'"],
  'tools/backup/backup.cjs': ['cfg.supabaseUrl + p', "cfg.supabaseUrl + '/rest/v1/backup_runs'",
    "cfg.supabaseUrl + '/rest/v1/backup_runs?at=lt.' + encodeURIComponent(new Date(Date.now() - 183 * 86400000).toISOString())"],
  'tools/backup/restore.cjs': ["base + '/storage/v1/object/' + encodeURIComponent(bucket) + '/' + name.split('/').map(encodeURIComponent).join('/')"],
  'tools/backup/s3.cjs': ["endpoint + path + (qs ? '?' + qs : '')"],
  'tools/live-check.cjs': ['BASE + p', "BASE + '/sitemap.xml'", "sb.url + '/rest/v1/' + p"],   // the address it was given, and that site's own Supabase
  'tools/hsts.cjs': ['fetchFn(url, { redirect: \'manual\', signal: ctl.signal, headers: { \'User-Agent\': \'vaultique-live-check\' } })'],
};
const seenFetch = [], unknownFetch = [];
FUNCTIONS.concat(TOOLS).forEach((f) => {
  const src = code(f);
  calls(src, 'fetch').forEach((c) => {
    const first = (c.args[0] || '').replace(/\s+/g, ' ').trim();
    seenFetch.push(f + ': ' + first);
    const ok1 = (REVIEWED_FETCH[f] || []).some((r) => r.replace(/\s+/g, ' ') === first);
    if (!ok1) unknownFetch.push(f + ':' + c.line + '  fetch(' + first + ', …)');
  });
});
console.log('\n2. Requests to other addresses');
is(seenFetch.length >= 40, 'every outgoing request was read (' + seenFetch.length + ' of them)', seenFetch.length);
is(unknownFetch.length === 0, 'each goes to an address on the reviewed list: the website\'s Supabase, the platform\'s, a gateway, a push service, this site', unknownFetch.join('\n'));
const cp = read('netlify/functions/chat-push.js');
const guard = cp.indexOf('if (!pushAllowed(sub.endpoint))'), send = cp.indexOf('status = await pushOne(sub, payload, keys)');
is(guard > 0 && send > guard && (cp.match(/pushOne\(/g) || []).length === 2,
   'a push goes out only after pushAllowed has passed its address (one call of pushOne, behind the check)');
is(/if \(!\/\^https\?:\\\/\\\/\[a-z0-9\.-\]\+\(:\\d\{1,5\}\)\?\$\/i\.test\(base\)\) throw/.test(read('netlify/functions/sitemap.js')),
   'the sitemap asks only its own address for the feed, checked to be one before it asks');

/* =========================================================================
   3. No code made from text.
   ========================================================================= */
console.log('\n3. No code made from text');
const made = [];
FUNCTIONS.concat(TOOLS, PAGES, ['sw.js']).forEach((f) => {
  const src = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/.*$/gm, '$1');
  const re = /\beval\s*\(|\bnew\s+Function\s*\(|\b(setTimeout|setInterval)\s*\(\s*['"`]/g;
  let m;
  while ((m = re.exec(src))) made.push(f + ':' + src.slice(0, m.index).split('\n').length + '  ' + m[0]);
});
is(made.length === 0, 'no eval, new Function, or setTimeout with a string, in any function, tool or page script', made.join('\n'));

/* =========================================================================
   4. No unescaped attribute where a page builds HTML as text.
   ========================================================================= */
console.log('\n4. Values inside attributes, where a page builds HTML as text');
const SAFE_IN_ATTRIBUTE = /^(esc|escapeHtml|escAttr|E\.esc|waGeneral|waEnquiry|waUrl|encodeURIComponent)\(/;
const unescaped = [];
let attrs = 0;
PAGES.forEach((f) => {
  const src = code(f);
  const re = /=\\?["']\s*'\s*\+\s*/g;       // ...src="' + value
  let m;
  while ((m = re.exec(src))) {
    const rest = src.slice(m.index + m[0].length, m.index + m[0].length + 200);
    const lineStart = src.lastIndexOf('\n', m.index) + 1;
    const line = src.slice(lineStart, src.indexOf('\n', m.index));
    if (!/innerHTML|insertAdjacentHTML|html\s*[+]?=|return\s+'<|'<[a-z]/i.test(line + src.slice(Math.max(0, lineStart - 300), lineStart))) continue;
    attrs++;
    const value = splitTop(rest.split(/\+\s*'"|\+\s*"'/)[0], '+')[0] || '';
    if (SAFE_IN_ATTRIBUTE.test(value.trim()) || literal(value.trim()) || /^\d|^[A-Z][A-Z0-9_]*\b/.test(value.trim())) continue;
    unescaped.push(f + ':' + src.slice(0, m.index).split('\n').length + '  ' + line.trim().slice(0, 140));
  }
});
/* Each reviewed by hand for build 94: what the value is, and why it needs
   no escaping. Matched by file and the start of the line. */
const REVIEWED_ATTRS = [
  ['assets/app.js', "return '<div class=\"' + (cls || 'p')", 'a class name chosen by the code'],
  ['assets/app.js', "parts.push('<a class=\"dl-more\" href=\"' + pathFor('policies')", 'the site\'s own path to its policies page'],
  ['assets/app.js', "return '<option value=\"' + i + '\"'", 'a number'],
  ['assets/app.js', "? '<select id=\"od_' + f.key + '\" autocomplete=\"' + f.ac", 'the checkout\'s own field names (a fixed list)'],
  ['assets/app.js', "? '<textarea id=\"od_' + f.key + '\" rows=\"2\"", 'the fixed field names; v is esc() of the saved value'],
  ['assets/app.js', ": '<input type=\"' + f.type + '\" id=\"od_' + f.key", 'the fixed field names and types; v is esc() of the saved value'],
  ['assets/app.js', "'<textarea id=\"od_notes\" rows=\"2\" maxlength=\"300\" placeholder=\"' +", 'one of two fixed sentences'],
  ['assets/app.js', "return '<button type=\"button\" class=\"btn ' + (n ? 'btn-outline' : 'btn-gold') + ' pm-cardbtn\" data-issuer=\"' +", 'a fixed class; i.key from the fixed list ISSUERS'],
  ['assets/app.js', "'<div class=\"grid\" id=\"' + gridId + '\"></div></div>';", 'an id the code made'],
  ['assets/app.js', "for (var i = 1; i <= 5; i++) out += '<span class=\"' + (i <= r ? 'on' : '')", 'a fixed class'],
  ['assets/app.js', "return '<span class=\"' + (cls || 'stars')", 'a class chosen by the code'],
  ['assets/app.js', "'<div class=\"rv-stars\" id=\"rvStars\">' + [1, 2, 3, 4, 5].map(", 'a number from 1 to 5'],
  ['assets/app.js', "html += '<details class=\"pol-item\" id=\"pol-' + sg + '\" data-slug=\"' + sg", 'slug(): letters, digits and hyphens only'],
  ['assets/admin/analytics.js', "html: '<svg viewBox=\"0 0 20 28\" width=\"' + w", 'numbers and colours chosen by the code'],
  ['assets/admin/analytics.js', "'fill=\"' + fill + '\" stroke=\"' + ink", 'colours chosen by the code'],
  ['assets/admin/analytics.js', "'<circle cx=\"10\" cy=\"10\" r=\"3.2\" fill=\"' + ink", 'a colour chosen by the code'],
  ['assets/admin/policies.js', "var row = document.querySelector('.pol-row[data-id=\"' + showId", 'a selector, not HTML: a policy\'s own id'],
];
const left = unescaped.filter((u) => !REVIEWED_ATTRS.some(([f, start]) => u.indexOf(f + ':') === 0 && u.indexOf(start) > -1));
const stale = REVIEWED_ATTRS.filter(([f, start]) => !unescaped.some((u) => u.indexOf(f + ':') === 0 && u.indexOf(start) > -1));
is(attrs > 10, 'every value put inside an attribute was read (' + attrs + ')');
is(left.length === 0, 'each is escaped (esc, escapeHtml), built by a reviewed maker of addresses, or reviewed by hand (' +
   REVIEWED_ATTRS.length + ': numbers, fixed words, ids the code made)', left.join('\n'));
is(stale.length === 0, 'and every line reviewed by hand is still there as reviewed', stale.map((x) => x[0] + ': ' + x[1]).join('\n'));
const app = read('assets/app.js');
is(/src="' \+ esc\(src\) \+ '">/.test(app) && /<img src="' \+ esc\(s\) \+ '" alt="">/.test(app),
   'the two picture addresses build 94 found unescaped (the quick view and the product\'s thumbnails) are escaped');

/* =========================================================================
   5. Nothing secret in what a browser downloads.
   ========================================================================= */
console.log('\n5. Nothing secret in what a browser downloads');
const SHIPPED = ['index.html', 'admin.html', 'sw.js', 'config.example.js'].filter((f) => fs.existsSync(path.join(ROOT, f))).concat(PAGES);
const SECRETS = [
  [/FLWSECK(_TEST)?-[0-9a-f]{20,}/i, 'a Flutterwave secret key'],
  [/-----BEGIN (RSA |EC )?PRIVATE KEY-----/, 'a private key'],
  [/eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]*cm9sZSI6InNlcnZpY2Vfcm9sZS[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+/, 'a Supabase service key'],
  [/sk_(live|test)_[0-9A-Za-z]{16,}/, 'a secret API key'],
];
const found = [];
SHIPPED.forEach((f) => {
  const src = read(f);
  SECRETS.forEach(([re, what]) => { if (re.test(src)) found.push(f + ': ' + what); });
});
is(SHIPPED.length > 40 && found.length === 0, 'none of the ' + SHIPPED.length + ' files a browser downloads holds a secret key, a private key or a service key', found.join('\n'));
const browser = PAGES.map(code).join('\n');
is(!/process\.env/.test(browser), 'and no page script reads Netlify\'s settings: a secret\'s name appears only in words telling the owner where to put it');

console.log(failures ? '\n  ✗ ' + failures + ' of ' + checks + ' checks FAILED' : '\n  the security review\'s standing checks: all ' + checks + ' checks passed');
process.exit(failures ? 1 : 0);
