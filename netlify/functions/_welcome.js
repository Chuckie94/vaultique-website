/* =====================================================================
   Vaultique Boutique Point — the newsletter's welcome email (build 97)
   ---------------------------------------------------------------------
   Until build 97 the welcome email went only when somebody pressed
   "Send welcome" in Admin > Subscribers, one address at a time. Nobody
   who joined on the website was sent one by itself. Now it goes by itself
   when a new address joins: from the band on the homepage, from the tick
   box on the account sign-up form, and from the customer's own account
   page (newsletter.js, join). Settings > Newsletter > "Send it by itself
   when somebody joins" turns that off; it is on unless switched off.

   THE RECORD. Each try is written on the subscriber's row
   (supabase-agreement.sql): when the welcome was sent, or when it was
   last tried and why it did not go, in send-email.js's categories (never
   the mail server's own reply), and how many tries. Admin > Subscribers
   shows it. Before that SQL has been run the email still goes; only the
   record is missing.

   TIME. A Netlify function has ten seconds, and somebody joining waits for
   the answer, so the welcome is sent within a time limit: JOIN_MS when
   somebody joins, ADMIN_MS from the Subscribers tab. One that did not go
   for a reason that can pass by itself (the mail server could not be
   reached, was slow or turned the connection away, gave no reason, email
   was not set up yet, or too many had gone in the hour) is tried again by
   the product-alerts job every thirty minutes: at most MAX_TRIES tries,
   within two days of joining. One handed to the mail server but not
   confirmed in time is NOT tried again by itself, because it may have
   arrived; the Subscribers tab says so, and the button sends it again.

   HOW MANY. At most AUTO_PER_HOUR welcomes an hour go by themselves (the
   database's throttle, 'welcome_auto'), so a rush of sign-ups cannot use
   up the email account's sending allowance that order emails need. The
   rest wait for the job. Joining itself is already held to 5 an hour from
   one connection and 100 an hour for the shop (newsletter_join,
   supabase-hardening.sql), and an address is welcomed once: joining again
   says "already on the list" and sends nothing.
   ===================================================================== */
'use strict';
const P = require('./_pay');
const M = require('./_mail');
const { settings } = require('./_seo-data');

/* Settings > Newsletter's own starting wording, for a shop that has not
   changed it (assets/admin/settings/newsletter.js; tests/welcome.test.cjs
   checks that the two say the same). */
const WELCOME = {
  welcomeSubject: 'Welcome to the list',
  welcomeEmail: 'Thank you for joining us.\n\n' +
                'You will hear from us when new pieces arrive and when we hold ' +
                'something back for the list before it reaches the shop floor. ' +
                'Never more often than that.\n\n' +
                'If you would like anything found or held, simply reply to this ' +
                'message.',
  footer: 'You are receiving this because you joined our list at ' +
          'vaultiqueboutique.com. To stop these emails: vaultiqueboutique.com/unsubscribe',
};

const JOIN_MS = 5500;            // somebody joining waits for this at most
const ADMIN_MS = 8000;           // the Subscribers tab's button (and the test email)
const RETRY_MS = 7000;           // each try by the product-alerts job
const MAX_TRIES = 3;
const AUTO_PER_HOUR = 30;
const RETRY_PER_RUN = 10;
const RETRY_GAP_MS = 25 * 60000;           // the job runs every thirty minutes
const RETRY_WITHIN_MS = 48 * 3600000;      // two days from joining
/* Reasons that can pass by themselves, so the job tries again. Not:
   'secure', 'login', 'sender', 'recipient', 'message' (each needs a
   setting changed, or the address is refused) and 'unconfirmed' (it may
   have arrived). */
const AGAIN = ['connect', 'slow', 'greeting', 'other', 'not-set-up', 'busy'];
/* Every reason that can be recorded (supabase-agreement.sql allows these
   and no others). */
const KNOWN = ['not-set-up', 'connect', 'secure', 'greeting', 'login', 'sender', 'recipient',
               'message', 'other', 'slow', 'unconfirmed', 'busy'];

const enc = encodeURIComponent;
const iso = (ms) => new Date(ms).toISOString();

/* Settings > Newsletter: a list being run, and the welcome on joining not
   switched off. */
function autoOn(news) {
  const n = news || {};
  return n.enabled !== false && n.welcomeOnJoin !== false;
}

/* The email, from Settings > Newsletter: the message, the signature from
   Settings > Notifications underneath it, then the footer, and the
   one-press link off the list (build 93, _unsubscribe.js) with the header
   for the mail client's own Unsubscribe button. */
function words(news, email, origin, signature) {
  const n = Object.assign({}, WELCOME, news || {});
  const off = require('./_unsubscribe').link('n', email, origin);
  const parts = [String(n.welcomeEmail || '').trim() || WELCOME.welcomeEmail,
                 String(signature || '').trim(),
                 String(n.footer || '').trim(),
                 off ? 'Unsubscribe in one press: ' + off.url : ''];
  return {
    subject: String(n.welcomeSubject || '').trim() || WELCOME.welcomeSubject,
    text: parts.filter(Boolean).join('\n\n'),
    extra: off ? { listUnsubscribe: off.header, listUnsubscribePost: off.post } : {},
  };
}

/* The record on the subscriber's row. False, quietly, before
   supabase-agreement.sql has been run: the email is what matters. */
async function note(email, fields) {
  if (!email || !P.serviceKey()) return false;
  try {
    await P.svc('PATCH', 'subscribers?email=eq.' + enc(email), fields, 'return=minimal');
    return true;
  } catch (e) {
    return false;
  }
}

/* Too many welcomes by themselves in the last hour? Counted by the
   database; if it cannot be asked, nothing is held up by that. */
async function busy() {
  if (!P.serviceKey()) return false;
  try {
    await P.svc('POST', 'rpc/throttle', { p_bucket: 'welcome_auto', p_key: 'shop', p_max: AUTO_PER_HOUR,
                                         p_window: '1 hour' }, 'return=minimal');
    return false;
  } catch (e) {
    return /Too many/.test(String(e && e.message));
  }
}

/* One welcome, to one subscriber's row ({ email, welcome_tries }), sent and
   recorded. opts: { deadlineMs, news, account, by }. Answers
   { sent, reason, at, recorded }. Never throws. */
async function send(row, origin, opts) {
  const o = opts || {};
  const email = String((row && row.email) || '');
  const tries = Number(row && row.welcome_tries) || 0;
  const SE = require('./send-email')._internals;
  let a = o.account || null;
  let reason = null;
  if (!a) {
    try { a = await M.mailAccount(); } catch (e) { reason = 'other'; }
  }
  if (!reason && !(a && a.ready)) reason = 'not-set-up';
  if (!reason) {
    const news = o.news || (await settings('newsletter')) || {};
    const w = words(news, email, origin, (a.pub && a.pub.signature) || a.shop);
    try {
      await SE.sendMail(Object.assign(M.accountConfig(a), w.extra, {
        to: email, subject: w.subject, text: w.text, deadlineMs: o.deadlineMs || 0,
      }));
    } catch (e) {
      reason = SE.category(e);
      console.error('[welcome] not sent (' + reason + ', ' + (o.by || 'send') + '):', e && e.message);
      await M.noteMail(false, M.failureWords(e));
    }
    if (!reason) await M.noteMail(true);       // build 95: Infrastructure Health's email line
  }
  const at = iso(Date.now());
  // Email not set up: nothing reached a mail server, so it is not a try.
  const fields = !reason ? { welcomed_at: at, welcome_tried_at: at, welcome_error: null, welcome_tries: tries + 1 }
    : { welcome_tried_at: at, welcome_error: reason, welcome_tries: reason === 'not-set-up' ? tries : tries + 1 };
  return { sent: !reason, reason, at, recorded: await note(email, fields) };
}

/* A new address has just joined (newsletter.js). Never throws. */
async function onJoin(email, origin) {
  try {
    const news = (await settings('newsletter')) || {};
    if (!autoOn(news)) return { sent: false, reason: 'off' };
    if (await busy()) {
      const at = iso(Date.now());
      return { sent: false, reason: 'busy', at,
               recorded: await note(email, { welcome_tried_at: at, welcome_error: 'busy', welcome_tries: 0 }) };
    }
    return await send({ email, welcome_tries: 0 }, origin, { deadlineMs: JOIN_MS, news, by: 'join' });
  } catch (e) {
    console.error('[welcome] on joining:', e && e.message);
    return { sent: false, reason: 'other' };
  }
}

/* The welcomes that did not go, tried again (the product-alerts job, every
   thirty minutes). opts: { stopAt } no new try starts after this moment;
   { endBy } every try is over by then. Answers { tried, sent }, or null
   when there is nothing it can do (no service key, the welcome on joining
   switched off, or supabase-agreement.sql not run yet). Never throws. */
async function retry(opts) {
  const o = opts || {};
  try {
    if (!P.serviceKey()) return null;
    const news = (await settings('newsletter')) || {};
    if (!autoOn(news)) return null;
    const now = Date.now();
    const endBy = o.endBy || now + 25000;
    let rows;
    try {
      rows = await P.svc('GET', 'subscribers?select=email,welcome_tries,welcome_tried_at' +
        '&welcomed_at=is.null&unsubscribed_at=is.null' +
        '&welcome_error=in.(' + AGAIN.map(enc).join(',') + ')&welcome_tries=lt.' + MAX_TRIES +
        '&created_at=gt.' + enc(iso(now - RETRY_WITHIN_MS)) +
        '&welcome_tried_at=lt.' + enc(iso(now - RETRY_GAP_MS)) +
        '&order=created_at.asc&limit=' + RETRY_PER_RUN);
    } catch (e) {
      return null;
    }
    const out = { tried: 0, sent: 0 };
    if (!rows || !rows.length) return out;
    let account = null;
    try { account = await M.mailAccount(); } catch (e) { account = null; }
    if (!account || !account.ready) { out.waiting = rows.length; return out; }
    const origin = P.siteOrigin();
    for (const row of rows) {
      const left = endBy - Date.now();
      if ((o.stopAt && Date.now() > o.stopAt) || left < 3500) break;
      // Taken first, so that two runs at once cannot both send it.
      const took = await P.svc('PATCH', 'subscribers?email=eq.' + enc(row.email) + '&welcomed_at=is.null' +
                               '&welcome_tried_at=eq.' + enc(row.welcome_tried_at),
                               { welcome_tried_at: iso(Date.now()) }).catch(() => null);
      if (!Array.isArray(took) || !took.length) continue;
      if (await busy()) break;
      out.tried++;
      const r = await send(took[0], origin, { deadlineMs: Math.min(RETRY_MS, left - 2000), news, account, by: 'retry' });
      if (r.sent) out.sent++;
    }
    return out;
  } catch (e) {
    console.error('[welcome] trying again:', e && e.message);
    return null;
  }
}

module.exports = {
  WELCOME, autoOn, words, note, busy, send, onJoin, retry,
  AGAIN, KNOWN, JOIN_MS, ADMIN_MS, RETRY_MS, MAX_TRIES, AUTO_PER_HOUR, RETRY_PER_RUN, RETRY_GAP_MS, RETRY_WITHIN_MS,
};
