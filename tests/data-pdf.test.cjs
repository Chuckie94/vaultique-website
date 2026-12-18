/* ===========================================================================
   "DOWNLOAD MY PERSONAL DATA", ON A4 -- assets/account.js, website 102
   (no browser)

   The owner, 17 December: "check the customer details download, it's
   mediocre. Let the download be on an a4 paper and properly arranged."

   Made by hand like the invoice (tests/invoice-pdf.test.cjs), so this checks
   what a PDF reader relies on, and what "properly arranged" means here:
   every object where the index says it is; A4 pages in the two Helvetica
   fonts every reader carries; the shop at the top and a list of what is in
   it, with the page each part starts on, and those page numbers right;
   every part in its order, with its heading; tables whose headings come
   again on each page they run onto, and whose figures end on their
   column's edge; nothing past the margins or into the foot of the page;
   "Page X of N" on every page; times in the shop's own time, whatever the
   phone's; and words that look like PDF, or that the fonts cannot show,
   still making a good file.
   =========================================================================== */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');

let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x ? '\n      ' + String(x).slice(0, 700) : '')); } };
const J = (o) => JSON.stringify(o);

function load() {
  const src = fs.readFileSync(path.join(ROOT, 'assets', 'account.js'), 'utf8');
  const sandbox = { document: { createElement: () => ({}) }, location: { search: '', hash: '' }, console };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'account.js' });
  const A = sandbox.VBP_ACCOUNT;
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  A.hooks.money = (n) => 'K' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  A.hooks.date = (iso) => { const d = new Date(iso); return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear(); };
  A.hooks.timezone = () => 'Africa/Lusaka';
  A.hooks.shopName = () => 'Vaultique Boutique Point';
  const NAMES = { 'LS-1': 'Leather Satchel', 'SC-2': 'Silk Scarf', 'LD-9': 'Linen Dress' };
  A.hooks.product = (sku) => (NAMES[sku] ? { sku, name: NAMES[sku] } : null);
  return A;
}

/* A customer with something in every part. */
const order = (ref, extra) => Object.assign({
  ref, created_at: '2026-11-15T08:42:00Z', status: 'dispatched', fulfilment: 'delivery', name: 'Chanda Banda', phone: '0977 123 456',
  email: 'chanda@example.com', address: 'Plot 12, Kabulonga Road, Lusaka', total: 1830, goods_total: 1700, delivery_fee: 130,
  payment_method: 'online', payment_status: 'paid', pay_channel: 'mobile-money', paid_amount: 1830, paid_at: '2026-11-15T08:45:10Z',
  ship_courier: 'Yango', ship_tracking: 'YG-77812', ship_tracking_url: 'https://track.example.com/YG-77812',
  ship_updates: [{ at: '2026-11-15T12:10:00Z', text: 'Picked up from the shop' }],
  delivery_instructions: 'Blue gate opposite the clinic.', agreed_at: '2026-11-15T08:41:30Z', agreed_ip: '102.145.8.21',
  agreed_text: 'I agree to the Terms and Conditions.',
  items: [{ sku: 'LS-1', name: 'Leather Satchel', price: 1200, qty: 1 }, { sku: 'SC-2', name: 'Silk Scarf', price: 250, qty: 2 }]
}, extra || {});
function full() {
  return {
    account: { email: 'chanda@example.com', created_at: '2026-03-02T09:15:00Z', email_confirmed_at: '2026-03-02T09:17:40Z',
               last_sign_in_at: '2026-12-17T07:58:00Z', name_given_at_sign_up: 'Chanda Banda', consent_given_at: '2026-03-02T09:15:00Z',
               first_portal_visit_at: '2026-11-20T16:00:00Z' },
    details: { name: 'Chanda Banda', phone: '0977 123 456', wishlist: ['LD-9'], created_at: '2026-03-02T09:15:00Z', updated_at: '2026-12-01T11:00:00Z' },
    addresses: [{ label: 'Home', recipient: 'Chanda Banda', phone: '0977 123 456', address: 'Plot 12, Kabulonga Road', city: 'Lusaka', is_default: true }],
    orders: [order('VB-3F9K5'), order('VB-3F9K4', { fulfilment: 'collection', status: 'delivered', delivered_at: '2026-11-16T15:20:00Z',
                                                    delivered_by: 'customer', delivery_fee: 0, total: 1700 })],
    payments: [{ order_ref: 'VB-3F9K5', tx_ref: 'VBP-3F9K5-1', mode: 'live', status: 'paid', amount: 1830, channel: 'mobile-money', created_at: '2026-11-15T08:44:00Z' },
               { order_ref: 'VB-3F9K5', tx_ref: 'VBP-3F9K5-0', mode: 'test', status: 'paid', amount: 1830, channel: 'card', created_at: '2026-11-15T08:40:00Z' }],
    refunds: [{ order_ref: 'VB-3F9K4', amount: 250, whole: false, state: 'completed', requested_at: '2026-11-19T09:00:00Z', completed_at: '2026-11-20T10:00:00Z' }],
    requests: [{ ref: 'RQ-8840', order_ref: 'VB-3F9K4', kind: 'exchange', reason: 'wrong_size', detail: 'Too short.', wants: 'The long strap',
                 items: [{ sku: 'LS-1', name: 'Leather Satchel', qty: 1 }], status: 'requested', created_at: '2026-12-02T14:00:00Z' }],
    shopping: { preferences: { sizes: ['M'], categories: ['Bags'] },
                alerts: [{ sku: 'LD-9', kind: 'back', name: 'Linen Dress', created_at: '2026-10-01T10:00:00Z', sent_at: null }],
                gift_list: { shared: true, title: 'Birthday', note: 'Bags, please', created_at: '2026-12-01T10:00:00Z' },
                reviews_as_a_buyer: [{ sku: 'LS-1', rating: 5, comment: 'Beautiful.', approved: true, created_at: '2026-11-18T10:00:00Z' }] },
    newsletter: { email: 'chanda@example.com', joined_at: '2026-03-02T09:15:00Z', left_at: null },
    chats: [{ name: 'Chanda', status: 'closed', created_at: '2026-11-12T13:00:00Z',
              messages: [{ sender: 'customer', body: 'Is the satchel available in brown?', created_at: '2026-11-12T13:00:00Z' },
                         { sender: 'shop', body: 'Yes, it is.', created_at: '2026-11-12T13:05:00Z' }] }],
    rewards: { link: { cust_no: 'C00412', how: 'code', linked_at: '2026-06-01T10:00:00Z' }, requests: [],
               points_promised_on_orders: [{ order_ref: 'VB-3F9K5', points: 200, value: 20, status: 'promised', created_at: '2026-11-15T08:44:00Z' }],
               points: { points: 850, worth: 85, asOf: '2026-12-17T12:05:00Z' } },
    not_kept_against_your_account: ['Visits to the website are counted with a random number for the browser.'],
    thisDevice: { wishlist: ['SC-2'], recentlyViewed: ['SC-2', 'LD-9'] }
  };
}
const MADE = '2026-12-17T12:05:00Z';
const OPTS = { shop: 'Vaultique Boutique Point', made: MADE, privacy: 'https://vaultiqueboutique.com/policies/privacy-policy' };

/* --tz-probe: lay the document out in whatever time zone this process has
   (TZ), and say what it printed. */
if (process.argv[2] === '--tz-probe') {
  const A = load();
  const texts = [];
  A.dataPages(full(), OPTS).forEach((p) => p.forEach((op) => { if (op.k === 't') texts.push(op.t); }));
  process.stdout.write(J({ texts, file: A.dataFileName('pdf', '2026-12-17T23:30:00Z') }));
  process.exit(0);
}

const A = load();
const latin = (bytes) => Buffer.from(bytes).toString('latin1');
function structure(pdf) {
  const start = Number((pdf.match(/startxref\n(\d+)\n%%EOF\n$/) || [])[1]);
  const table = pdf.slice(start).split('\n');
  const count = Number((table[1] || '').split(' ')[1]);
  const offs = table.slice(3, 2 + count).map((l) => Number(l.slice(0, 10)));
  return { start, count, ok: pdf.slice(start, start + 4) === 'xref' &&
    offs.every((o, i) => pdf.slice(o, o + String(i + 1).length + 6) === (i + 1) + ' 0 obj') };
}
/* Each page's contents, read as a reader reads them: /Length bytes after
   "stream", which must be followed by "endstream". */
function streamsOf(pdf) {
  const out = [];
  const re = /<< \/Length (\d+) >>\nstream\n/g;
  let m;
  while ((m = re.exec(pdf))) {
    const start = m.index + m[0].length, len = Number(m[1]);
    out.push({ body: pdf.slice(start, start + len), whole: pdf.slice(start + len, start + len + 9) === 'endstream' });
  }
  return out;
}
/* Each page's text pieces, in the order drawn: { font, size, x, y, t }. */
const PIECE = /BT \/(F[12]) ([\d.]+) Tf 1 0 0 1 ([\d.]+) ([\d.]+) Tm \(((?:\\.|[^\\)])*)\) Tj ET\n/g;
function pagesOf(pdf) {
  return streamsOf(pdf).map((s) => [...s.body.matchAll(PIECE)]
    .map((m) => ({ font: m[1], size: Number(m[2]), x: Number(m[3]), y: Number(m[4]), t: m[5].replace(/\\([()\\])/g, '$1') })));
}
/* A page's words as one line, for phrases that wrap. */
const words = (pg) => pg.map((p) => p.t).join(' ');
/* Label and value rows: a grey label (8.5) at the margin, its value (9.5)
   beside it, over as many lines as it takes. */
function rowsOf(pages) {
  const out = {};
  pages.forEach((pg) => {
    const labels = pg.filter((p) => p.size === 8.5 && p.x === 48 && p.font === 'F1');
    labels.forEach((l, i) => {
      const next = labels[i + 1] ? labels[i + 1].y : -1;
      const val = pg.filter((p) => p.size === 9.5 && Math.abs(p.x - 190) < 0.01 && p.y <= l.y + 0.01 && p.y > next + 0.01);
      if (!(l.t in out)) out[l.t] = val.map((p) => p.t).join(' ');
    });
  });
  return out;
}
const ends = (p) => p.x + A.textWidth(p.t, p.font === 'F2', p.size);
const L = 48, R = 595.28 - 48;
const SECTIONS = ['Your account', 'Your details', 'Your addresses', 'Your orders', 'Payments', 'Refunds',
                  'What you asked of the shop', 'Shopping', 'The newsletter', 'Order updates', 'Chats with us', 'Rewards',
                  'Kept on this device only', 'Not kept against your account'];

/* ======================================================================= */
console.log('\nThe file');
let pdf = latin(A.dataPdf(full(), OPTS));
let st = structure(pdf);
let pages = pagesOf(pdf);
const n = pages.length;
is(/^%PDF-1\.4\n/.test(pdf) && st.ok && st.count === 6 + 2 * n, 'a PDF whose index finds every one of its parts (' + st.count + ')', J(st));
is(n >= 2 && (pdf.match(/\/MediaBox \[0 0 595\.28 841\.89\]/g) || []).length === n && new RegExp('/Count ' + n + ' ').test(pdf),
   'A4 pages, every one of them (' + n + ')');
is(/\/BaseFont \/Helvetica \//.test(pdf) && /\/BaseFont \/Helvetica-Bold \//.test(pdf) && !/FontFile|\/Image|\/URI|\/JavaScript|\/OpenAction/.test(pdf),
   'in Helvetica and Helvetica-Bold, which every reader carries: nothing embedded, no links, no scripts');
is(/\/Title \(Your personal data, Vaultique Boutique Point\)/.test(pdf), 'titled, for the reader\'s window');
is(A.dataFileName('pdf', MADE) === 'Vaultique-my-data-2026-12-17.pdf' && A.dataFileName('json', MADE) === 'Vaultique-my-data-2026-12-17.json',
   'named for the shop and the day: Vaultique-my-data-2026-12-17.pdf (and .json for the data file)');
is(A.dataFileName('pdf', '2026-12-17T23:30:00Z') === 'Vaultique-my-data-2026-12-18.pdf',
   'the day as it is in Lusaka: 23:30 UTC is already the 18th there');

/* ======================================================================= */
console.log('\nThe first page');
const p1 = pages[0];
const on = (pg, t) => pg.find((p) => p.t === t);
is(/0\.043 0\.122 0\.227 rg 0\.00 745\.89 595\.28 96\.00 re f/.test(pdf) && on(p1, 'Vaultique Boutique Point') &&
   on(p1, 'Vaultique Boutique Point').font === 'F2' && on(p1, 'YOUR PERSONAL DATA'),
   'the shop\'s name on a navy band across the top, with YOUR PERSONAL DATA under it');
is(on(p1, 'chanda@example.com') && Math.abs(ends(on(p1, 'chanda@example.com')) - R) < 0.05 && on(p1, 'Made 17 December 2026, 14:05'),
   'whose it is and when it was made, at the right: 12:05 UTC is 14:05 in Lusaka');
is(on(p1, 'A copy of everything we hold about you') && /Every time in it is Lusaka time\./.test(words(p1)) &&
   /Card numbers are never in it/.test(words(p1)),
   'what it is, that card numbers are never in it, and that every time is Lusaka time');
is(on(p1, 'In this document') && SECTIONS.every((t, i) => on(p1, (i + 1) + '.  ' + t)),
   'a list of the thirteen parts, numbered', p1.map((p) => p.t).join(' | '));

/* Where each heading really is, and what the list says. */
const where = {};
pages.forEach((pg, i) => pg.forEach((p) => {
  if (p.font === 'F2' && p.size === 13.5 && SECTIONS.indexOf(p.t) > -1) (where[p.t] = where[p.t] || []).push(i + 1);
}));
const listed = SECTIONS.map((t, i) => {
  const item = on(p1, (i + 1) + '.  ' + t);
  const pg = item && p1.find((p) => Math.abs(p.y - item.y) < 0.01 && /^page \d+$/.test(p.t) && p.x > item.x);
  return pg ? Number(pg.t.slice(5)) : null;
});
is(SECTIONS.every((t) => where[t] && where[t].length === 1), 'each part has its heading, once', J(where));
is(SECTIONS.every((t, i) => where[t] && listed[i] === where[t][0]), 'and the list gives the page each one really starts on', J({ listed, where }));
const order1 = SECTIONS.map((t) => { let at = null; pages.some((pg, i) => pg.some((p, j) => p.t === t && p.size === 13.5 && (at = i * 10000 + j) != null)); return at; });
is(order1.every((v, i) => i === 0 || v > order1[i - 1]), 'in that order');

/* ======================================================================= */
console.log('\nEvery page');
is(pages.every((pg, i) => { const f = on(pg, 'Page ' + (i + 1) + ' of ' + n); return f && f.y === 36 && Math.abs(ends(f) - R) < 0.05; }),
   '"Page X of N" at the foot of every page, on the right margin');
is(pages.every((pg) => pg.some((p) => p.y === 36 && p.t === 'Made for Chanda Banda on 17 December 2026 \xb7 Vaultique Boutique Point')),
   'and who it was made for, and when, on the left');
is(pages.slice(1).every((pg) => on(pg, 'Vaultique Boutique Point') && on(pg, 'Your personal data \xb7 chanda@example.com')),
   'the pages after the first carry the shop and whose data it is at the top');
const outside = [];
pages.forEach((pg, i) => pg.forEach((p) => { if (p.x < L - 0.05 || ends(p) > R + 0.05) outside.push([i + 1, p.t, p.x, ends(p)]); }));
is(!outside.length, 'nothing runs past the margins', J(outside.slice(0, 3)));
const low = [];
pages.forEach((pg, i) => pg.forEach((p) => { if (p.y !== 36 && p.y < 66) low.push([i + 1, p.t, p.y]); }));
is(!low.length, 'nothing runs into the foot of a page', J(low.slice(0, 3)));

/* ======================================================================= */
console.log('\nWhat is in it');
const all = pages.flat();
const has = (t) => all.find((p) => p.t === t);
const ROWS = rowsOf(pages);
const row = (label) => (label in ROWS ? ROWS[label] : null);
const text = pages.map(words).join(' ');
is(row('Account opened') === '2 March 2026, 11:15' && row('Email address confirmed') === '2 March 2026, 11:17' &&
   row('Last signed in') === '17 December 2026, 09:58',
   'the account, with each time in Lusaka time (09:15 UTC opened, 11:15 there)', J([row('Account opened'), row('Last signed in')]));
is(row('Wishlist kept with your account') === 'Linen Dress (LD-9)', 'a piece by its name and its code, when the catalogue has it');
is(has('Order VB-3F9K5') && has('Order VB-3F9K4') && row('Where it stands') === 'On its way' && has('Collected from the shop'),
   'each order under its own heading, in the words the account pages use');
const pieceRow = all.filter((p) => p.y === (has('Leather Satchel') || {}).y);
is(has('Piece') && has('Code') && has('Qty') && has('Price') && has('Amount') &&
   J(pieceRow.map((p) => p.t)) === J(['Leather Satchel', 'LS-1', '1', 'K1,200.00', 'K1,200.00']),
   'its pieces in a table: name, code, quantity, price and amount', J(pieceRow.map((p) => p.t)));
const figures = all.filter((p) => /^K[\d,]+\.\d\d$/.test(p.t) && p.x > 300 && p.size === 8.8);
const edges = [R - 5, R - 5 - 88, R - 96];
is(figures.length >= 8 && figures.every((p) => edges.some((e) => Math.abs(ends(p) - e) < 0.05)),
   'every figure ends exactly on its column\'s right edge', J(figures.map((p) => [p.t, ends(p).toFixed(2)])));
is(has('Total') && has('K1,830.00') && all.some((p) => p.t === 'Pieces' && p.size === 8.8) && has('Collection'),
   'with the pieces, the delivery (or collection) and the total under it');
is(row('Agreed at checkout') === '15 November 2026, 10:41, from internet address 102.145.8.21' && row('What you agreed to') === 'I agree to the Terms and Conditions.',
   'what was agreed at checkout, when, and from which internet address (build 97)');
is(/Paid \(a test: no money taken\)/.test(text), 'a test payment says no money was taken');
is(has('Part of the order') && all.some((p) => /^Refunded, 20 November 2026$/.test(p.t)), 'refunds, in the account page\'s words');
is(has('Exchange \xb7 order VB-3F9K4') && row('Instead') === 'The long strap' && row('Where it stands') !== null,
   'what was asked of the shop, and where it stands');
is(has('Alerts') && has('When it is back in stock') && has('Your gift list') && has('Reviews you wrote as a buyer'),
   'alerts, the gift list and reviews, each under its own heading');
is(row('Left') === 'Still on the list', 'the newsletter: when they joined, and that they are still on it');
is(all.some((p) => p.t === 'You  \xb7  12 November 2026, 15:00') && all.some((p) => p.t === 'Vaultique Boutique Point  \xb7  12 November 2026, 15:05') &&
   has('Is the satchel available in brown?'),
   'chats, each message with who sent it and when');
is(row('Your points') === '850 points, worth K85.00, as the business platform had them on 17 December 2026, 14:05' &&
   /Kept for this order/.test(text), 'rewards: the points as the platform had them, and points kept for an order', J([row('Your points')]));
is(row('Pieces you looked at recently') === 'Silk Scarf (SC-2) Linen Dress (LD-9)' && /not by the website/.test(text),
   'and what this device keeps for itself, said as such', row('Pieces you looked at recently'));
is(/Message us, or read our Privacy Policy: https:\/\/vaultiqueboutique\.com\/policies\/privacy-policy Made for /.test(words(pages[pages.length - 1])),
   'it ends with where to ask, and the privacy policy', text.slice(-160));
is(!/Emoji and letters/.test(text), 'no word about emoji when there are none');

/* ======================================================================= */
console.log('\nThe same moment on any phone');
const probe = (tz) => JSON.parse(execFileSync(process.execPath, [__filename, '--tz-probe'], { env: Object.assign({}, process.env, { TZ: tz }) }).toString());
const kiri = probe('Pacific/Kiritimati'), pago = probe('Pacific/Pago_Pago'), utc = probe('UTC');
is(J(kiri) === J(pago) && J(kiri) === J(utc) && kiri.texts.indexOf('Made 17 December 2026, 14:05') > -1 && kiri.file === 'Vaultique-my-data-2026-12-18.pdf',
   'a phone set to UTC+14, UTC-11 or UTC prints the very same document, in Lusaka time',
   J([kiri.texts.slice(0, 6), pago.texts.slice(0, 6)]));
A.hooks.timezone = () => 'Mars/Olympus_Mons';
pdf = latin(A.dataPdf(full(), OPTS));
is(structure(pdf).ok && /Every time in it is Olympus Mons time\.|Every time in it is/.test(pagesOf(pdf)[0].map((p) => p.t).join(' ')),
   'a time zone the browser does not know: the phone\'s own time, and still a good file');
A.hooks.timezone = () => 'Africa/Lusaka';

/* ======================================================================= */
console.log('\nAn account with nothing in it, and one with a great deal');
pdf = latin(A.dataPdf({ account: { email: 'new@example.com', created_at: '2026-12-17T10:00:00Z' } }, OPTS));
pages = pagesOf(pdf);
const bare = pages.flat().map((p) => p.t);
is(structure(pdf).ok && bare.indexOf('No orders on this account.') > -1 && bare.indexOf('No saved addresses.') > -1 &&
   bare.indexOf('Your address is not on the newsletter list.') > -1 && bare.indexOf('Your account is not linked to the rewards.') > -1 &&
   bare.indexOf('No chats with us while signed in.') > -1 && bare.indexOf('No choices about order updates are kept.') > -1 &&
   SECTIONS.every((t) => bare.indexOf(t) > -1),
   'a new account: every part is still there, saying there is nothing in it, rather than left out', bare.join(' | '));
is(bare.indexOf('Made for new@example.com on 17 December 2026 \xb7 Vaultique Boutique Point') > -1, 'with no name, the address it was made for');

const big = full();
for (let i = 0; i < 25; i++) big.orders.push(order('VB-MANY' + i));
for (let i = 0; i < 90; i++) big.payments.push({ order_ref: 'VB-MANY' + (i % 25), tx_ref: 'VBP-PAY-' + i, mode: 'live', status: 'paid', amount: 100 + i, channel: 'card', created_at: '2026-11-15T08:44:00Z' });
for (let i = 0; i < 60; i++) big.chats[0].messages.push({ sender: i % 2 ? 'shop' : 'customer', body: 'Message ' + i + ' ' + 'about the order '.repeat(1 + (i % 9)), created_at: '2026-11-12T14:00:00Z' });
pdf = latin(A.dataPdf(big, OPTS));
pages = pagesOf(pdf);
is(structure(pdf).ok && pages.length > 15, 'twenty-seven orders, ninety-two payments and a long chat: ' + pages.length + ' pages, still a good file');
const payPages = pages.map((pg, i) => [i, pg.filter((p) => /^VBP-PAY-\d+$/.test(p.t)).length, !!on(pg, 'Reference')]).filter((x) => x[1]);
is(payPages.length >= 2 && payPages.every((x) => x[2]), 'the payments table runs over ' + payPages.length + ' pages with its headings at the top of each', J(payPages));
is(pages.some((pg) => pg.some((p) => /^Order VB-MANY\d+ \(continued\)$/.test(p.t) || p.t === 'Chat started 12 November 2026, 15:00 (continued)')),
   'an order or chat carried onto a new page says which it is, "(continued)"');
const lowBig = [];
pages.forEach((pg, i) => pg.forEach((p) => { if (p.y !== 36 && p.y < 66) lowBig.push([i + 1, p.t, p.y]); }));
const outBig = [];
pages.forEach((pg, i) => pg.forEach((p) => { if (p.x < L - 0.05 || ends(p) > R + 0.05) outBig.push([i + 1, p.t]); }));
is(!lowBig.length && !outBig.length, 'and still nothing past a margin or into the foot of a page', J([lowBig.slice(0, 2), outBig.slice(0, 2)]));
const all2 = pages.flat().map((p) => p.t);
is(all2.filter((t) => /^Page \d+ of \d+$/.test(t)).length === pages.length && all2.indexOf('Page ' + pages.length + ' of ' + pages.length) > -1,
   'each page numbered, of the right number');

/* ======================================================================= */
console.log('\nWords that look like PDF, or that the fonts cannot show');
const odd = full();
odd.details.name = 'Ann (Banda) \\ endstream %%EOF';
odd.orders[0].notes = ') Tj ET BT /F1 99 Tf (owned';
odd.chats[0].messages.push({ sender: 'customer', body: 'Thank you \u{1F60A} \u{1F469}\u200D\u{1F469}\u200D\u{1F467} \u2764\uFE0F Chanda \u0416', created_at: '2026-11-12T14:00:00Z' });
pdf = latin(A.dataPdf(odd, OPTS));
pages = pagesOf(pdf);
const texts = pages.flat().map((p) => p.t);
const oddRows = rowsOf(pages);
is(structure(pdf).ok && streamsOf(pdf).every((x) => x.whole) && oddRows['Name'] === 'Ann (Banda) \\ endstream %%EOF',
   'a name with brackets, a backslash, "endstream" and "%%EOF" is printed as written, and every page\'s contents end where their length says',
   J(oddRows['Name']));
const drawn = streamsOf(pdf).map((x) => (x.body.match(/ Tj ET\n/g) || []).length).reduce((a, b) => a + b, 0);
is(oddRows['Your note'] === ') Tj ET BT /F1 99 Tf (owned' && drawn === texts.length,
   'a note written like PDF drawing commands is just words in it: no drawing step more than the pieces of text', J([oddRows['Your note'], drawn, texts.length]));
is(texts.indexOf('Thank you ? ? ? Chanda ?') > -1, 'each emoji is one "?", however it is made up; other letters too',
   texts.filter((t) => /Thank you/.test(t)).join(' | '));
is(/Emoji and letters these fonts cannot show are printed as "\?"\. The data file \(JSON\), on the same page of your account, has them as you wrote them\./.test(words(pages[0])),
   'and the first page says so, and that the data file has them as written');

/* ======================================================================= */
console.log('\nWebsite 103: an order\'s tracking steps');
{
  /* As the page has them: progress.js (the words) loaded before account.js. */
  const src = (f) => fs.readFileSync(path.join(ROOT, 'assets', f), 'utf8');
  const box = { document: { createElement: () => ({}) }, location: { search: '', hash: '' }, console };
  box.window = box;
  vm.createContext(box);
  vm.runInContext(src('progress.js'), box, { filename: 'progress.js' });
  vm.runInContext(src('account.js'), box, { filename: 'account.js' });
  const B = box.VBP_ACCOUNT;
  ['money', 'date', 'timezone', 'shopName', 'product'].forEach((k) => { B.hooks[k] = A.hooks[k]; });
  const withSteps = full();
  withSteps.orders[0].tracking = [
    { at: '2026-11-15T12:10:00Z', recorded_at: '2026-11-15T12:11:00Z', parcel: 1, step: 'update', note: 'Picked up from the shop', from: 'the shop' },
    { at: '2026-11-15T13:00:00Z', recorded_at: '2026-11-15T13:00:00Z', parcel: 1, step: 'out_for_delivery', from: 'the shop', corrected: true },
    { at: '2026-11-15T13:30:00Z', recorded_at: '2026-11-15T13:30:00Z', parcel: 1, step: 'correction', note: 'Not out yet: the van broke down',
      from: 'the shop', corrects: { at: '2026-11-15T13:00:00Z', step: 'out_for_delivery' } },
    { at: '2026-11-16T09:00:00Z', recorded_at: '2026-11-16T09:05:00Z', parcel: 2, step: 'at_hub', note: 'Kabwe', from: 'the courier' },
  ];
  const tPdf = latin(B.dataPdf(withSteps, OPTS));
  const tRows = rowsOf(pagesOf(tPdf));
  const up = tRows['Delivery updates'] || '';
  is(structure(tPdf).ok && /Picked up from the shop/.test(up) && /Out for delivery \(corrected\)/.test(up) &&
     /Correction: Not out yet: the van broke down/.test(up) && /Parcel 2: At the courier's hub: Kabwe \(from the courier\)/.test(up),
     'every step under Delivery updates, in the order page\'s words: a corrected step marked, its correction, a second parcel, the courier\'s own',
     up);
  is(up.indexOf('Picked up from the shop') === up.lastIndexOf('Picked up from the shop'),
     'and the shop\'s updates, which carry the same lines, are not printed as well', up);
  const plain = rowsOf(pagesOf(latin(B.dataPdf(full(), OPTS))))['Delivery updates'] || '';
  is(/Picked up from the shop/.test(plain), 'an order without steps prints its updates, as before', plain);
}

/* ======================================================================= */
console.log('\nWebsite 104: what the shop told them, their choice and their phones');
{
  const src = (f) => fs.readFileSync(path.join(ROOT, 'assets', f), 'utf8');
  const box = { document: { createElement: () => ({}) }, location: { search: '', hash: '' }, console };
  box.window = box;
  vm.createContext(box);
  vm.runInContext(src('progress.js'), box, { filename: 'progress.js' });
  vm.runInContext(src('account.js'), box, { filename: 'account.js' });
  const B = box.VBP_ACCOUNT;
  ['money', 'date', 'timezone', 'shopName', 'product'].forEach((k) => { B.hooks[k] = A.hooks[k]; });
  /* The shop's own name for a step (Settings > Emails), as the order's page
     and the messages use it. */
  box.VBP_STEP_NAMES = { at_hub: 'At the depot' };
  const told = full();
  told.orders[0].told_to_you = [
    { at: '2026-11-15T12:10:05Z', how: 'email', state: 'sent', about: 'on_its_way' },
    { at: '2026-11-16T09:05:02Z', how: 'phone', state: 'sent', about: 'at_hub', step_at: '2026-11-16T09:00:00Z', parcel: 2,
      phones: { reached: 1, of: 2 }, why: 'some of your phones could not be reached' },
    { at: '2026-11-15T13:05:00Z', how: 'email', state: 'not_sent', about: 'out_for_delivery', why: 'it was put right before it could be sent' },
    { at: '2026-11-17T10:00:00Z', how: 'email', state: 'not_sent_yet', about: 'delivered', why: 'the mail server did not take it' },
  ];
  told.order_updates = {
    emails: 'main_steps_only', chosen_at: '2026-11-02T08:00:00Z',
    phones: [{ name: 'Chrome on Android', turned_on_at: '2026-11-02T08:01:00Z', last_reached_at: '2026-11-16T09:05:02Z' },
             { name: 'Safari on iPhone', turned_on_at: '2026-11-03T08:01:00Z', last_reached_at: null }],
  };
  const tPdf = latin(B.dataPdf(told, OPTS));
  const tPages = pagesOf(tPdf);
  const tRows = rowsOf(tPages);
  const msgs = tRows['Messages to you'] || '';
  is(structure(tPdf).ok && /15 November 2026, 14:10: On its way, by email/.test(msgs) &&
     /16 November 2026, 11:05: Parcel 2: At the depot, on your phone \(it reached 1 of your 2 phones\)/.test(msgs),
     'each message about the order, in the shop\'s time and its own name for the step, and how many phones it reached', msgs);
  is(/Out for delivery, by email, not sent: it was put right before it could be sent/.test(msgs) &&
     /Delivered, by email, not sent yet: the mail server did not take it/.test(msgs),
     'one not sent, or not sent yet, says why', msgs);
  is(tRows['Emails about your orders'] === 'Only the main steps' && /^2 November 2026, 10:00$/.test(tRows['Chosen'] || ''),
     'their choice of order emails, and when it was made', J([tRows['Emails about your orders'], tRows['Chosen']]));
  const ouPage = tPages.find((pg) => pg.some((p) => p.t === 'Chrome on Android')) || [];
  const all = ouPage.map((p) => p.t);
  is(all.indexOf('Phone') > -1 && all.indexOf('Turned on') > -1 && all.indexOf('A message last reached it') > -1 &&
     all.indexOf('Safari on iPhone') > -1 && all.indexOf('Not yet') > -1 && all.indexOf('16 November 2026, 11:05') > -1,
     'their phones in a table: each by name, when it was turned on and when a message last reached it', all.join(' | '));
  is(tPages.flat().every((p) => p.x >= L - 0.01 && ends(p) <= R + 0.5), 'nothing past the margins', '');
  const first = tPages[0].map((p) => p.t).join(' ');
  is(/Order updates/.test(first), 'the list of what is in it names "Order updates"', first.slice(0, 400));
  const none = full();
  none.order_updates = { emails: 'every_step', chosen_at: null, phones: [] };
  const nPages = pagesOf(latin(B.dataPdf(none, OPTS)));
  const nRows = rowsOf(nPages);
  is(nRows['Emails about your orders'] === 'Every step' && /^Not chosen: every step/.test(nRows['Chosen'] || '') &&
     nPages.flat().some((p) => p.t === 'No phone is turned on for order updates.') && !('Messages to you' in nRows),
     'never chosen and no phones: says so; an order nobody was told about has no "Messages to you"', J(nRows));
}

console.log('\n' + (failures ? '  ✗ ' + failures + ' of ' + checks + ' checks FAILED'
                             : '  your personal data, on A4: all ' + checks + ' checks passed'));
process.exit(failures ? 1 : 0);
