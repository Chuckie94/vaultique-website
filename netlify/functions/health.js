/* =====================================================================
   Vaultique Boutique Point — /.netlify/functions/health   (build 84)
   ---------------------------------------------------------------------
   Is the website working? Asked after every deploy (tools/live-check.cjs)
   and, from build 94, by an outside monitor every few minutes.

   ANYBODY gets one word and the build, nothing else:

     { "status": "working", "build": 84, "version": "1.54.0",
       "deployChecks": "on", "monitor": "on time", "at": "…" }

     working      this server answers, its service key is set, and the
                  website's database answered just now.
     not working  any of those failed. Which one is for an administrator.
     deployChecks "paused" while VBP_DEPLOY_GATE is set in Netlify, so a
                  deploy that went out without its checks never passes
                  quietly (tools/build-site.cjs, step 6).
     monitor      (build 95) whether the monitor itself, the job that
                  sends the alerts (monitor.js), has run in the last 45
                  minutes: "on time" or "late", or "not set up" before
                  supabase-monitor.sql and its first run. A job cannot
                  report its own silence, so the outside monitor watches
                  this word (SETUP.md, "The site is down").

   AN ADMINISTRATOR (signed in, the admin's token as Authorization:
   Bearer …, checked by the database's own is_admin) also gets:

     database     answered or not, and in how many milliseconds
     sql          each SQL file the website expects, run or not: the
                  hardening's own record (schema_migrations), and for each
                  file made after it, one column or table that only it
                  makes, asked for with no rows (so nothing is read)
     settings     every Netlify setting the server jobs read: set or not
                  set, and what it is for. NEVER A VALUE.
     payments     online payment on or off, Test or Live, and whether the
                  key that mode needs is in Netlify: "ready" means a
                  customer's payment can actually start
     policy       the content security policy: "report-only", "scripts
                  enforced" (build 88's default) or "whole policy enforced"
                  (CSP_ENFORCE, build 94)
     jobs         (build 95) each scheduled job: when it last ran and
                  worked, how many runs in a row have failed, and on time,
                  late, failing or not run yet (_monitor.js's rules)
     keys         (build 95, D12) which kind of Supabase key the website
                  uses, the legacy pair or the newer keys, and the name of
                  the Netlify setting the secret one comes from. NEVER A
                  VALUE.
     node         (build 98) the version of Node these functions run on,
                  as Netlify chose it, for example "v22.12.0". Each deploy
                  log names the version the build ran on (tools/build-site.cjs).

   It reads, and writes nothing. The public answer is kept for 30 seconds,
   so a flood of requests costs the database one read every 30 seconds.
   ===================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const P = require('./_pay');
const M = require('./_monitor');
const { readConfig, serviceKeyFrom, secretKeySetting, keyKind } = require('./_seo-data');

/* ---- which build this is: assets/version.js, as the admin reads it ---- */
function versionPaths() {
  const out = [];
  const add = (p) => { if (p && out.indexOf(p) < 0) out.push(p); };
  add(path.join(process.cwd(), 'assets', 'version.js'));
  let dir = __dirname;
  for (let i = 0; i < 6 && dir; i++) {
    add(path.join(dir, 'assets', 'version.js'));
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return out;
}
let VERSION = null;
function version() {
  if (VERSION) return VERSION;
  VERSION = { build: null, version: null };
  for (const p of versionPaths()) {
    try {
      const src = fs.readFileSync(p, 'utf8');
      const b = /\bbuild\s*:\s*(\d+)/.exec(src);
      const v = /\bversion\s*:\s*['"]([0-9][0-9.]*)['"]/.exec(src);
      VERSION = { build: b ? Number(b[1]) : null, version: v ? v[1] : null };
      break;
    } catch (e) { /* the next place */ }
  }
  return VERSION;
}

function deployChecks() {
  const v = String(process.env.VBP_DEPLOY_GATE || '').trim();
  return /^(paused|pause|off|no|false|0)$/i.test(v) ? 'paused' : 'on';
}

/* ---- the database: one read, with the service key ---------------------- */
async function askDatabase() {
  if (!P.serviceKey()) return { answered: false, why: 'no service key in Netlify' };
  const t0 = Date.now();
  try {
    const got = await P.svc('GET', 'schema_migrations?select=version,applied_at&order=version.asc');
    return { answered: true, ms: Date.now() - t0, record: Array.isArray(got) ? got : [] };
  } catch (e) {
    const m = /database: (\d{3})/.exec(String(e && e.message));
    /* Answered, but has no record of runs: the hardening has not been run. */
    if (m && (m[1] === '404' || m[1] === '400')) return { answered: true, ms: Date.now() - t0, record: [] };
    return { answered: false, ms: Date.now() - t0, why: m ? 'the database answered ' + m[1] : 'the database could not be reached' };
  }
}

/* ---- the monitor's own timing, in one word (build 95) -------------------- */
async function monitorWord(db) {
  if (!db.answered) return 'not known';
  try {
    const r = await P.svc('GET', 'job_health?job=eq.monitor&select=last_at');
    if (!r || !r[0]) return 'not set up';
    return M.within(r[0].last_at, M.JOBS.monitor.late * 60000, Date.now()) ? 'on time' : 'late';
  } catch (e) {
    return /database: (404|400)/.test(String(e && e.message)) ? 'not set up' : 'not known';
  }
}

let PUBLIC = null, PUBLIC_AT = 0;
async function publicAnswer() {
  if (PUBLIC && Date.now() - PUBLIC_AT < 30000) return PUBLIC;
  const db = await askDatabase();
  const v = version();
  PUBLIC = {
    status: db.answered ? 'working' : 'not working',
    build: v.build, version: v.version,
    deployChecks: deployChecks(),
    monitor: await monitorWord(db),
    at: new Date().toISOString(),
  };
  PUBLIC_AT = Date.now();
  return { answer: PUBLIC, db };
}

/* ---- each scheduled job, for an administrator (build 95) ----------------- */
async function jobsList(db) {
  if (!db.answered) return { known: false, why: 'the database did not answer' };
  try {
    const rows = await P.svc('GET', 'job_health?select=*');
    return { known: true, list: M.jobStates(rows || [], Date.now()) };
  } catch (e) {
    return /database: (404|400)/.test(String(e && e.message))
      ? { known: false, why: 'supabase-monitor.sql has not been run yet' }
      : { known: false, why: 'the record of the jobs could not be read just now' };
  }
}

/* ---- the SQL files, each by something only it makes -------------------- */
const LATER = [
  { file: 'supabase-pos-orders.sql',       build: 80, what: 'the platform\'s till door',  probe: 'orders?select=pos_claim_id&limit=0' },
  { file: 'supabase-payment-history.sql',  build: 80, what: 'the payment history',        probe: 'payment_events?select=*&limit=0' },
  { file: 'supabase-order-progress.sql',   build: 80, what: 'an order\'s progress',       probe: 'orders?select=auto_deliver_at&limit=0' },
  { file: 'supabase-online-refund.sql',    build: 81, what: 'online refunds',             probe: 'refunds?select=*&limit=0' },
  { file: 'supabase-chat-reply-push.sql',  build: 83, what: 'telling a customer the shop has replied', probe: 'chat_reply_push?select=*&limit=0' },
  /* A function only it makes, asked about an order nobody has: it reads nothing. */
  { file: 'supabase-test-orders.sql',      build: 85, what: 'a test payment is never rung up',
    probe: 'rpc/pos_test_payment?p_id=00000000-0000-0000-0000-000000000000' },
  { file: 'supabase-customer-requests.sql', build: 87, what: 'customers\' requests (cancel, return, exchange, a problem)',
    probe: 'order_requests?select=id&limit=0' },
  { file: 'supabase-lenco.sql',            build: 88, what: 'Lenco payments: each try kept, an order paid once, the webhook log',
    probe: 'payment_webhooks?select=id&limit=0' },
  /* Build 94: the files of builds 89 to 94, each by what only it makes. */
  { file: 'supabase-delivery.sql',         build: 89, what: 'delivery instructions, the courier and tracking',
    probe: 'orders?select=ship_courier&limit=0' },
  { file: 'supabase-shopping.sql',         build: 90, what: 'back-in-stock alerts, gift lists and product questions',
    probe: 'product_alerts?select=id&limit=0' },
  { file: 'supabase-risk.sql',             build: 91, what: 'the fraud checks and the review queue',
    probe: 'risk_cases?select=id&limit=0' },
  { file: 'supabase-backup.sql',           build: 92, what: 'the record of backups and restore checks',
    probe: 'backup_runs?select=id&limit=0' },
  { file: 'supabase-accounts.sql',         build: 93, what: 'staff sign-ins, accounts and the newsletter opt-out',
    probe: 'staff_signins?select=id&limit=0' },
  { file: 'supabase-limits.sql',           build: 94, what: 'the limits, the security policy\'s reports and the privacy proof\'s fixes',
    probe: 'csp_reports?select=id&limit=0' },
  { file: 'supabase-monitor.sql',          build: 95, what: 'the record of each job\'s runs, and the alerts',
    probe: 'job_health?select=job&limit=0' },
  /* Build 98: build 97's file, missing from this list until now. Every file,
     the older ones included, is in supabase-status.sql's report, which each
     backup copy asks of the database (Admin > Infrastructure Health). */
  { file: 'supabase-agreement.sql',        build: 97, what: 'the checkout agreement and the welcome email\'s record',
    probe: 'orders?select=agreed_at&limit=0' },
  /* Build 103: an order's tracking history. */
  { file: 'supabase-tracking.sql',         build: 103, what: 'an order\'s tracking history',
    probe: 'order_tracking?select=id&limit=0' },
  /* Build 104: telling customers each step of a delivery. */
  { file: 'supabase-tracking-messages.sql', build: 104, what: 'telling customers each step of a delivery',
    probe: 'order_messages?select=id&limit=0' },
];
async function probe(q) {
  try { await P.svc('GET', q); return true; } catch (e) {
    const m = /database: (\d{3})/.exec(String(e && e.message));
    return m && (m[1] === '400' || m[1] === '404') ? false : null;
  }
}
async function sqlFiles(db) {
  const versions = (db.record || []).map((r) => String(r.version || ''));
  const out = [{
    file: 'supabase-hardening.sql', build: 83, what: 'the security hardening and the record of runs',
    run: db.answered ? versions.some((v) => /hardening/.test(v)) : null,
    when: ((db.record || []).filter((r) => /hardening/.test(String(r.version))).pop() || {}).applied_at || null,
  }];
  for (const f of LATER) {
    out.push({ file: f.file, build: f.build, what: f.what, run: db.answered ? await probe(f.probe) : null });
  }
  return out;
}

/* ---- every setting the server jobs read: set or not, never the value ---- */
const has = (n) => !!String(process.env[n] || '').trim();
function settingsList() {
  const cfg = readConfig() || {};
  const list = [
    { name: 'config.js (the website\'s Supabase address and public key)', set: !!(cfg.url && cfg.key), for: 'everything', needed: true },
    { name: 'SUPABASE_SERVICE_ROLE_KEY', set: !!P.serviceKey(), for: 'orders, payments, refunds, email', needed: true,
      also: 'or WEB_SUPABASE_SERVICE_KEY, or Supabase\'s newer SUPABASE_SECRET_KEY' },
    /* Build 95 (D12): Supabase's newer secret key, used in its place when set. */
    { name: 'SUPABASE_SECRET_KEY', set: secretKeySetting().set,
      for: 'Supabase\'s newer secret key (sb_secret_…), used in place of SUPABASE_SERVICE_ROLE_KEY when set (KEYS.md, part 3)' },
    { name: 'FLW_SECRET_KEY_TEST', set: has('FLW_SECRET_KEY_TEST'), for: 'online payment in Test mode' },
    { name: 'FLW_SECRET_KEY_LIVE', set: has('FLW_SECRET_KEY_LIVE'), for: 'online payment in Live mode' },
    { name: 'FLW_WEBHOOK_HASH', set: has('FLW_WEBHOOK_HASH'), for: 'Flutterwave telling the site a payment went through' },
    /* Build 88: Lenco, the primary gateway. The webhook needs nothing more:
       Lenco signs with a hash of the API token itself. */
    { name: 'LENCO_SECRET_KEY_LIVE', set: has('LENCO_SECRET_KEY_LIVE'), for: 'Lenco payments in Live mode (the API token)' },
    { name: 'LENCO_PUBLIC_KEY_LIVE', set: has('LENCO_PUBLIC_KEY_LIVE'), for: 'Lenco\'s card window in Live mode' },
    { name: 'LENCO_SECRET_KEY_TEST', set: has('LENCO_SECRET_KEY_TEST'), for: 'Lenco payments in Test mode (the sandbox API token)' },
    { name: 'LENCO_PUBLIC_KEY_TEST', set: has('LENCO_PUBLIC_KEY_TEST'), for: 'Lenco\'s card window in Test mode' },
    { name: 'LENCO_API_BASE_TEST', set: has('LENCO_API_BASE_TEST'), for: 'Lenco\'s sandbox API address, as Lenco gives it' },
    { name: 'POS_REWARDS_KEY', set: has('POS_REWARDS_KEY'), for: 'rewards points from the platform' },
    { name: 'POS_SUPABASE_URL', set: has('POS_SUPABASE_URL'), for: 'the platform\'s address (built in when not set)' },
    { name: 'POS_PUBLIC_KEY', set: has('POS_PUBLIC_KEY'), for: 'the platform\'s public key (built in when not set)' },
    { name: 'VBP_DEPLOY_GATE', set: has('VBP_DEPLOY_GATE'), for: 'set only to pause the checks before a deploy',
      mustNot: true },
    { name: 'CSP_SCRIPTS', set: has('CSP_SCRIPTS'), for: 'set to report only if the scripts policy ever blocks something it should not',
      mustNot: true },
    /* Build 94: set once Admin > Settings > Security shows a clean week. */
    { name: 'CSP_ENFORCE', set: has('CSP_ENFORCE'), for: 'set to on, after a clean week, to enforce the whole security policy' },
    { name: 'HSTS_PRELOAD', set: has('HSTS_PRELOAD'), for: 'set to on only for the browsers\' HSTS preload list (SETUP.md, "HSTS")' },
  ];
  /* The platform's SECRET key: a deploy stops while it is there
     (tools/build-site.cjs, step 5), so set means something is wrong. */
  if (has('POS_SUPABASE_KEY')) list.push({ name: 'POS_SUPABASE_KEY', set: true, for: 'nothing: it should be deleted', mustNot: true });
  return list;
}

/* The same words as tools/build-site.cjs reads them. */
function scriptsReportOnly() {
  return /^(report|report-only|off|no|false|0)$/i.test(String(process.env.CSP_SCRIPTS || '').trim());
}
function wholeEnforced() {
  return /^(on|yes|true|1|all|enforce|enforced)$/i.test(String(process.env.CSP_ENFORCE || '').trim());
}

/* ---- which kind of Supabase key is in use (build 95, D12) -------------- */
function keysInUse() {
  const cfg = readConfig() || {};
  const pub = keyKind(cfg.key);
  const svcKind = keyKind(P.serviceKey());
  const held = secretKeySetting();
  const wrong = [];
  if (held.set && !held.used) {
    wrong.push('SUPABASE_SECRET_KEY holds ' + (held.kind === 'publishable' ? 'a publishable key' : 'something that is not a secret key') +
               ', so it is not used: put the secret key (sb_secret_…) there, or delete it.');
  }
  if (svcKind === 'legacy anon' || svcKind === 'publishable') {
    wrong.push('The service key in Netlify is a public key, so the server cannot do its work: put the secret one there.');
  }
  const newer = (k) => k === 'publishable' || k === 'secret';
  return {
    public: pub,
    service: svcKind,
    serviceFrom: serviceKeyFrom(),
    pair: newer(pub) && newer(svcKind) ? 'newer' : (!newer(pub) && !newer(svcKind) ? 'legacy' : 'mixed'),
    wrong,
  };
}

async function payments() {
  let s = null;
  try { s = await P.shopSettings(); } catch (e) { s = null; }
  if (!s) return { known: false };
  const mode = s.pay.onlineMode === 'live' ? 'live' : 'test';
  const on = P.onlineOn(s);
  const key = !!P.flwKey(mode);
  /* Build 88: what a customer can pay with right now, and through which
     gateway. ready: at least one way of paying can actually start. */
  const routes = P.serviceKey() ? P.routes(s, mode, await P.lencoDbReady()) : {};
  const ways = P.METHODS.filter((k) => routes[k]).map((k) => ({ method: k, gateway: routes[k].provider }));
  return {
    known: true, online: on, mode, keyForMode: key, webhookHash: has('FLW_WEBHOOK_HASH'),
    ready: on && !!P.serviceKey() && ways.length > 0,
    gateways: { lenco: s.pay.lencoEnabled === true ? 'on' : 'off', flutterwave: s.pay.flwEnabled === true ? 'on' : 'off' },
    ways,
  };
}

exports.handler = async function (event) {
  if (event.httpMethod && event.httpMethod !== 'GET') return P.json(405, { error: 'GET only.' });
  const h = event.headers || {};
  const token = String(h.authorization || h.Authorization || '').replace(/^Bearer\s+/i, '').trim();

  if (!token) {
    const r = await publicAnswer();
    return P.json(200, r.answer || r);
  }
  if (!(await P.callerIsAdmin(token))) return P.json(403, { error: 'Administrators only.' });

  const db = await askDatabase();
  const v = version();
  return P.json(200, {
    status: db.answered ? 'working' : 'not working',
    build: v.build, version: v.version,
    deployChecks: deployChecks(),
    at: new Date().toISOString(),
    database: { answered: db.answered, ms: db.ms == null ? null : db.ms, why: db.why || null },
    sql: await sqlFiles(db),
    settings: settingsList(),
    payments: await payments(),
    /* Build 88: which scripts may run is enforced, unless Netlify holds
       CSP_SCRIPTS = report (tools/build-site.cjs, step 7). */
    scripts: scriptsReportOnly() ? 'report-only' : 'enforced',
    /* Build 94: and the whole policy, once Netlify holds CSP_ENFORCE = on
       (step 9). CSP_SCRIPTS = report outranks it. As the next deploy will
       write it: a setting changed since the last deploy shows here first. */
    policy: scriptsReportOnly() ? 'report-only' : (wholeEnforced() ? 'whole policy enforced' : 'scripts enforced'),
    jobs: await jobsList(db),            // build 95
    keys: keysInUse(),                   // build 95 (D12)
    node: process.version,               // build 98: the Node these functions run on
  });
};

/* For the tests: forget the 30-second answer and the version read. */
exports._reset = function () { PUBLIC = null; PUBLIC_AT = 0; VERSION = null; };
