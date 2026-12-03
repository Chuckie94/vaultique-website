/* =====================================================================
   Vaultique Boutique Point — one email from the shop's own account
   ---------------------------------------------------------------------
   Settings > Notifications: the same account the admin's "Send a test
   email" uses. shopMail returns false, quietly, when email is not set up
   or the send fails; the reason is written to the function log.

   THE PASSWORD (build 77). It is read here, on the server, and nowhere
   else. Since supabase-hardening.sql (build 77) the database keeps it in
   a private row that nobody signed in can read, not even the owner
   ('mail_secret'): Settings can replace it but never show it. Before
   that SQL has been run it is still beside the other private settings,
   and is read from there.
   ===================================================================== */
'use strict';
const P = require('./_pay');
const { settings } = require('./_seo-data');

async function mailAccount() {
  const [n, priv, general] = await Promise.all([
    settings('notifications'),
    P.svc('GET', 'site_settings_private?key=in.(mail_secret,notifications)&select=key,data'),
    settings('general')
  ]);
  const rows = {};
  (priv || []).forEach((r) => { rows[r.key] = (r && r.data) || {}; });
  const pub = n || {};
  return {
    pub,
    password: (rows.mail_secret && rows.mail_secret.smtpPassword) ||
              (rows.notifications && rows.notifications.smtpPassword) || '',
    shop: (general && general.businessName) || 'Vaultique Boutique Point',
    ready: !!(pub.emailEnabled && pub.smtpHost && pub.senderEmail)
  };
}

/* What sendMail needs, from the account as stored. */
function accountConfig(a) {
  return {
    smtpHost: a.pub.smtpHost, smtpPort: a.pub.smtpPort, encryption: a.pub.encryption,
    smtpUser: a.pub.smtpUser, smtpPassword: a.password,
    senderName: a.pub.senderName || a.shop, senderEmail: a.pub.senderEmail, replyTo: a.pub.replyTo
  };
}

/* BUILD 95 · Whether the shop's email works, for the monitor and
   Admin > Infrastructure Health (private row 'mail-health'): when a send
   last worked, when one last failed and why, in the words of
   send-email.js's categories (never the mail server's own reply, which
   can name an address), and how many in a row have failed. A send that
   works is written down only when it changes something: after a failure,
   or once an hour. Never stops an email: if the row cannot be written,
   nothing else changes. */
async function noteMail(ok, why) {
  try {
    if (!P.serviceKey()) return;
    const got = await P.svc('GET', 'site_settings_private?key=eq.mail-health&select=data');
    const d = Object.assign({}, (got && got[0] && got[0].data) || {});
    const now = new Date().toISOString();
    if (ok) {
      const failing = (Number(d.failsInRow) || 0) > 0;
      if (!failing && d.lastOkAt && Date.now() - Date.parse(d.lastOkAt) < 3600000) return;
      d.lastOkAt = now;
      d.failsInRow = 0;
    } else {
      d.lastFailAt = now;
      d.lastError = String(why || 'not sent').slice(0, 200);
      d.failsInRow = (Number(d.failsInRow) || 0) + 1;
      d.fails = (Number(d.fails) || 0) + 1;
    }
    await P.svc('POST', 'site_settings_private', { key: 'mail-health', data: d, updated_at: now },
      'resolution=merge-duplicates,return=minimal');
  } catch (e) { /* the email itself is what matters */ }
}
const WHY = {
  connect: 'the mail server could not be reached',
  secure: 'a secure connection to the mail server could not be made',
  greeting: 'the mail server did not accept the connection',
  login: 'the mail server refused the username or password',
  sender: 'the mail server refused the sender address',
  recipient: 'the mail server refused the address it was sent to',
  message: 'the mail server refused the message',
  other: 'the mail server did not take it, and gave no reason the website knows',
};
function failureWords(e) {
  const cat = require('./send-email')._internals.category(e);
  return WHY[cat] || WHY.other;
}

/* opts (build 93): { listUnsubscribe, listUnsubscribePost } for an email
   that is not about an order (_unsubscribe.js link()). */
async function shopMail(to, subject, lines, opts) {
  if (!to) return false;
  try {
    const a = await mailAccount();
    if (!a.ready) {
      console.error('[mail] not sent: email is not set up in Settings > Notifications');
      return false;
    }
    const sendMail = require('./send-email')._internals.sendMail;
    const off = opts && opts.unsubscribe;
    try {
      await sendMail(Object.assign(accountConfig(a), off ? { listUnsubscribe: off.header, listUnsubscribePost: off.post } : {}, {
        to,
        subject: String(subject).replace(/\{shop\}/g, a.shop),
        text: lines.join('\n\n').replace(/\{shop\}/g, a.shop) + '\n\n' + (a.pub.signature || a.shop)
      }));
    } catch (e) {
      await noteMail(false, failureWords(e));
      throw e;
    }
    await noteMail(true);
    return true;
  } catch (e) {
    console.error('[mail] not sent:', e && e.message);
    return false;
  }
}

module.exports = { shopMail, mailAccount, accountConfig, noteMail, failureWords };
