/* =====================================================================
   Vaultique Boutique Point — /unsubscribe (website build 93)
   ---------------------------------------------------------------------
   Coming off the list, or stopping product alerts, without signing in.

   GET  /unsubscribe                 a page: your email address, one button
   POST email=…                      that button: off the newsletter at once.
                                     The same answer whether or not the
                                     address was on the list, so the page
                                     tells nobody who subscribes. A few an
                                     hour from one connection.
   GET  ?t=TOKEN                     from the link in an email: a page with
                                     one button (_unsubscribe.js signs the
                                     link, so it works for that address or
                                     account only)
   POST t=TOKEN                      that button: done
   POST ?t=TOKEN with the body       a mail client's own Unsubscribe button
        List-Unsubscribe=One-Click   (RFC 8058): done, no page

   WHY A BUTTON AND NOT JUST THE LINK, as for coming back (newsletter.js):
   some email services open every link in a message to check it for
   danger before the person sees it. A link that unsubscribed by being
   opened would take people off the list who never asked.

   Nothing here deletes anybody: the address stays on the list, marked as
   left and how (supabase-accounts.sql, newsletter_leave), which is what
   stops any form signing it up again. Product alerts are let go: they are
   the customer's own requests, made one piece at a time, and asked for
   again they come back.
   ===================================================================== */
'use strict';
const P = require('./_pay');
const U = require('./_unsubscribe');
const { settings } = require('./_seo-data');

const MAILISH = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const enc = encodeURIComponent;

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* The pages: plain, self-contained, not for search engines, as the
   newsletter's own (newsletter.js). */
function page(status, shop, home, title, lines, form) {
  const body = '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="robots" content="noindex">' +
    '<title>' + esc(title) + ' · ' + esc(shop) + '</title>' +
    '<style>body{margin:0;font:16px/1.55 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f6f4ef;color:#1d2433}' +
    'main{max-width:30rem;margin:12vh auto;padding:2rem 1.5rem;background:#fff;border-radius:14px;box-shadow:0 1px 3px rgba(0,0,0,.08)}' +
    'h1{font-size:1.35rem;margin:0 0 .75rem}p{margin:.6rem 0}label{display:block;margin:.8rem 0 .3rem;font-weight:600}' +
    'input{font:inherit;width:100%;box-sizing:border-box;padding:.65rem .8rem;border:1px solid #c9c4b8;border-radius:10px}' +
    'button{font:inherit;margin-top:.9rem;padding:.7rem 1.2rem;border:0;border-radius:999px;background:#1d2a4a;color:#fff;cursor:pointer}' +
    'a{color:#1d2a4a}.small{font-size:.9rem;color:#5b6170}' +
    '@media (max-width:520px){main{margin:8vh 16px}}</style></head><body><main>' +
    '<h1>' + esc(title) + '</h1>' +
    lines.map((l) => '<p>' + esc(l) + '</p>').join('') +
    (form || '') +
    (home ? '<p class="small"><a href="' + esc(home) + '/">Back to ' + esc(shop) + '</a></p>' : '') +
    '</main></body></html>';
  return {
    statusCode: status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    },
    body,
  };
}
const plain = (status, text) => ({ statusCode: status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }, body: text });

const EMAIL_FORM = '<form method="post" action="/.netlify/functions/unsubscribe">' +
  '<label for="email">Your email address</label>' +
  '<input id="email" name="email" type="email" autocomplete="email" required maxlength="200">' +
  '<button type="submit">Unsubscribe</button></form>';

function rawBody(event) {
  return event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : String(event.body || '');
}
function formBody(event) {
  const raw = rawBody(event);
  if (raw.length > 4000) return {};
  const type = String((event.headers || {})['content-type'] || (event.headers || {})['Content-Type'] || '');
  if (/application\/json/i.test(type)) { try { return JSON.parse(raw || '{}') || {}; } catch (e) { return {}; } }
  return Object.fromEntries(new URLSearchParams(raw));
}

async function shopName() {
  try { return ((await settings('general')) || {}).businessName || 'Vaultique Boutique Point'; }
  catch (e) { return 'Vaultique Boutique Point'; }
}

/* Off the newsletter. The database's own way (newsletter_leave), or,
   before supabase-accounts.sql has been run, the address marked as left
   directly, as Admin > Subscribers does. */
async function leaveNewsletter(email, via) {
  try {
    return (await P.svc('POST', 'rpc/newsletter_leave', { p_email: email, p_via: via })) === true;
  } catch (e) {
    if (!/PGRST202|Could not find the function|database: 404\b/i.test(String(e && e.message))) throw e;
    const like = email.replace(/[\\%_]/g, (c) => '\\' + c).replace(/\*/g, '\\*');
    const gone = await P.svc('PATCH', 'subscribers?email=ilike.' + enc(like) + '&unsubscribed_at=is.null',
                             { unsubscribed_at: new Date().toISOString() }, 'return=representation');
    return Array.isArray(gone) && gone.some((r) => String(r.email || '').trim().toLowerCase() === email);
  }
}

/* Product alerts let go: those still waiting. */
async function stopAlerts(customerId) {
  try {
    const gone = await P.svc('DELETE', 'product_alerts?customer_id=eq.' + enc(customerId) + '&sent_at=is.null',
                             undefined, 'return=representation');
    return Array.isArray(gone) ? gone.length : 0;
  } catch (e) {
    if (/does not exist|PGRST205|42P01/i.test(String(e && e.message))) return 0;   // supabase-shopping.sql not run: no alerts
    throw e;
  }
}

async function act(who) {
  if (who.kind === 'n') return { left: await leaveNewsletter(who.subject, 'link') };
  return { stopped: await stopAlerts(who.subject) };
}

exports.handler = async function (event) {
  const q = event.queryStringParameters || {};
  const shop = await shopName();
  const home = P.siteOrigin(event);
  const method = event.httpMethod;
  if (method !== 'GET' && method !== 'POST') return plain(405, 'Use GET or POST.');

  if (!P.serviceKey()) {
    return method === 'POST' && !formBody(event).email && !formBody(event).t
      ? plain(503, 'Not set up yet.')
      : page(503, shop, home, 'Not set up yet', ['Please reply to any email from ' + shop + ' and ask to come off the list.']);
  }

  const b = method === 'POST' ? formBody(event) : {};
  const tok = String(b.t || q.t || '');

  /* A mail client's own button: one POST, no page. RFC 8058 allows the
     body as a form or as multipart, so it is looked for in either. */
  const raw = method === 'POST' ? rawBody(event).slice(0, 4000) : '';
  if (method === 'POST' && (String(b['List-Unsubscribe'] || '') === 'One-Click' ||
                            /List-Unsubscribe["\s\S]{0,120}?One-Click/i.test(raw))) {
    const who = U.read(tok);
    if (!who) return plain(400, 'That unsubscribe link is not valid.');
    try { await act(who); } catch (e) {
      console.error('[unsubscribe] one-click failed:', e && e.message);
      return plain(502, 'Not done. Please try again shortly.');
    }
    return plain(200, 'Unsubscribed.');
  }

  /* The link from an email. */
  if (tok) {
    const who = U.read(tok);
    if (!who) {
      return page(400, shop, home, 'That link does not work any more',
        ['It may be incomplete, or older than a change the shop made. Enter your email address instead, and you are off the list at once.'],
        EMAIL_FORM);
    }
    const hidden = '<input type="hidden" name="t" value="' + esc(tok) + '">';
    if (method === 'GET') {
      return who.kind === 'n'
        ? page(200, shop, home, 'Stop the newsletter?', [
            'Emails from ' + shop + ' to ' + U.masked(who.subject) + ': new arrivals and offers.',
            'Emails about your own orders keep coming: they are not the newsletter.'],
            '<form method="post">' + hidden + '<button type="submit">Yes, unsubscribe</button></form>')
        : page(200, shop, home, 'Stop your product alerts?', [
            'The back-in-stock and price-drop emails you asked for on ' + shop + '\'s website.'],
            '<form method="post">' + hidden + '<button type="submit">Stop my alerts</button></form>');
    }
    try {
      const r = await act(who);
      return who.kind === 'n'
        ? page(200, shop, home, 'You are off the list', [
            'You will not receive the newsletter from ' + shop + ' again' + (r.left ? '.' : ' (you had already left it).'),
            'Changed your mind? Sign up again on the website: a link comes to your inbox to confirm it is you.'])
        : page(200, shop, home, 'Your alerts are stopped', [
            r.stopped ? 'No more back-in-stock or price-drop emails for the pieces you asked about.'
                      : 'There were no alerts waiting: nothing more will be sent.',
            'You can ask again on any piece\'s page, whenever you like.']);
    } catch (e) {
      console.error('[unsubscribe] failed:', e && e.message);
      return page(502, shop, home, 'That did not go through', ['Please press the button again in a few minutes.']);
    }
  }

  /* The page on its own: an address typed in. */
  if (method === 'GET') {
    return page(200, shop, home, 'Unsubscribe', [
      'Enter your email address and you are off ' + shop + '\'s newsletter at once.',
      'Emails about your own orders keep coming: they are not the newsletter.'], EMAIL_FORM);
  }
  const email = String(b.email || '').trim().toLowerCase();
  if (!MAILISH.test(email) || email.length > 200) {
    return page(400, shop, home, 'Unsubscribe', ['That does not look like an email address. Please try again.'], EMAIL_FORM);
  }
  try {
    await P.svc('POST', 'rpc/throttle', { p_bucket: 'unsubscribe', p_key: P.clientAddr(event) || 'unknown', p_max: 20, p_window: '1 hour' }, 'return=minimal');
  } catch (e) {
    if (/Too many/i.test(String(e && e.message))) {
      return page(429, shop, home, 'Too many tries just now', ['Please wait a little and try again.']);
    }
    /* No counter yet (supabase-hardening.sql not run): carry on. */
  }
  try {
    await leaveNewsletter(email, 'page');
  } catch (e) {
    console.error('[unsubscribe] by address failed:', e && e.message);
    return page(502, shop, home, 'That did not go through', ['Please try again in a few minutes.'], EMAIL_FORM);
  }
  return page(200, shop, home, 'Done', [
    'If ' + email + ' was on ' + shop + '\'s list, it is off now: no more newsletters.',
    'Emails about your own orders keep coming: they are not the newsletter.']);
};

module.exports._internals = { leaveNewsletter, stopAlerts, page };
