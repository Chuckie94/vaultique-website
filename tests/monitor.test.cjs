/* ===========================================================================
   THE MONITOR -- build 95

   netlify/functions/_monitor.js (the rules, and the wrapper every
   scheduled job goes through), monitor.js (every fifteen minutes),
   monitor-test.js ("Send a test alert"), the email record in _mail.js and
   the owner's phone in chat-push.js. Run as Netlify runs them, against
   stand-ins: this website's Supabase (supabase-monitor.sql's tables and
   functions, as tests/monitor.sql proves the real ones), a mail server,
   the phone's push service, and Lenco's and Flutterwave's APIs. The clock
   is the test's own: each run is given its time, as the schedule would.

     1. the rules, one by one: each job on time, late, failing; the
        gateways as measured and as asked; email; errors climbing; the
        backups and the drill; slow requests; the alerts' settings; one
        message for the alerts due
     2. every scheduled job records each run, and only real runs; before
        supabase-monitor.sql nothing is asked twice in ten minutes
     3. a run of the monitor: before the SQL; switched off (it watches,
        sends nothing); switched on (email and phone at once, quiet, sent
        again after the quiet time); put right; warnings wait; the daily
        summary from seven in Lusaka, once a day; the gateways asked once
        an hour, only those switched on, in the shop's mode; when neither
        way takes an alert; nothing in the shop changed; no key sent
        anywhere it does not belong
     4. "Send a test alert"
     5. the email record (mail-health) and the owner's phone (toOwners)
   =========================================================================== */
'use strict';
const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x ? '\n      ' + x : '')); } };
const J = JSON.stringify;
const ROOT = path.resolve(__dirname, '..');
const FN = (n) => path.join(ROOT, 'netlify', 'functions', n);

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const SERVICE = 'SENTINEL-SERVICE-KEY-951';
const ANON = 'SENTINEL-ANON-952';
const LENCO_TEST = 'SENTINEL-LENCO-TEST-953';
const FLW_TEST = 'SENTINEL-FLW-TEST-954';
const SMTP_PASS = 'SENTINEL-SMTP-PASS-955';
const KEYS = [SERVICE, ANON, LENCO_TEST, FLW_TEST, SMTP_PASS];
const OWNER = { id: '0a0a0a0a-0000-0000-0000-0000000000a1', email: 'owner@shop.test' };
const TZ = 'Africa/Lusaka';

/* ---- the phone: a browser's subscription, and the shop's VAPID keys ---- */
const ua = crypto.createECDH('prime256v1'); ua.generateKeys();
const authSecret = crypto.randomBytes(16);
const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const jwk = privateKey.export({ format: 'jwk' });
const vapidPublic = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]).toString('base64url');
const phone = (id, where) => ({ id, endpoint: 'https://fcm.googleapis.com/fcm/send/' + where,
  p256dh: ua.getPublicKey().toString('base64url'), auth: authSecret.toString('base64url'), fails: 0 });

/* ---- a mail server ---- */
const SMTP = { seen: [], refuseLogin: false };
const smtp = net.createServer((sock) => {
  let data = false, msg = '', mail = { lines: [] };
  sock.write('220 mail.test ready\r\n');
  sock.on('data', (chunk) => {
    for (const line of String(chunk).split('\r\n')) {
      if (!line && !data) continue;
      if (data) {
        if (line === '.') { data = false; mail.body = msg; SMTP.seen.push(mail); mail = { lines: [] }; sock.write('250 queued\r\n'); continue; }
        msg += line + '\n'; continue;
      }
      mail.lines.push(line);
      if (/^EHLO/.test(line)) sock.write('250-mail.test\r\n250 AUTH LOGIN\r\n');
      else if (line === 'AUTH LOGIN') { mail.auth = []; sock.write('334 VXNlcm5hbWU6\r\n'); }
      else if (mail.auth && mail.auth.length < 2) {
        mail.auth.push(Buffer.from(line, 'base64').toString());
        if (mail.auth.length === 1) sock.write('334 UGFzc3dvcmQ6\r\n');
        else sock.write(SMTP.refuseLogin ? '535 5.7.8 Authentication failed for internal-user-db-7\r\n' : '235 ok\r\n');
      }
      else if (/^MAIL FROM/.test(line)) sock.write('250 ok\r\n');
      else if (/^RCPT TO/.test(line)) sock.write('250 ok\r\n');
      else if (line === 'DATA') { data = true; msg = ''; sock.write('354 go\r\n'); }
      else if (line === 'QUIT') { sock.write('221 bye\r\n'); sock.end(); }
    }
  });
  sock.on('error', () => {});
});
const mailText = (m) => (m ? Buffer.from(m.body.split('\n\n').slice(1).join(''), 'base64').toString().replace(/\r\n/g, '\n') : '');
const mailSubject = (m) => {
  const s = ((m && m.body) || '').split('\n').find((l) => /^Subject: /.test(l)) || '';
  return s.replace(/^Subject: /, '').replace(/=\?UTF-8\?B\?([^?]*)\?=/gi, (x, b) => Buffer.from(b, 'base64').toString());
};
const rcpts = (m) => ((m && m.lines) || []).filter((l) => /^RCPT TO/.test(l)).map((l) => l.replace(/^RCPT TO:<|>$/g, ''));

/* ---- this website's Supabase, and the two gateways ---- */
let DB, CLOCK, WRITES, ASKED, PUSHES, LENCO, FLW, OUT, BASE;
function reset() {
  DB = {
    sql: true,
    priv: { mail_secret: { smtpPassword: SMTP_PASS },
            chat_push: { vapidPrivate: jwk.d, vapidPublic, subject: 'mailto:shop@shop.test' } },
    pub: {
      general: { businessName: 'Vaultique Boutique Point', timezone: TZ },
      notifications: { emailEnabled: true, smtpHost: '127.0.0.1', smtpPort: smtp.address().port, encryption: 'none',
                       smtpUser: 'shop@shop.test', senderEmail: 'shop@shop.test', senderName: 'Vaultique' },
      payments: { onlineEnabled: true, onlineMode: 'test', onlineCard: true, onlineMobile: true, lencoEnabled: true, flwEnabled: true },
    },
    health: [], runs: [], webhooks: [], backups: [], alerts: [], nextId: 1,
    slow: { available: false, why: 'switched off' }, incidents: { days: 1 },
    throttle: {}, notes: [], noteCalls: 0, owners: [OWNER], subs: [phone(7, 'owner-phone')], personAsked: [],
  };
  CLOCK = Date.now();
  WRITES = []; ASKED = []; PUSHES = []; OUT = [];
  LENCO = { mode: 'accepted', asked: [] }; FLW = { mode: 'accepted', asked: [] };
  SMTP.seen = []; SMTP.refuseLogin = false;
}
const iso = (t) => new Date(t).toISOString();
const pick = (a) => ({ id: a.id, key: a.key, level: a.level, title: a.title, detail: a.detail, first_at: a.first_at, times: a.times, sent_at: a.sent_at });

/* monitor_sync and monitor_sent, as supabase-monitor.sql has them. */
function sync(problems, quiet) {
  if (!Array.isArray(problems)) return { error: 'monitor_sync: a list of problems, even an empty one' };
  if (problems.length > 60) return { error: 'monitor_sync: at most 60 problems at once' };
  const q = Math.max(15, Math.min(quiet == null ? 360 : Number(quiet), 10080));
  const now = iso(CLOCK);
  const seen = [];
  const clean = problems.map((p) => ({ key: String(p.key || '').trim().toLowerCase(), level: String(p.level || '').trim().toLowerCase(),
                                      title: String(p.title || '').trim().slice(0, 200), detail: String(p.detail || '').trim().slice(0, 500) || null }));
  for (const p of clean) {
    if (!/^[a-z0-9][a-z0-9:._-]{0,79}$/.test(p.key) || ['critical', 'warning'].indexOf(p.level) < 0 || !p.title) {
      return { error: 'monitor_sync: a problem needs a key, a level (critical or warning) and a title' };
    }
  }
  for (const p of clean) {
    if (seen.indexOf(p.key) > -1) continue;
    seen.push(p.key);
    const a = DB.alerts.find((x) => x.key === p.key && !x.resolved_at);
    if (a) {
      if (a.level === 'warning' && p.level === 'critical') a.sent_at = null;
      Object.assign(a, { last_at: now, times: a.times + 1, title: p.title, detail: p.detail, level: p.level });
    } else {
      DB.alerts.push({ id: DB.nextId++, key: p.key, level: p.level, title: p.title, detail: p.detail, first_at: now, last_at: now,
                       times: 1, sent_at: null, sent_how: null, resolved_at: null });
    }
  }
  const resolved = [];
  DB.alerts.forEach((a) => { if (!a.resolved_at && seen.indexOf(a.key) < 0) { a.resolved_at = now; resolved.push(pick(a)); } });
  const due = DB.alerts.filter((a) => !a.resolved_at && a.level === 'critical' && (!a.sent_at || Date.parse(a.sent_at) < CLOCK - q * MIN));
  return { due: due.map(pick), resolved, open: DB.alerts.filter((a) => !a.resolved_at).length, removed: { runs: 0, alerts: 0 } };
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname, sp = u.searchParams;
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks);
    let body = null; try { body = JSON.parse(raw.toString() || 'null'); } catch (e) { body = null; }
    const send = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(o === undefined ? '' : J(o)); };
    ASKED.push({ method: req.method, path: p, q: u.search, apikey: req.headers.apikey || '', auth: req.headers.authorization || '' });
    if (p.indexOf('/push/') === 0) {
      PUSHES.push({ path: p, headers: req.headers, body: raw });
      res.writeHead(p === '/push/gone-phone' ? 410 : 201); return res.end();
    }
    if (p.indexOf('/lenco/') === 0) {
      LENCO.asked.push({ method: req.method, path: p, auth: req.headers.authorization || '', apikey: req.headers.apikey || '' });
      if (LENCO.mode === 'down') return req.socket.destroy();
      if (LENCO.mode === 'refused') return send(401, { status: false, message: 'Invalid API token' });
      return send(404, { status: false, message: 'Collection not found' });
    }
    if (p.indexOf('/flw/') === 0) {
      FLW.asked.push({ method: req.method, path: p + u.search, auth: req.headers.authorization || '', apikey: req.headers.apikey || '' });
      if (FLW.mode === 'refused') return send(401, { status: 'error', message: 'Invalid authorization key' });
      if (FLW.mode === 'unclear') { res.writeHead(502, { 'Content-Type': 'text/html' }); return res.end('<html>bad gateway</html>'); }
      return send(400, { status: 'error', message: 'No transaction was found for this id', data: null });
    }
    if (p.indexOf('/rest/v1/') !== 0) return send(404, { message: 'unknown' });
    const t = p.slice('/rest/v1/'.length);
    if (req.method !== 'GET') WRITES.push({ method: req.method, t, q: u.search, body });
    const eq = (name) => { const v = sp.get(name); return v && v.indexOf('eq.') === 0 ? v.slice(3) : null; };
    const service = req.headers.apikey === SERVICE;
    const gt = (name) => { const v = sp.get(name) || ''; return v.indexOf('gt.') === 0 ? Date.parse(v.slice(3)) : NaN; };

    if (t === 'site_settings') { const k = eq('key'); return send(200, k && DB.pub[k] ? [{ data: DB.pub[k] }] : []); }
    if (t === 'rpc/may_monitor') return send(200, req.headers.authorization === 'Bearer OWNER-TOKEN');
    if (!service) return send(401, { message: 'the service key only' });
    if (t === 'site_settings_private') {
      if (req.method === 'GET') {
        const k = eq('key');
        if (k) return send(200, DB.priv[k] ? [{ data: DB.priv[k] }] : []);
        const m = /^in\.\((.*)\)$/.exec(sp.get('key') || '');
        if (m) return send(200, m[1].split(',').filter((x) => DB.priv[x]).map((x) => ({ key: x, data: DB.priv[x] })));
        return send(400, { message: 'which key?' });
      }
      if (req.method === 'POST' && body && body.key) { DB.priv[body.key] = body.data; return send(201); }
      return send(400, { message: 'not understood' });
    }
    if (t === 'job_health') {
      if (!DB.sql) return send(404, { code: 'PGRST205', message: 'Could not find the table public.job_health' });
      return send(200, DB.health);
    }
    if (t === 'rpc/job_note') {
      DB.noteCalls++;
      if (!DB.sql) return send(404, { code: 'PGRST202', message: 'Could not find the function public.job_note' });
      DB.notes.push(body); return send(204);
    }
    if (t === 'job_runs') {
      const after = gt('at'), r = eq('result');
      return send(200, DB.runs.filter((x) => (!r || x.result === r) && (!isFinite(after) || Date.parse(x.at) > after)).map((x) => ({ id: x.id })));
    }
    if (t === 'payment_webhooks') {
      const after = gt('at'), o = eq('outcome');
      return send(200, DB.webhooks.filter((x) => (!o || x.outcome === o) && (!isFinite(after) || Date.parse(x.at) > after)).map((x) => ({ id: x.id })));
    }
    if (t === 'backup_runs') return send(200, DB.backups.slice().sort((a, b) => Date.parse(b.at) - Date.parse(a.at)));
    if (t === 'rpc/monitor_slow') return send(200, DB.slow);
    if (t === 'rpc/monitor_incidents') { DB.incidentsAsked = body; return send(200, DB.incidents); }
    if (t === 'rpc/monitor_sync') { const r = sync(body && body.p_problems, body && body.p_quiet_minutes); return r.error ? send(400, { message: r.error }) : send(200, r); }
    if (t === 'rpc/monitor_sent') {
      let n = 0;
      DB.alerts.forEach((a) => { if (!a.resolved_at && (body.p_ids || []).indexOf(a.id) > -1) { a.sent_at = iso(CLOCK); a.sent_how = body.p_how; n++; } });
      return send(200, n);
    }
    if (t === 'monitor_alerts') {
      const r = sp.get('resolved_at') || '';
      if (r === 'is.null') return send(200, DB.alerts.filter((a) => !a.resolved_at).sort((a, b) => Date.parse(a.first_at) - Date.parse(b.first_at)));
      const after = gt('resolved_at');
      if (isFinite(after)) return send(200, DB.alerts.filter((a) => a.resolved_at && Date.parse(a.resolved_at) > after));
      return send(400, { message: 'not understood' });
    }
    if (t === 'rpc/throttle') {
      const k = body.p_bucket + '|' + body.p_key;
      DB.throttle[k] = (DB.throttle[k] || 0) + 1;
      return DB.throttle[k] > body.p_max ? send(400, { code: 'P0429', message: 'Too many requests. Please wait a little.' }) : send(204);
    }
    if (t === 'admins') {
      if (eq('role') !== 'owner') return send(400, { message: 'owners only' });
      return send(200, DB.owners.map((o) => (sp.get('select') === 'id' ? { id: o.id } : { email: o.email })));
    }
    if (t === 'chat_push') {
      if (req.method === 'GET') { DB.personAsked.push(sp.get('person')); return send(200, DB.subs); }
      return send(204);
    }
    return send(404, { message: 'not in this stand-in: ' + t });
  });
});

/* What the phone's browser does with what arrives (RFC 8291). */
let hkdf, label;
function openPush(buf) {
  const salt = buf.subarray(0, 16);
  const idlen = buf.readUInt8(20);
  const asPublic = buf.subarray(21, 21 + idlen);
  const data = buf.subarray(21 + idlen);
  const shared = ua.computeSecret(asPublic);
  const ikm = hkdf(authSecret, shared, Buffer.concat([label('WebPush: info'), ua.getPublicKey(), asPublic]), 32);
  const cek = hkdf(salt, ikm, label('Content-Encoding: aes128gcm'), 16);
  const nonce = hkdf(salt, ikm, label('Content-Encoding: nonce'), 12);
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(data.subarray(data.length - 16));
  const plain = Buffer.concat([d.update(data.subarray(0, data.length - 16)), d.final()]);
  return JSON.parse(plain.subarray(0, plain.lastIndexOf(2)).toString('utf8'));
}

/* Every job, run a few minutes ago and working; the backups up to date. */
function healthy(now) {
  DB.health = ['product-pulse', 'pay-reconcile', 'order-progress', 'risk-watch', 'staff-watch', 'product-alerts', 'site-prune', 'monitor']
    .map((job) => ({ job, first_at: iso(now - 3 * DAY), last_at: iso(now - 4 * MIN), last_ok_at: iso(now - 4 * MIN), last_fail_at: null,
                     last_result: 'ok', last_detail: 'done', last_ms: 300, fails_in_row: 0, runs: 100, fails: 0 }));
  DB.backups = [{ at: iso(now - HOUR), kind: 'copy', ok: true, problems: [] }, { at: iso(now - 10 * DAY), kind: 'drill', ok: true, problems: [] }];
  DB.priv['pay-health'] = {};
  DB.priv['mail-health'] = { lastOkAt: iso(now - 2 * HOUR), failsInRow: 0, fails: 0 };
}
const job = (name) => DB.health.find((j) => j.job === name);
/* Every job but those named, run a few minutes before this run. */
function fresh(now, except) {
  DB.health.forEach((j) => { if ((except || []).indexOf(j.job) < 0) { j.last_at = iso(now - 4 * MIN); j.last_ok_at = j.last_at; } });
}
const keysIn = (text) => KEYS.filter((k) => String(text).indexOf(k) > -1);

(async () => {
  await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  BASE = 'http://127.0.0.1:' + server.address().port;
  Object.assign(process.env, {
    WEB_SUPABASE_URL: BASE, WEB_SUPABASE_ANON_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE, URL: 'https://shop.test',
    LENCO_SECRET_KEY_TEST: LENCO_TEST, LENCO_API_BASE_TEST: BASE + '/lenco',
    FLW_SECRET_KEY_TEST: FLW_TEST, FLW_API_BASE: BASE + '/flw',
  });
  ['SUPABASE_SECRET_KEY', 'LENCO_SECRET_KEY_LIVE', 'LENCO_API_BASE', 'FLW_SECRET_KEY_LIVE', 'VBP_DEPLOY_GATE'].forEach((k) => { delete process.env[k]; });
  /* Google's push service is answered by this test's own; nothing else
     leaves this computer. */
  const realFetch = globalThis.fetch;
  const PUSH = /^https:\/\/fcm\.googleapis\.com\/fcm\/send\//;
  globalThis.fetch = (url, opts) => {
    const s = String(url);
    if (PUSH.test(s)) return realFetch(BASE + '/push/' + s.replace(PUSH, ''), opts);
    if (!s.startsWith(BASE)) { OUT.push(s); return Promise.reject(new Error('this test lets nothing else out: ' + s)); }
    return realFetch(url, opts);
  };
  reset();

  const M = require(FN('_monitor.js'));
  const MON = require(FN('monitor.js'));
  const run = MON._internals.run;
  const CP = require(FN('chat-push.js'));
  ({ hkdf, label } = CP._internals);
  const MAIL = require(FN('_mail.js'));

  try {
    /* ================================================================ 1 */
    console.log('\n1. The rules');
    const T = Date.UTC(2026, 11, 3, 8, 0, 0);            // Thursday 3 December, 10:00 in Lusaka
    is(M.whenIn(T, TZ) === 'Thu 3 Dec, 10:00' && M.hourIn(T, TZ) === 10 && M.dayIn(T, TZ) === '2026-12-03',
       'times are said in Lusaka\'s (10:00 there is 08:00 by the world\'s clock)', M.whenIn(T, TZ));
    is(M.every(5) === '5 minutes' && M.every(60) === 'hour' && M.every(120) === '2 hours' && M.every(1440) === 'day',
       'how often a job runs, in words ("every hour", never "every 1 hours")', [5, 60, 120, 1440].map(M.every).join(' | '));
    const toml = fs.readFileSync(path.join(ROOT, 'netlify.toml'), 'utf8');
    const sched = {};
    toml.replace(/\[functions\."([a-z-]+)"\]\s*\n\s*schedule\s*=\s*"([^"]+)"/g, (x, name, cron) => { sched[name] = cron; return x; });
    const mins = (cron) => { const m = /^\*\/(\d+) \* \* \* \*$/.exec(cron); return m ? Number(m[1]) : (/^\d+ \d+ \* \* \*$/.test(cron) ? 1440 : NaN); };
    is(Object.keys(sched).sort().join() === Object.keys(M.JOBS).sort().join()
       && Object.keys(sched).every((k) => M.JOBS[k].every === mins(sched[k]) && M.JOBS[k].late >= 3 * Math.min(M.JOBS[k].every, 20)),
       'the monitor knows every scheduled job in netlify.toml, each at its own schedule, and late only after at least three missed runs (the nightly one, two hours)',
       J(sched));
    is(Object.keys(sched).every((k) => new RegExp('recorded\\(\'' + k + '\'').test(fs.readFileSync(FN(k + '.js'), 'utf8'))),
       'and every one of them records its runs through the wrapper');

    // Each job's state.
    let st = M.jobStates([], T);
    is(st.length === 8 && st.every((s) => s.state === 'not yet'), 'nothing recorded yet, the monitor not yet run: each job "not yet", none late');
    st = M.jobStates([{ job: 'monitor', first_at: iso(T - 2 * HOUR), last_at: iso(T - 5 * MIN), fails_in_row: 0 }], T);
    const stOf = (name) => st.find((s) => s.job === name).state;
    is(stOf('pay-reconcile') === 'late' && stOf('product-alerts') === 'late' && stOf('site-prune') === 'not yet' && stOf('monitor') === 'on time',
       'two hours after the monitor began: a job never seen is late once its lateness has passed (the nightly tidy-up not yet)', J(st.map((s) => s.job + ' ' + s.state)));
    const one = (row) => M.jobStates([Object.assign({ job: 'pay-reconcile', fails_in_row: 0 }, row)], T).find((s) => s.job === 'pay-reconcile');
    is(one({ last_at: iso(T - 44 * MIN) }).state === 'on time' && one({ last_at: iso(T - 46 * MIN) }).state === 'late',
       'the payment check-up (every 15 minutes): on time at 44 minutes, late at 46');
    is(one({ last_at: iso(T - 5 * MIN), fails_in_row: 2 }).state === 'failing', 'run on time but its last two failed: failing');
    const pulse = (m) => M.jobStates([{ job: 'product-pulse', last_at: iso(T - m * MIN), fails_in_row: 0 }], T).find((s) => s.job === 'product-pulse').state;
    const prune = (h) => M.jobStates([{ job: 'site-prune', last_at: iso(T - h * HOUR), fails_in_row: 0 }], T).find((s) => s.job === 'site-prune').state;
    is(pulse(19) === 'on time' && pulse(21) === 'late' && prune(25) === 'on time' && prune(27) === 'late',
       'the product pulse (every 5) late after 20 minutes; the nightly tidy-up late after 26 hours');

    // What is wrong with the jobs.
    const jp = (rows) => M.jobProblems(M.jobStates(rows, T), TZ);
    let pr = jp([{ job: 'pay-reconcile', last_at: '2026-12-03T07:00:00Z', fails_in_row: 0 }]);
    is(pr.length === 1 && pr[0].key === 'job-late:pay-reconcile' && pr[0].level === 'critical'
       && pr[0].title === 'The payment check-up has not run since Thu 3 Dec, 09:00' && /every 15 minutes/.test(pr[0].detail),
       'a late job: critical, with when it last ran (in Lusaka) and how often it should', J(pr));
    pr = jp([{ job: 'risk-watch', last_at: iso(T - 5 * MIN), fails_in_row: 1, last_detail: 'the database did not answer' }]);
    is(pr.length === 1 && pr[0].level === 'warning' && pr[0].title === 'The fraud check\'s watch failed on its last run' && pr[0].detail === 'the database did not answer',
       'one failed run: a warning, with the reason', J(pr));
    pr = jp([{ job: 'risk-watch', last_at: iso(T - 5 * MIN), fails_in_row: 2 }]);
    is(pr[0].level === 'warning' && /failed 2 times in a row/.test(pr[0].title), 'two in a row: still a warning');
    pr = jp([{ job: 'risk-watch', last_at: iso(T - 5 * MIN), fails_in_row: 3, last_detail: 'x' }]);
    is(pr.length === 1 && pr[0].level === 'critical' && pr[0].key === 'job-failing:risk-watch' && /failed 3 times in a row/.test(pr[0].title),
       'three in a row: critical (the brief\'s "failing three times")', J(pr));
    pr = jp([{ job: 'pay-reconcile', last_at: iso(T - 5 * MIN), fails_in_row: 3, last_detail: 'Lenco did not answer in time' }]);
    is(pr[0].key === 'job-failing:pay-reconcile' && pr[0].level === 'critical' && /The payment check-up has failed 3 times in a row/.test(pr[0].title)
       && /not confirmed until the check-up works again/.test(pr[0].detail), 'the payment check-up failing: says what it means for payments', J(pr));
    pr = jp([{ job: 'product-pulse', last_at: iso(T - 2 * MIN), fails_in_row: 4, last_detail: 'the platform did not answer (502)' }]);
    is(pr.length === 1 && pr[0].key === 'platform-link' && pr[0].level === 'critical' && pr[0].title === 'The link to the platform is broken'
       && /4 times in a row/.test(pr[0].detail) && /the shop itself still works/.test(pr[0].detail),
       'the product pulse failing to read the platform three times or more: "the link to the platform is broken"', J(pr));
    pr = jp([{ job: 'pay-reconcile', last_at: iso(T - 60 * MIN), fails_in_row: 2 }]);
    is(pr.length === 1 && pr[0].key === 'job-late:pay-reconcile', 'late and failing a little: one alert (late), not two');
    pr = jp([{ job: 'monitor', first_at: iso(T - DAY), last_at: iso(T - 5 * HOUR), fails_in_row: 9 }].concat(
      Object.keys(M.JOBS).filter((k) => k !== 'monitor').map((k) => ({ job: k, last_at: iso(T - MIN), fails_in_row: 0 }))));
    is(pr.length === 0, 'the monitor never reports itself (it cannot when it has stopped): the outside monitor and the health check do', J(pr));

    // The gateways, as the site measured them.
    const hist = (pairs) => pairs.map(([ago, c]) => ({ at: T - ago, c }));
    let gp = M.gatewayProblems({ now: T, history: hist([[2 * HOUR, { lencoRefused: 10 }], [50 * MIN, { lencoRefused: 10 }], [0, { lencoRefused: 14 }]]),
      payHealth: { lencoLastRefusedAt: iso(T - 5 * MIN), lencoLastWebhookAt: iso(T - 3 * HOUR) } }, TZ);
    is(gp.length === 1 && gp[0].key === 'lenco-refused' && gp[0].level === 'critical' && /^4 calls to Lenco's webhook in the last hour/.test(gp[0].detail)
       && /put the new one in Netlify and deploy/.test(gp[0].detail),
       'Lenco\'s webhook: four refused in the hour and none signed by Lenco since: critical, with what to do', J(gp));
    gp = M.gatewayProblems({ now: T, history: hist([[2 * HOUR, { lencoRefused: 10 }], [0, { lencoRefused: 14 }]]),
      payHealth: { lencoLastRefusedAt: iso(T - 5 * MIN), lencoLastWebhookAt: iso(T - 2 * MIN) } }, TZ);
    is(gp.length === 1 && gp[0].level === 'warning' && /still arrive/.test(gp[0].detail), 'but Lenco\'s own still arriving since: a warning (somebody else knocking)', J(gp));
    gp = M.gatewayProblems({ now: T, history: hist([[2 * HOUR, { lencoRefused: 10 }], [0, { lencoRefused: 12 }]]),
      payHealth: { lencoLastRefusedAt: iso(T - 5 * MIN), lencoLastWebhookAt: iso(T - 3 * HOUR) } }, TZ);
    is(gp.length === 1 && gp[0].level === 'warning', 'two in the hour: a warning');
    gp = M.gatewayProblems({ now: T, history: hist([[3 * HOUR, { lencoRefused: 10 }], [0, { lencoRefused: 14 }]]),
      payHealth: { lencoLastRefusedAt: iso(T - 70 * MIN), lencoLastWebhookAt: iso(T - 3 * HOUR) } }, TZ);
    is(gp.length === 0, 'the last refused more than an hour ago: nothing', J(gp));
    gp = M.gatewayProblems({ now: T, history: hist([[2 * HOUR, { flwRefusals: 0 }], [0, { flwRefusals: 2 }]]),
      payHealth: { lastRefusedAt: iso(T - 3 * MIN), lastWebhookAt: iso(T - 5 * HOUR) } }, TZ);
    is(gp.length === 1 && gp[0].key === 'flw-refused' && gp[0].level === 'critical' && /FLW_WEBHOOK_HASH/.test(gp[0].detail),
       'Flutterwave\'s wrong secret hash in two quarter-hours of the last hour, none right since: critical, naming the setting', J(gp));
    gp = M.gatewayProblems({ now: T, history: hist([[2 * HOUR, { flwRefusals: 0 }], [0, { flwRefusals: 1 }]]),
      payHealth: { lastRefusedAt: iso(T - 3 * MIN), lastWebhookAt: iso(T - 5 * HOUR) } }, TZ);
    is(gp.length === 1 && gp[0].level === 'warning' && /refused and nothing changed/.test(gp[0].detail), 'once: a warning');
    gp = M.gatewayProblems({ now: T, history: [], payHealth: {}, noticeErrors: 3 }, TZ);
    const gp1 = M.gatewayProblems({ now: T, history: [], payHealth: {}, noticeErrors: 1 }, TZ);
    is(gp.length === 1 && gp[0].key === 'lenco-notices-failing' && gp[0].level === 'critical' && gp1[0].level === 'warning'
       && /none is lost/.test(gp[0].detail), 'Lenco\'s signed notices failing: three in the hour critical, one a warning; none is lost', J(gp.concat(gp1)));
    gp = M.gatewayProblems({ now: T, history: [], payHealth: { lencoLastErrorAt: iso(T - 20 * MIN), lencoLastError: 'Lenco answered 500: Internal error' } }, TZ);
    is(gp.length === 1 && gp[0].key === 'lenco-error' && gp[0].level === 'warning' && /Lenco answered 500/.test(gp[0].detail), 'an error from Lenco in the last hour: a warning, in its words');

    // The gateways, as each answered when asked.
    const probe = (g, p) => M.gatewayProblems({ now: T, history: [], payHealth: {}, probes: { [g]: Object.assign({ at: iso(T - 2 * MIN), mode: 'live' }, p) } }, TZ);
    gp = probe('lenco', { answer: 'refused' });
    is(gp.length === 1 && gp[0].key === 'lenco-key-refused' && gp[0].level === 'critical' && /cannot pay through Lenco/.test(gp[0].detail),
       'Lenco refused the shop\'s key: critical (customers cannot pay through it)', J(gp));
    gp = probe('flutterwave', { answer: 'unreachable', misses: 1 });
    const gp2 = probe('flutterwave', { answer: 'unreachable', misses: 2 });
    is(gp[0].key === 'flutterwave-not-answering' && gp[0].level === 'warning' && gp2[0].level === 'critical' && /2 hourly checks in a row/.test(gp2[0].detail),
       'a gateway not answering: once a warning, two hours running critical', J(gp.concat(gp2)));
    gp = probe('flutterwave', { answer: 'unclear', misses: 1 });
    is(/gave an answer the website could not read/.test(gp[0].title), 'an answer it could not read is said as that');
    gp = probe('lenco', { answer: 'missing' });
    is(gp[0].key === 'lenco-no-key' && gp[0].level === 'warning' && /switched on, but its live key is not in Netlify/.test(gp[0].title),
       'switched on without its key in Netlify: a warning, saying which mode', J(gp));
    is(probe('lenco', { answer: 'accepted' }).length === 0, 'its key accepted: nothing');

    // Email.
    let mp = M.mailProblems({ now: T, mailHealth: { failsInRow: 2, lastFailAt: iso(T - 3 * HOUR), lastError: 'the mail server refused the username or password' } }, TZ);
    is(mp.length === 1 && mp[0].key === 'email-failing' && mp[0].level === 'critical' && /refused the username or password/.test(mp[0].detail)
       && /Send a test email/.test(mp[0].detail), 'two emails in a row failed (within a day): critical, with the reason and what to do', J(mp));
    mp = M.mailProblems({ now: T, mailHealth: { failsInRow: 1, lastFailAt: iso(T - 20 * MIN), lastError: 'x' } }, TZ);
    const mp2 = M.mailProblems({ now: T, mailHealth: { failsInRow: 1, lastFailAt: iso(T - 2 * HOUR), lastError: 'x' } }, TZ);
    is(mp.length === 1 && mp[0].level === 'warning' && mp2.length === 0, 'one failed in the last hour: a warning; two hours ago, nothing');
    mp = M.mailProblems({ now: T, mailHealth: {}, mailReady: false, byEmail: true }, TZ);
    mp2.push.apply(mp2, M.mailProblems({ now: T, mailHealth: {}, mailReady: false, byEmail: false }, TZ));
    is(mp.length === 1 && mp[0].key === 'email-not-set-up' && mp2.length === 0,
       'alerts by email while email is not set up: a warning (and none while they go only to the phone)', J(mp));

    // Errors climbing.
    const errHist = (perHour, last) => {
      const h = []; let n = 0;
      for (let i = 24; i >= 1; i--) { h.push({ at: T - i * HOUR, c: { errors: n } }); n += perHour; }
      h.push({ at: T, c: { errors: n - perHour + last } });
      return h;
    };
    let ep = M.errorProblems({ now: T, history: errHist(1, 6) });
    is(ep.length === 1 && ep[0].key === 'errors-climbing' && ep[0].level === 'critical' && /^6 in the last hour/.test(ep[0].detail),
       'six errors in the hour against about one an hour before: "errors are climbing", critical', J(ep));
    is(M.errorProblems({ now: T, history: errHist(3, 6) }).length === 0, 'six against three an hour usually: not three times the usual, nothing');
    is(M.errorProblems({ now: T, history: errHist(0, 4) }).length === 0, 'four in an hour, from nothing: under five, nothing');

    // The backups and the drill.
    const bp = (copy, drill) => M.backupProblems({ now: T, lastCopy: copy, lastDrill: drill }, TZ);
    is(bp(null, null).length === 0, 'before the backups are set up: nothing at all');
    is(bp({ at: iso(T - HOUR), ok: true }, { at: iso(T - 10 * DAY) }).length === 0, 'a good copy an hour ago and a drill ten days ago: nothing');
    let b = bp({ at: iso(T - HOUR), ok: false, problems: ['the copy did not open with the key'] }, { at: iso(T - 10 * DAY) });
    is(b.length === 1 && b[0].key === 'backup-failed' && b[0].level === 'critical' && /did not open with the key/.test(b[0].detail),
       'the last copy did not check out: critical, with its first problem', J(b));
    b = bp({ at: iso(T - 6 * HOUR), ok: true }, { at: iso(T - 10 * DAY) });
    is(b.length === 1 && b[0].key === 'backup-late' && b[0].level === 'critical' && /GitHub may have paused the schedule/.test(b[0].detail),
       'no copy for six hours: critical, with the likely reason', J(b));
    b = bp({ at: iso(T - HOUR), ok: true }, null).concat(bp({ at: iso(T - HOUR), ok: true }, { at: iso(T - 100 * DAY) }));
    is(b.length === 2 && b.every((x) => x.key === 'drill-due' && x.level === 'warning') && /There has not been one yet/.test(b[0].detail),
       'no drill yet, or none for three months: a warning', J(b));

    // Slow requests.
    is(M.slowProblems({ slow: { available: false } }).length === 0 && M.slowProblems({ slow: null }).length === 0, 'no statistics: nothing');
    let sl = M.slowProblems({ slow: { available: true, slowest: [{ query: 'q1', calls: 40, mean_ms: 1500.4 }, { query: 'q2', calls: 9, mean_ms: 300 }] } });
    is(sl.length === 1 && sl[0].level === 'warning' && sl[0].title === '1 kind of database request takes over a second on average'
       && /1500 ms on average over 40 calls/.test(sl[0].detail), 'one kind of request over a second on average: a warning', J(sl));
    sl = M.slowProblems({ slow: { available: true, slowest: [{ calls: 6, mean_ms: 2000 }, { calls: 7, mean_ms: 1000 }] } });
    is(sl[0].title === '2 kinds of database request take over a second on average', 'two: said as two', sl[0] && sl[0].title);

    // The alerts' settings.
    let s = M.settingsFrom(null);
    is(s.send === false && s.email === true && s.phone === true && s.to.length === 0 && s.summary === true && s.quietHours === 6,
       'nothing set: alerts off, by email and phone once on, to the owner, the summary on, six hours\' quiet', J(s));
    s = M.settingsFrom({ send: 'true', to: 'a@shop.test, not-an-address; b@shop.test c@x.test d@x.test e@x.test f@x.test', quietHours: 49 });
    is(s.send === false && s.to.join() === 'a@shop.test,b@shop.test,c@x.test,d@x.test,e@x.test' && s.quietHours === 6,
       'only a real tick switches them on; addresses checked, at most five; a quiet time outside 1 to 48 hours is six', J(s));
    s = M.settingsFrom({ send: true, email: false, phone: true, summary: false, quietHours: 12 });
    is(s.send && !s.email && s.phone && !s.summary && s.quietHours === 12, 'and each choice is kept as made', J(s));

    // One message for the alerts due.
    let c = await M.compose([{ title: 'The payment check-up has not run since Thu 3 Dec, 09:00', detail: 'It runs every 15 minutes.', first_at: iso(T - HOUR) }], TZ, 'https://shop.test');
    is(c.subject === 'Alert: The payment check-up has not run since Thu 3 Dec, 09:00 ({shop})' && c.lines.some((l) => /since Thu 3 Dec, 09:00\)\nIt runs every 15 minutes\./.test(l))
       && c.lines.indexOf('Admin > Infrastructure Health: https://shop.test/admin.html#/health') > -1
       && c.push.title === 'Alert: The payment check-up has not run since Thu 3 Dec, 09:00' && c.push.body === 'It runs every 15 minutes.'
       && c.push.url === '/admin.html#/health' && c.push.tag === 'monitor',
       'one alert: its title as the subject and on the phone, what to do in the email, and the page to open', J(c));
    c = await M.compose(Array.from({ length: 12 }, (x, i) => ({ title: 'Problem ' + (i + 1), detail: 'd' })), TZ, 'https://shop.test');
    is(c.subject === 'Alert: 12 problems at the shop ({shop})' && c.lines[0] === 'The shop\'s monitor found 12 problems.'
       && c.lines.filter((l) => /^Problem \d+/.test(l)).length === 10 && c.lines.indexOf('And 2 more, listed on the page below.') > -1
       && c.push.title === 'Alert: 12 problems at the shop' && /^Problem 1; Problem 2/.test(c.push.body),
       'several: one message ("12 problems at the shop"), the first ten listed and the rest counted', J(c.lines.slice(0, 2)) + ' ' + c.subject);

    /* ================================================================ 2 */
    console.log('\n2. Every scheduled job records each run');
    const v = M.verdict;
    is(J(v({ statusCode: 200, body: J({ checked: 3, confirmed: 1 }) })) === J({ result: 'ok', detail: 'checked 3, confirmed 1' }),
       'a run that worked: "ok", with what it did, from its own answer');
    is(J(v({ statusCode: 500, body: J({ error: 'The database did not answer.' }) })) === J({ result: 'failed', detail: 'The database did not answer.' })
       && v(null, new Error('boom')).result === 'failed' && v({ statusCode: 200, body: J({ fault: 'half done' }) }).result === 'failed',
       'one that answered an error, stopped with one, or says it failed: "failed", with the reason');
    is(v({ statusCode: 200, body: J({ skipped: 'ran less than 5 minutes ago' }) }) === null,
       'one its gap turned away did nothing, and is not a run at all');
    is(v({ statusCode: 200, body: J({ skipped: 'supabase-order-progress.sql has not been run yet' }) }).detail === 'nothing to do: supabase-order-progress.sql has not been run yet',
       'one with nothing to do is a run that worked, saying so');
    reset(); M._reset();
    const wrapped = M.recorded('risk-watch', async () => ({ statusCode: 200, body: J({ checked: 2 }) }));
    const got = await wrapped({}, {});
    is(got.statusCode === 200 && JSON.parse(got.body).checked === 2 && DB.notes.length === 1 && DB.notes[0].p_job === 'risk-watch'
       && DB.notes[0].p_result === 'ok' && DB.notes[0].p_detail === 'checked 2' && Number.isInteger(DB.notes[0].p_ms) && DB.notes[0].p_ms >= 0,
       'the wrapper hands back the job\'s own answer unchanged, and notes the run: job, result, what it did, how long', J(DB.notes));
    let thrown = null;
    try { await M.recorded('risk-watch', async () => { throw new Error('the platform did not answer'); })({}, {}); } catch (e) { thrown = e; }
    is(thrown && thrown.message === 'the platform did not answer' && DB.notes[1].p_result === 'failed' && DB.notes[1].p_detail === 'the platform did not answer',
       'a job that stops with an error: noted as failed with its reason, and the error goes on as before', J(DB.notes[1]));
    await M.recorded('risk-watch', async () => ({ statusCode: 200, body: J({ skipped: 'ran less than 5 minutes ago' }) }))({}, {});
    is(DB.notes.length === 2, 'a run turned away by its gap: not noted');
    let threw = false; try { M.recorded('no-such-job', async () => ({})); } catch (e) { threw = /No timing is set/.test(e.message); }
    is(threw, 'a job the monitor has no timing for cannot be wrapped: found when the file loads, not at three in the morning');
    DB.sql = false; DB.noteCalls = 0;
    const r1 = await M.recorded('staff-watch', async () => ({ statusCode: 200, body: J({ checked: 0 }) }))({}, {});
    await M.recorded('staff-watch', async () => ({ statusCode: 200, body: J({ checked: 0 }) }))({}, {});
    is(r1.statusCode === 200 && DB.noteCalls === 1, 'before supabase-monitor.sql: the job runs exactly as before, and job_note is asked once, not every run', 'asked ' + DB.noteCalls);
    M._reset(); DB.sql = true;
    await M.recorded('staff-watch', async () => ({ statusCode: 200, body: J({ checked: 0 }) }))({}, {});
    is(DB.notes.length === 3, 'ten minutes later (here: at once, the wait cleared) it asks again, and the run is noted');
    const longDetail = 'x'.repeat(400) + ' ' + SERVICE;
    await M.recorded('staff-watch', async () => ({ statusCode: 500, body: J({ error: longDetail }) }))({}, {});
    is(DB.notes[3].p_detail.length === 200 && keysIn(DB.notes[3].p_detail).length === 0, 'a reason is cut to 200 letters before it is written', DB.notes[3].p_detail.length);
    delete process.env.SUPABASE_SERVICE_ROLE_KEY; DB.noteCalls = 0;
    await M.recorded('staff-watch', async () => ({ statusCode: 200, body: '{}' }))({}, {});
    process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE;
    is(DB.noteCalls === 0, 'without the service key nothing is asked');

    /* ================================================================ 3 */
    console.log('\n3. A run of the monitor');
    reset(); M._reset();
    const T0 = Date.UTC(2026, 11, 3, 2, 0, 0);          // 04:00 in Lusaka: before the daily summary's hour
    DB.sql = false;
    let out = await run(T0);
    is(out.skipped === 'supabase-monitor.sql has not been run yet' && WRITES.length === 0 && SMTP.seen.length === 0 && PUSHES.length === 0
       && LENCO.asked.length === 0 && FLW.asked.length === 0,
       'before supabase-monitor.sql: one read, and it stops; nothing written, sent or asked', J(out));
    DB.sql = true;

    // Watching: every job well, the gateways answering.
    healthy(T0); CLOCK = T0;
    out = await run(T0);
    const state1 = DB.priv['monitor-state'] || {};
    is(out.checked === 'nothing found' && out.sent === 0 && !out.notSent && DB.alerts.length === 0,
       'everything well: nothing found, nothing sent', J(out));
    is(LENCO.asked.length === 1 && FLW.asked.length === 1 && state1.probes && state1.probes.lenco.answer === 'accepted'
       && state1.probes.flutterwave.answer === 'accepted' && state1.probes.lenco.mode === 'test',
       'both gateways (switched on) asked in the shop\'s mode, each accepting the shop\'s key', J(state1.probes));
    is(LENCO.asked[0].method === 'GET' && /^\/lenco\/collections\/status\/VB-CHECK-[0-9a-f]{10}$/.test(LENCO.asked[0].path)
       && LENCO.asked[0].auth === 'Bearer ' + LENCO_TEST && FLW.asked[0].method === 'GET'
       && /^\/flw\/transactions\/verify_by_reference\?tx_ref=VB-CHECK-[0-9a-f]{10}$/.test(FLW.asked[0].path) && FLW.asked[0].auth === 'Bearer ' + FLW_TEST,
       'the question: the status of a payment that does not exist (VB-CHECK-...), read only; nobody charged, nothing created', J(LENCO.asked.concat(FLW.asked)));
    is(LENCO.asked.concat(FLW.asked).every((a) => !a.apikey), 'the database\'s key never goes to a gateway');

    // A job stops. Alerts are off: it is recorded and shown, not sent.
    const T1 = T0 + 15 * MIN; CLOCK = T1;
    fresh(T1); job('pay-reconcile').last_at = iso(T1 - 50 * MIN);
    out = await run(T1);
    const late = DB.alerts.find((a) => a.key === 'job-late:pay-reconcile');
    is(out.critical === 1 && late && !late.resolved_at && !late.sent_at, 'the payment check-up late: recorded as a critical problem', J(out));
    is(out.notSent === 'alerts are switched off (Admin > Infrastructure Health)' && SMTP.seen.length === 0 && PUSHES.length === 0,
       'alerts switched off (as they start): nothing sent, and the run says why', J(out));
    is(LENCO.asked.length === 1 && FLW.asked.length === 1, 'fifteen minutes on, the gateways are not asked again (about once an hour)');

    // Switched on: sent at once, by email and to the phone.
    DB.priv.monitor = { send: true, summary: false };
    const T2 = T1 + 15 * MIN; CLOCK = T2;
    fresh(T2, ['pay-reconcile']);
    out = await run(T2);
    const mail1 = SMTP.seen[0];
    const since1 = M.whenIn(T1 - 50 * MIN, TZ);
    is(out.sent === 1 && SMTP.seen.length === 1 && rcpts(mail1).join() === OWNER.email
       && mailSubject(mail1) === 'Alert: The payment check-up has not run since ' + since1 + ' (Vaultique Boutique Point)',
       'switched on: an email to the owner at once, its subject the problem (' + since1 + ', Lusaka time)', mailSubject(mail1) + ' to ' + rcpts(mail1));
    const text1 = mailText(mail1);
    is(/The shop's monitor found a problem\./.test(text1) && /It runs every 15 minutes\./.test(text1)
       && /Admin > Infrastructure Health: https:\/\/shop\.test\/admin\.html#\/health/.test(text1) && /again after the quiet time/.test(text1),
       'the email: what is wrong, since when, where to look, and that it comes again while it lasts', text1.slice(0, 300));
    let push1 = null; try { push1 = openPush(PUSHES[0].body); } catch (e) { push1 = null; }
    is(PUSHES.length === 1 && PUSHES[0].path === '/push/owner-phone' && push1 && push1.title === 'Alert: The payment check-up has not run since ' + since1
       && /^It runs every 15 minutes\./.test(push1.body) && push1.url === '/admin.html#/health' && push1.tag === 'monitor',
       'and to the owner\'s phone, which opens it, with the phone\'s own key, to the same problem and the page', J(push1));
    is(PUSHES[0].headers.urgency === 'high', 'marked urgent, so a resting phone is woken now');
    is(late.sent_how === 'email and phone' && late.sent_at === iso(T2), 'marked sent: when, and by which ways', J(late));

    // Quiet: found again, not sent again.
    const T3 = T2 + 15 * MIN; CLOCK = T3;
    fresh(T3, ['pay-reconcile']);
    out = await run(T3);
    is(out.sent === 0 && !out.notSent && SMTP.seen.length === 1 && PUSHES.length === 1 && late.times === 3,
       'fifteen minutes later, still there: the same alert, not sent again within the quiet time', J(out));
    const sync3 = WRITES.filter((w) => w.t === 'rpc/monitor_sync').pop();
    is(sync3 && sync3.body.p_quiet_minutes === 360, 'the quiet time asked of the database: six hours, as set', J(sync3 && sync3.body.p_quiet_minutes));

    // After the quiet time: again.
    const T4 = T2 + 6 * HOUR + MIN; CLOCK = T4;
    healthy(T4); job('pay-reconcile').last_at = iso(T1 - 50 * MIN);
    out = await run(T4);
    is(out.sent === 1 && SMTP.seen.length === 2 && PUSHES.length === 2, 'still there six hours on: sent again, both ways', J(out));
    is(LENCO.asked.length === 2 && FLW.asked.length === 2, 'and the gateways were asked again, the hour being up');

    // Put right.
    const T5 = T4 + 15 * MIN; CLOCK = T5;
    fresh(T5);
    out = await run(T5);
    is(out.checked === 'nothing found' && late.resolved_at === iso(T5) && SMTP.seen.length === 2 && PUSHES.length === 2,
       'working again: the alert is marked put right, and nothing is sent for that (the daily summary says it)', J(out));

    // A warning: waits for the summary.
    const T6 = T5 + 15 * MIN; CLOCK = T6;
    fresh(T6);
    DB.priv['mail-health'] = { failsInRow: 1, fails: 1, lastFailAt: iso(T6 - 10 * MIN), lastError: 'the mail server could not be reached' };
    out = await run(T6);
    is(out.warnings === 1 && out.critical === 0 && out.sent === 0 && !out.notSent && SMTP.seen.length === 2 && PUSHES.length === 2
       && DB.alerts.some((a) => a.key === 'email-failing' && a.level === 'warning' && !a.resolved_at),
       'an email failed once: a warning, recorded and shown, sent with nothing', J(out));

    // A warning that becomes critical goes at once.
    const T7 = T6 + 15 * MIN; CLOCK = T7;
    fresh(T7);
    DB.priv['mail-health'] = { failsInRow: 2, fails: 2, lastFailAt: iso(T7 - 5 * MIN), lastError: 'the mail server could not be reached' };
    DB.subs = [phone(7, 'owner-phone')];
    out = await run(T7);
    const ef = DB.alerts.find((a) => a.key === 'email-failing' && !a.resolved_at);
    is(out.sent === 1 && ef.level === 'critical' && PUSHES.length === 3 && ef.sent_how, 'the second failure in a row makes it critical: sent at once', J(out) + ' ' + J(ef));

    // The quiet time as set.
    DB.priv.monitor = { send: true, summary: false, quietHours: 2 };
    const T8 = T7 + 15 * MIN; CLOCK = T8;
    fresh(T8);
    await run(T8);
    const sync8 = WRITES.filter((w) => w.t === 'rpc/monitor_sync').pop();
    is(sync8 && sync8.body.p_quiet_minutes === 120, 'a quiet time of two hours is two hours', J(sync8 && sync8.body.p_quiet_minutes));

    // The gateways: the shop's mode; switched off; refused; not answering.
    reset(); M._reset();
    const G0 = Date.UTC(2026, 11, 5, 1, 0, 0); CLOCK = G0; healthy(G0);
    DB.priv.monitor = { send: true, summary: false };
    DB.pub.payments.onlineMode = 'live';
    out = await run(G0);
    let probes = (DB.priv['monitor-state'] || {}).probes || {};
    is(probes.lenco.answer === 'missing' && probes.lenco.mode === 'live' && probes.flutterwave.answer === 'missing' && LENCO.asked.length === 0 && FLW.asked.length === 0
       && DB.alerts.filter((a) => /-no-key$/.test(a.key) && a.level === 'warning').length === 2 && out.sent === 0,
       'the shop in live mode without live keys: nothing is asked, and each gateway is a warning (customers are not offered it)', J(probes));
    DB.pub.payments = { onlineEnabled: true, onlineMode: 'test', onlineCard: true, onlineMobile: true, lencoEnabled: true, flwEnabled: false };
    LENCO.mode = 'refused';
    const G1 = G0 + 15 * MIN; CLOCK = G1;
    out = await run(G1);
    probes = (DB.priv['monitor-state'] || {}).probes || {};
    is(LENCO.asked.length === 1 && FLW.asked.length === 0 && !probes.flutterwave,
       'the mode changed: asked again at once; Flutterwave switched off: not asked, and forgotten', J(probes));
    is(DB.alerts.some((a) => a.key === 'lenco-key-refused' && a.level === 'critical' && a.sent_how) && out.sent === 1 && SMTP.seen.length === 1,
       'Lenco refused the shop\'s key: critical, sent at once', J(out));
    LENCO.mode = 'down';
    const G2 = G1 + 56 * MIN; CLOCK = G2; healthy(G2);
    out = await run(G2);
    probes = (DB.priv['monitor-state'] || {}).probes || {};
    is(probes.lenco.answer === 'unreachable' && probes.lenco.misses === 1
       && DB.alerts.some((a) => a.key === 'lenco-not-answering' && a.level === 'warning' && !a.resolved_at)
       && DB.alerts.find((a) => a.key === 'lenco-key-refused').resolved_at,
       'an hour on, Lenco does not answer: a warning (and its key is no longer said to be refused)', J(probes.lenco));
    const G3 = G2 + 56 * MIN; CLOCK = G3; healthy(G3);
    out = await run(G3);
    probes = (DB.priv['monitor-state'] || {}).probes || {};
    is(probes.lenco.misses === 2 && DB.alerts.some((a) => a.key === 'lenco-not-answering' && a.level === 'critical' && a.sent_how) && out.sent === 1,
       'not answering two hours running: critical, sent at once', J(probes.lenco));
    DB.pub.payments.onlineEnabled = false;
    const G4 = G3 + 56 * MIN; CLOCK = G4; healthy(G4);
    const askedBefore = LENCO.asked.length;
    await run(G4);
    is(LENCO.asked.length === askedBefore && Object.keys((DB.priv['monitor-state'] || {}).probes || {}).length === 0,
       'online payment switched off: no gateway is asked');

    // What the website measured, from one run to the next.
    reset(); M._reset();
    const W0 = Date.UTC(2026, 11, 6, 1, 0, 0); CLOCK = W0; healthy(W0);
    DB.priv.monitor = { send: true, summary: false };
    DB.priv['pay-health'] = { lencoRefused: 7, lencoLastWebhookAt: iso(W0 - 2 * HOUR) };
    await run(W0);
    const W1 = W0 + 15 * MIN; CLOCK = W1; fresh(W1);
    DB.priv['pay-health'] = { lencoRefused: 11, lencoLastRefusedAt: iso(W1 - 4 * MIN), lencoLastWebhookAt: iso(W0 - 2 * HOUR),
                              lastRefusedAt: iso(W1 - 6 * MIN), lastWebhookAt: iso(W0 - 5 * HOUR) };
    for (let i = 0; i < 6; i++) DB.runs.push({ id: 900 + i, result: 'failed', at: iso(W1 - (i + 1) * MIN) });
    out = await run(W1);
    const has = (k, lvl) => DB.alerts.some((a) => a.key === k && a.level === lvl && !a.resolved_at);
    is(has('lenco-refused', 'critical') && /^4 calls to Lenco's webhook/.test(DB.alerts.find((a) => a.key === 'lenco-refused').detail),
       'four calls to Lenco\'s webhook refused since the last run (the record counts them): critical', J(DB.alerts.map((a) => a.key + ' ' + a.level)));
    is(has('flw-refused', 'warning'), 'Flutterwave\'s wrong hash, a quarter-hour with one: a warning (the first run only starts the count)');
    is(has('errors-climbing', 'critical') && (DB.priv['monitor-state'] || {}).errorsTotal === 6,
       'six failed runs since the last run, from none: errors climbing, critical', J((DB.priv['monitor-state'] || {}).errorsTotal));
    const W2 = W1 + 15 * MIN; CLOCK = W2; fresh(W2);
    DB.priv['pay-health'] = Object.assign({}, DB.priv['pay-health'], { lastRefusedAt: iso(W2 - 2 * MIN) });
    await run(W2);
    is(has('flw-refused', 'critical'), 'a second quarter-hour with the wrong hash, none right since: critical (D13\'s record, as Lenco\'s)');
    DB.backups = [{ at: iso(W2 - 6 * HOUR), kind: 'copy', ok: true, problems: [] }];
    DB.slow = { available: true, slowest: [{ query: 'select ...', calls: 50, mean_ms: 1800, total_ms: 90000 }] };
    const W3 = W2 + 15 * MIN; CLOCK = W3;
    DB.health.forEach((j) => { j.last_at = iso(W3 - 2 * MIN); });
    await run(W3);
    is(has('backup-late', 'critical') && has('drill-due', 'warning') && has('slow-requests', 'warning'),
       'a backup six hours old, no drill on record, a slow kind of request: each found in the run', J(DB.alerts.filter((a) => !a.resolved_at).map((a) => a.key)));

    // The daily summary.
    reset(); M._reset();
    DB.priv.monitor = { send: true };
    const S0 = Date.UTC(2026, 11, 7, 4, 30, 0); CLOCK = S0; healthy(S0);           // 06:30 in Lusaka
    DB.priv['mail-health'] = { failsInRow: 1, fails: 1, lastFailAt: iso(S0 - 10 * MIN), lastError: 'the mail server could not be reached' };
    DB.incidents = { days: 1, signinsNew: 1, riskHeld: 2, riskWaiting: 1, noticeErrors: 0 };
    out = await run(S0);
    is(out.summary === undefined && SMTP.seen.length === 0, 'at half past six in Lusaka: no summary yet', J(out));
    const S1 = S0 + 45 * MIN; CLOCK = S1; fresh(S1);                                 // 07:15
    DB.priv['mail-health'].lastFailAt = iso(S1 - 10 * MIN);
    out = await run(S1);
    const sum = SMTP.seen[0];
    const sumText = mailText(sum);
    is(out.summary === 'sent' && SMTP.seen.length === 1 && PUSHES.length === 0 && mailSubject(sum) === 'The shop\'s daily check, Mon 7 Dec (Vaultique Boutique Point)',
       'from seven in Lusaka: the daily summary, by email only (the phone is for what cannot wait)', mailSubject(sum) + ' ' + J(out));
    is(/Worth a look:\n• An email could not be sent: the mail server could not be reached/.test(sumText)
       && /Every scheduled job ran on time, and none failed\./.test(sumText) && /The last backup: .*checked by restoring it\./.test(sumText)
       && /Security, the last day: 1 sign-in to staff accounts from a new device or place; 2 payments held by the fraud check; 1 case waiting in Fraud & Risk\./.test(sumText)
       && /only when there is something to say/.test(sumText),
       'it says what is worth a look, the jobs, the last backup and the day\'s security counts', sumText.slice(0, 600));
    is(DB.incidentsAsked && DB.incidentsAsked.p_days === 1, 'the security counts asked for one day');
    const S2 = S1 + 45 * MIN; CLOCK = S2; fresh(S2);                                 // 08:00
    DB.priv['mail-health'].lastFailAt = iso(S2 - 10 * MIN);
    out = await run(S2);
    is(out.summary === undefined && SMTP.seen.length === 1, 'once a day: not again at eight', J(out));
    // Everything put right two days before the next morning, nothing since.
    DB.alerts.forEach((a) => { a.resolved_at = iso(S2 + DAY - 2 * DAY); });
    const S3 = S0 + DAY + 50 * MIN; CLOCK = S3;                                      // the next day, 07:20
    healthy(S3); DB.incidents = { days: 1 };
    out = await run(S3);
    is(out.summary === 'nothing to say' && SMTP.seen.length === 1, 'the next morning, nothing open, nothing put right, nothing failed: nothing sent', J(out));
    DB.priv.monitor = { send: true, summary: false };
    const S4 = S3 + DAY; CLOCK = S4; healthy(S4);
    DB.priv['mail-health'] = { failsInRow: 1, fails: 1, lastFailAt: iso(S4 - 10 * MIN), lastError: 'x' };
    const sentBefore = SMTP.seen.length;
    out = await run(S4);
    is(out.summary === undefined && SMTP.seen.length === sentBefore && out.warnings === 1, 'the summary switched off: none, whatever there is', J(out));

    // When neither way takes it.
    reset(); M._reset();
    DB.priv.monitor = { send: true, summary: false };
    const N0 = Date.UTC(2026, 11, 8, 1, 0, 0); CLOCK = N0; healthy(N0);
    DB.backups = [{ at: iso(N0 - HOUR), kind: 'copy', ok: false, problems: ['the copy did not open with the key'] }, { at: iso(N0 - DAY), kind: 'drill', ok: true }];
    SMTP.refuseLogin = true; DB.subs = [];
    out = await run(N0);
    const bf = DB.alerts.find((a) => a.key === 'backup-failed');
    is(out.sent === 0 && /^neither email nor the phone took it \(no device of the owner's has allowed notifications/.test(out.notSent) && bf && !bf.sent_at,
       'the mail server refuses and no phone has allowed notifications: the run says so, and the alert stays unsent', J(out));
    const mh = DB.priv['mail-health'] || {};
    is(mh.failsInRow === 1 && mh.lastError === 'the mail server refused the username or password' && !/internal-user-db-7/.test(J(mh)),
       'the email record says why, in the website\'s words, never the mail server\'s own', J(mh));
    SMTP.refuseLogin = false; DB.subs = [phone(7, 'owner-phone')];
    const N1 = N0 + 15 * MIN; CLOCK = N1; fresh(N1);
    out = await run(N1);
    is(out.sent === 1 && bf.sent_how === 'email and phone', 'the next run tries again, and it goes', J(out));

    // One way only, and other addresses.
    reset(); M._reset();
    const O0 = Date.UTC(2026, 11, 9, 1, 0, 0); CLOCK = O0; healthy(O0);
    job('order-progress').last_at = iso(O0 - 2 * HOUR);
    DB.priv.monitor = { send: true, summary: false, phone: false, to: 'ops@shop.test, not-an-address, second@shop.test' };
    out = await run(O0);
    is(out.sent === 1 && PUSHES.length === 0 && SMTP.seen.length === 1 && rcpts(SMTP.seen[0]).join() === 'ops@shop.test,second@shop.test'
       && DB.alerts[0].sent_how === 'email', 'by email only, to the addresses set (not the owner\'s): no push', rcpts(SMTP.seen[0]).join());
    reset(); M._reset();
    CLOCK = O0; healthy(O0); job('order-progress').last_at = iso(O0 - 2 * HOUR);
    DB.priv.monitor = { send: true, summary: false, email: false };
    out = await run(O0);
    is(out.sent === 1 && SMTP.seen.length === 0 && PUSHES.length === 1 && DB.alerts[0].sent_how === 'phone', 'to the phone only: no email', J(out));

    // Nothing in the shop changed; no key where it does not belong.
    const ALLOWED = /^(site_settings_private|rpc\/(monitor_sync|monitor_sent|monitor_slow|monitor_incidents|job_note|throttle)|chat_push)$/;
    const allWrites = WRITES.slice();
    is(allWrites.every((w) => ALLOWED.test(w.t)) && allWrites.filter((w) => w.t === 'site_settings_private').every((w) => /^(monitor-state|mail-health)$/.test(w.body.key))
       && allWrites.filter((w) => w.t === 'chat_push').every((w) => w.method === 'PATCH' && /^\{"last_ok_at":"[^"]+","fails":0\}$/.test(J(w.body))),
       'the monitor writes only its own record (its state, the alerts) and the email record; no order, payment, setting or job is touched',
       J(allWrites.filter((w) => !ALLOWED.test(w.t)).map((w) => w.method + ' ' + w.t)));
    is(LENCO.asked.concat(FLW.asked).every((a) => a.method === 'GET'), 'the gateways are only ever asked, never sent anything');
    is(OUT.length === 0, 'nothing went anywhere else', J(OUT));
    reset(); M._reset();
    const K0 = Date.UTC(2026, 11, 10, 5, 30, 0); CLOCK = K0; healthy(K0);          // 07:30: alerts and the summary
    DB.priv.monitor = { send: true };
    job('pay-reconcile').last_at = iso(K0 - 2 * HOUR);
    await run(K0);
    const everything = SMTP.seen.map((m) => m.body + rcpts(m).join()).join('\n') + PUSHES.map((p) => J(openPush(p.body))).join('\n')
      + J(DB.priv['monitor-state']) + J(DB.alerts);
    is(SMTP.seen.length === 2 && PUSHES.length === 1 && keysIn(everything).length === 0,
       'no key in any email, push, alert or the monitor\'s own record', keysIn(everything).join());

    // The handler, as Netlify calls it.
    reset(); M._reset(); healthy(Date.now()); CLOCK = Date.now();
    const h1 = await MON.handler({}, {});
    const h2 = await MON.handler({}, {});
    is(h1.statusCode === 200 && JSON.parse(h1.body).checked === 'nothing found' && JSON.parse(h2.body).skipped === 'ran less than 5 minutes ago',
       'Netlify\'s call: a run; called again within five minutes, turned away', h1.body + ' ' + h2.body);
    is(DB.notes.length === 1 && DB.notes[0].p_job === 'monitor' && DB.notes[0].p_result === 'ok',
       'its own run is noted like every other job\'s, and the one turned away is not', J(DB.notes));

    /* ================================================================ 4 */
    console.log('\n4. "Send a test alert"');
    reset();
    const TEST = require(FN('monitor-test.js'));
    const ask = (method, token, addr) => TEST.handler({ httpMethod: method, headers: Object.assign({ 'x-nf-client-connection-ip': addr || '203.0.113.95' },
      token ? { authorization: 'Bearer ' + token } : {}) }).then((r) => ({ code: r.statusCode, body: JSON.parse(r.body || '{}'), raw: r.body }));
    let r = await ask('GET', 'OWNER-TOKEN');
    is(r.code === 405, 'only by POST');
    r = await ask('POST', null);
    const r2 = await ask('POST', 'SOMEBODY-ELSE');
    is(r.code === 403 && r2.code === 403 && /Only the owner, or a role with Settings ticked/.test(r2.body.error) && SMTP.seen.length === 0 && PUSHES.length === 0,
       'nobody signed in, or somebody without Settings: refused, nothing sent', r2.raw);
    r = await ask('POST', 'OWNER-TOKEN');
    let tp = null; try { tp = openPush(PUSHES[0].body); } catch (e) { tp = null; }
    is(r.code === 200 && r.body.email === 'sent to 1 address' && r.body.phone === 'sent to 1 device' && r.body.alertsOn === false,
       'the owner: by email and to the phone, even with alerts not yet on (so both can be tried first)', r.raw);
    is(rcpts(SMTP.seen[0]).join() === OWNER.email && mailSubject(SMTP.seen[0]) === 'Test alert (Vaultique Boutique Point)'
       && /This is a test alert from the shop's monitor/.test(mailText(SMTP.seen[0])) && tp && tp.title === 'Test alert' && tp.tag === 'monitor-test',
       'the email and the phone both say it is a test', mailSubject(SMTP.seen[0]) + ' ' + J(tp));
    is(tp && tp.type === 'monitor', 'build 99: the test alert is the monitor\'s too, and opens the admin', tp && tp.type);
    is(!/@/.test(r.raw), 'the answer says how many, never an address');
    DB.priv.monitor = { to: 'ops@shop.test second@shop.test' };
    DB.subs = [];
    r = await ask('POST', 'OWNER-TOKEN', '203.0.113.96');
    is(r.body.email === 'sent to 2 addresses' && /^not sent: no device of the owner's has allowed notifications/.test(r.body.phone),
       'to the addresses set; no phone yet: says so, and how to allow one', r.raw);
    DB.pub.notifications = Object.assign({}, DB.pub.notifications, { emailEnabled: false });
    r = await ask('POST', 'OWNER-TOKEN', '203.0.113.97');
    is(r.body.email === 'not sent: the email could not be sent (the Email line on this page says why)', 'email not set up: says it was not sent', r.raw);
    DB.priv.monitor = { email: false, phone: false };
    r = await ask('POST', 'OWNER-TOKEN', '203.0.113.98');
    is(r.body.email === 'off' && r.body.phone === 'off', 'both ways switched off: neither is tried', r.raw);
    for (let i = 0; i < 4; i++) await ask('POST', 'OWNER-TOKEN', '203.0.113.99');
    const fifth = await ask('POST', 'OWNER-TOKEN', '203.0.113.99');
    const sixth = await ask('POST', 'OWNER-TOKEN', '203.0.113.99');
    is(fifth.code === 200 && sixth.code === 429 && /a lot of test alerts/.test(sixth.body.error), 'five an hour from one connection; the sixth is refused', sixth.raw);

    /* ================================================================ 5 */
    console.log('\n5. The email record, and the owner\'s phone');
    reset();
    const mhWrites = () => WRITES.filter((w) => w.t === 'site_settings_private' && w.body && w.body.key === 'mail-health').length;
    DB.priv['mail-health'] = { failsInRow: 2, fails: 2, lastFailAt: iso(Date.now() - HOUR), lastError: 'the mail server could not be reached' };
    let sent = await MAIL.shopMail(OWNER.email, 'One ({shop})', ['Hello.']);
    let rec = DB.priv['mail-health'];
    is(sent === true && rec.failsInRow === 0 && rec.fails === 2 && rec.lastOkAt && rec.lastError === 'the mail server could not be reached',
       'an email that goes after failures: the run of failures ends; the count of failures and the last reason are kept', J(rec));
    const w1 = mhWrites();
    await MAIL.shopMail(OWNER.email, 'Two ({shop})', ['Hello.']);
    is(mhWrites() === w1, 'another within the hour, all well: nothing written (the record changes only when something changes)');
    SMTP.refuseLogin = true;
    sent = await MAIL.shopMail(OWNER.email, 'Three ({shop})', ['Hello.']);
    rec = DB.priv['mail-health'];
    is(sent === false && rec.failsInRow === 1 && rec.fails === 3 && rec.lastError === 'the mail server refused the username or password' && rec.lastFailAt,
       'one that fails: counted, with the reason in the website\'s words', J(rec));
    SMTP.refuseLogin = false;
    is(MAIL.failureWords({ code: 'ECONNREFUSED' }) === 'the mail server could not be reached'
       && MAIL.failureWords({ code: 'CERT_HAS_EXPIRED' }) === 'a secure connection to the mail server could not be made'
       && MAIL.failureWords({ message: 'something new' }) === 'the mail server did not take it, and gave no reason the website knows',
       'each kind of failure has its own plain words');
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const before5 = WRITES.length;
    await MAIL.noteMail(false, 'x');
    process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE;
    is(WRITES.length === before5, 'without the service key the record is left alone, and the email is not held up by it');

    reset();
    let o = await CP.toOwners({ title: 'Alert: something', body: 'what', url: '/admin.html#/health', tag: 'monitor' });
    let op = null; try { op = openPush(PUSHES[0].body); } catch (e) { op = null; }
    is(o.sent === 1 && DB.personAsked[0] === 'in.(' + OWNER.id + ')' && op && op.title === 'Alert: something' && op.body === 'what'
       && op.url === '/admin.html#/health' && op.tag === 'monitor',
       'the owner\'s phone: only the owner\'s devices are asked for, and the push opens to what was sent', J(o) + ' ' + J(DB.personAsked));
    is(op && op.type === 'monitor', 'build 99: marked as the monitor\'s, the admin\'s side (sw.js)', op && op.type);
    DB.subs = [phone(8, 'gone-phone')];
    o = await CP.toOwners({ title: 't', body: 'b' });
    is(o.sent === 0 && o.dropped === 1 && o.why === 'the push service did not take it', 'a phone that has gone (410): dropped, and said', J(o));
    DB.subs = [];
    o = await CP.toOwners({ title: 't' });
    is(o.sent === 0 && /^no device of the owner's has allowed notifications/.test(o.why), 'no phone allowed yet: said, with how', J(o));
    DB.owners = [];
    o = await CP.toOwners({ title: 't' });
    is(o.sent === 0 && o.why === 'no owner is recorded', 'no owner recorded: said', J(o));
    delete DB.priv.chat_push;
    o = await CP.toOwners({ title: 't' });
    is(o.sent === 0 && /^phone notifications are not set up yet/.test(o.why), 'the phone keys not made yet: said', J(o));
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    o = await CP.toOwners({ title: 't' });
    process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE;
    is(o.sent === 0 && o.why === 'the website is not set up (no service key)', 'no service key: said', J(o));
  } finally {
    server.close(); smtp.close();
  }
  console.log(failures ? '\n  ✗ ' + failures + ' of ' + checks + ' checks FAILED' : '\n  the monitor: all ' + checks + ' checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.log('  ✗ the test itself failed: ' + (e && e.stack || e)); process.exit(1); });
