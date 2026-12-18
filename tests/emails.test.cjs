/* ===========================================================================
   EVERY EMAIL IN THE SHOP'S OWN WORDS -- Settings > Emails (website 102)

   The owner: "add sections to edit newsletter or any other email/messages
   in settings", and "All, even automated ones should be editable".

     1. The list (assets/admin/emails.js): every email has its words, says
        who it goes to and when, and its own words pass its own checks.
     2. The rules for writing one: placeholders, optional parts, blank
        lines; what is refused, and why.
     3. The functions use the shop's words once saved, the original words
        when nothing is saved, when the saved words do not check out, or
        when the settings cannot be read; and never let the words touch
        what must not change (a TEST payment, a late payment's warning, the
        one-press way to stop alerts, the signature).
     4. "Send me a test of this one" (send-email.js, kind 'template'): who
        may, what it sends (the SAVED words, with made-up details, marked
        [TEST]), and the hourly limit.

   tests/emails-same.test.cjs checks the other half: with nothing saved,
   every email is word for word what build 101 sent.
   =========================================================================== */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..');
const F = path.join(ROOT, 'netlify', 'functions');
const E = require(path.join(ROOT, 'assets', 'admin', 'emails.js'));

let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x ? '\n      ' + x : '')); } };
const J = (o) => JSON.stringify(o);

/* ---------------- stand-ins ---------------- */
const SB = 'http://stand-in.test/web';
Object.assign(process.env, { WEB_SUPABASE_URL: SB, WEB_SUPABASE_ANON_KEY: 'anon-key', SUPABASE_SERVICE_ROLE_KEY: 'service-key',
                             URL: 'https://shop.test' });
let SETTINGS, FETCHES, SETTINGS_DOWN, MAY, THROTTLED;
function reset() {
  SETTINGS = {
    general: { businessName: 'Vaultique Boutique Point', currency: 'ZMW', timezone: 'Africa/Lusaka' },
    contact: { email: 'shop@shop.test' },
    notifications: { emailEnabled: true, smtpHost: 'smtp.test', senderEmail: 'sender@shop.test', signature: 'With love,\nVaultique' }
  };
  FETCHES = []; SETTINGS_DOWN = false; MAY = { 'settings-tok': true, 'orders-tok': false }; THROTTLED = false;
  require(path.join(F, '_emails')).forget();
}
reset();
global.fetch = async function (url, opts) {
  const u = new URL(String(url));
  const p = u.pathname;
  const method = (opts && opts.method) || 'GET';
  const auth = String((opts && opts.headers && (opts.headers.Authorization || opts.headers.authorization)) || '');
  FETCHES.push(method + ' ' + p + u.search);
  const reply = (status, body) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
  if (p === '/web/rest/v1/site_settings') {
    const key = String(u.searchParams.get('key') || '').replace(/^eq\./, '');
    if (SETTINGS_DOWN && key === 'emails') return reply(500, { message: 'down' });
    return reply(200, SETTINGS[key] ? [{ data: SETTINGS[key] }] : []);
  }
  if (p === '/web/rest/v1/site_settings_private') return reply(200, []);
  if (p === '/web/rest/v1/rpc/may') {
    const tok = auth.replace(/^Bearer\s+/, '');
    return reply(200, MAY[tok] === true);
  }
  if (p === '/web/auth/v1/user') return reply(200, { id: 'staff-1', email: 'staff@shop.test' });
  if (p === '/web/rest/v1/rpc/throttle') return THROTTLED ? reply(400, { message: 'Too many tries' }) : reply(204, null);
  return reply(200, []);
};
let MAILS = [];
const SE = require(path.join(F, 'send-email'));
SE._internals.sendMail = async (cfg) => { MAILS.push({ to: cfg.to, subject: cfg.subject, text: cfg.text }); };
const P = require(path.join(F, '_pay'));
const logs = [];
const realError = console.error;
console.error = (...a) => { logs.push(a.join(' ')); };

(async () => {
  /* ================================================================ 1 */
  console.log('\n1. The list');
  const ids = E.LIST.map((e) => e.id);
  is(E.LIST.length === 63 && new Set(ids).size === ids.length, '63 emails, each once (build 104: nine for the steps of a delivery)', ids.length);
  const groups = E.GROUPS.map((g) => g.id);
  is(E.LIST.every((e) => groups.indexOf(e.group) > -1 && e.title && e.to && e.when && e.subject && e.body),
     'each has a group, a name, who it goes to, when it is sent, a subject and its words');
  const ownWords = E.LIST.map((e) => [e.id, E.check(e.id, e.subject, e.body)]).filter((x) => x[1].length);
  is(!ownWords.length, 'each one\'s own words pass its own checks', J(ownWords));
  const unknown = E.LIST.filter((e) => {
    const known = E.keysOf(e.id).map((k) => k.k);
    return E.tokens(e.subject + '\n' + e.body).some((k) => known.indexOf(k) < 0);
  }).map((e) => e.id);
  is(!unknown.length, 'every placeholder in the words is one the email lists, with what it means', J(unknown));
  const unsaid = E.LIST.filter((e) => E.keysOf(e.id).some((k) => !k.say)).map((e) => e.id);
  is(!unsaid.length, 'and every placeholder listed says what it is', J(unsaid));
  is(E.LIST.filter((e) => E.where(e.id).key === 'newsletter').map((e) => e.id).join() === 'newsletter,rejoin' &&
     E.where('rejoin').subject === 'rejoinSubject' && E.where('newsletter').body === 'draftBody' &&
     E.where('orderOnItsWay').key === 'emails' && E.where('orderOnItsWay').body === 'orderOnItsWayBody',
     'the newsletter\'s two are kept with Settings > Newsletter; every other email with Settings > Emails');
  const sample = E.render('orderRefund', E.sample('orderRefund'), {});
  is(/^Hello Chanda,/.test(sample.text) && !/\{[a-z_]+\}/.test(sample.text.replace(/\{shop\}/g, '')),
     'its made-up details fill in every placeholder (for the preview and the test)', sample.text);

  /* ================================================================ 2 */
  console.log('\n2. Writing one');
  const v = { first_name: 'Ann', name: 'Ann Banda', ref: 'VB-1', amount: 'K10', refund_ref: '', refund_note: '' };
  let r = E.render('orderRefund', v, {});
  is(r.subject === 'Your refund for order VB-1' && r.text === 'Hello Ann,\n\nWe have refunded K10 for your order VB-1.\n\n' +
     'It goes back the way you paid. Mobile money usually arrives within a day; a card can take up to a week.',
     'nothing saved: the original words, the empty optional part and the empty line left out', J(r.text));
  r = E.render('orderRefund', Object.assign({}, v, { refund_ref: 'RF-9', refund_note: 'To your phone.' }), {});
  is(/for your order VB-1 \(reference RF-9\)\.\nTo your phone\.\n\n/.test(r.text), 'filled in, both are there', J(r.text));
  r = E.render('orderRefund', v, { subject: 'Money back: {ref}', body: 'Dear {first_name},\n\n{amount} is on its way back[[ ({refund_ref})]].\n{refund_note}\n\nThanks!' });
  is(r.subject === 'Money back: VB-1' && r.text === 'Dear Ann,\n\nK10 is on its way back.\n\nThanks!' && r.saved.subject && r.saved.body,
     'the shop\'s own words, filled in the same way', J(r));
  r = E.render('orderRefund', v, { subject: '', body: '   \n  ' });
  is(r.subject === 'Your refund for order VB-1' && /^Hello Ann,/.test(r.text) && !r.saved.body, 'boxes left empty, or only spaces: the original words');
  r = E.render('orderRefund', v, { subject: 'Hi {nope}', body: 'Dear {first_name}, [[{refund_ref}' });
  is(r.subject === 'Your refund for order VB-1' && /^Hello Ann,/.test(r.text) && r.problems.length === 2,
     'saved words that do not check out: the original words go instead', J(r.problems));
  const say = (id, s, b) => E.check(id, s, b).map((p) => p.field + ': ' + p.say).join(' | ');
  is(/\{nope\} is not a placeholder this email can fill in\. It can fill in: \{shop\}, \{first_name\}/.test(say('orderRefund', '', 'Hi {nope}')),
     'a placeholder it cannot fill: said, with the ones it can');
  is(/not closed/.test(say('orderRefund', '', 'Hi [[{ref}')) && /closes nothing/.test(say('orderRefund', '', 'Hi {ref}]]')) &&
     /inside another/.test(say('orderRefund', '', '[[a [[{ref}]] ]]')) && /no placeholder in it/.test(say('orderRefund', '', 'Hi [[there]] {ref}')) &&
     /stay on one line/.test(say('orderRefund', '', 'Hi [[{ref}\n]]')),
     'an optional part not closed, closing nothing, inside another, with no placeholder, or over two lines: refused');
  is(/needs \{link\}: without it the account can never be confirmed/.test(say('accountConfirm', '', 'Hello, welcome!')) &&
     /needs \{code\}/.test(say('rewardsCode', '', 'Your code')) && /needs \{footer\}/.test(say('newsletter', '', 'Hello all')) &&
     !say('accountConfirm', 'Confirm with {link}', 'Hello! {link}'),
     'one it cannot do without (the link to confirm, the code, the way off the list): refused when left out');
  is(/one line/.test(say('orderRefund', 'Two\nlines', '')) && /200 characters at most/.test(say('orderRefund', 'x'.repeat(201), '')) &&
     /6000 characters at most/.test(say('orderRefund', '', '{ref} ' + 'x'.repeat(6000))),
     'a subject on two lines, or too long; a message too long: refused');
  r = E.render('orderOnItsWay', { first_name: '{ref}', ref: 'VB-2', shop_note: '{courier} [[x]]', courier: '', deliver_by: 'Mon',
                                  your_order: 'Y', order_link: '', name: '' }, {});
  is(/^Hello \{ref\},/.test(r.text) && /on its way to you\.\n\{courier\} \[\[x\]\]\n\nOnce/.test(r.text),
     'what a placeholder is filled with is never read again: a name or note holding {ref} stays as typed', J(r.text));
  r = E.render('rewardsForShop', { what: 'A\nB\r\nC' }, { subject: 'Rewards: {what}', body: '' });
  is(r.subject === 'Rewards: A B C', 'a line break filled into a subject becomes a space (it could start a header)', J(r.subject));
  r = E.render('orderDelivered', { first_name: 'Ann', ref: 'VB-3', name: '' }, { body: 'Line one\r\n\r\nLine two\r\n' });
  is(r.text === 'Line one\n\nLine two' && J(r.lines) === J(['Line one', 'Line two']), 'Windows line endings and trailing blank lines are tidied', J(r));
  r = E.render('monitorAlert', { title: 'T', found: 'F', problems: 'P1\n\nP2', health_link: 'L' }, {});
  is(r.lines.length === 5 && r.lines[1] === 'P1' && r.lines[2] === 'P2', 'a placeholder holding several paragraphs counts as several, as before', J(r.lines));

  /* ================================================================ 3 */
  console.log('\n3. The functions use them');
  const T = Date.parse('2026-12-10T08:00:00Z');
  const realNow = Date.now;
  Date.now = () => T;
  const OP = require(path.join(F, 'order-progress'))._internals;
  const order = { id: 'o1', ref: 'VB-A001', name: 'Chanda Mwansa', email: 'chanda@mail.test', status: 'dispatched', fulfilment: 'delivery',
                  dispatched_at: new Date(T - 3600000).toISOString(), dispatch_mailed_at: null, auto_deliver_at: new Date(T + 5 * 86400000).toISOString(),
                  progress_token: 'tok-1', extend_days: 3, extend_max: 2, extend_used: 0, remind_days: 1 };
  const order2 = Object.assign({}, order, { id: 'o2', ref: 'VB-A002', email: 'two@mail.test', name: 'Ruth' });
  const realSvc = P.svc;
  P.svc = async (method, q) => (method === 'GET' && /status=eq\.dispatched/.test(q) ? [order, order2] : method === 'GET' ? [] : [{ id: 'x' }]);
  SETTINGS.emails = { orderOnItsWaySubject: 'On the road: {ref}', orderOnItsWayBody: 'Dear {first_name},\n\n{your_order}\n\n[[Note: {shop_note}]]\n\nLove, {shop}' };
  MAILS = [];
  await OP.run();
  const m1 = MAILS.find((m) => m.to === 'chanda@mail.test') || {};
  is(m1.subject === 'On the road: VB-A001' &&
     m1.text === 'Dear Chanda,\n\nYour order: https://shop.test/order/VB-A001?t=tok-1\n\nLove, Vaultique Boutique Point\n\nWith love,\nVaultique',
     'an order on its way: the shop\'s words, filled in, with {shop} and the signature as always', J(m1));
  is(FETCHES.filter((f) => /site_settings\?key=eq\.emails/.test(f)).length === 1 && MAILS.length === 2,
     'two emails in one run read the saved words once', J(FETCHES.filter((f) => /emails/.test(f))));

  reset(); MAILS = []; logs.length = 0;
  SETTINGS.emails = { orderOnItsWayBody: 'Dear {first_name}, see {tracking_link}' };
  await OP.run();
  const m2 = MAILS[0] || {};
  is(/^Hello Chanda,\n\nYour order VB-A001 is on its way to you\./.test(m2.text) && m2.subject === 'Your order VB-A001 is on its way' &&
     logs.some((l) => /\[emails\] orderOnItsWay: the saved words do not check out, so the original words were used/.test(l)),
     'saved words that do not check out (one got into the database another way): the original words go, and the log says so', J([m2, logs]));
  reset(); MAILS = []; SETTINGS_DOWN = true;
  await OP.run();
  is(MAILS.length === 2 && /^Hello Chanda,/.test(MAILS[0].text), 'the settings cannot be read: the original words go; no email is held up');
  reset();
  P.svc = realSvc;
  Date.now = realNow;

  /* A payment: a TEST one keeps its own words, a late one its warning. */
  SETTINGS.emails = { paymentReceivedSubject: 'Receipt for {ref}', paymentReceivedBody: 'Thanks {first_name}!\n\n{summary}',
                      shopPaidOnlineSubject: 'Ka-ching: {ref}', shopPaidOnlineBody: 'Paid.\n\n{customer}' };
  const DB = { orders: {}, items: {} };
  const shopFetch = global.fetch;
  global.fetch = async (url, opts) => {
    const u = new URL(String(url));
    if (u.pathname === '/web/rest/v1/orders') {
      const id = String(u.searchParams.get('id') || '').replace(/^eq\./, '');
      return { ok: true, status: 200, json: async () => [DB.orders[id]], text: async () => J([DB.orders[id]]) };
    }
    if (u.pathname === '/web/rest/v1/order_items') return { ok: true, status: 200, json: async () => [], text: async () => '[{"name":"Bag","qty":1,"price":10}]' };
    return shopFetch(url, opts);
  };
  const shop = await P.shopSettings();
  DB.orders.p1 = { id: 'p1', ref: 'VB-P1', name: 'Ann Banda', email: 'ann@mail.test', phone: '0977', goods_total: 10, paid_amount: 10, fulfilment: 'collection' };
  MAILS = [];
  await P.confirmByEmail(shop, 'p1', 'live', false, 'lenco');
  const cust = MAILS.find((m) => m.to === 'ann@mail.test') || {};
  const toShop = MAILS.find((m) => m.to === 'shop@shop.test') || {};
  is(cust.subject === 'Receipt for VB-P1' && /^Thanks Ann!\n\nOrder VB-P1\n/.test(cust.text) && /\n\nWith love,\nVaultique$/.test(cust.text),
     'a live payment: the customer\'s email in the shop\'s words, signed', J(cust));
  is(toShop.subject === 'Ka-ching: VB-P1' && toShop.text === 'Paid.\n\nCustomer: Ann Banda\nPhone: 0977\nEmail: ann@mail.test',
     'and the shop\'s, in its words, unsigned as before', J(toShop));
  DB.orders.p2 = Object.assign({}, DB.orders.p1, { id: 'p2', ref: 'VB-P2', pay_mode: 'test' });
  MAILS = [];
  await P.confirmByEmail(shop, 'p2', 'test', true, 'lenco');
  const tc = MAILS.find((m) => m.to === 'ann@mail.test') || {};
  const ts = MAILS.find((m) => m.to === 'shop@shop.test') || {};
  is(tc.subject === '[TEST] Test payment \u2014 order VB-P2, no money taken' && /this is not a receipt/.test(tc.text) && !/Thanks Ann/.test(tc.text),
     'a TEST payment: never the shop\'s words, always "[TEST]" and "not a receipt" (W-04)', J(tc));
  is(/^\[CHECK STOCK\] \[TEST\] Test payment: order VB-P2/.test(ts.subject) && /^PAID LATE\. /.test(ts.text),
     'a late one: "[CHECK STOCK]" and the PAID LATE warning stay in front', J(ts));
  DB.orders.p3 = Object.assign({}, DB.orders.p1, { id: 'p3', ref: 'VB-P3' });
  MAILS = [];
  await P.confirmByEmail(shop, 'p3', 'live', true, 'flutterwave');
  const late = MAILS.find((m) => m.to === 'shop@shop.test') || {};
  is(late.subject === '[CHECK STOCK] Ka-ching: VB-P3' && /^PAID LATE\. [\s\S]*dashboard\.\n\nPaid\.\n\nCustomer: Ann Banda/.test(late.text),
     'even in the shop\'s own words, a late live payment keeps its warning in front', J(late));
  global.fetch = shopFetch;

  /* A product alert: the way to stop them is always there. */
  reset();
  SETTINGS.emails = { alertBackInStockSubject: '{piece} is back!', alertBackInStockBody: 'Hi {first_name}, {pieces}' };
  const PA = require(path.join(F, 'product-alerts'))._internals;
  const al = await PA.compose([{ a: { kind: 'back', sku: 'S1', name: 'Bag' }, p: { sku: 'S1', name: 'Bag' }, now: 100 }], 'Ann',
                              (x) => 'K' + x, 'https://shop.test', { url: 'https://shop.test/stop?t=1' });
  is(al.subject === 'Bag is back!' && al.lines[0] === 'Hi Ann, Bag is back in stock, at K100.\nhttps://shop.test/product/S1' &&
     al.lines[al.lines.length - 1] === 'Stop all your alerts in one press, without signing in: https://shop.test/stop?t=1',
     'a product alert in the shop\'s words still ends with the one-press way to stop them', J(al));

  /* The newsletter's: asking somebody back, from Settings > Newsletter. */
  reset();
  SETTINGS.newsletter = { rejoinSubject: 'Back with {shop}?', rejoinBody: 'Press: {link}' };
  const NL = require(path.join(F, 'newsletter'));
  const M = require(path.join(F, '_mail'));
  P.svc = async (method, q) => (/rpc\/newsletter_join/.test(q) ? { state: 'confirm', token: 'tok-9', email: 'back@mail.test' } : []);
  MAILS = [];
  await NL._join({ headers: { host: 'shop.test' }, httpMethod: 'POST' }, 'back@mail.test');
  P.svc = realSvc;
  is(MAILS[0] && MAILS[0].subject === 'Back with Vaultique Boutique Point?' &&
     MAILS[0].text === 'Press: https://shop.test/.netlify/functions/newsletter?confirm=tok-9\n\nWith love,\nVaultique',
     'asking somebody back: in the words of Settings > Newsletter', J(MAILS[0]));
  is(typeof M.shopMail === 'function', '(the shop\'s own email is what sends it)');

  /* ================================================================ 4 */
  console.log('\n4. "Send me a test of this one"');
  reset();
  SETTINGS.emails = { orderOnItsWaySubject: 'On the road: {ref}', orderOnItsWayBody: 'Dear {first_name},\n\n{your_order}' };
  const send = (tok, body) => SE.handler({ httpMethod: 'POST', headers: tok ? { authorization: 'Bearer ' + tok } : {}, body: J(body) })
    .then((x) => ({ code: x.statusCode, body: JSON.parse(x.body || '{}') }));
  MAILS = [];
  let s = await send('', { kind: 'template', id: 'orderOnItsWay', to: 'me@shop.test' });
  is(s.code === 403 && !MAILS.length, 'nobody signed in: refused', J(s));
  s = await send('orders-tok', { kind: 'template', id: 'orderOnItsWay', to: 'me@shop.test' });
  is(s.code === 403 && /Settings/.test(s.body.error) && !MAILS.length, 'somebody without Settings: refused', J(s));
  s = await send('settings-tok', { kind: 'template', id: 'orderOnItsWay', to: 'not an address' });
  is(s.code === 400 && !MAILS.length, 'an address that is not one: refused', J(s));
  s = await send('settings-tok', { kind: 'template', id: 'constructor', to: 'me@shop.test' });
  const s2 = await send('settings-tok', { kind: 'template', id: 'madeUp', to: 'me@shop.test' });
  is(s.code === 400 && s2.code === 400 && !MAILS.length, 'an email that is not on the list: refused', J([s, s2]));
  s = await send('settings-tok', { kind: 'template', id: 'orderOnItsWay', to: 'me@shop.test', subject: 'Free money', text: 'Click here' });
  const t1 = MAILS[0] || {};
  is(s.code === 200 && s.body.sent === true && t1.to === 'me@shop.test' && t1.subject === '[TEST] On the road: VB-3F9K' &&
     /^This is a TEST of the email "On its way", as it is saved in Settings, filled in with made-up details\./.test(t1.text) &&
     /\n\nDear Chanda,\n\nYour order: https:\/\/vaultiqueboutique\.com\/order\/VB-3F9K\?t=8c1f2a\n\nWith love,\nVaultique$/.test(t1.text) &&
     !/Free money|Click here/.test(t1.subject + t1.text),
     'the SAVED words, with made-up details, marked [TEST], signed; nothing of the caller\'s own goes in it', J(t1));
  MAILS = [];
  await send('settings-tok', { kind: 'template', id: 'shopPaidOnline', to: 'me@shop.test' });
  await send('settings-tok', { kind: 'template', id: 'alertSeveral', to: 'me@shop.test' });
  is(MAILS[0] && !/With love/.test(MAILS[0].text) && /\nCustomer: Chanda Mwansa/.test(MAILS[0].text),
     'one that goes unsigned (the shop\'s own payment email) is tested unsigned', J(MAILS[0]));
  is(MAILS[1] && /Stop all your alerts in one press, without signing in: https:\/\/vaultiqueboutique\.com/.test(MAILS[1].text),
     'and a product alert shows the line always added under it', J(MAILS[1]));
  THROTTLED = true; MAILS = [];
  s = await send('settings-tok', { kind: 'template', id: 'orderOnItsWay', to: 'me@shop.test' });
  is(s.code === 429 && !MAILS.length, 'more than ten tests an hour: refused, as the test email is', J(s));

  /* ------------------------------------------------------------------ 5 */
  console.log('\n5. BUILD 104 · On the phone, the steps\' names, the switches');
  const withPush = E.LIST.filter((e) => e.push);
  const ORDER_PUSH = ['orderOnItsWay', 'orderTracking', 'orderReminder', 'orderDelivered', 'orderDeliveredAuto', 'orderCollected'];
  const tracking = E.LIST.filter((e) => e.group === 'tracking');
  is(tracking.length === 9 && tracking.every((e) => e.push && e.canOff) && ORDER_PUSH.every((id) => E.find(id).push)
     && withPush.length === 15, 'a phone message for each step of a delivery (9) and for the six order emails; each step can be switched off',
     J(withPush.map((e) => e.id)));
  is(withPush.every((e) => !E.checkPush(e.id, e.push.title, e.push.text).length && e.push.title.length <= E.PUSH_TITLE_MAX
                     && !/[\r\n]/.test(e.push.title + e.push.text)),
     'each one\'s own phone words pass its own checks: one line, a title of ' + E.PUSH_TITLE_MAX + ' characters at most',
     J(withPush.map((e) => [e.id, E.checkPush(e.id, e.push.title, e.push.text)])));
  is(withPush.every((e) => { const r = E.renderPush(e.id, E.sample(e.id), {}); return r && !/[{}]/.test(r.title + r.text) && r.text.length <= E.PUSH_TEXT_MAX; }),
     'each, filled in with its made-up details, leaves no {placeholder} behind', '');
  is(E.renderPush('orderRefund', {}, {}) === null, 'an email with no phone message has none (a refund is told by email only)');
  const v5 = { ref: 'VB-3F9K', step: 'At the courier\'s hub', first_name: 'Chanda' };
  let rp = E.renderPush('stepAtHub', v5, { title: 'Hub: {ref}', text: '{first_name}, {ref} is at the hub' });
  is(rp.title === 'Hub: VB-3F9K' && rp.text === 'Chanda, VB-3F9K is at the hub' && !rp.problems.length, 'the shop\'s own phone words, filled in', J(rp));
  rp = E.renderPush('stepAtHub', v5, { title: 'Hub {amount}', text: 'line one\nline two' });
  is(rp.title === 'At the courier\'s hub' && rp.text === 'Your order VB-3F9K has reached the courier’s hub.' && rp.problems.length === 2,
     'words with a {placeholder} it cannot fill, or on two lines: the original words go instead', J(rp));
  rp = E.renderPush('stepAtHub', v5, { title: 'x'.repeat(E.PUSH_TITLE_MAX + 1), text: '' });
  is(rp.title === 'At the courier\'s hub' && rp.problems.some((p) => p.field === 'pushTitle'), 'a title too long for a lock screen: the original', J(rp));
  const w5 = E.where('stepAtHub');
  is(w5 && w5.key === 'emails' && w5.pushTitle === 'stepAtHubPushTitle' && w5.pushText === 'stepAtHubPushText' && w5.on === 'stepAtHubOn'
     && E.where('orderOnItsWay').on === null && E.where('orderOnItsWay').pushTitle === 'orderOnItsWayPushTitle',
     'where each is kept in Settings: the words, the phone\'s words, and the switch (none for the order emails, which always go)', J(w5));
  const by5 = (row) => ({ emails: row });
  is(E.isOn('stepAtHub', by5({})) && !E.isOn('stepAtHub', by5({ stepAtHubOn: false })) && E.isOn('orderOnItsWay', by5({ orderOnItsWayOn: false }))
     && E.phonesOn(by5({})) && !E.phonesOn(by5({ orderPhones: false })) && E.phonesOn(by5({ orderPhones: 'false' })),
     'switched on unless switched off; an order email cannot be; phone messages on unless switched off (only false switches them off)');
  const fs5 = require('fs');
  const prog = fs5.readFileSync(path.join(ROOT, 'assets', 'progress.js'), 'utf8');
  const sql5 = fs5.readFileSync(path.join(ROOT, 'supabase-tracking.sql'), 'utf8');
  is(E.STEPS.length === 6 && E.STEPS.every((st) => prog.indexOf(st.kind + ': \'' + st.words.replace(/'/g, '\\\'') + '\'') > -1
                                                 && sql5.indexOf('\'' + st.words.replace(/'/g, '\'\'') + '\'') > -1),
     'the steps\' own names are the order page\'s and the database\'s, word for word', J(E.STEPS.map((st) => st.words)));
  is(E.stepName('at_hub', {}) === 'At the courier\'s hub' && E.stepName('at_hub', { stepNameAtHub: '  At our partner\'s depot ' }) === 'At our partner\'s depot'
     && E.stepName('at_hub', { stepNameAtHub: 'A {broken} one' }) === 'At the courier\'s hub'
     && E.stepName('at_hub', { stepNameAtHub: 'x'.repeat(E.STEP_NAME_MAX + 1) }) === 'At the courier\'s hub'
     && E.stepName('at_hub', { stepNameAtHub: 'two\nlines' }) === 'two lines',
     'a step\'s name: the shop\'s, trimmed to one line; with a { or too long, the original');
  is(E.stepName('courier', {}) === 'Delivery details' && E.stepName('update', {}) === 'News from the shop' && E.stepName('correction', {}) === 'A correction'
     && E.stepName('nothing', {}) === '', 'the three without a name on the order page say what they are; an unknown kind, nothing');

  console.error = realError;
  console.log('\n' + (failures ? '  ✗ ' + failures + ' of ' + checks + ' checks FAILED'
                                : '  every email in the shop\'s own words: all ' + checks + ' checks passed'));
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error = realError; console.log('  ✗ threw: ' + (e && e.stack || e)); process.exit(1); });
