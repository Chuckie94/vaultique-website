/* =====================================================================
   Vaultique Boutique Point — telling customers each step of a delivery
   (website build 104)
   ---------------------------------------------------------------------
   order-progress.js, every fifteen minutes, starts this once a run. Before
   supabase-tracking-messages.sql has been run it is not started at all,
   and the emails are exactly build 103's.

   NEVER TWICE. Each message about an order (an email, or a message on the
   phones a signed-in customer turned on) is TAKEN in the database before
   it is sent (order_message_claim), and how it went is written down after
   (order_messages):
     * a message sent, or being sent, is never taken again; one whose
       sending was interrupted (the function stopped between taking it and
       writing down how it went) is never tried again either: nobody can
       know whether it went;
     * one that failed is tried again on a later run: an email for two
       days, as the website's emails always were; a phone message three
       times in all, and only when the push service may take it later
       (not when every phone is gone);
     * what happened to each is kept; Admin › Orders shows it.

   WHICH STEPS. The website's own emails (on its way, the delivery details,
   the reminder, delivered or collected) are steps of the same record, each
   with a message on the phone (legacyStep, called by order-progress.js
   where it always sent them). Then each step of the history
   (supabase-tracking.sql, order_tracking) that those do not already tell:
     * only steps written after this began (the 'order-messages' private
       row), within the last two days; never one kept from before the
       history began; never on a cancelled order;
     * not "handed to the courier" at the moment the order went out (On
       its way says it), not "delivered" at the moment the order was (the
       Delivered email says it), not the first parcel's courier and
       tracking number (On its way, or the delivery details, say them);
     * not a step the order has moved past before it could be told: "out
       for delivery" once the order is delivered;
     * a step put right before it was told is not told at all; a
       correction is told the way the step it puts right was: by email if
       that went by email, on the phones if it went there.
   TO WHOM. The email to the order's address, as the customer chose (every
   step, the default, or only the main ones: not "at the courier's hub",
   "out for delivery" or a short update). The phone message to each phone
   the customer turned on, for every step told. A guest (no account): every
   step by email, and no phone.
   THE SHOP'S SWITCHES (Settings › Emails, 'emails'): each step's message,
   email and phone together; and phone messages about orders at all.

   IN DOUBT, NOT SENT. Anything this needs that cannot be read (the
   record, the shop's switches, a customer's choice) means not this run:
   the next run asks again. A phone message due with an email the website
   always sent is taken and written down as not sent yet, and a later run
   tries it again.
   ===================================================================== */
'use strict';
const P = require('./_pay');
const M = require('./_mail');
const E = require('./_emails');
const CP = require('./chat-push');

const enc = encodeURIComponent;
const EMAIL_TRIES = 1000;      // each run, while the step is fresh (two days), as the emails always were
const PUSH_TRIES = 3;
const PUSH_AGAIN = { not_taken: true, phones_unread: true };   // the failures worth another try
const PUSH_AGAIN_IN = 'in.(not_taken,phones_unread)';           // the same, as the record is asked
const NEAR_MS = 10 * 60000;    // a step this close to the order's own moment is that moment
const MAX_TAKEN = 50;          // messages taken by one run's pass over the history
const CHUNK = 40;              // orders asked about at once
const EV_COLS = 'id,order_id,shipment,kind,happened_at,recorded_at,note,courier,tracking,tracking_url,source,corrects';

/* The emails of the steps, in assets/admin/emails.js (group 'tracking'). */
const STEP_EMAIL = {
  courier: 'stepParcelDetails', dispatched: 'stepHandedOver', at_hub: 'stepAtHub',
  out_for_delivery: 'stepOutForDelivery', attempt_failed: 'stepAttemptFailed', problem: 'stepProblem',
  delivered: 'stepDelivered', update: 'stepUpdate', correction: 'stepCorrection'
};
/* Not emailed to a customer who chose only the main steps. */
const MINOR = { at_hub: true, out_for_delivery: true, update: true };
/* News no more once the order is delivered, if they happened before it. */
const PASSED = { courier: true, dispatched: true, at_hub: true, out_for_delivery: true, attempt_failed: true, problem: true };

const iso = (t) => new Date(t).toISOString();
function ms(at) {
  const t = Date.parse(at || '');
  return isNaN(t) ? null : t;
}
function near(a, b) {
  const x = ms(a), y = ms(b);
  return x != null && y != null && Math.abs(x - y) <= NEAR_MS;
}
const parcel = (e) => Math.min(9, Math.max(1, Math.floor(Number(e && e.shipment)) || 1));
function unique(list) {
  const seen = {};
  return list.filter((x) => x && !seen[x] && (seen[x] = true));
}

/* The order page a phone message opens: the order's private page (the one
   its emails link to, with Confirm delivery and Ask for more time) when it
   has one, else the order in the customer's account. Never another site:
   sw.js opens only the shop's own pages. */
function pageOf(o) {
  return o.progress_token
    ? '/order/' + enc(o.ref) + '?t=' + enc(o.progress_token)
    : '/account/orders/' + enc(o.ref);
}

/* ------------------------------------------------ which message tells a step */
/* The website's own message that already tells step e of order o, as its
   key in order_messages, or null. */
function coveredBy(e, o) {
  if (!e || !o) return null;
  if (e.kind === 'courier' && parcel(e) === 1) return 'details:' + ms(e.recorded_at);
  if (e.kind === 'dispatched' && parcel(e) === 1 && near(e.happened_at, o.dispatched_at)) return 'onway:' + ms(o.dispatched_at);
  if (e.kind === 'delivered' && near(e.happened_at, o.delivered_at)) {
    return (o.fulfilment === 'collection' ? 'collected:' : 'delivered:') + ms(o.delivered_at);
  }
  return null;
}
/* What tells step e of order o, or null when nothing does: { key, id,
   minor }. */
function planOf(e, o) {
  if (!e || !o || e.source === 'earlier' || o.status === 'cancelled' || !STEP_EMAIL[e.kind]) return null;
  if (coveredBy(e, o)) return null;
  // Delivered, and the order was already delivered (or handed over) at another moment: it has been told.
  if (e.kind === 'delivered' && (o.status === 'delivered' || o.status === 'completed')) return null;
  return { key: 'ev:' + e.id, id: STEP_EMAIL[e.kind], minor: !!MINOR[e.kind] };
}
/* A step the order has moved past before it could be told. */
function passed(e, o) {
  const d = ms(o && o.delivered_at), h = ms(e && e.happened_at);
  return !!(PASSED[e.kind] && o && (o.status === 'delivered' || o.status === 'completed') && d != null && h != null && h < d);
}
/* The keys under which step t may have been told (for a correction). */
function keysTelling(t, o, rowOf) {
  const c = coveredBy(t, o);
  if (!c) return ['ev:' + t.id];
  const keys = [c];
  // The first parcel's courier given before the order went out: On its way said it.
  if (t.kind === 'courier' && o.dispatched_at) {
    const onway = 'onway:' + ms(o.dispatched_at);
    const r = rowOf(onway);
    if (r && ms(r.created_at) != null && ms(r.created_at) >= ms(t.recorded_at)) keys.push(onway);
  }
  return keys;
}

/* --------------------------------------------------------------- the words */
/* The words a step is shown with, as the order page shows it (progress.js,
   stepText), for {corrected}. */
function stepWords(t, sw) {
  if (!t) return '';
  if (t.kind === 'update') return String(t.note || '');
  if (t.kind === 'courier') return [t.courier, t.tracking].filter(Boolean).join(' \u00b7 ') || sw.stepName('courier');
  const base = sw.stepName(t.kind);
  return base + (t.note ? ': ' + t.note : '');
}

/* ------------------------------------------------------------- one run */
function Run(o) {
  this.since = o.since;
  this.fresh = o.fresh;
  this.late = o.late || (() => false);
  this.cols = o.cols;
  this.base = o.base;            // (order) -> the values every order email has
  this.when = o.when;            // (moment) -> "Friday 18 December, 10:30"
  this.courierOf = o.courierOf;  // ({ ship_courier, ship_tracking, ship_tracking_url }) -> the lines
  this.legacy = o.legacy || {};  // kind -> (order) -> { id, values }, for a phone message tried again
  this.rows = {};
  this.loaded = {};
  this.phones = {};
  this.prefs = {};
  this.keys = undefined;
  this.sw = undefined;
  this.mailWhy = undefined;
  this.taken = 0;
  this.took = {};                // what this run took: tried again on a later run, never twice in one
  this.out = { emails: 0, phones: 0, failed: 0, skipped: 0 };
}

/* The record, for these orders, once. false: it could not be read. */
Run.prototype.load = async function (ids) {
  const want = unique(ids || []).filter((id) => !this.loaded[id]);
  try {
    for (let i = 0; i < want.length; i += CHUNK) {
      const part = want.slice(i, i + CHUNK);
      const got = await P.svc('GET', 'order_messages?select=order_id,step,channel,state,why,tries,created_at' +
                              '&order_id=in.(' + part.map(enc).join(',') + ')&limit=5000');
      part.forEach((id) => { this.loaded[id] = true; this.rows[id] = this.rows[id] || {}; });
      (got || []).forEach((r) => {
        (this.rows[r.order_id] = this.rows[r.order_id] || {})[r.step + '|' + r.channel] = r;
      });
    }
    return true;
  } catch (e) {
    return false;
  }
};
Run.prototype.row = function (orderId, step, channel) {
  return (this.rows[orderId] || {})[step + '|' + channel] || null;
};
Run.prototype.put = function (orderId, step, channel, fields) {
  const m = this.rows[orderId] || (this.rows[orderId] = {});
  const k = step + '|' + channel;
  m[k] = Object.assign({ order_id: orderId, step, channel, created_at: iso(Date.now()) }, m[k] || {}, fields);
};
/* Whether this run may try it: never tried, or failed and worth another try. */
function open(r, channel) {
  if (!r) return true;
  if (r.state !== 'failed') return false;
  if (channel === 'email') return (Number(r.tries) || 1) < EMAIL_TRIES;
  return (Number(r.tries) || 1) < PUSH_TRIES && PUSH_AGAIN[r.why] === true;
}

/* Take it before sending. Throws when the database cannot say. */
Run.prototype.take = async function (orderId, step, channel) {
  const c = await P.svc('POST', 'rpc/order_message_claim',
                        { p_order: orderId, p_step: step, p_channel: channel, p_max: channel === 'email' ? EMAIL_TRIES : PUSH_TRIES });
  if (c && c.take === true) {
    this.put(orderId, step, channel, { state: 'sending', why: null, tries: c.tries });
    this.taken++;
    this.took[orderId + '|' + step + '|' + channel] = true;
    return { take: true };
  }
  const state = (c && c.state) || 'sending';
  this.put(orderId, step, channel, { state, tries: c && c.tries });
  return { take: false, state };
};
/* How it went, on the row this run took. */
Run.prototype.note = async function (orderId, step, channel, fields) {
  this.put(orderId, step, channel, fields);
  await P.svc('PATCH', 'order_messages?order_id=eq.' + enc(orderId) + '&step=eq.' + enc(step) +
              '&channel=eq.' + enc(channel) + '&state=eq.sending',
              Object.assign({ updated_at: iso(Date.now()) }, fields), 'return=minimal').catch(() => {});
};
/* Not to be sent, ever: written down so a later run does not send it late. */
Run.prototype.skip = async function (orderId, step, channel, why) {
  const r = this.row(orderId, step, channel);
  if (r && r.state !== 'failed') return;
  this.put(orderId, step, channel, { state: 'skipped', why });
  this.out.skipped++;
  if (r) {
    await P.svc('PATCH', 'order_messages?order_id=eq.' + enc(orderId) + '&step=eq.' + enc(step) +
                '&channel=eq.' + enc(channel) + '&state=eq.failed',
                { state: 'skipped', why, updated_at: iso(Date.now()) }, 'return=minimal').catch(() => {});
  } else {
    await P.svc('POST', 'order_messages?on_conflict=order_id,step,channel',
                { order_id: orderId, step, channel, state: 'skipped', why },
                'resolution=ignore-duplicates,return=minimal').catch(() => {});
  }
};

/* The shop's switches and the steps' names (Settings › Emails), read
   with the server's key: null when they cannot be read. */
Run.prototype.switches = async function () {
  if (this.sw === undefined) {
    try {
      const got = await P.svc('GET', 'site_settings?key=eq.emails&select=data');
      this.sw = E.switchesFrom((got && got[0] && got[0].data) || {});
    } catch (e) {
      this.sw = null;
    }
  }
  return this.sw;
};
/* A customer's choice of emails: 'every', 'main', or null (unknown). */
Run.prototype.prefOf = async function (cid) {
  if (!(cid in this.prefs)) {
    try {
      const got = await P.svc('GET', 'order_update_prefs?customer_id=eq.' + enc(cid) + '&select=emails');
      this.prefs[cid] = got && got[0] && got[0].emails === 'main' ? 'main' : 'every';
    } catch (e) {
      this.prefs[cid] = null;
    }
  }
  return this.prefs[cid];
};
/* A customer's phones that a push may go to: [] none, null unknown. */
Run.prototype.phonesOf = async function (cid) {
  if (!(cid in this.phones)) {
    try {
      const got = await P.svc('GET', 'order_push?customer_id=eq.' + enc(cid) +
                              '&select=id,endpoint,p256dh,auth,fails&order=created_at.asc&limit=10');
      this.phones[cid] = (got || []).filter((s) => CP._internals.pushAllowed(s.endpoint));
    } catch (e) {
      this.phones[cid] = null;
    }
  }
  return this.phones[cid];
};
/* The shop's notification keys (Live Chats, "Notify me here"): the keys,
   null when there are none, undefined when they cannot be read. */
Run.prototype.pushKeys = async function () {
  if (this.keys === undefined) {
    try {
      const got = await P.svc('GET', 'site_settings_private?key=eq.chat_push&select=data');
      const k = got && got[0] && got[0].data;
      this.keys = k && k.vapidPublic && k.vapidPrivate ? k : null;
    } catch (e) {
      return undefined;
    }
  }
  return this.keys;
};
Run.prototype.whyNotMailed = async function () {
  if (this.mailWhy === undefined) {
    try { this.mailWhy = (await M.mailAccount()).ready ? 'not_sent' : 'email_not_set_up'; }
    catch (e) { this.mailWhy = 'not_sent'; }
  }
  return this.mailWhy;
};

/* ------------------------------------------------------------- sending */
/* The email of a step: { took, state }. took: this run tried it (state
   'sent' or 'failed'); otherwise state is what the record already says.
   Throws when the database cannot say: not this run. */
Run.prototype.email = async function (o, step, make) {
  const r = this.row(o.id, step, 'email');
  if (!open(r, 'email')) return { took: false, state: r.state };
  const c = await this.take(o.id, step, 'email');
  if (!c.take) return { took: false, state: c.state };
  let sent = false;
  try {
    const m = await make();
    sent = await M.shopMail(o.email, m.subject, m.lines);
  } catch (e) {
    sent = false;
  }
  if (sent) {
    await this.note(o.id, step, 'email', { state: 'sent', why: null });
    this.out.emails++;
    return { took: true, state: 'sent' };
  }
  await this.note(o.id, step, 'email', { state: 'failed', why: await this.whyNotMailed() });
  this.out.failed++;
  return { took: true, state: 'failed' };
};

/* The phone message of a step, to each phone the customer turned on. id:
   the email whose phone words it has; values: what fills them in. */
Run.prototype.phone = async function (o, step, id, values) {
  if (!o || !o.customer_id) return null;
  const r = this.row(o.id, step, 'push');
  if (!open(r, 'push')) return r.state;
  const subs = await this.phonesOf(o.customer_id);
  if (subs && !subs.length) {
    // No phone turned on (any more): nothing to tell, and nothing to try again.
    if (r) await this.skip(o.id, step, 'push', 'no_phones');
    return null;
  }
  const sw = await this.switches();
  if (sw && (!sw.phones || !sw.on(id))) {
    await this.skip(o.id, step, 'push', 'shop_off');
    return 'skipped';
  }
  const keys = await this.pushKeys();
  if (keys === null) {
    await this.skip(o.id, step, 'push', 'not_set_up');
    return 'skipped';
  }
  let c;
  try { c = await this.take(o.id, step, 'push'); } catch (e) { return null; }
  if (!c.take) return c.state;
  if (!subs || !sw || !keys) {
    // Something could not be read just now: written down, and tried again.
    await this.note(o.id, step, 'push', { state: 'failed', why: 'phones_unread' });
    this.out.failed++;
    return 'failed';
  }
  let res = { sent: 0, dropped: 0 };
  try {
    const w = await E.composePush(id, values);
    if (w) {
      res = await CP.toPhones(subs, { title: w.title, body: w.text, url: pageOf(o), tag: 'order-' + o.ref, type: 'shipment-step' },
                              keys) || res;
    }
  } catch (e) {
    res = { sent: 0, dropped: 0 };
  }
  if (res.dropped) delete this.phones[o.customer_id];      // read again if needed: some are gone
  const n = subs.length;
  if (res.sent > 0) {
    await this.note(o.id, step, 'push', { state: 'sent', why: res.sent < n ? 'some_phones' : null,
                                          devices: Math.min(50, res.sent), devices_of: Math.min(50, n) });
    this.out.phones++;
    return 'sent';
  }
  await this.note(o.id, step, 'push', { state: 'failed', why: res.dropped >= n ? 'phones_gone' : 'not_taken',
                                        devices: 0, devices_of: Math.min(50, n) });
  this.out.failed++;
  return 'failed';
};

/* One of the emails the website always sent (on its way, the delivery
   details, the reminder, delivered or collected), as a step of the record,
   with its phone message. step: its key ('onway:<ms>' ...); id: the
   email; compose: () -> its words; values: what fills in the phone's.
     'sent'   the email went now: mark the order, as always;
     'told'   it went before, or was being sent when a run stopped: mark
              the order, and do not send it again;
     'failed' not sent: not marked, tried again next run, as always;
     'later'  the record could not be read: not this run. */
Run.prototype.legacyStep = async function (o, step, id, compose, values) {
  let r;
  try {
    r = await this.email(o, step, compose);
  } catch (e) {
    return 'later';
  }
  try { await this.phone(o, step, id, values); } catch (e) { /* the email is what was asked */ }
  if (r.took) return r.state === 'sent' ? 'sent' : 'failed';
  return r.state === 'failed' ? 'failed' : 'told';
};

/* --------------------------------------------- each step of the history */
/* The values a step's words are filled in with. */
Run.prototype.stepValues = function (e, o, hist, sw) {
  const n = parcel(e);
  const many = hist.some((x) => parcel(x) > 1);
  const v = Object.assign({}, this.base(o), {
    step: sw.stepName(e.kind),
    parcel: many ? 'This is about parcel ' + n + ' of your order.' : '',
    note: e.note ? String(e.note) : '',
    when: this.when(e.happened_at),
    courier: '',
    corrected: ''
  });
  if (e.kind === 'courier') {
    v.courier = this.courierOf({ ship_courier: e.courier, ship_tracking: e.tracking, ship_tracking_url: e.tracking_url });
  } else if (e.kind === 'dispatched') {
    if (n === 1) {
      v.courier = this.courierOf(o);
    } else {
      const c = hist.filter((x) => x.kind === 'courier' && parcel(x) === n && ms(x.recorded_at) <= ms(e.recorded_at)).pop();
      v.courier = c ? this.courierOf({ ship_courier: c.courier, ship_tracking: c.tracking, ship_tracking_url: c.tracking_url }) : '';
    }
  } else if (e.kind === 'correction') {
    v.corrected = stepWords(hist.find((x) => String(x.id) === String(e.corrects)), sw);
  }
  return v;
};

/* Whether step t was told on this channel (for its correction). */
Run.prototype.toldBy = function (t, o, channel) {
  if (!t) return false;
  const rowOf = (k) => this.row(o.id, k, channel);
  return keysTelling(t, o, rowOf).some((k) => {
    const r = rowOf(k);
    return !!r && r.state === 'sent';
  });
};

Run.prototype.step = async function (e, o, hist, fixed) {
  const plan = planOf(e, o);
  if (!plan) return;
  const key = plan.key;
  const phones = o.customer_id ? await this.phonesOf(o.customer_id) : [];
  const anyPhone = phones === null || phones.length > 0;

  // Put right before it was told, or moved past: never told.
  const never = fixed[String(e.id)] ? 'corrected_first' : (passed(e, o) ? 'moved_on' : '');
  if (never) {
    if (o.email) await this.skip(o.id, key, 'email', never);
    if (o.customer_id && anyPhone) await this.skip(o.id, key, 'push', never);
    return;
  }

  const sw = await this.switches();
  if (!sw) return;                                    // in doubt: the next run
  const target = e.kind === 'correction' ? hist.find((x) => String(x.id) === String(e.corrects)) || null : null;
  const values = this.stepValues(e, o, hist, sw);

  // The email.
  if (o.email && open(this.row(o.id, key, 'email'), 'email')) {
    if (e.kind === 'correction' && !this.toldBy(target, o, 'email')) {
      await this.skip(o.id, key, 'email', 'not_told');
    } else if (!sw.on(plan.id)) {
      await this.skip(o.id, key, 'email', 'shop_off');
    } else {
      const pref = plan.minor && o.customer_id ? await this.prefOf(o.customer_id) : 'every';
      if (pref === 'main') {
        await this.skip(o.id, key, 'email', 'customer_main');
      } else if (pref) {
        try {
          await this.email(o, key, () => E.compose(plan.id, values));
        } catch (err) { /* the record could not say: the next run */ }
      }
    }
  }

  // The phones: a correction only where the step it puts right went.
  if (o.customer_id && anyPhone && (e.kind !== 'correction' || this.toldBy(target, o, 'push'))) {
    await this.phone(o, key, plan.id, values);
  }
};

/* The pass over the history, and the phone messages of the website's own
   emails that are to be tried again. */
Run.prototype.steps = async function () {
  const fresh = ms(this.fresh);
  const cut = iso(Math.max(ms(this.since) || 0, fresh));
  let recent, again;
  try {
    recent = await P.svc('GET', 'order_tracking?select=' + EV_COLS + '&recorded_at=gt.' + enc(cut) +
                         '&source=neq.earlier&order=recorded_at.asc,id.asc&limit=200');
    again = await P.svc('GET', 'order_messages?select=order_id,step,channel,state,why,tries,created_at' +
                        '&channel=eq.push&state=eq.failed&tries=lt.' + PUSH_TRIES +
                        '&why=' + PUSH_AGAIN_IN +
                        '&created_at=gt.' + enc(this.fresh) + '&step=not.like.ev:*&order=created_at.asc&limit=50');
  } catch (e) {
    return;                                           // the next run
  }
  recent = (recent || []).filter((e) => e && e.source !== 'earlier' && ms(e.happened_at) != null && ms(e.happened_at) > fresh);
  again = again || [];
  if (!recent.length && !again.length) return;

  const ids = unique(recent.map((e) => e.order_id).concat(again.map((r) => r.order_id)));
  const orders = {}, hist = {};
  try {
    for (let i = 0; i < ids.length; i += CHUNK) {
      const part = ids.slice(i, i + CHUNK);
      const os = await P.svc('GET', 'orders?select=' + this.cols + '&id=in.(' + part.map(enc).join(',') + ')');
      (os || []).forEach((o) => { orders[o.id] = o; });
      const hs = await P.svc('GET', 'order_tracking?select=' + EV_COLS + '&order_id=in.(' + part.map(enc).join(',') + ')' +
                             '&order=recorded_at.asc,id.asc&limit=2000');
      (hs || []).forEach((x) => { (hist[x.order_id] = hist[x.order_id] || []).push(x); });
    }
  } catch (e) {
    return;
  }
  if (!(await this.load(ids))) return;

  const fixed = {};
  Object.keys(hist).forEach((k) => hist[k].forEach((x) => {
    if (x.kind === 'correction' && x.corrects) fixed[String(x.corrects)] = true;
  }));

  this.taken = 0;
  for (const e of recent) {
    if (this.late() || this.taken >= MAX_TAKEN) break;
    const o = orders[e.order_id];
    if (!o) continue;
    await this.step(e, o, hist[e.order_id] || [], fixed);
  }

  // A phone message of on its way, the details, the reminder, delivered or
  // collected that no phone took: once more, while it is news.
  for (const r of again) {
    if (this.late() || this.taken >= MAX_TAKEN) break;
    const o = orders[r.order_id];
    const kind = String(r.step).split(':')[0];
    const make = this.legacy[kind];
    if (!o || !make || this.took[r.order_id + '|' + r.step + '|push']) continue;
    if (o.status === 'cancelled') {
      await this.skip(o.id, r.step, 'push', 'moved_on');
      continue;
    }
    this.put(o.id, r.step, 'push', r);
    const m = make(o);
    if (m && m.id) await this.phone(o, r.step, m.id, m.values);
  }
};

/* Started once a run: null before supabase-tracking-messages.sql (the
   website then sends exactly what build 103 sent). Throws when the
   database cannot say: the caller then sends no customer email this run.
   opts: { fresh, late, cols, base, when, courierOf, legacy }. */
async function start(opts) {
  const got = await P.svc('GET', 'site_settings_private?key=eq.order-messages&select=data');
  if (!got || !got[0]) return null;
  const at = ms(got[0].data && got[0].data.since);
  return new Run(Object.assign({}, opts, { since: iso(at == null ? Date.now() : at) }));
}

module.exports = {
  start,
  _internals: { Run, planOf, coveredBy, passed, keysTelling, stepWords, open, pageOf, STEP_EMAIL, MINOR,
                EMAIL_TRIES, PUSH_TRIES, NEAR_MS }
};
