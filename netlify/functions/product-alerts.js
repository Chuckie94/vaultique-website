// =====================================================================
// PRODUCT ALERTS: every thirty minutes (netlify.toml).  BUILD 90
//
// A signed-in customer asks on a piece's page: "Email me when it's back"
// (it is sold out) or "Email me if the price drops" (supabase-shopping.sql,
// alert_set). This reads the alerts still waiting, and the catalogue as the
// shop shows it (the platform's feed with the website's own prices and
// hidden pieces, exactly as place-order and pay-start price it), and emails
// each customer once about every piece of theirs that is back in stock, or
// cheaper than when they asked. Each alert is sent once and marked; asked
// again, it waits again.
//
// Nothing is sent, and nothing marked, while email is not set up (Settings
// > Notifications), while Settings > Customer Accounts has the alerts off,
// or before supabase-shopping.sql has been run. A piece that has left the
// catalogue, or is hidden or priced on request, waits. An alert not sent
// within 180 days is let go.
//
// Each alert is taken before its email goes (sent_at written where it was
// empty), so two runs at once never send it twice; one whose email could
// not go is put back for the next run.
//
// BUILD 97 · Then, in the time the run has left, the newsletter's welcome
// emails that could not go when somebody joined (the mail server could not
// be reached or was slow, or email was not set up yet) are tried again:
// at most ten a run, three tries each, within two days of joining
// (_welcome.js, retry). Whether the product alerts are on makes no
// difference to that.
// =====================================================================
const P = require('./_pay');
const M = require('./_mail');
const U = require('./_unsubscribe');
const { settings } = require('./_seo-data');

const MAX_EMAILS = 40;          // a scheduled function has thirty seconds
const STOP_AFTER_MS = 20000;
const KEEP_DAYS = 180;
const enc = encodeURIComponent;
const iso = (ms) => new Date(ms).toISOString();
const first = (name) => (String(name || '').trim().split(/\s+/)[0]) || 'there';

/* Settings > Customer Accounts: accounts on, and the alerts not switched off. */
async function alertsOn() {
  try {
    const a = (await settings('customer-accounts')) || {};
    return a.accountsEnabled !== false && a.productAlerts !== false;
  } catch (e) {
    return true;
  }
}

/* Which waiting alerts are due now, and at what price: plain, for the tests. */
function dueNow(waiting, feed, meta, pricing, F, style) {
  const bySku = {};
  (feed || []).forEach((p) => { if (p && p.sku) bySku[p.sku] = p; });
  const out = [];
  (waiting || []).forEach((a) => {
    const base = bySku[a.sku];
    if (!base) return;
    const p = P.withMeta(base, (meta || {})[a.sku], pricing);
    if (p.hidden || !p.available) return;
    const v = F.priceView(p, pricing, style);
    if (a.kind === 'back') {
      out.push({ a, p, now: v.onRequest ? null : v.now });
    } else if (a.kind === 'price') {
      const was = Number(a.price_at);
      if (!v.onRequest && v.now > 0 && was > 0 && v.now <= was - 0.01) out.push({ a, p, now: v.now });
    }
  });
  return out;
}

/* One email for one customer, about each of their pieces. stop (build 93):
   the one-press link that stops all of that customer's alerts. */
/* BUILD 102 · the words are in Settings > Emails (one piece back, one
   cheaper, or several). The one-press way to stop every alert is always
   added under them: it is not the shop's to take away. */
async function compose(list, name, money, origin, stop) {
  const link = (sku) => (origin ? origin + '/product/' + enc(sku) : '');
  const pieces = list.map(({ a, p, now }) => {
    const title = p.name || a.name || a.sku;
    const l = link(p.sku);
    return a.kind === 'back'
      ? title + ' is back in stock' + (now ? ', at ' + money(now) : '') + '.' + (l ? '\n' + l : '')
      : title + ' is now ' + money(now) + ', down from ' + money(a.price_at) + ' when you asked.' + (l ? '\n' + l : '');
  });
  const one = list.length === 1 ? list[0] : null;
  const id = !one ? 'alertSeveral' : one.a.kind === 'back' ? 'alertBackInStock' : 'alertPriceDrop';
  const m = await require('./_emails').compose(id, {
    first_name: first(name), name: String(name || ''),
    piece: one ? (one.p.name || one.a.name || one.a.sku) : '',
    pieces: pieces.join('\n\n'),
    see_alerts: origin ? 'To see or stop your alerts: ' + origin + '/account/alerts' : 'Your alerts are in your account.'
  });
  const lines = m.lines.slice();
  if (stop && stop.url) lines.push('Stop all your alerts in one press, without signing in: ' + stop.url);
  return { subject: m.subject, lines };
}

async function run() {
  if (!P.serviceKey()) return { skipped: 'no service key' };
  const began = Date.now();
  const late = () => Date.now() - began > STOP_AFTER_MS;
  let waiting;
  try {
    waiting = await P.svc('GET', 'product_alerts?select=id,customer_id,email,sku,kind,name,price_at,created_at' +
                                 '&sent_at=is.null&order=created_at.asc&limit=1000');
  } catch (e) {
    return { skipped: 'supabase-shopping.sql has not been run' };
  }
  const out = { waiting: (waiting || []).length, due: 0, emails: 0, sent: 0, expired: 0 };

  // Let go of the ones nobody has needed for half a year.
  const gone = await P.svc('DELETE', 'product_alerts?sent_at=is.null&created_at=lt.' + enc(iso(began - KEEP_DAYS * 86400000)),
                           undefined, 'return=representation').catch(() => []);
  out.expired = Array.isArray(gone) ? gone.length : 0;
  const keep = new Set((Array.isArray(gone) ? gone : []).map((g) => g.id));
  waiting = (waiting || []).filter((a) => !keep.has(a.id));
  if (!waiting.length) return out;
  if (!(await alertsOn())) { out.skipped = 'alerts are off in Settings > Customer Accounts'; return out; }

  const s = await P.shopSettings();
  const F = P.formats();
  const style = F.moneyStyle(s.general, s.pricing);
  const money = (v) => F.money(Number(v), style);
  const skus = Array.from(new Set(waiting.map((a) => a.sku)));
  let feed, meta;
  try {
    [feed, meta] = await Promise.all([P.catalogue(), P.productMeta(skus)]);
  } catch (e) {
    out.skipped = 'the catalogue could not be read';
    return out;
  }
  const due = dueNow(waiting, feed, meta, s.pricing, F, style);
  out.due = due.length;
  if (!due.length) return out;

  // One email for each customer, about all of theirs that are due.
  const byCustomer = new Map();
  due.forEach((d) => {
    const k = d.a.customer_id + '|' + d.a.email;
    if (!byCustomer.has(k)) byCustomer.set(k, []);
    byCustomer.get(k).push(d);
  });
  const ids = Array.from(new Set(due.map((d) => d.a.customer_id)));
  const names = {};
  try {
    const rows = await P.svc('GET', 'customers?select=id,name&id=in.(' + ids.map(enc).join(',') + ')');
    (rows || []).forEach((r) => { names[r.id] = r.name; });
  } catch (e) { /* a first name is a nicety */ }
  const origin = P.siteOrigin();

  for (const [k, list] of byCustomer) {
    if (late() || out.emails >= MAX_EMAILS) break;
    // Take each first, so another run cannot send it as well.
    const taken = [];
    for (const d of list) {
      const got = await P.svc('PATCH', 'product_alerts?id=eq.' + enc(d.a.id) + '&sent_at=is.null',
                              { sent_at: iso(Date.now()), sent_price: d.now }).catch(() => null);
      if (Array.isArray(got) && got.length) taken.push(d);
    }
    if (!taken.length) continue;
    const stop = U.link('a', taken[0].a.customer_id, origin);
    const mail = await compose(taken, names[taken[0].a.customer_id], money, origin, stop);
    if (await M.shopMail(taken[0].a.email, mail.subject, mail.lines, stop ? { unsubscribe: stop } : null)) {
      out.emails++;
      out.sent += taken.length;
    } else {
      // Not sent (email not set up, or the server refused): put back.
      for (const d of taken) {
        await P.svc('PATCH', 'product_alerts?id=eq.' + enc(d.a.id), { sent_at: null, sent_price: null }, 'return=minimal').catch(() => {});
      }
      break;
    }
  }
  return out;
}

// BUILD 94 · at most once in 10 minutes, however it is reached (_limits.js).
// BUILD 95 · each run recorded: when, how long, worked or not (_monitor.js).
exports.handler = require('./_monitor').recorded('product-alerts', async function () {
  try {
    if (await require('./_limits').tooSoon('product-alerts')) {
      return { statusCode: 200, body: JSON.stringify({ skipped: 'ran less than 10 minutes ago' }) };
    }
    const began = Date.now();
    const out = await run();
    const w = await require('./_welcome').retry({ stopAt: began + 22000, endBy: began + 27000 });
    if (w && (w.tried || w.waiting)) {
      out.welcomes = w.sent + ' of ' + w.tried + ' sent' +
        (w.waiting ? ', ' + w.waiting + ' waiting until email is set up' : '');
    }
    return { statusCode: 200, body: JSON.stringify(out) };
  } catch (e) {
    return { statusCode: 500, body: JSON.stringify({ error: String((e && e.message) || e).slice(0, 200) }) };
  }
});
exports._internals = { run, dueNow, compose, alertsOn, MAX_EMAILS, KEEP_DAYS };
