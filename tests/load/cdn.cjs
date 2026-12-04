/* ===========================================================================
   NETLIFY'S CACHE, AS ITS PUBLISHED RULES DESCRIBE IT (build 96)

   Used by the load test's stand-in (site.cjs) and by the gate's test of the
   product list's headers (products-cache.test.cjs), so that both apply one
   rule. Only what Netlify publishes, and nothing more:

     - a response is kept when it says public with an s-maxage, for that many
       seconds, read from Netlify-CDN-Cache-Control first, then
       CDN-Cache-Control, then Cache-Control; never when the header read says
       no-store or private;
     - only GET is kept, and here only a success or a redirect (whether
       Netlify keeps an error that allows it is not published, so it is not
       assumed);
     - the copy is found by the address and its whole query string, unless
       the response names the parameters that matter (Netlify-Vary:
       query=a|b), and then by those alone.
   =========================================================================== */
'use strict';

function header(h, name) {
  const want = name.toLowerCase();
  for (const k of Object.keys(h || {})) if (k.toLowerCase() === want) return String(h[k]);
  return '';
}

/* Seconds Netlify's cache keeps this response for; 0 for not at all. */
function keepFor(h, statusCode) {
  if (statusCode !== undefined && !(statusCode >= 200 && statusCode < 400)) return 0;
  const own = header(h, 'Netlify-CDN-Cache-Control') || header(h, 'CDN-Cache-Control');
  const cc = own || header(h, 'Cache-Control');
  if (!cc || /no-store|private/i.test(cc) || !/public/i.test(cc)) return 0;
  const m = /s-maxage=(\d+)/i.exec(cc) || (own ? /max-age=(\d+)/i.exec(cc) : null);
  return m ? Number(m[1]) : 0;
}

/* The key a copy is found by. */
function keyFor(pathname, search, vary) {
  const q = new URLSearchParams(search || '');
  const m = /(?:^|[,\s])query=([^,\s]+)/i.exec(vary || '');
  const names = m ? m[1].split('|') : null;          // null: the whole query string
  const pairs = [];
  for (const [k, v] of q) if (!names || names.indexOf(k) > -1) pairs.push(k + '=' + v);
  pairs.sort();
  return pathname + (pairs.length ? '?' + pairs.join('&') : '');
}

module.exports = { header, keepFor, keyFor };
