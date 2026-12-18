/* ===========================================================================
   EVERY EMAIL, WORD FOR WORD AS BUILD 101 SENT IT (website 102)

   Build 102 moved the words of every email out of the functions and into
   assets/admin/emails.js, so that Settings > Emails can change them. A box left
   empty means the original words, and this checks that "the original
   words" really are build 101's, letter for letter, in every variant:

     * each email is made by the website's own functions, as it is sent,
       against stand-ins for the database and the mail server;
     * what reaches the mail server (to, subject, text) is compared with
       tests/emails-101.json, which was recorded by running this same file
       against build 101's own functions (VBP_EMAILS_RECORD, below), before
       anything in build 102 was changed.

   Where build 101 wrote an email inside a larger function (the rewards
   emails, the daily check, the test alert, the test email, the wrong
   passwords alert), build 102 gave it a name of its own; the recording
   ran build 101's lines, copied here unchanged (B101, below), and this
   file never uses them on build 102.

   To record again from another copy of the website (not needed in normal
   use):
     VBP_EMAILS_ROOT=/path/to/website VBP_EMAILS_RECORD=tests/emails-101.json \
       node tests/emails-same.test.cjs
   =========================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const Module = require('module');

const ROOT = path.resolve(process.env.VBP_EMAILS_ROOT || path.join(__dirname, '..'));
const RECORD = process.env.VBP_EMAILS_RECORD || '';
const F = path.join(ROOT, 'netlify', 'functions');

let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x ? '\n      ' + x : '')); } };

/* ---------------- the stand-ins: no network, a fixed clock ---------------- */
const SB = 'http://stand-in.test/web';
Object.assign(process.env, {
  WEB_SUPABASE_URL: SB, WEB_SUPABASE_ANON_KEY: 'anon-key', SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  URL: 'https://shop.test'
});
delete process.env.WEB_SUPABASE_SERVICE_KEY;
const T = Date.parse('2026-12-10T08:00:00Z');
const realNow = Date.now;
Date.now = () => T;
const H = 3600000, D = 24 * H;
const iso = (ms) => new Date(ms).toISOString();

const SETTINGS = {
  general: { businessName: 'Vaultique Boutique Point', currency: 'ZMW', timezone: 'Africa/Lusaka' },
  pricing: {}, payments: {}, delivery: {},
  contact: { email: 'shop@shop.test' },
  notifications: { emailEnabled: true, smtpHost: 'smtp.test', senderEmail: 'sender@shop.test', replyTo: 'reply@shop.test',
                   signature: 'Vaultique Boutique Point\nManda Hill, Lusaka' },
  'customer-accounts': { passwordReset: true },
  newsletter: {}
};
const DB = { orders: {}, items: {} };
global.fetch = async function (url, opts) {
  const u = new URL(String(url));
  const p = u.pathname;
  const method = (opts && opts.method) || 'GET';
  const ok = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
  if (p === '/web/rest/v1/site_settings') {
    const key = String(u.searchParams.get('key') || '').replace(/^eq\./, '');
    return ok(SETTINGS[key] ? [{ data: SETTINGS[key] }] : []);
  }
  if (p === '/web/rest/v1/site_settings_private') return ok([]);
  if (p === '/web/rest/v1/orders' && method === 'GET') {
    const id = String(u.searchParams.get('id') || '').replace(/^eq\./, '');
    return ok(DB.orders[id] ? [DB.orders[id]] : []);
  }
  if (p === '/web/rest/v1/order_items') {
    const id = String(u.searchParams.get('order_id') || '').replace(/^eq\./, '');
    return ok(DB.items[id] || []);
  }
  if (p === '/web/auth/v1/admin/generate_link') {
    return ok({ action_link: 'https://stand-in.test/web/auth/v1/verify?token=magic-123&type=magiclink' });
  }
  return ok([]);
};

/* What would have been sent. */
let SENT = [];
const M = require(path.join(F, '_mail'));
M.shopMail = async (to, subject, lines, opts) => {
  SENT.push({ to: String(to), subject: String(subject), text: lines.join('\n\n'), via: 'shopMail',
              unsubscribe: !!(opts && opts.unsubscribe) });
  return true;
};
M.mailAccount = async () => ({ pub: SETTINGS.notifications, password: 'pw', shop: 'Vaultique Boutique Point', ready: true });
M.noteMail = async () => {};
const SE = require(path.join(F, 'send-email'));
SE._internals.sendMail = async (cfg) => { SENT.push({ to: String(cfg.to), subject: String(cfg.subject), text: String(cfg.text), via: 'sendMail' }); };
const P = require(path.join(F, '_pay'));

/* A function written inside another file, reached by its name (they are
   not all exported). */
function inside(file, names) {
  const full = path.join(F, file);
  const src = fs.readFileSync(full, 'utf8');
  const m = new Module(full, module);
  m.filename = full;
  m.paths = Module._nodeModulePaths(path.dirname(full));
  m._compile(src + '\n;module.exports.__inside = {' +
    names.map((n) => JSON.stringify(n) + ': (typeof ' + n + ' !== "undefined" ? ' + n + ' : undefined)').join(', ') + '};', full);
  return m.exports.__inside;
}

/* ---------------- build 101's own lines, for the recording only ----------------
   Copied unchanged from build 101, where they were written inside a larger
   function. Used only when the website being run has no function of that
   name (build 101 itself). */
const B101 = {
  rewardsJoinAsked: (mail, me, name) => mail(me, 'We have your request to join {shop} Rewards', [
    'Hello ' + name.split(' ')[0] + ',',
    'Thank you for asking to join {shop} Rewards. We will register you and email you your customer number, ' +
    'usually within a day. Once you have it, your points show in your account on the website.'
  ]),
  rewardsRegistered: (mail, to, req, shown) => mail(to, req.kind === 'join' ? 'Welcome to {shop} Rewards' : 'Your {shop} Rewards are linked', [
    req.kind === 'join'
      ? 'Hello' + (req.name ? ' ' + String(req.name).split(' ')[0] : '') + ', you are now registered for {shop} Rewards.'
      : 'Your website account is now linked to your {shop} Rewards.',
    'Your customer number is ' + shown + '. Give it at the till so your purchases earn points.',
    'Sign in on the website and open your account to see your points and use them on your next order.'
  ]),
  daily: async (Mon, summaryLines, o, now, tz) => {
    const lines = ['The shop\'s checks for the last day, as Admin > Infrastructure Health shows them.']
      .concat(await summaryLines(o))
      .concat(['Admin > Infrastructure Health: ' + P.siteOrigin({ headers: {} }) + '/admin.html#/health',
               'This summary comes once a day, only when there is something to say. It can be switched off on the same page.']);
    return { subject: 'The shop\'s daily check, ' + Mon.whenIn(now, tz).replace(/,? \d\d:\d\d$/, '') + ' ({shop})', lines };
  },
  testAlert: (Mon, tz, link) => ({ subject: 'Test alert ({shop})', lines: [
    'This is a test alert from the shop\'s monitor, sent from Admin > Infrastructure Health ' + Mon.whenIn(Date.now(), tz) + '.',
    'If you are reading it, alerts reach this address. A real one says what is wrong, since when, and where to look.',
    'Admin > Infrastructure Health: ' + link,
  ] }),
  testEmail: (general) => ({ subject: 'Test message from ' + (general.businessName || 'your website'),
    text: 'This is a test from your website admin.\n\nIf you are reading it, your email settings work.' }),
  wrongPasswords: (S, staff, tz, where, FAILS_ALLOWED) => {
    const ROLE = (r) => (r === 'owner' ? 'the owner' : r ? 'role ' + r : 'staff');
    return { subject: 'Wrong passwords on the admin: ' + staff.email, lines: [
      FAILS_ALLOWED + ' wrong passwords in fifteen minutes for ' + staff.email + ' (' + ROLE(staff.role) + ') on {shop}\'s admin sign-in page.',
      'Last try: ' + S.whenIn(Date.now(), tz) + '\nWhere: ' + where,
      'The page now makes everybody trying this account wait fifteen minutes. If it was not ' +
      (staff.role === 'owner' ? 'you' : 'them') + ', the password may be being guessed: change it (Settings > Security, or "New password" in Users & Roles) and make sure two-factor is on.',
    ] };
  },
  newsletterDraft: (businessName, foot) => ({
    subject: 'New arrivals at ' + (businessName || 'Vaultique Boutique'),
    text: 'Hello,\n\nWe have new pieces in store.\n\n' + (businessName || 'Vaultique Boutique Point') + '\n\n--\n' + foot
  })
};

/* ---------------- the cases ---------------- */
const CASES = [];
function take(label) {
  SENT.forEach((s, i) => CASES.push(Object.assign({ case: label + (SENT.length > 1 ? ' #' + (i + 1) : '') }, s)));
  SENT = [];
}

const ORDER_COLS_BASE = { status: 'dispatched', fulfilment: 'delivery', total: 1680, extend_days: 3, extend_max: 2, extend_used: 0,
                          remind_days: 1, delivered_at: null, delivered_by: null, reminded_at: null, dispatch_mailed_at: null,
                          delivered_mailed_at: null, refund_state: null, refund_mailed_at: null };
function order(o) { return Object.assign({}, ORDER_COLS_BASE, o); }

/* order-progress: one run with every kind of email it sends. */
const ONWAY = [
  order({ id: 'o1', ref: 'VB-A001', name: 'Chanda Mwansa', email: 'chanda@mail.test', dispatched_at: iso(T - H),
          auto_deliver_at: iso(T + 5 * D), progress_token: 'tok-1' }),
  order({ id: 'o2', ref: 'VB-A002', name: '  Mulenga   Banda ', email: 'mulenga@mail.test', dispatched_at: iso(T - 2 * H),
          auto_deliver_at: iso(T + 4 * D + 3 * H), progress_token: 'tok 2/€', ship_note: 'Sent with Yango; the driver will call.',
          ship_courier: 'Zampost', ship_tracking: 'ZP123456789ZM', ship_tracking_url: 'https://track.example.com/ZP123456789ZM',
          ship_set_at: iso(T - 2 * H) }),
  order({ id: 'o3', ref: 'VB-A003', name: '', email: 'nobody@mail.test', dispatched_at: iso(T - 3 * H),
          auto_deliver_at: iso(T + 6 * D), progress_token: null, ship_note: 'Two lines\nof notes {ref} {shop}',
          ship_tracking: 'TRK-9', ship_tracking_url: 'http://insecure.example.com/x', ship_set_at: iso(T - 3 * H) }),
  order({ id: 'o4', ref: 'VB-A004', name: 'Bwalya', email: 'bwalya@mail.test', dispatched_at: iso(T - 30 * H),
          dispatch_mailed_at: iso(T - 29 * H), auto_deliver_at: iso(T + 3 * D), progress_token: 'tok-4',
          ship_courier: 'DHL', ship_set_at: iso(T - H), ship_mailed_at: null }),
  order({ id: 'o5', ref: 'VB-A005', name: 'Natasha K', email: 'nat@mail.test', dispatched_at: iso(T - 40 * H),
          dispatch_mailed_at: iso(T - 39 * H), auto_deliver_at: iso(T + 3 * D), progress_token: 'tok-5',
          ship_tracking_url: 'https://t.example.com/5', ship_set_at: iso(T - 2 * H), ship_mailed_at: iso(T - 20 * H) }),
  order({ id: 'o6', ref: 'VB-A006', name: 'Ruth Phiri', email: 'ruth@mail.test', dispatched_at: iso(T - 4 * D),
          dispatch_mailed_at: iso(T - 4 * D), auto_deliver_at: iso(T + 20 * H), remind_days: 2, extend_days: 4,
          extend_max: 2, extend_used: 1, progress_token: 'tok-6' }),
  order({ id: 'o7', ref: 'VB-A007', name: 'Joseph', email: 'joseph@mail.test', dispatched_at: iso(T - 4 * D),
          dispatch_mailed_at: iso(T - 4 * D), auto_deliver_at: iso(T + 10 * H), remind_days: 1, extend_max: 2, extend_used: 2,
          progress_token: 'tok-7' }),
  order({ id: 'o8', ref: 'VB-A008', name: 'Grace', email: 'grace@mail.test', dispatched_at: iso(T - 4 * D),
          dispatch_mailed_at: iso(T - 4 * D), auto_deliver_at: iso(T + 30 * H), remind_days: 3, extend_days: null,
          extend_max: 3, extend_used: 1, progress_token: 'tok-8' })
];
const DONE = [
  order({ id: 'd1', ref: 'VB-D001', name: 'Chanda Mwansa', email: 'chanda@mail.test', status: 'delivered', delivered_at: iso(T - H), delivered_by: 'shop' }),
  order({ id: 'd2', ref: 'VB-D002', name: 'Ruth', email: 'ruth@mail.test', status: 'delivered', delivered_at: iso(T - H), delivered_by: 'auto' }),
  order({ id: 'd3', ref: 'VB-D003', name: 'Joseph Tembo', email: 'jt@mail.test', status: 'delivered', fulfilment: 'collection', delivered_at: iso(T - H), delivered_by: 'shop' }),
  order({ id: 'd4', ref: 'VB-D004', name: 'Said', email: 'said@mail.test', status: 'delivered', delivered_at: iso(T - H), delivered_by: 'customer' }),
  order({ id: 'd5', ref: 'VB-D005', name: 'No Email', email: '', status: 'delivered', delivered_at: iso(T - H), delivered_by: 'shop' })
];
const REFUNDS = [
  order({ id: 'r1', ref: 'VB-R001', name: 'Chanda Mwansa', email: 'chanda@mail.test', refund_state: 'done', refund_amount: 840,
          refund_ref: 'RF-20931', refund_note: 'Refunded to the number you paid from.', refund_at: iso(T - H) }),
  order({ id: 'r2', ref: 'VB-R002', name: 'Ruth', email: 'ruth@mail.test', refund_state: 'done', refund_amount: 1250.5,
          refund_ref: null, refund_note: null, refund_at: iso(T - H) }),
  order({ id: 'r3', ref: 'VB-R003', name: 'X', email: 'x@mail.test', refund_state: null, refund_amount: 10, refund_at: iso(T - H) })
];
const REQ_ORDERS = {};
const rqOrder = (id, ref, extra) => { REQ_ORDERS[id] = Object.assign({ id, ref, name: 'Chanda Mwansa', email: id + '@mail.test' }, extra || {}); };
rqOrder('q1', 'VB-Q001');
rqOrder('q2', 'VB-Q002', { name: 'Ruth Phiri' });
rqOrder('q3', 'VB-Q003', { payment_method: 'online', payment_status: 'paid' });
rqOrder('q4', 'VB-Q004', { payment_method: 'whatsapp', payment_status: null });
rqOrder('q5', 'VB-Q005', { name: '' });
const at = iso(T - 2 * H);
const rq = (id, order_id, kind, status, extra) => Object.assign({ id, ref: 'R-' + id, order_id, order_ref: REQ_ORDERS[order_id] ? REQ_ORDERS[order_id].ref : 'VB-ZZZZ',
  kind, reason: 'changed_mind', detail: null, wants: null, items: [], status, answer: null, created_at: at, updated_at: at,
  shop_told_at: null, customer_told: null }, extra || {});
const FRESH_REQ = [
  rq('f1', 'q1', 'cancel', 'requested'),
  rq('f2', 'q2', 'return', 'requested', { reason: 'wrong_size', detail: 'Too small {ref}', items: [{ qty: 2, name: 'Silk scarf, ivory' }, { qty: 1, sku: 'SKU-9' }] }),
  rq('f3', 'q1', 'exchange', 'requested', { reason: 'not_as_shown', wants: 'The same in a 12', items: [{ qty: 1, name: 'Linen dress' }] }),
  rq('f4', 'q2', 'problem', 'requested', { reason: 'other', detail: 'The clasp is broken.' }),
  rq('f5', 'missing', 'weird', 'requested', { reason: 'made_up' })
];
const ANSWERED = [
  rq('a1', 'q3', 'cancel', 'accepted', { answer: 'Sorry to see it go.' }),
  rq('a2', 'q4', 'cancel', 'accepted'),
  rq('a3', 'q1', 'return', 'accepted', { items: [{ qty: 1, name: 'Linen dress' }], answer: 'We will collect it Friday.' }),
  rq('a4', 'q2', 'return', 'accepted'),
  rq('a5', 'q1', 'exchange', 'accepted', { items: [{ qty: 3, name: 'Socks' }] }),
  rq('a6', 'q5', 'problem', 'accepted'),
  rq('a7', 'q1', 'cancel', 'declined', { answer: 'It has already gone out.' }),
  rq('a8', 'q2', 'return', 'declined', { items: [{ qty: 1, name: 'Bag' }], customer_told: 'requested', answer: 'Past the days.' }),
  rq('a9', 'q1', 'exchange', 'declined'),
  rq('a10', 'q2', 'problem', 'declined', { answer: 'We could not see the fault.' }),
  rq('a11', 'q3', 'cancel', 'done'),
  rq('a12', 'q1', 'return', 'done', { customer_told: 'accepted', answer: 'Not shown again.' }),
  rq('a13', 'q2', 'exchange', 'done'),
  rq('a14', 'q5', 'problem', 'done', { answer: 'Fixed and sent back.' }),
  rq('a15', 'q1', 'weird', 'accepted'),
  rq('a16', 'q2', 'weird', 'declined'),
  rq('a17', 'q1', 'weird', 'done')
];
const INSTR = [
  { id: 'i1', ref: 'VB-I001', name: 'Chanda Mwansa', phone: '0977 123456', status: 'confirmed', fulfilment: 'delivery',
    address: 'Plot 12, Kabulonga Road, Lusaka', delivery_instructions: 'Leave it with the guard.\nCall first.', instructions_at: iso(T - H), instructions_told_at: null },
  { id: 'i2', ref: 'VB-I002', name: 'Ruth', phone: '', status: 'pending', fulfilment: 'delivery', address: '',
    delivery_instructions: null, instructions_at: iso(T - H), instructions_told_at: iso(T - 5 * H) },
  { id: 'i3', ref: 'VB-I003', name: 'Joseph', phone: '0966 000000', status: 'pending', fulfilment: 'collection', address: null,
    delivery_instructions: 'Collect after 5', instructions_at: iso(T - H), instructions_told_at: null }
];
function fakeSvc(method, q) {
  if (method !== 'GET') return Promise.resolve([{ id: 'x' }]);
  if (/^orders\?select=.*&status=eq\.dispatched/.test(q)) return Promise.resolve(ONWAY);
  if (/^orders\?select=.*&status=eq\.delivered&delivered_mailed_at=is\.null/.test(q)) return Promise.resolve(DONE);
  if (/^orders\?select=.*&refund_mailed_at=is\.null&refund_at=gt\./.test(q)) return Promise.resolve(REFUNDS);
  if (/^order_requests\?select=.*&status=eq\.requested/.test(q)) return Promise.resolve(FRESH_REQ);
  if (/^order_requests\?select=.*&status=in\.\(accepted,declined,done\)/.test(q)) return Promise.resolve(ANSWERED);
  if (/^orders\?id=in\./.test(q)) {
    const ids = decodeURIComponent(q.split('id=in.(')[1].split(')')[0]).split(',');
    return Promise.resolve(ids.map((i) => REQ_ORDERS[i]).filter(Boolean));
  }
  if (/^orders\?select=id,ref,name,phone,status,fulfilment,address,delivery_instructions/.test(q)) return Promise.resolve(INSTR);
  if (/^admins\?/.test(q)) return Promise.resolve([{ email: 'owner@shop.test' }]);
  return Promise.resolve([]);
}

(async () => {
  const realSvc = P.svc;
  P.svc = (method, q) => fakeSvc(method, q);

  /* ---- 1. an order's progress, with and without the website's address ---- */
  const OP = require(path.join(F, 'order-progress'))._internals;
  await OP.run();
  take('order-progress');
  delete process.env.URL;
  await OP.run();
  take('order-progress, no website address');
  process.env.URL = 'https://shop.test';

  /* ---- 2. a payment: the customer's and the shop's emails ---- */
  P.svc = realSvc;
  const shop = await P.shopSettings();
  const items = [{ name: 'Silk scarf, ivory', qty: 2, price: 420 }, { name: 'Leather clutch', qty: 1, price: 840 }];
  const pays = [
    ['live, delivered, Flutterwave', { id: 'p1', ref: 'VB-P001', name: 'Chanda Mwansa', email: 'chanda@mail.test', phone: '0977 123456',
      goods_total: 1680, tax_total: 231.72, delivery_fee: 50, paid_amount: 1730, pay_channel: 'mobile', fulfilment: 'delivery',
      address: 'Plot 12, Kabulonga Road, Lusaka', notes: 'Gift wrap, please' }, 'live', false, undefined],
    ['live, late, collected, Lenco, card', { id: 'p2', ref: 'VB-P002', name: '', email: 'x@mail.test', phone: '',
      goods_total: 840, tax_total: 0, delivery_fee: 0, paid_amount: 840, pay_channel: 'card', fulfilment: 'collection',
      address: null, notes: null }, 'live', true, 'lenco'],
    ['test, Lenco', { id: 'p3', ref: 'VB-P003', name: 'Ruth Phiri', email: 'ruth@mail.test', phone: '0966 111111',
      goods_total: 420, paid_amount: 420, pay_channel: 'mobile', fulfilment: 'delivery', address: 'Kitwe', pay_mode: 'test' }, 'test', false, 'lenco'],
    ['test, late, Flutterwave', { id: 'p4', ref: 'VB-P004', name: 'Joseph', email: 'joseph@mail.test', phone: '0955',
      goods_total: 420, paid_amount: 420, fulfilment: 'delivery', address: '' }, 'test', true, 'flutterwave'],
    ['live, no goods total, no address, no channel, no customer email', { id: 'p5', ref: 'VB-P005', name: 'Grace', email: '', phone: '0977',
      goods_total: null, paid_amount: 99.5, fulfilment: 'delivery', address: '' }, 'live', false, 'lenco']
  ];
  for (const [label, o, mode, late, provider] of pays) {
    DB.orders[o.id] = o; DB.items[o.id] = o.id === 'p5' ? [] : items;
    await P.confirmByEmail(shop, o.id, mode, late, provider);
    take('payment: ' + label);
  }
  const attention = [
    ['does not match, Flutterwave, card', { tx_ref: 'VB-P001-1a2b', order_id: 'p1', amount: 1730, currency: 'ZMW', mode: 'live' },
      { amount: 1500, currency: 'ZMW', payment_type: 'card', flw_ref: 'FLW-9' }],
    ['paid twice, Lenco, test', { tx_ref: 'VB-P003-9c8d', order_id: 'p3', amount: 420, currency: 'ZMW', mode: 'test' },
      { amount: 420, currency: 'zmw', payment_type: 'mobile_money', lenco_ref: 'LN-2291', provider: 'lenco', duplicateOf: 'VB-P003-1a2b' }],
    ['other currency, no order', { tx_ref: 'VB-ZZ99-77aa-x', order_id: null, amount: 100, currency: 'ZMW', mode: 'live' },
      { amount: 5, currency: 'USD' }]
  ];
  for (const [label, pay, d] of attention) {
    await P.attentionEmail(shop, pay, d);
    take('attention: ' + label);
  }
  P.svc = (method, q) => fakeSvc(method, q);

  /* ---- 3. product alerts ---- */
  const PA = require(path.join(F, 'product-alerts'))._internals;
  const money = (v) => 'K' + Number(v).toFixed(2);
  const stop = { url: 'https://shop.test/.netlify/functions/unsubscribe?a=1', header: '<x>', post: 'List-Unsubscribe=One-Click' };
  const back = { a: { kind: 'back', sku: 'VB-CL-01', name: 'Leather clutch' }, p: { sku: 'VB-CL-01', name: 'Leather clutch' }, now: 840 };
  const backNoPrice = { a: { kind: 'back', sku: 'VB-X', name: 'Old name' }, p: { sku: 'VB-X', name: '' }, now: null };
  const drop = { a: { kind: 'drop', sku: 'VB-SC-02', name: 'Silk scarf', price_at: 420 }, p: { sku: 'VB-SC-02', name: 'Silk scarf, ivory' }, now: 380 };
  for (const [label, list, name, origin, st] of [
    ['one back in stock', [back], 'Chanda Mwansa', 'https://shop.test', stop],
    ['one back, no price, no address, no stop', [backNoPrice], '', '', null],
    ['one price drop', [drop], 'Ruth', 'https://shop.test', stop],
    ['several', [back, drop, backNoPrice], 'Joseph Tembo', 'https://shop.test', stop]
  ]) {
    const m = await PA.compose(list, name, money, origin, st);
    CASES.push({ case: 'product alert: ' + label, subject: m.subject, text: m.lines.join('\n\n') });
  }

  /* ---- 4. an account being made ---- */
  const AS = inside('account-signup.js', ['sendLink', 'tellOwner']);
  await AS.sendLink('chanda@mail.test', 'https://stand-in.test/verify?t=1', 'Chanda Mwansa');
  await AS.sendLink('nobody@mail.test', 'https://stand-in.test/verify?t=2', '');
  take('account: confirm');
  const ev = { headers: { host: 'shop.test' } };
  await AS.tellOwner('w@mail.test', 'waiting', ev, { passwordReset: true });
  await AS.tellOwner('w@mail.test', 'waiting', ev, { passwordReset: false });
  await AS.tellOwner('c@mail.test', 'confirmed', ev, { passwordReset: true });
  await AS.tellOwner('c@mail.test', 'confirmed', ev, { passwordReset: false });
  take('account: already');

  /* ---- 5. the newsletter: asking somebody back ---- */
  const NL = require(path.join(F, 'newsletter'));
  P.svc = (method, q) => (/rpc\/newsletter_join/.test(q) ? Promise.resolve({ state: 'confirm', token: 'tok-rejoin-1', email: 'back@mail.test' })
                                                       : fakeSvc(method, q));
  await NL._join({ headers: { host: 'shop.test', 'x-nf-client-connection-ip': '10.0.0.1' }, httpMethod: 'POST' }, 'back@mail.test');
  take('newsletter: rejoin');
  P.svc = (method, q) => fakeSvc(method, q);
  const foot = 'You are receiving this because you joined our list.\nTo stop these emails: https://shop.test/unsubscribe';
  for (const name of ['Vaultique Boutique Point', '']) {
    const NLD = (() => { try { return require(path.join(ROOT, 'assets', 'admin', 'emails.js')); } catch (e) { return null; } })();
    let m;
    if (NLD && NLD.find && NLD.find('newsletter')) {
      const r = NLD.render('newsletter', { shop: name || 'Vaultique Boutique Point', footer: foot }, {});
      const subj = NLD.render('newsletter', { shop: name || 'Vaultique Boutique', footer: foot }, {}).subject;
      m = { subject: subj, text: r.text };
    } else {
      m = B101.newsletterDraft(name, foot);
    }
    CASES.push({ case: 'newsletter: the draft' + (name ? '' : ', no shop name'), subject: m.subject, text: m.text });
  }

  /* ---- 6. rewards ---- */
  const RW = inside('rewards.js', ['mailCode', 'tellShop', 'mailJoinAsked', 'mailRegistered', 'mail']);
  await RW.mailCode('chanda@mail.test', '482913');
  await RW.tellShop('a customer asked to link customer number VB-CUS-0006');
  await RW.tellShop('Chanda Mwansa asked to join Vaultique Rewards');
  if (RW.mailJoinAsked) await RW.mailJoinAsked('chanda@mail.test', 'Chanda Mwansa');
  else await B101.rewardsJoinAsked(RW.mail, 'chanda@mail.test', 'Chanda Mwansa');
  for (const [req, shown] of [[{ kind: 'join', name: 'Chanda Mwansa' }, 'VB-CUS-0006'], [{ kind: 'join', name: '' }, 'VBCUS0007'],
                              [{ kind: 'link', name: 'Ruth' }, 'VB-CUS-0008']]) {
    if (RW.mailRegistered) await RW.mailRegistered('r@mail.test', req, shown);
    else await B101.rewardsRegistered(RW.mail, 'r@mail.test', req, shown);
  }
  take('rewards');

  /* ---- 7. the fraud check ---- */
  const RK = require(path.join(F, '_risk'));
  const RKi = inside('_risk.js', ['alert']);
  const reasons = [{ said: 'The card was tried with three different names', points: 60 }, { said: 'A new phone number', points: 35 }];
  const cases = [
    { id: 'c1', moment: 'payment_start', order_ref: 'VB-K001', score: 95, level: 'critical', mode: 'act', action: 'refused', reasons },
    { id: 'c2', moment: 'refund', order_ref: null, score: 91, level: 'critical', mode: 'act', action: 'refused', reasons: [] },
    { id: 'c3', moment: 'order_placed', order_ref: 'VB-K003', score: 120, level: 'critical', mode: 'act', action: 'shown', reasons: [{ said: 'Many orders', points: 0 }] },
    { id: 'c4', moment: 'payment_paid', order_ref: 'VB-K004', score: 99, level: 'critical', mode: 'watch', action: 'none', would: 'held', reasons },
    { id: 'c5', moment: 'staff', order_ref: null, score: 90, level: 'critical', mode: 'watch', action: 'none', would: 'odd', reasons },
    { id: 'c6', moment: 'other', order_ref: 'VB-K006', score: 93, level: 'critical', mode: 'watch', action: 'none', would: 'refused', reasons }
  ];
  for (const c of cases) await RKi.alert(c, { alertTo: 'risk@shop.test' });
  take('fraud check: critical');
  P.svc = (method, q) => (/site_settings_private\?key=eq\.risk/.test(q) ? Promise.resolve([{ data: { alertTo: 'risk@shop.test' } }]) : fakeSvc(method, q));
  if (RK.forget) RK.forget();
  await RK.holdEmail({ tx_ref: 'VB-K010-1a2b', mode: 'live' }, { id: 'h1', order_ref: 'VB-K010', level: 'high', score: 72, reasons }, 'Lenco');
  await RK.holdEmail({ tx_ref: 'VB-K011-3c4d', mode: 'test' }, { id: 'h2', order_ref: null, level: 'critical', score: 140, reasons: [] }, 'Flutterwave');
  take('fraud check: held');
  const ESC = [
    { id: 'e1', moment: 'payment_paid', order_ref: 'VB-K020', level: 'high', score: 70, review_note: 'Same phone as last week?', reasons },
    { id: 'e2', moment: 'staff', order_ref: null, level: 'critical', score: 95, review_note: null, reasons: [] },
    { id: 'e3', moment: 'something_new', order_ref: 'VB-K022', level: 'medium', score: 40, review_note: '', reasons }
  ];
  P.svc = (method, q) => (/^risk_cases\?select=\*&review_state=eq\.escalated/.test(q) ? Promise.resolve(ESC)
                       : /^admins\?select=email&role=eq\.owner/.test(q) ? Promise.resolve([{ email: 'owner@shop.test' }, { email: 'co@shop.test' }])
                       : fakeSvc(method, q));
  await RK.mailEscalated();
  take('fraud check: escalated');
  P.svc = (method, q) => fakeSvc(method, q);

  /* ---- 8. the admin's security ---- */
  const ST = inside('_staff.js', ['alertSignIn', 'wrongPasswordsMail', 'whenIn', 'FAILS_ALLOWED']);
  const row = { at: iso(T - 30 * 60000), device: 'Chrome on Android', city: 'Lusaka', country: 'Zambia', seen_by: 'admin' };
  await ST.alertSignIn(row, { email: 'mutale@shop.test', role: 'sales' }, ['a kind of device']);
  await ST.alertSignIn(Object.assign({}, row, { city: '', country: '', network: '41.60.x', seen_by: 'watch', device: '' }),
                       { email: 'owner@shop.test', role: 'owner' }, ['a kind of device', 'a country']);
  await ST.alertSignIn(Object.assign({}, row, { city: '', country: '', network: '' }), { email: 'temp@shop.test', role: '' }, ['a country']);
  take('admin: new sign-in');
  for (const [staff, where] of [[{ email: 'mutale@shop.test', role: 'sales' }, 'Lusaka, Zambia'],
                                [{ email: 'owner@shop.test', role: 'owner' }, 'not known'],
                                [{ email: 'x@shop.test', role: null }, 'network 41.60.x']]) {
    const m = ST.wrongPasswordsMail ? await ST.wrongPasswordsMail(staff, 'Africa/Lusaka', where)
                                    : B101.wrongPasswords(ST, staff, 'Africa/Lusaka', where, ST.FAILS_ALLOWED);
    CASES.push({ case: 'admin: wrong passwords, ' + (staff.role || 'no role'), subject: m.subject, text: m.lines.join('\n\n') });
  }

  /* ---- 9. the monitor, the restore, the tests ---- */
  const MO = require(path.join(F, '_monitor'));
  const one = await MO.compose([{ title: 'The payment check-up has not run since Thu 3 Dec, 09:00', detail: 'It runs every 15 minutes.', first_at: iso(T - H) }],
                         'Africa/Lusaka', 'https://shop.test');
  CASES.push({ case: 'monitor: one alert', subject: one.subject, text: one.lines.join('\n\n') });
  const many = await MO.compose(Array.from({ length: 12 }, (x, i) => ({ title: 'Problem ' + (i + 1), detail: i % 2 ? 'd' : '', first_at: i % 3 ? iso(T - i * H) : null })),
                          'Africa/Lusaka', 'https://shop.test');
  CASES.push({ case: 'monitor: twelve alerts', subject: many.subject, text: many.lines.join('\n\n') });
  const two = await MO.compose([{ title: 'A', detail: '' }, { title: 'B', detail: 'b' }], 'Africa/Lusaka', '');
  CASES.push({ case: 'monitor: two alerts, no address', subject: two.subject, text: two.lines.join('\n\n') });

  const MJ = inside('monitor.js', ['dailyMail', 'summaryLines']);
  const days = [
    { tz: 'Africa/Lusaka', open: [{ level: 'critical', title: 'Email is failing', first_at: iso(T - 5 * H) },
                                   { level: 'warning', title: 'Slow pages', detail: 'The shop took 4 seconds' }],
      cleared: [{ title: 'The backup is late', resolved_at: iso(T - 3 * H) }], failedRuns: 2, states: [],
      lastCopy: { at: iso(T - 6 * H), ok: true }, incidents: { signinsNew: 1, riskHeld: 2, riskWaiting: 1, noticeErrors: 3 } },
    { tz: 'Africa/Lusaka', open: [], cleared: [], failedRuns: 0, states: [], lastCopy: { at: iso(T - 6 * H), ok: false }, incidents: {} }
  ];
  for (const o of days) {
    const m = MJ.dailyMail ? await MJ.dailyMail(o, T, 'Africa/Lusaka')
                           : await B101.daily(MO, MJ.summaryLines, o, T, 'Africa/Lusaka');
    CASES.push({ case: 'monitor: the daily check', subject: m.subject, text: m.lines.join('\n\n') });
  }
  const MT = inside('monitor-test.js', ['testAlertMail']);
  const ta = MT.testAlertMail ? await MT.testAlertMail('Africa/Lusaka', 'https://shop.test/admin.html#/health')
                              : B101.testAlert(MO, 'Africa/Lusaka', 'https://shop.test/admin.html#/health');
  CASES.push({ case: 'monitor: the test alert', subject: ta.subject, text: ta.lines.join('\n\n') });

  const AR = inside('after-restore.js', ['mailReport']);
  await AR.mailReport({ since: '2026-12-08T02:00:00.000Z', settled: 2, notes: ['Lenco could not be asked: it gave no answer.'],
    findings: [{ kind: 'payment_not_in_copy', reference: 'VB-L1-aa', currency: 'ZMW', amount: 840, gateway: 'lenco', mode: 'live' },
               { kind: 'payment_not_in_copy', reference: 'VB-L2-bb', currency: 'ZMW', amount: 20, gateway: 'flutterwave', mode: 'test' },
               { kind: 'refund_not_in_copy', reference: 'RF-9', amount: 100, mode: 'live' }] });
  await AR.mailReport({ since: '2026-12-08T02:00:00.000Z', settled: 1, notes: [], findings: [] });
  await AR.mailReport({ since: '2026-12-08T02:00:00.000Z', settled: 0, notes: [], findings: [{ kind: 'refund_not_in_copy', reference: 'RF-1', amount: 5, mode: 'test' }] });
  take('after the restore');

  const SEi = inside('send-email.js', ['testMessage']);
  for (const g of [{ businessName: 'Vaultique Boutique Point' }, {}]) {
    const m = SEi.testMessage ? await SEi.testMessage(g) : B101.testEmail(g);
    CASES.push({ case: 'the test email' + (g.businessName ? '' : ', no shop name'), subject: m.subject, text: m.text });
  }

  Date.now = realNow;

  /* ---------------- record, or compare ---------------- */
  if (RECORD) {
    fs.writeFileSync(path.resolve(RECORD), JSON.stringify({ recordedFrom: path.basename(ROOT), at: new Date().toISOString(), cases: CASES }, null, 1) + '\n');
    console.log('  recorded ' + CASES.length + ' emails from ' + ROOT + ' into ' + RECORD);
    process.exit(0);
  }
  const was = JSON.parse(fs.readFileSync(path.join(__dirname, 'emails-101.json'), 'utf8')).cases;
  console.log('\nEvery email, as build 101 sent it (' + was.length + ' recorded)');
  is(CASES.length === was.length, 'the same number of emails, in the same cases (' + CASES.length + ' now, ' + was.length + ' then)');
  const n = Math.min(CASES.length, was.length);
  let same = 0;
  for (let i = 0; i < n; i++) {
    const a = CASES[i], b = was[i];
    const fields = ['case', 'to', 'subject', 'text', 'via', 'unsubscribe'];
    const diff = fields.filter((f) => JSON.stringify(a[f]) !== JSON.stringify(b[f]));
    if (!diff.length) { same++; continue; }
    is(false, b.case + ': the same ' + diff.join(', '), diff.map((f) => f + ': now ' + JSON.stringify(a[f]) + '\n      then ' + JSON.stringify(b[f])).join('\n      '));
  }
  is(same === was.length, 'all ' + was.length + ' are the same, letter for letter: subjects, words, who they go to, and how they are sent');
  const kinds = new Set(was.map((c) => c.subject.replace(/VB-[A-Z0-9-]+|R-\w+|\d+/g, '#')));
  is(kinds.size >= 50, 'and they are not all alike: ' + kinds.size + ' different subjects among them');

  console.log('\n' + (failures ? '  ✗ ' + failures + ' of ' + checks + ' checks FAILED'
                                : '  every email as build 101 sent it: all ' + checks + ' checks passed'));
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.log('  ✗ threw: ' + (e && e.stack || e)); process.exit(1); });
