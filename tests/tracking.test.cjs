/* ===========================================================================
   AN ORDER'S TRACKING HISTORY, OUTSIDE THE BROWSER (website build 103)

   supabase-tracking.sql keeps each step (tests/tracking.sql tries it in a
   real database). These check the parts around it that need no browser:

     1. One set of words: the database's (tracking_line), the customer's
        pages' (assets/progress.js, stepText) and the admin's
        (assets/admin/shell.js, trackText) say each step the same way.
     2. What the customer's pages list (progress.js, historyLines): every
        step newest first, never one the order's own steps already show
        (the first parcel's courier, Handed to the courier and Delivered at
        the order's own moments), a corrected step marked, its correction
        a line of its own, a second parcel named on each of its lines, and
        only a plain https page as its tracking link. Nothing odd in the
        list stops it.
     3. The data download (account-portal.js, trackingOf): every step, in
        the customer's terms, with what a correction corrected.
     4. Who calls what: the admin reads the history with the member of
        staff's own sign-in and writes it only through order_tracking_admin;
        the customer's pages read it only through order_tracking_mine and
        order_tracking_link; no server function writes it yet (build 105's
        couriers will); the 15-minute check asks for the hold.
   =========================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x ? '\n      ' + String(x).slice(0, 700) : '')); } };
const J = JSON.stringify;

/* ---------------------------------------------------------------- 1. words */
console.log('\n1. One set of words for each step');
const SQL = read('supabase-tracking.sql');
const lineFn = SQL.slice(SQL.indexOf('create or replace function public.tracking_line'),
                         SQL.indexOf('$tl$;', SQL.indexOf('create or replace function public.tracking_line')));
const sqlWords = {};
lineFn.replace(/when '(\w+)' then '((?:[^']|'')*)' \|\| coalesce\(': ' \|\| p_note, ''\)/g, (m, k, w) => { sqlWords[k] = w.replace(/''/g, "'"); });
function objectWords(src, name) {
  const at = src.indexOf('var ' + name + ' = {');
  const body = src.slice(at, src.indexOf('};', at));
  const out = {};
  body.replace(/(\w+): '((?:\\'|[^'])*)'/g, (m, k, w) => { out[k] = w.replace(/\\'/g, "'"); });
  return out;
}
const PROGRESS = read('assets/progress.js');
const SHELL = read('assets/admin/shell.js');
const pageWords = objectWords(PROGRESS, 'STEP_WORDS');
const adminWords = objectWords(SHELL, 'TRACK_WORDS');
const KINDS = ['dispatched', 'at_hub', 'out_for_delivery', 'attempt_failed', 'problem', 'delivered'];
is(KINDS.every((k) => sqlWords[k]) && Object.keys(sqlWords).length === 6,
   'the database names the six steps that move a parcel', J(sqlWords));
is(J(pageWords) === J(sqlWords) && J(adminWords) === J(sqlWords),
   'the customer\'s pages and the admin say them exactly as the database writes them on the order', J({ sqlWords, pageWords, adminWords }));
is(/when 'correction' then 'Correction: ' \|\| p_note/.test(lineFn) && /'Parcel ' \|\| p_shipment \|\| ': '/.test(lineFn) &&
   /coalesce\(nullif\(concat_ws\(' · ', p_courier, p_tracking\), ''\), 'Tracking details'\)/.test(lineFn),
   'and a correction, a second parcel and the courier the same way too (read from tracking_line)');

/* progress.js, as a page loads it (nothing of the page is needed for the words). */
const win = {};
vm.runInNewContext(PROGRESS, { window: win, document: { createElement: () => ({ setAttribute() {}, appendChild() {} }) } });
const PG = win.VBP_PROGRESS;
/* The admin's own copy, taken from shell.js as it stands. */
const adminPart = SHELL.slice(SHELL.indexOf('var TRACK_WORDS = {'), SHELL.indexOf('var TRACK_FROM'));
const adminCtx = {};
vm.runInNewContext(adminPart + '\nthis.trackText = trackText;', adminCtx);
const CASES = [
  { kind: 'dispatched', shipment: 1 },
  { kind: 'at_hub', shipment: 1, note: 'Lusaka depot' },
  { kind: 'out_for_delivery', shipment: 2 },
  { kind: 'attempt_failed', shipment: 1, note: 'Nobody at the gate' },
  { kind: 'problem', shipment: 3, note: 'The box was damaged' },
  { kind: 'delivered', shipment: 1 },
  { kind: 'update', shipment: 1, note: 'Left Lusaka this morning' },
  { kind: 'update', shipment: 2, note: 'On the bus to Ndola' },
  { kind: 'correction', shipment: 1, note: 'Not out yet: the van broke down' },
  { kind: 'courier', shipment: 1, courier: 'Yango', tracking: 'YG-1' },
  { kind: 'courier', shipment: 2, courier: 'DHL' },
  { kind: 'courier', shipment: 2, tracking: 'D 9', note: 'Second box' },
  { kind: 'courier', shipment: 1 },
];
const WANT = ['Handed to the courier', 'At the courier\'s hub: Lusaka depot', 'Parcel 2: Out for delivery',
  'The courier could not deliver it this time: Nobody at the gate', 'Parcel 3: A problem with the delivery: The box was damaged',
  'Delivered by the courier', 'Left Lusaka this morning', 'Parcel 2: On the bus to Ndola', 'Correction: Not out yet: the van broke down',
  'Yango · YG-1', 'Parcel 2: DHL', 'Parcel 2: D 9: Second box', 'Tracking details'];
const got = CASES.map((c) => PG.stepText(c));
const gotAdmin = CASES.map((c) => adminCtx.trackText(c));
is(J(got) === J(WANT), 'the customer\'s pages: each step in those words', J(got));
is(J(gotAdmin) === J(WANT), 'the admin: the same', J(gotAdmin));

/* -------------------------------------------------- 2. the customer's list */
console.log('\n2. What the customer\'s pages list');
const at = (min) => new Date(Date.UTC(2026, 11, 17, 12, 0, 0) - min * 60000).toISOString();
const EV = [
  { id: 'e1', shipment: 1, kind: 'courier', at: at(600), courier: 'Yango', tracking: 'YG-1', url: 'https://yango.example/t/1', from: 'shop' },
  { id: 'e2', shipment: 1, kind: 'dispatched', at: at(500), note: null, from: 'shop' },
  { id: 'e3', shipment: 1, kind: 'at_hub', at: at(400), note: 'Lusaka', from: 'shop' },
  { id: 'e4', shipment: 1, kind: 'out_for_delivery', at: at(300), from: 'shop' },
  { id: 'e5', shipment: 1, kind: 'correction', corrects: 'e4', at: at(290), note: 'Not out yet: the van broke down', from: 'shop' },
  { id: 'e6', shipment: 2, kind: 'courier', at: at(200), courier: 'DHL', tracking: 'D 9', url: 'https://dhl.example/9', from: 'shop' },
  { id: 'e7', shipment: 2, kind: 'dispatched', at: at(199), from: 'shop' },
  { id: 'e8', shipment: 2, kind: 'courier', at: at(100), courier: 'Bad', tracking: 'B1', url: 'javascript:alert(1)', from: 'shop' },
  { id: 'e9', shipment: 1, kind: 'delivered', at: at(10), from: 'courier' },
  { id: 'e10', shipment: 1, kind: 'update', at: at(5), note: 'Left at the gate, as asked', from: 'shop' },
];
const T = { dispatchedAt: at(498), deliveredAt: at(9), note: null };
const L = PG.historyLines(EV, T);
is(J(L.map((x) => x.id)) === J(['e10', 'e8', 'e7', 'e6', 'e5', 'e4', 'e3']),
   'newest first; the first parcel\'s courier (shown above the list), and Handed to the courier and Delivered at the order\'s own moments, left out',
   J(L.map((x) => x.id + ' ' + x.text)));
const by = (id) => L.find((x) => x.id === id) || {};
is(by('e4').corrected === true && by('e4').text === 'Out for delivery' && by('e5').correction === true &&
   by('e5').text === 'Correction: Not out yet: the van broke down',
   'a corrected step stays, marked corrected, and its correction is a line of its own', J([by('e4'), by('e5')]));
is(by('e6').text === 'Parcel 2: DHL · D 9' && by('e6').url === 'https://dhl.example/9' && by('e6').parcel === 2,
   'a second parcel\'s courier is listed, named, with its own tracking page', J(by('e6')));
is(by('e8').url === '' && by('e3').url === '' && by('e10').url === '',
   'a tracking page that is not a plain https page is never a link; nor has any other step one', J(by('e8')));
is(by('e3').from === 'shop' && L.every((x) => x.from === 'shop' || x.from === 'courier'),
   'each says whether the shop or the courier recorded it', J(L.map((x) => x.from)));
let L2 = PG.historyLines([{ id: 'x1', shipment: 1, kind: 'dispatched', at: at(500) }], { dispatchedAt: at(100) });
is(L2.length === 1 && L2[0].text === 'Handed to the courier',
   'Handed to the courier at another moment than the order\'s On its way is listed', J(L2));
L2 = PG.historyLines([{ id: 'x2', shipment: 1, kind: 'dispatched', at: at(500), note: 'Sent with Yango' }],
                     { dispatchedAt: at(500), note: 'Sent with Yango' });
is(L2.length === 0, 'and at that moment with the same note as the order\'s, it is not said twice', J(L2));
L2 = PG.historyLines([{ id: 'x3', shipment: 1, kind: 'delivered', at: at(9), note: 'Signed for by Mary' },
                      { id: 'x4', shipment: 1, kind: 'courier', at: at(8), courier: 'Yango', note: 'Changed to the express rider' }],
                     { deliveredAt: at(9) });
is(L2.length === 2, 'a step with something more to say (who signed for it, why the courier changed) is always listed', J(L2));
L2 = PG.historyLines([{ id: 'x5', shipment: 1, kind: 'courier', at: at(9), courier: 'Yango' },
                      { id: 'x6', shipment: 1, kind: 'correction', corrects: 'x5', at: at(8), note: 'It was Zampost' }], {});
is(L2.length === 2 && L2[1].corrected && L2[0].correction, 'a corrected courier is listed, marked, with its correction', J(L2));
let threw = '';
try {
  L2 = PG.historyLines([null, 'x', 7, {}, { kind: 5 }, { kind: 'update', note: '<b>hi</b>', shipment: 'x' }], null);
} catch (e) { threw = e.message; }
is(!threw && L2.length === 1 && L2[0].text === '<b>hi</b>' && L2[0].parcel === 1,
   'nothing odd in the list stops it (the words are always set as text, never markup)', threw || J(L2));
is(J(PG.historyLines(null, {})) === '[]' && J(PG.historyLines([], {})) === '[]', 'no history: no lines');
const row = PG.fromRow({ ref: 'VB-1', status: 'dispatched', ship_courier: 'Yango', tracking_steps: EV });
const bare = PG.fromRow({ ref: 'VB-2', status: 'dispatched', ship_courier: 'Yango', tracking_steps: [] });
const only = PG.fromRow({ ref: 'VB-3', status: 'dispatched', tracking_steps: [EV[6]] });
is(row.ship.history === EV && bare.ship.history === null && only.ship && only.ship.history.length === 1,
   'an order read with its history carries it to the courier box; one with none, none; a history alone opens the box', J([bare.ship, only.ship]));

/* ------------------------------------------------------- 3. the download */
console.log('\n3. The data download');
process.env.WEB_SUPABASE_URL = process.env.WEB_SUPABASE_URL || 'http://127.0.0.1:9/web';
const portal = require(path.join(ROOT, 'netlify', 'functions', 'account-portal'));
const D = portal._internals.trackingOf([
  { id: 't1', order_id: 'o1', shipment: 1, kind: 'out_for_delivery', happened_at: at(300), recorded_at: at(299), note: null, source: 'staff' },
  { id: 't2', order_id: 'o1', shipment: 1, kind: 'correction', happened_at: at(290), recorded_at: at(290), corrects: 't1',
    note: 'Not out yet', source: 'staff' },
  { id: 't3', order_id: 'o1', shipment: 2, kind: 'courier', happened_at: at(200), recorded_at: at(200), courier: 'DHL', tracking: 'D 9',
    tracking_url: 'https://dhl.example/9', source: 'courier' },
]);
is(D.length === 3 && D[0].step === 'out_for_delivery' && D[0].parcel === 1 && D[0].at === at(300) && D[0].recorded_at === at(299),
   'every step: what, for which parcel, when it happened and when it was recorded', J(D[0]));
is(D[0].corrected === true && J(D[1].corrects) === J({ at: at(300), step: 'out_for_delivery' }) && D[1].note === 'Not out yet',
   'a correction says which step it corrects (when, and what), and that step says it was corrected', J(D.slice(0, 2)));
is(D[2].from === 'the courier' && D[0].from === 'the shop' && D[2].courier === 'DHL' && D[2].tracking_url === 'https://dhl.example/9',
   'and who recorded it: the shop or the courier', J(D[2]));
is(D.every((x) => !('id' in x) && !('order_id' in x) && !('source' in x) && !('staff_name' in x) && !('staff_id' in x) && !('source_id' in x)),
   'never the record\'s own ids, who in the team wrote it, or the courier\'s reference', J(D));
const PORTAL = read('netlify/functions/account-portal.js');
const sel = (/const TRACK_SELECT = '([^']+)'/.exec(PORTAL) || [])[1] || '';
is(sel && !/staff|source_id/.test(sel), 'and the read itself never asks for them', sel);

/* ---------------------------------------------------- 4. who calls what */
console.log('\n4. Who calls what');
const ACCOUNT = read('assets/account.js'), APP = read('assets/app.js');
is(/sb\.from\('order_tracking'\)/.test(SHELL) && /sb\.rpc\('order_tracking_admin'/.test(SHELL) &&
   !/order_tracking_add|service_role|SERVICE_ROLE/.test(SHELL),
   'the admin reads the history and adds steps with the member of staff\'s own sign-in, through order_tracking_admin only');
is(/sb\.rpc\('order_tracking_mine'/.test(ACCOUNT) && /rpc\/order_tracking_link'/.test(APP) &&
   ![ACCOUNT, APP, PROGRESS].some((s) => /order_tracking_admin|order_tracking_add|from\('order_tracking'\)/.test(s)),
   'the customer\'s pages read it only through order_tracking_mine and order_tracking_link, and write nothing');
is(/body: JSON\.stringify\(\{ p_ref: ref, p_token: q\.t \}\)/.test(APP),
   'the private link asks with the order\'s number and its own key, nothing else');
const FN = path.join(ROOT, 'netlify', 'functions');
/* Build 104: what the code says, not its comments (_order-messages.js reads
   the history to tell customers each step, and names it in its comments). */
const codeOnly = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const writers = fs.readdirSync(FN).filter((f) => f.endsWith('.js'))
  .filter((f) => /order_tracking_add|order_tracking\b[^_]|rpc\/order_tracking_admin/.test(codeOnly(fs.readFileSync(path.join(FN, f), 'utf8')).replace(/order_tracking\?/g, '')));
is(writers.length === 0, 'no server function writes the history yet (build 105\'s couriers will)', J(writers));
const OMSG = fs.readFileSync(path.join(FN, '_order-messages.js'), 'utf8');
is(/svc\('GET', 'order_tracking\?/.test(OMSG) && !/svc\('(POST|PATCH|DELETE)', 'order_tracking/.test(OMSG),
   'build 104: the messages to customers read it (to tell each step), and only read it');
const OP = read('netlify/functions/order-progress.js');
is(/HOLD_COLS = ',tracking_hold_at'/.test(OP) && /&tracking_hold_at=is\.null/.test(OP),
   'the 15-minute check asks for the hold, and asks again as it marks an order delivered');
is(!/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/.test(SHELL + ACCOUNT + APP + PROGRESS),
   'no key in any page');

console.log('\n  tracking history (outside the browser): ' + (failures ? failures + ' of ' + checks + ' checks FAILED' : 'all ' + checks + ' checks passed'));
process.exit(failures ? 1 : 0);
