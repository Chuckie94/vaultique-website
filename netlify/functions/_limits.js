/* =====================================================================
   Vaultique Boutique Point — the limits on the website's open doors
   (build 94)
   ---------------------------------------------------------------------
   One place for every limit this website's own doors keep. Each is
   counted by the database's counter (rate_events, through throttle(),
   made by supabase-hardening.sql), the same counter the checkout, the
   payments, the chat and the reviews already use, per connection: the
   visitor's internet address as Netlify saw it. The counter keeps the
   address two days and nothing else, and nobody can read it through the
   website.

   EVERY LIMIT IS FAR ABOVE A PERSON. The page that waits with a customer
   for their payment asks every 3 to 10 seconds; its limit is 120 a
   minute. The point is to stop a script, never to turn a customer away.

   WHEN NOTHING CAN BE COUNTED (supabase-hardening.sql not run, the
   database not answering, no address on the request), the door stays
   open. Only the counter saying "too many" closes it, and only for a
   while: the answer is 429 with Retry-After.

   THE SERVER JOBS. Netlify runs each scheduled job on its schedule
   (netlify.toml). Whether or not anything else can reach a job's
   address, each job now runs at most once in its gap below: a run that
   comes sooner, from anywhere, does nothing. Each gap is less than half
   of the job's schedule, so a run on time always goes ahead.

   The table in SETUP.md, "Every door" (and in the build's notes,
   WEBSITE-94-LIMITS.md), lists these beside the limits kept elsewhere
   (the database's own, and Supabase's).
   ===================================================================== */
'use strict';
const P = require('./_pay');

/* name: the most from one connection in the window. */
const DOORS = {
  pay_status:     { max: 120, window: '1 minute' },    // the page that waits for a payment
  pay_check:      { max: 60,  window: '1 minute' },    // the ways of paying on offer, once per page
  pay_cancel:     { max: 20,  window: '10 minutes' },  // Cancel payment
  pay_testkeys:   { max: 20,  window: '1 hour' },      // Test the keys (administrators only)
  pay_quote:      { max: 60,  window: '10 minutes' },  // the price before paying
  places:         { max: 60,  window: '10 minutes' },  // "Where are you browsing from?"
  visit_where:    { max: 30,  window: '10 minutes' },  // where a visit came from
  csp_report:     { max: 30,  window: '10 minutes' },  // the security policy's reports
  lenco_unsigned: { max: 30,  window: '10 minutes' },  // unsigned calls to Lenco's webhook
  flw_unsigned:   { max: 30,  window: '10 minutes' },  // Flutterwave's webhook, the wrong secret (build 95, D13)
  staff_checkin:  { max: 30,  window: '10 minutes' },  // a staff sign-in written down
  rewards_check:  { max: 20,  window: '10 minutes' },  // can the rewards read the platform?
  monitor_test:   { max: 5,   window: '1 hour' },      // Send a test alert (build 95; owner or Settings only)
  supabase_keys:  { max: 6,   window: '1 hour' },      // Check Supabase's keys (build 95, D12; owner or Settings only)
  products:       { max: 300, window: '10 minutes' },  // the product list, past Netlify's cache (build 96)
};

/* And for the whole shop, as a backstop, where a flood from many
   connections at once would otherwise fill something. */
const SHOP = {
  csp_report: { max: 1000, window: '1 hour' },
};

/* Each scheduled job's gap: the least time between two runs. */
const JOBS = {
  'product-pulse':  '2 minutes',    // every 5 minutes
  'pay-reconcile':  '5 minutes',    // every 15
  'order-progress': '5 minutes',    // every 15
  'risk-watch':     '5 minutes',    // every 15
  'staff-watch':    '5 minutes',    // every 15
  'monitor':        '5 minutes',    // every 15 (build 95)
  'product-alerts': '10 minutes',   // every 30
  'site-prune':     '1 hour',       // once a day
};

const TOO_MANY = /Too many/i;

/* 'over' when the counter refuses, 'ok' when it counted, 'unknown' when it
   could not be asked. */
async function counted(bucket, key, max, window) {
  if (!key || !P.serviceKey()) return 'unknown';
  try {
    await P.svc('POST', 'rpc/throttle', { p_bucket: bucket, p_key: String(key).slice(0, 64), p_max: max, p_window: window },
      'return=minimal');
    return 'ok';
  } catch (e) {
    return TOO_MANY.test(String(e && e.message)) ? 'over' : 'unknown';
  }
}

/* True when this request is one too many from its connection (or, for a
   door with a shop-wide backstop, for the whole shop). */
async function over(event, name) {
  const d = DOORS[name];
  if (!d) throw new Error('No limit is set for ' + name);
  if ((await counted(name, P.clientAddr(event), d.max, d.window)) === 'over') return true;
  const s = SHOP[name];
  if (s && (await counted(name, 'shop', s.max, s.window)) === 'over') return true;
  return false;
}

function seconds(window) {
  const m = /^(\d+)\s+(minute|hour)s?$/.exec(String(window || ''));
  if (!m) return 60;
  return Number(m[1]) * (m[2] === 'hour' ? 3600 : 60);
}

/* The answer to one too many. */
function refused(name, message) {
  const d = DOORS[name] || {};
  return {
    statusCode: 429,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Retry-After': String(Math.min(seconds(d.window), 600)),
    },
    body: JSON.stringify({ error: message || 'There have been a lot of requests from here just now. Please wait a little and try again.' }),
  };
}

/* True when this job ran less than its gap ago: this run then does nothing. */
async function tooSoon(job) {
  const gap = JOBS[job];
  if (!gap) throw new Error('No gap is set for the job ' + job);
  return (await counted('job', job, 1, gap)) === 'over';
}

module.exports = { over, refused, tooSoon, DOORS, SHOP, JOBS, _internals: { counted, seconds } };
