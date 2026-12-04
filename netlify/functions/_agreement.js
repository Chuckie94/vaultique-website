/* =====================================================================
   Vaultique Boutique Point — the checkout agreement, on each order
   (build 97)
   ---------------------------------------------------------------------
   No order goes anywhere (on WhatsApp, from the cart, or paid online)
   until the customer ticks one box: the shop's own words, set in
   Settings > Shopping > "What customers agree to before ordering". Until
   build 97 nothing kept that tick but the line "Privacy consent: given"
   in the WhatsApp message. Now the order itself keeps:

     agreed_at        when the order with the ticked box reached the
                      website, on the website's own clock
     agreed_click_at  when the box was ticked. The page measures how long
                      before sending it was ticked, on the device's steady
                      clock, and the website takes that from its own time,
                      so a phone set to the wrong time changes nothing.
                      Empty when the page did not say, or said more than a
                      day.
     agreed_ip        the IP address the order came from, as Netlify saw
                      the connection (x-nf-client-connection-ip)
     agreed_text      the words agreed to: the shop's own as set at that
                      moment, or the standard words when none are set. The
                      page does not send them, so no request can put other
                      words on the record.

   Written once, by the website's server with the service key, the moment
   the order is recorded (place-order.js, pay-start.js). supabase-
   agreement.sql then lets nobody change them, an administrator included.
   Admin > Orders shows them on each order, and the customer's own data
   (Account > Your data) includes them.

   Never a reason to lose an order: before supabase-agreement.sql has been
   run, or if the write fails, the order goes on exactly as before.
   ===================================================================== */
'use strict';
const net = require('net');
const P = require('./_pay');
const { settings } = require('./_seo-data');

/* Settings > Shopping's own starting words (assets/admin/settings/
   shopping.js and assets/app.js; tests/agreement.test.cjs checks that the
   three say the same). */
const STANDARD = 'I confirm that the information provided is accurate and consent to Vaultique Boutique ' +
  'processing my personal information for the purposes of fulfilling and managing my order, including ' +
  'processing or storage by authorised service providers outside Zambia, in accordance with the Privacy Policy.';
const MAX_TEXT = 1000;               // Settings > Shopping allows 600
const MAX_MS = 24 * 3600000;         // ticked more than a day before: the time of ticking is not kept

/* The connection's address, only if it is one. */
function ipOf(event) {
  const v = String(P.clientAddr(event) || '').split('%')[0].trim();
  return v && net.isIP(v) ? v : null;
}

/* The words as the shop has them now. */
async function words() {
  let t = '';
  try { t = String(((await settings('shopping')) || {}).consentText || '').trim(); } catch (e) { t = ''; }
  return (t || STANDARD).slice(0, MAX_TEXT);
}

/* What goes on the order. agreement is what the page sent:
   { given: true, ms } (ms: how long before sending the box was ticked).
   now: when the request reached the website. Null when no tick was sent. */
function record(agreement, event, now, text) {
  if (!agreement || typeof agreement !== 'object' || agreement.given !== true) return null;
  const ms = agreement.ms;
  const known = typeof ms === 'number' && Number.isFinite(ms) && ms >= 0 && ms <= MAX_MS;
  return {
    agreed_at: new Date(now).toISOString(),
    agreed_click_at: known ? new Date(now - Math.round(ms)).toISOString() : null,
    agreed_ip: ipOf(event),
    agreed_text: String(text || STANDARD).slice(0, MAX_TEXT),
  };
}

/* Written onto the order, once. True when written. Never throws. */
async function keep(orderId, agreement, event, now) {
  try {
    if (!orderId || !P.serviceKey()) return false;
    const rec = record(agreement, event, now || Date.now(), await words());
    if (!rec) return false;
    await P.svc('PATCH', 'orders?id=eq.' + encodeURIComponent(orderId) + '&agreed_at=is.null', rec, 'return=minimal');
    return true;
  } catch (e) {
    return false;
  }
}

module.exports = { STANDARD, MAX_TEXT, MAX_MS, ipOf, words, record, keep };
