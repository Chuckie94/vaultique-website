// =====================================================================
// AN ORDER'S PROGRESS: every fifteen minutes (netlify.toml).  BUILD 78
//
// The platform sends an order On its way (supabase-order-progress.sql), and
// the customer has the days the shop set to say it arrived. This:
//
//   1. emails the customer that it is on its way, with the shop's note, the
//      day it will be marked delivered, and the private link to the order
//      (Confirm delivery, Ask for more time). Once.
//   2. emails a reminder so many days before that day. Once, and never in
//      the same run as 1, so nobody gets both at the same moment.
//   3. marks delivered each order whose day has passed. Only orders on
//      their way: a collection order never is, so it is never marked
//      collected by itself.
//   4. emails that it was delivered, once; not when the customer said so
//      themselves.
//   5. emails a refund the platform recorded (build 510), once. From
//      website 81 the platform's Online Refund sends it sooner, while the
//      refund is being followed (tellRefunds, below, called by
//      _refund.js); this stays for any not sent that way.
//   6. BUILD 87 · customers' requests (supabase-customer-requests.sql):
//      emails the shop each new one (cancel, return, exchange, a problem),
//      once, and the customer each answer the shop gives (accepted, not
//      accepted, done), once each. Before that SQL there is no table, and
//      this step says nothing and changes nothing.
//
// BUILD 103 · An order the shop has held (supabase-tracking.sql: its newest
// tracking step says the courier could not deliver it, or there is a
// problem) gets no reminder (2) and is not marked delivered by itself (3)
// until a later step lifts the hold; the database then gives the customer
// at least three more days. Before that SQL nothing is ever held.
//
// BUILD 104 · Once supabase-tracking-messages.sql has been run, each email
// above is a step of the order's record of messages, taken before it is
// sent so it never goes twice, with a message on the phones a signed-in
// customer turned on; and each step of the tracking history these do not
// already tell is told too (8, _order-messages.js). Before that file,
// exactly as build 103. If the record cannot be read, no customer email
// goes that run: the next run sends it.
//
// Without the service key, or before supabase-order-progress.sql has been
// run, it stops at once and changes nothing. Without email set up in
// Settings > Notifications, 3 still happens and nothing is marked as sent,
// so nobody is told late and wrongly that an email went. An email not sent
// within two days is not sent at all: news that old is not news.
// =====================================================================
const P = require('./_pay');
const M = require('./_mail');
const E = require('./_emails');     // build 102: the words, from Settings > Emails
const OM = require('./_order-messages');   // build 104: each step told once, by email and on the phones

const MAX_PER_STEP = 25;      // a scheduled function has thirty seconds
const STOP_AFTER_MS = 20000;
const FRESH_HOURS = 48;
const enc = encodeURIComponent;
const COLS = 'id,ref,name,email,fulfilment,status,total,ship_note,dispatched_at,delivered_at,delivered_by,' +
  'auto_deliver_at,extend_days,extend_max,extend_used,remind_days,reminded_at,progress_token,' +
  'dispatch_mailed_at,delivered_mailed_at,refund_state,refund_amount,refund_ref,refund_note,refund_at,refund_mailed_at';
/* BUILD 89 · the courier and the tracking number (supabase-delivery.sql),
   asked for with the rest when that file has been run, and left out when it
   has not, so the emails before it go on exactly as they did. */
const SHIP_COLS = ',ship_courier,ship_tracking,ship_tracking_url,ship_set_at,ship_mailed_at';
/* BUILD 103 · the hold (supabase-tracking.sql), the same way: asked for
   when that file has been run, left out when it has not. */
const HOLD_COLS = ',tracking_hold_at';

const iso = (ms) => new Date(ms).toISOString();
const first = (name) => (String(name || '').trim().split(/\s+/)[0]) || 'there';

/* "Monday 23 November, 10:30", in Lusaka's time. */
function when(at) {
  const d = new Date(at);
  if (isNaN(d.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lusaka', weekday: 'long', day: 'numeric',
      month: 'long', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
    const g = (t) => (parts.find((p) => p.type === t) || {}).value || '';
    return g('weekday') + ' ' + g('day') + ' ' + g('month') + ', ' + g('hour') + ':' + g('minute');
  } catch (e) {
    return d.toISOString().slice(0, 16).replace('T', ' ');
  }
}
function link(o) {
  const base = P.siteOrigin();
  return o.progress_token && base ? base + '/order/' + enc(o.ref) + '?t=' + enc(o.progress_token) : '';
}

/* BUILD 89 · the courier, the tracking number and the courier's own page,
   as the shop recorded them; nothing when it has not. */
function shipLines(o) {
  const out = [];
  if (o.ship_courier) out.push('Courier: ' + o.ship_courier);
  if (o.ship_tracking) out.push('Tracking number: ' + o.ship_tracking);
  if (o.ship_tracking_url && /^https:\/\/[^\s<>"'`]+$/.test(o.ship_tracking_url)) out.push('Track it: ' + o.ship_tracking_url);
  return out.length ? [out.join('\n')] : [];
}
/* BUILD 102 · The words of each email are in assets/admin/emails.js, and the
   shop can change them in Settings > Emails. Here: what fills them in.
   With nothing changed, each is word for word what build 101 sent
   (tests/emails-same.test.cjs). */
function yourOrder(o) {
  const l = link(o);
  return l ? 'Your order: ' + l : 'You can see your order on your account page.';
}
function orderValues(o) {
  return { name: o.name || '', first_name: first(o.name), ref: o.ref, your_order: yourOrder(o), order_link: link(o) };
}
function courier(o) {
  const s = shipLines(o);
  return s.length ? s[0] : '';
}
/* BUILD 104 · each email's values on their own: the phone message that
   goes with it is filled in with the same. */
function onItsWayValues(o) {
  return Object.assign(orderValues(o), {
    shop_note: o.ship_note || '', courier: courier(o), deliver_by: when(o.auto_deliver_at)
  });
}
function onItsWay(o) {
  return E.compose('orderOnItsWay', onItsWayValues(o));
}
/* BUILD 89 · the courier or tracking number, given after the "on its way"
   email went: told once more, with them. */
function trackingValues(o) {
  return Object.assign(orderValues(o), { courier: courier(o) });
}
function tracking(o) {
  return E.compose('orderTracking', trackingValues(o));
}
function reminderValues(o) {
  const left = Math.max(0, (Number(o.extend_max) || 0) - (Number(o.extend_used) || 0));
  return Object.assign(orderValues(o), {
    deliver_by: when(o.auto_deliver_at),
    more_days: String(Number(o.extend_days) || 3),
    times_left: left ? left + (left === 1 ? ' time' : ' times') : ''
  });
}
function reminder(o) {
  return E.compose('orderReminder', reminderValues(o));
}
function deliveredId(o) {
  return o.fulfilment === 'collection' ? 'orderCollected'
       : o.delivered_by === 'auto' ? 'orderDeliveredAuto' : 'orderDelivered';
}
function delivered(o) {
  return E.compose(deliveredId(o), orderValues(o));
}
/* BUILD 104 · each of these emails as a step of the record: its key's
   kind, and what its phone message says (a phone message no phone took is
   tried again with these). */
const LEGACY = {
  onway: (o) => ({ id: 'orderOnItsWay', values: onItsWayValues(o) }),
  details: (o) => ({ id: 'orderTracking', values: trackingValues(o) }),
  reminder: (o) => ({ id: 'orderReminder', values: reminderValues(o) }),
  delivered: (o) => ({ id: deliveredId(o), values: orderValues(o) }),
  collected: (o) => ({ id: deliveredId(o), values: orderValues(o) })
};
/* The moment a step is about, in milliseconds: its key in the record. */
const stamp = (at) => String(Date.parse(at));
function refunded(o, money) {
  return E.compose('orderRefund', Object.assign(orderValues(o), {
    amount: money(o.refund_amount), refund_ref: o.refund_ref || '', refund_note: o.refund_note || ''
  }));
}

async function mark(id, col, guard) {
  await P.svc('PATCH', 'orders?id=eq.' + enc(id) + '&' + col + '=is.null' + (guard || ''),
              { [col]: iso(Date.now()) }, 'return=minimal');
}

async function run() {
  if (!P.serviceKey()) return { skipped: 'no service key' };
  const began = Date.now();
  const late = () => Date.now() - began > STOP_AFTER_MS;
  const fresh = iso(began - FRESH_HOURS * 3600000);
  const out = { onway: 0, reminded: 0, delivered: 0, toldDelivered: 0, refunds: 0 };

  // Before the SQL the columns are not there, and this first read says so.
  // BUILD 89: with the courier's columns when supabase-delivery.sql is there.
  // BUILD 103: and the hold when supabase-tracking.sql is (which needs the
  // delivery file first), so each earlier website goes on as it did.
  let onway, ship = true, hold = true;
  const ask = (cols) => P.svc('GET', 'orders?select=' + cols + '&status=eq.dispatched&order=auto_deliver_at.asc&limit=200');
  try {
    onway = await ask(COLS + SHIP_COLS + HOLD_COLS + ',customer_id');
  } catch (e0) {
    hold = false;
    try {
      onway = await ask(COLS + SHIP_COLS);
    } catch (e) {
      ship = false;
      try {
        onway = await ask(COLS);
      } catch (e2) {
        return { skipped: 'the order progress is not set up (supabase-order-progress.sql)' };
      }
    }
  }
  onway = onway || [];
  // BUILD 103 · held: no reminder and no marking delivered by itself.
  const held = (x) => hold && !!x.tracking_hold_at;
  out.held = onway.filter(held).length;
  const toldNow = {};

  // BUILD 104 · the record of messages (supabase-tracking-messages.sql).
  // null before that file: everything below is then exactly build 103.
  // Unreadable: no customer email this run, so none goes twice.
  let msgs = null, tell = true;
  try {
    msgs = await OM.start({ fresh, late, cols: COLS + SHIP_COLS + HOLD_COLS + ',customer_id', base: orderValues, when,
                            courierOf: courier, legacy: LEGACY });
  } catch (e) {
    tell = false;
    out.messages = 'not this run: the record of messages could not be read';
  }
  /* One email the website always sends: before build 104's file, sent as
     it always was; after it, as a step of the record, with its phone
     message. 'sent' (now), 'told' (before: mark it), 'failed', 'later'. */
  const say = async (o, kind, at, id, compose, values) => {
    if (!msgs) {
      const m = await compose();
      return (await M.shopMail(o.email, m.subject, m.lines)) ? 'sent' : 'failed';
    }
    return msgs.legacyStep(o, kind + ':' + stamp(at), id, compose, values);
  };
  const told = (r) => r === 'sent' || r === 'told';

  const now = Date.now();
  const dueOnway = (x) => x.dispatched_at && !x.dispatch_mailed_at && x.email && x.dispatched_at > fresh;
  const dueDetails = (x) => ship && x.email && x.dispatch_mailed_at && x.ship_set_at && x.ship_set_at > fresh
    && (x.ship_courier || x.ship_tracking || x.ship_tracking_url)
    && (!x.ship_mailed_at || x.ship_mailed_at < x.ship_set_at);
  const dueReminder = (x) => !x.reminded_at && x.email && x.auto_deliver_at
    && !held(x) && Number(x.remind_days) > 0
    && now >= Date.parse(x.auto_deliver_at) - Number(x.remind_days) * 86400000
    && now < Date.parse(x.auto_deliver_at);
  if (msgs) await msgs.load(onway.filter((x) => dueOnway(x) || dueDetails(x) || dueReminder(x)).map((x) => x.id));

  // 1) On its way, once; with the courier and the tracking number when the
  //    shop has recorded them (build 89), which then count as told.
  for (const o of (tell ? onway.filter(dueOnway) : []).slice(0, MAX_PER_STEP)) {
    if (late()) break;
    const r = await say(o, 'onway', o.dispatched_at, 'orderOnItsWay', () => onItsWay(o), onItsWayValues(o));
    if (told(r)) {
      await mark(o.id, 'dispatch_mailed_at');
      if (ship && o.ship_set_at) {
        await P.svc('PATCH', 'orders?id=eq.' + enc(o.id), { ship_mailed_at: iso(Date.now()) }, 'return=minimal').catch(() => {});
      }
    }
    if (r === 'sent') {
      toldNow[o.id] = true;
      out.onway++;
    }
  }

  // 1b) BUILD 89 · the courier or the tracking number given, or changed,
  //     after that email went: the customer is told once more, once.
  out.tracking = 0;
  if (ship && tell) {
    for (const o of onway.filter((x) => !toldNow[x.id] && dueDetails(x)).slice(0, MAX_PER_STEP)) {
      if (late()) break;
      const r = await say(o, 'details', o.ship_set_at, 'orderTracking', () => tracking(o), trackingValues(o));
      if (told(r)) {
        await P.svc('PATCH', 'orders?id=eq.' + enc(o.id), { ship_mailed_at: iso(Date.now()) }, 'return=minimal').catch(() => {});
      }
      if (r === 'sent') {
        toldNow[o.id] = true;
        out.tracking++;
      }
    }
  }

  // 2) The reminder, so many days before the day; not in the same run as 1.
  for (const o of (tell ? onway.filter((x) => !toldNow[x.id] && dueReminder(x)) : []).slice(0, MAX_PER_STEP)) {
    if (late()) break;
    const r = await say(o, 'reminder', o.auto_deliver_at, 'orderReminder', () => reminder(o), reminderValues(o));
    if (told(r)) await mark(o.id, 'reminded_at', '&status=eq.dispatched');
    if (r === 'sent') out.reminded++;
  }

  // 3) The day has passed: marked delivered. Asked of the database as it is
  //    now, so an order confirmed a moment ago is left alone; and, since
  //    build 103, one held a moment ago too (the database also refuses it).
  for (const o of onway.filter((x) => x.auto_deliver_at && Date.parse(x.auto_deliver_at) <= now && !x.delivered_at
                                    && x.fulfilment !== 'collection' && !held(x))) {
    if (late()) break;
    const r = await P.svc('PATCH', 'orders?id=eq.' + enc(o.id) + '&status=eq.dispatched&delivered_at=is.null' +
                          '&auto_deliver_at=lte.' + enc(iso(now)) + (hold ? '&tracking_hold_at=is.null' : ''),
                          { status: 'delivered', delivered_at: iso(now), delivered_by: 'auto', updated_at: iso(now) });
    if (r && r.length) out.delivered++;
  }

  // 4) Delivered or collected: told once. Not what the customer said themselves.
  const done = !tell ? [] : await P.svc('GET', 'orders?select=' + COLS + (msgs ? ',customer_id' : '') +
                           '&status=eq.delivered&delivered_mailed_at=is.null' +
                           '&delivered_at=gt.' + enc(fresh) + '&limit=' + MAX_PER_STEP).catch(() => []);
  if (msgs) await msgs.load((done || []).filter((o) => o.email && o.delivered_by !== 'customer').map((o) => o.id));
  for (const o of (done || [])) {
    if (late()) break;
    if (!o.email || o.delivered_by === 'customer') continue;
    const r = await say(o, o.fulfilment === 'collection' ? 'collected' : 'delivered', o.delivered_at, deliveredId(o),
                        () => delivered(o), orderValues(o));
    if (told(r)) await mark(o.id, 'delivered_mailed_at');
    if (r === 'sent') out.toldDelivered++;
  }

  // 5) A refund the platform recorded, told once.
  const refunds = await P.svc('GET', 'orders?select=' + COLS + '&refund_mailed_at=is.null&refund_at=gt.' + enc(fresh) +
                              '&limit=' + MAX_PER_STEP).catch(() => []);
  if ((refunds || []).length) {
    const money = await moneyFn();
    for (const o of refunds) {
      if (late()) break;
      if (!o.email || !o.refund_state) continue;
      const m = await refunded(o, money);
      if (await M.shopMail(o.email, m.subject, m.lines)) {
        await mark(o.id, 'refund_mailed_at');
        out.refunds++;
      }
    }
  }

  // 6) Customers' requests: the shop told of each new one, the customer of
  //    each answer. Once each.
  if (!late()) {
    const told = await requestEmails(late, fresh);
    out.requestsShop = told.shop;
    out.requestsCustomer = told.customer;
  }

  // 7) BUILD 89 · delivery instructions a customer changed on their order:
  //    the shop is told, once for each change.
  if (!late()) out.instructions = await instructionEmails(late, fresh);

  // 8) BUILD 104 · each step of an order's tracking history that the emails
  //    above do not tell, by email and on the phones, once each; and a
  //    phone message of theirs that no phone took, once more.
  if (msgs) {
    if (!late()) await msgs.steps();
    out.messages = msgs.out;
  }
  return out;
}

/* ---- BUILD 89 · delivery instructions changed (supabase-delivery.sql) ----
   Given at checkout they come with the order (and count as told). Changed
   later, on the customer's own order page, the shop is emailed, so that an
   order already being prepared goes out with the right ones. */
async function instructionEmails(late, fresh) {
  let rows;
  try {
    rows = await P.svc('GET', 'orders?select=id,ref,name,phone,status,fulfilment,address,delivery_instructions,' +
                       'instructions_at,instructions_told_at&instructions_at=gt.' + enc(fresh) +
                       '&status=neq.cancelled&order=instructions_at.asc&limit=200');
  } catch (e) {
    return 0;     // supabase-delivery.sql not run yet
  }
  const due = (rows || []).filter((o) => o.instructions_at &&
    (!o.instructions_told_at || o.instructions_told_at < o.instructions_at)).slice(0, MAX_PER_STEP);
  if (!due.length) return 0;
  let shopTo = '';
  try {
    const [s, a] = await Promise.all([P.shopSettings(), M.mailAccount()]);
    shopTo = String((s.contact && s.contact.email) || a.pub.replyTo || a.pub.senderEmail || '').trim();
  } catch (e) { shopTo = ''; }
  if (!shopTo) return 0;
  let n = 0;
  for (const o of due) {
    if (late()) break;
    const m = await instructionsMail(o);
    if (await M.shopMail(shopTo, m.subject, m.lines)) {
      await P.svc('PATCH', 'orders?id=eq.' + enc(o.id) + '&instructions_at=eq.' + enc(o.instructions_at),
                  { instructions_told_at: iso(Date.now()) }, 'return=minimal').catch(() => {});
      n++;
    }
  }
  return n;
}

function instructionsMail(o) {
  return E.compose(o.delivery_instructions ? 'shopInstructionsChanged' : 'shopInstructionsRemoved', {
    ref: o.ref, instructions: o.delivery_instructions || '',
    customer: [o.name, o.phone].filter(Boolean).join(', ') + (o.address ? '\nDelivery to: ' + o.address : '')
  });
}

/* ---- BUILD 87 · customers' requests (supabase-customer-requests.sql) ----
   A signed-in customer asks, from their order in their account; the shop
   answers in the business platform's Online Orders (platform 512) or in
   Admin > Orders. Here, every fifteen minutes: the shop is emailed each
   new request, and the customer each answer. A request withdrawn before
   the shop was told is not sent to it. Email not set up, or an address
   missing: nothing sent, nothing marked, as above. */
const REQ_COLS = 'id,ref,order_id,order_ref,kind,reason,detail,wants,items,status,answer,created_at,updated_at,' +
  'shop_told_at,customer_told';
const REASON_SAID = {
  changed_mind: 'Changed their mind', ordered_by_mistake: 'Ordered it by mistake', too_slow: 'It is taking too long',
  wrong_size: 'The size or fit is wrong', not_as_shown: 'Not as shown on the website', damaged: 'It arrived damaged',
  quality: 'A problem with its quality', wrong_item: 'Not what they ordered', missing: 'Something is missing',
  other: 'Something else (in their words, below)'
};
function pieces(rq) {
  return (Array.isArray(rq.items) ? rq.items : [])
    .map((i) => (Number(i.qty) > 1 ? i.qty + ' \u00d7 ' : '') + (i.name || i.sku || ''))
    .filter(Boolean).join(', ');
}
/* BUILD 102 · the words of each request email are in Settings > Emails. A
   kind the database does not know (it allows only these four) keeps
   build 101's words, which are not editable. */
const SHOP_REQUEST = { cancel: 'shopRequestCancel', return: 'shopRequestReturn', exchange: 'shopRequestExchange',
                       problem: 'shopRequestProblem' };
function requestFacts(rq, o) {
  const facts = [];
  if (o && o.name) facts.push('Customer: ' + o.name);
  facts.push('Reason: ' + (REASON_SAID[rq.reason] || rq.reason));
  if (pieces(rq)) facts.push('Pieces: ' + pieces(rq));
  if (rq.wants) facts.push('Would like instead: ' + rq.wants);
  if (rq.detail) facts.push('In their words: ' + rq.detail);
  facts.push('Request ' + rq.ref + ', ' + when(rq.created_at) + '.');
  return facts.join('\n');
}
async function forTheShop(rq, o) {
  const ref = rq.order_ref;
  const id = SHOP_REQUEST[rq.kind];
  if (id) return E.compose(id, { ref, details: requestFacts(rq, o) });
  return { subject: 'Customer request: order ' + ref, lines: [
    'A customer has asked about order ' + ref + '.',
    requestFacts(rq, o),
    'Accept or decline it in Admin > Orders on the website, or in the business platform\'s Online Orders. ' +
    'The customer is emailed your answer.'] };
}
const CUSTOMER_REQUEST = {
  accepted: { cancel: 'requestAcceptedCancel', return: 'requestAcceptedReturn', exchange: 'requestAcceptedExchange',
              problem: 'requestAcceptedProblem' },
  declined: { cancel: 'requestDeclinedCancel', return: 'requestDeclinedReturn', exchange: 'requestDeclinedExchange',
              problem: 'requestDeclinedProblem' },
  done: { cancel: 'requestDoneCancel', return: 'requestDoneReturn', exchange: 'requestDoneExchange',
          problem: 'requestDoneProblem' }
};
async function forTheCustomer(rq, o) {
  const ref = rq.order_ref;
  const pcs = pieces(rq);
  const paidOnline = o && o.payment_method === 'online' && o.payment_status === 'paid';
  const status = rq.status === 'accepted' || rq.status === 'declined' ? rq.status : 'done';
  // The shop's word, the first time the customer hears, and with a refusal.
  const answer = rq.answer && (rq.customer_told == null || rq.status === 'declined') ? rq.answer : '';
  const base = P.siteOrigin();
  const page = base ? base + '/account/orders/' + enc(ref) : '';
  let id = CUSTOMER_REQUEST[status][rq.kind];
  if (id === 'requestAcceptedCancel' && paidOnline) id = 'requestAcceptedCancelPaid';
  if (id) {
    return E.compose(id, { first_name: first(o && o.name), name: (o && o.name) || '', ref, pieces: pcs || 'pieces',
                           shop_answer: answer, order_page: page });
  }
  // Build 101's words, for a kind the database does not know.
  const lines = ['Hello ' + first(o && o.name) + ','];
  let subject;
  if (status === 'accepted') {
    subject = 'Your request for order ' + ref + ': accepted';
    lines.push('We have accepted your request about your order ' + ref + '.', 'We will be in touch to arrange it.');
  } else if (status === 'declined') {
    subject = 'Your request for order ' + ref + ': not accepted';
    lines.push('We are sorry: we could not accept your request about your order ' + ref + '.');
  } else {
    subject = 'Your request for order ' + ref + ': done';
    lines.push('Your request about order ' + ref + ' is done.');
  }
  if (answer) lines.push('From the shop: ' + answer);
  lines.push('If you have a question, reply to this email.');
  if (page) lines.push('Your order: ' + page);
  return { subject, lines };
}

async function requestEmails(late, fresh) {
  const told = { shop: 0, customer: 0 };
  let fresh1, answered;
  try {
    fresh1 = await P.svc('GET', 'order_requests?select=' + REQ_COLS + '&status=eq.requested&shop_told_at=is.null' +
                         '&created_at=gt.' + enc(fresh) + '&order=created_at.asc&limit=' + MAX_PER_STEP);
    answered = await P.svc('GET', 'order_requests?select=' + REQ_COLS + '&status=in.(accepted,declined,done)' +
                           '&updated_at=gt.' + enc(fresh) + '&order=updated_at.asc&limit=200');
  } catch (e) {
    return told;    // supabase-customer-requests.sql not run yet
  }
  const due = (answered || []).filter((r) => r.customer_told !== r.status).slice(0, MAX_PER_STEP);
  if (!(fresh1 || []).length && !due.length) return told;

  const ids = Array.from(new Set((fresh1 || []).concat(due).map((r) => r.order_id).filter(Boolean)));
  let orders = [];
  if (ids.length) {
    const q = 'orders?id=in.(' + ids.map(enc).join(',') + ')&select=';
    orders = await P.svc('GET', q + 'id,ref,name,email,payment_method,payment_status')
      .catch(() => P.svc('GET', q + 'id,ref,name,email').catch(() => []));
  }
  const byId = {};
  for (const o of (orders || [])) byId[String(o.id)] = o;

  if ((fresh1 || []).length) {
    let shopTo = '';
    try {
      const [s, a] = await Promise.all([P.shopSettings(), M.mailAccount()]);
      shopTo = String((s.contact && s.contact.email) || a.pub.replyTo || a.pub.senderEmail || '').trim();
    } catch (e) { shopTo = ''; }
    for (const rq of fresh1) {
      if (late() || !shopTo) break;
      const o = byId[String(rq.order_id)] || null;
      const m = await forTheShop(rq, o);
      if (await M.shopMail(shopTo, m.subject, m.lines)) {
        await P.svc('PATCH', 'order_requests?id=eq.' + enc(rq.id) + '&shop_told_at=is.null',
                    { shop_told_at: iso(Date.now()) }, 'return=minimal');
        told.shop++;
      }
    }
  }

  for (const rq of due) {
    if (late()) break;
    const o = byId[String(rq.order_id)];
    if (!o || !o.email) continue;
    const m = await forTheCustomer(rq, o);
    if (await M.shopMail(o.email, m.subject, m.lines)) {
      await P.svc('PATCH', 'order_requests?id=eq.' + enc(rq.id), { customer_told: rq.status }, 'return=minimal');
      told.customer++;
    }
  }
  return told;
}

// BUILD 94 · at most once in 5 minutes, however it is reached (_limits.js).
// BUILD 95 · each run recorded: when, how long, worked or not (_monitor.js).
exports.handler = require('./_monitor').recorded('order-progress', async function () {
  try {
    if (await require('./_limits').tooSoon('order-progress')) {
      return { statusCode: 200, body: JSON.stringify({ skipped: 'ran less than 5 minutes ago' }) };
    }
    return { statusCode: 200, body: JSON.stringify(await run()) };
  } catch (e) {
    return { statusCode: 500, body: JSON.stringify({ error: String((e && e.message) || e).slice(0, 200) }) };
  }
});
/* The shop's way of writing an amount, as the page writes it. */
async function moneyFn() {
  try {
    const s = await P.shopSettings();
    const F = P.formats();
    const style = F.moneyStyle(s.general, s.pricing);
    return (v) => F.money(v, style);
  } catch (e) {
    return (v) => String(v);   // the figure as it is
  }
}

/* BUILD 81 · The refund email (step 5, word for word), for these orders
   only, as soon as their refund is accepted. Each is taken first, so the
   15-minute check does not send it too; one that could not be sent is put
   back for the check to send. budget: how long it may take, in ms. */
async function tellRefunds(ids, budget) {
  const list = (ids || []).filter(Boolean).slice(0, 3);
  if (!list.length || !P.serviceKey()) return 0;
  const began = Date.now();
  const fresh = iso(began - FRESH_HOURS * 3600000);
  const due = await P.svc('GET', 'orders?select=' + COLS + '&id=in.(' + list.map(enc).join(',') +
                          ')&refund_mailed_at=is.null&refund_at=gt.' + enc(fresh)).catch(() => []);
  const todo = (due || []).filter((o) => o.email && o.refund_state);
  if (!todo.length) return 0;
  const money = await moneyFn();
  let n = 0;
  for (const o of todo) {
    if (Date.now() - began > (budget || 4000)) break;
    const took = await P.svc('PATCH', 'orders?id=eq.' + enc(o.id) + '&refund_mailed_at=is.null',
                             { refund_mailed_at: iso(Date.now()) }).catch(() => null);
    if (!(took && took.length)) continue;
    const m = await refunded(o, money);
    if (await M.shopMail(o.email, m.subject, m.lines)) {
      n++;
    } else {
      await P.svc('PATCH', 'orders?id=eq.' + enc(o.id), { refund_mailed_at: null }, 'return=minimal').catch(() => {});
    }
  }
  return n;
}

exports._internals = { run, when, link, tellRefunds, requestEmails, forTheShop, forTheCustomer, FRESH_HOURS, MAX_PER_STEP,
                       shipLines, onItsWay, tracking, instructionEmails,
                       // build 102: each email, made as it is sent
                       reminder, delivered, refunded, instructionsMail,
                       // build 104: what fills in each, and its phone message
                       orderValues, onItsWayValues, trackingValues, reminderValues, deliveredId, LEGACY, stamp };
