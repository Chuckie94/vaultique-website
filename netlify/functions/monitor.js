/* =====================================================================
   Vaultique Boutique Point — the monitor                     (build 95)
   ---------------------------------------------------------------------
   Every fifteen minutes (netlify.toml). Reads what the shop already
   keeps, decides what is wrong (_monitor.js, the rules), and tells:

     * every scheduled job: run on time? failing?
     * the payment gateways, as the site measured them (Lenco's unsigned
       calls, Flutterwave's wrong hash, notices that failed, errors) and
       as each answers when asked: about once an hour, with the shop's
       own key, the status of a reference that does not exist. Nobody is
       charged and nothing is created: the same question as Settings >
       Payments > "Test the keys". Only a gateway that is switched on,
       only in the mode the shop is in.
     * the platform link (the product pulse)
     * email
     * errors climbing
     * the backups and the drill (build 92's record)
     * the slowest kinds of database request

   What it found is kept in monitor_alerts (supabase-monitor.sql), one
   line per problem while it lasts. A critical one is sent at once, by
   email and to the owner's phone, and again after the quiet time (six
   hours) while it lasts; the warnings wait for the daily summary, sent
   once a day from seven in the morning, only when there is something to
   say.

   OFF UNTIL SWITCHED ON. Until the owner ticks "Send alerts" in Admin >
   Infrastructure Health, it watches: it records and shows everything,
   and sends nothing.

   IT CHANGES NOTHING in the shop: no order, payment, setting or job.
   Before supabase-monitor.sql has been run it reads once and stops.
   ===================================================================== */
'use strict';
const P = require('./_pay');
const M = require('./_monitor');

const enc = encodeURIComponent;
const HOUR = 3600000;

async function readPrivate(key) {
  const got = await P.svc('GET', 'site_settings_private?key=eq.' + enc(key) + '&select=data');
  return (got && got[0] && got[0].data) || {};
}
async function savePrivate(key, data) {
  await P.svc('POST', 'site_settings_private', { key, data, updated_at: new Date().toISOString() },
    'resolution=merge-duplicates,return=minimal');
}
const quiet = (p) => p.catch(() => null);
/* A question to a gateway gets eight seconds: a run must end well inside
   Netlify's thirty, and a gateway that does not answer in eight has not
   answered. */
function timed(p, ms) {
  let t;
  return Promise.race([p, new Promise((resolve, reject) => { t = setTimeout(() => reject(new Error('no answer in time')), ms); })])
    .finally(() => clearTimeout(t));
}

/* ---- each gateway, asked about once an hour ---------------------------- */
async function probeAll(state, now) {
  const probes = Object.assign({}, state.probes || {});
  let s = null;
  try { s = await P.shopSettings(); } catch (e) { s = null; }
  if (!s || !P.onlineOn(s)) return { probes: {}, mode: null };
  const mode = s.pay.onlineMode === 'live' ? 'live' : 'test';
  const L = require('./_lenco');
  const want = {
    lenco: s.pay.lencoEnabled === true,
    flutterwave: s.pay.flwEnabled === true,
  };
  for (const g of Object.keys(want)) {
    if (!want[g]) { delete probes[g]; continue; }
    const last = probes[g];
    if (last && last.mode === mode && M.within(last.at, M.RULES.probeEveryMinutes * 60000, now)) continue;
    const t0 = Date.now();
    let answer;
    try {
      if (g === 'lenco') answer = await timed(L.keyCheck(mode), 8000);
      else if (!P.flwKey(mode)) answer = 'missing';
      else {
        const r = await timed(P.flw(mode, 'GET', '/transactions/verify_by_reference?tx_ref=' +
          enc('VB-CHECK-' + require('crypto').randomBytes(5).toString('hex'))), 8000);
        answer = (r.status === 401 || r.status === 403) ? 'refused' : (r.data ? 'accepted' : 'unclear');
      }
    } catch (e) { answer = 'unreachable'; }
    const bad = answer === 'unreachable' || answer === 'unclear';
    probes[g] = { at: new Date(now).toISOString(), mode, answer, ms: Date.now() - t0,
                  misses: bad ? (last && last.mode === mode && (last.answer === 'unreachable' || last.answer === 'unclear') ? (Number(last.misses) || 1) + 1 : 1) : 0 };
  }
  return { probes, mode };
}

/* ---- the daily summary ----------------------------------------------------- */
async function summaryLines(o) {
  const lines = [];
  const open = o.open || [];
  const crit = open.filter((a) => a.level === 'critical');
  const warn = open.filter((a) => a.level === 'warning');
  if (crit.length) lines.push('Problems now:\n' + crit.map((a) => '• ' + a.title + ' (since ' + M.whenIn(a.first_at, o.tz) + ')').join('\n'));
  if (warn.length) lines.push('Worth a look:\n' + warn.map((a) => '• ' + a.title + (a.detail ? ': ' + a.detail : '')).join('\n'));
  if ((o.cleared || []).length) {
    lines.push('Put right in the last day:\n' + o.cleared.map((a) => '• ' + a.title + ', cleared ' + M.whenIn(a.resolved_at, o.tz)).join('\n'));
  }
  if (o.failedRuns > 0) lines.push(o.failedRuns + ' run' + (o.failedRuns === 1 ? '' : 's') + ' of the scheduled jobs failed in the last day.');
  const late = (o.states || []).filter((s) => s.state === 'late' && s.job !== 'monitor');
  if (!late.length && !o.failedRuns) lines.push('Every scheduled job ran on time, and none failed.');
  if (o.lastCopy) {
    lines.push('The last backup: ' + M.whenIn(o.lastCopy.at, o.tz) + (o.lastCopy.ok ? ', checked by restoring it.' : ', which did NOT check out.'));
  }
  const i = o.incidents || {};
  const sec = [];
  if (i.signinsNew) sec.push(i.signinsNew + ' sign-in' + (i.signinsNew === 1 ? '' : 's') + ' to staff accounts from a new device or place');
  if (i.riskHeld) sec.push(i.riskHeld + ' payment' + (i.riskHeld === 1 ? '' : 's') + ' held by the fraud check');
  if (i.riskWaiting) sec.push(i.riskWaiting + ' case' + (i.riskWaiting === 1 ? '' : 's') + ' waiting in Fraud & Risk');
  if (i.noticeErrors) sec.push(i.noticeErrors + ' payment notice' + (i.noticeErrors === 1 ? '' : 's') + ' that could not be processed');
  if (sec.length) lines.push('Security, the last day: ' + sec.join('; ') + '.');
  return lines;
}
function worthSending(o) {
  const i = o.incidents || {};
  return (o.open || []).length > 0 || (o.cleared || []).length > 0 || o.failedRuns > 0 ||
         !!(i.signinsNew || i.riskHeld || i.riskWaiting || i.noticeErrors) || !!(o.lastCopy && !o.lastCopy.ok);
}

/* ---- sending ---------------------------------------------------------------- */
async function recipients(settings) {
  if (settings.to.length) return settings.to;
  const own = await P.svc('GET', 'admins?role=eq.owner&select=email&limit=3').catch(() => []);
  return (own || []).map((r) => String(r.email || '').trim()).filter((e) => M.MAILISH.test(e));
}
async function send(settings, msg, opts) {
  const o = opts || {};
  const out = { email: null, phone: null };
  if (settings.email) {
    const to = await recipients(settings);
    out.email = to.length ? await require('./_mail').shopMail(to.join(', '), msg.subject, msg.lines) : false;
  }
  if (settings.phone && msg.push && !o.emailOnly) {
    const r = await require('./chat-push').toOwners(msg.push);
    out.phone = !!(r && r.sent);
    out.phoneWhy = r && r.why;
  }
  return out;
}
function how(out) {
  const ways = [];
  if (out.email) ways.push('email');
  if (out.phone) ways.push('phone');
  return ways.join(' and ');
}

/* ---- one run ------------------------------------------------------------------ */
async function run(nowArg) {
  const now = typeof nowArg === 'number' ? nowArg : Date.now();
  if (!P.serviceKey()) return { skipped: 'no service key' };

  // Set up? One read says so; before supabase-monitor.sql it stops here.
  let health;
  try {
    health = await P.svc('GET', 'job_health?select=*');
  } catch (e) {
    if (/database: (404|400)/.test(String(e && e.message))) return { skipped: 'supabase-monitor.sql has not been run yet' };
    throw e;
  }
  const tz = await require('./_staff').zone();
  const [settingsRaw, state, payHealth, mailHealth] = await Promise.all([
    quiet(readPrivate('monitor')), quiet(readPrivate('monitor-state')), quiet(P.payHealth()), quiet(readPrivate('mail-health')),
  ]);
  const settings = M.settingsFrom(settingsRaw);
  const st = Object.assign({}, state || {});
  const lastRunAt = st.lastRunAt || new Date(now - 15 * 60000).toISOString();

  // What happened since the last run, for "errors climbing".
  const [failedSince, noticeErrSince, noticeErrHour, backups] = await Promise.all([
    quiet(P.svc('GET', 'job_runs?result=eq.failed&at=gt.' + enc(lastRunAt) + '&select=id&limit=1000')),
    quiet(P.svc('GET', 'payment_webhooks?outcome=eq.error&at=gt.' + enc(lastRunAt) + '&select=id&limit=1000')),
    quiet(P.svc('GET', 'payment_webhooks?outcome=eq.error&at=gt.' + enc(new Date(now - HOUR).toISOString()) + '&select=id&limit=1000')),
    quiet(P.svc('GET', 'backup_runs?select=at,kind,ok,problems&order=at.desc&limit=60')),
  ]);
  const mh = mailHealth || {};
  const ph = payHealth || {};
  const mailFails = Number(mh.fails) || 0;
  const mailDelta = st.mailFails == null ? 0 : Math.max(0, mailFails - Number(st.mailFails));
  const newErrors = (failedSince || []).length + (noticeErrSince || []).length + mailDelta;
  const errorsTotal = (Number(st.errorsTotal) || 0) + newErrors;
  const prevSample = Array.isArray(st.history) && st.history.length ? st.history[st.history.length - 1].c || {} : {};
  const flwChanged = ph.lastRefusedAt && ph.lastRefusedAt !== prevSample.flwRefusedAt && M.within(ph.lastRefusedAt, HOUR, now);
  const counters = {
    lencoRefused: Number(ph.lencoRefused) || 0,
    flwRefusals: (Number(prevSample.flwRefusals) || 0) + (flwChanged && prevSample.flwRefusedAt !== undefined ? 1 : 0),
    flwRefusedAt: ph.lastRefusedAt || null,
    errors: errorsTotal,
  };
  // The first run has nothing to compare with: it starts every count from now.
  if (!Array.isArray(st.history) || !st.history.length) counters.flwRefusals = 0;
  const history = M.sampled(st.history, counters, now);

  // Each gateway as it answers when asked (once an hour).
  const pr = await probeAll(st, now).catch(() => ({ probes: st.probes || {}, mode: null }));

  // Email: is it set up at all?
  let mailReady = null;
  try { mailReady = (await require('./_mail').mailAccount()).ready; } catch (e) { mailReady = null; }

  const copies = (backups || []).filter((b) => b.kind === 'copy');
  const drills = (backups || []).filter((b) => b.kind === 'drill');
  const slow = await quiet(P.svc('POST', 'rpc/monitor_slow', {}));

  const states = M.jobStates(health, now);
  const problems = [].concat(
    M.jobProblems(states, tz),
    M.gatewayProblems({ now, payHealth: ph, history, noticeErrors: (noticeErrHour || []).length, probes: pr.probes }, tz),
    M.mailProblems({ now, mailHealth: mh, mailReady, byEmail: settings.send && settings.email }, tz),
    M.errorProblems({ now, history }),
    M.backupProblems({ now, lastCopy: copies[0] || null, lastDrill: drills[0] || null }, tz),
    M.slowProblems({ slow }),
  );

  const synced = await P.svc('POST', 'rpc/monitor_sync', { p_problems: problems, p_quiet_minutes: settings.quietHours * 60 });
  const due = (synced && synced.due) || [];

  const out = { checked: problems.length ? problems.length + ' found' : 'nothing found', critical: problems.filter((p) => p.level === 'critical').length,
                warnings: problems.filter((p) => p.level === 'warning').length, sent: 0 };

  // The alerts due now: one message, by email and to the phone.
  if (settings.send && due.length) {
    const msg = M.compose(due, tz, P.siteOrigin({ headers: {} }));
    const r = await send(settings, msg);
    const way = how(r);
    if (way) {
      await quiet(P.svc('POST', 'rpc/monitor_sent', { p_ids: due.map((a) => a.id), p_how: way }));
      out.sent = due.length;
    } else {
      out.notSent = 'neither email nor the phone took it' + (r.phoneWhy ? ' (' + r.phoneWhy + ')' : '');
    }
  } else if (due.length) {
    out.notSent = 'alerts are switched off (Admin > Infrastructure Health)';
  }

  // The daily summary, from seven in the morning, once a day.
  const today = M.dayIn(now, tz);
  if (settings.send && settings.summary && settings.email && st.summaryDay !== today && M.hourIn(now, tz) >= 7) {
    const dayAgo = new Date(now - 24 * HOUR).toISOString();
    const [open, cleared, failedDay, incidents] = await Promise.all([
      quiet(P.svc('GET', 'monitor_alerts?resolved_at=is.null&select=key,level,title,detail,first_at&order=first_at.asc&limit=40')),
      quiet(P.svc('GET', 'monitor_alerts?resolved_at=gt.' + enc(dayAgo) + '&select=key,level,title,resolved_at&order=resolved_at.desc&limit=20')),
      quiet(P.svc('GET', 'job_runs?result=eq.failed&at=gt.' + enc(dayAgo) + '&select=id&limit=1000')),
      quiet(P.svc('POST', 'rpc/monitor_incidents', { p_days: 1 })),
    ]);
    const o = { tz, open: open || [], cleared: cleared || [], failedRuns: (failedDay || []).length, states,
                lastCopy: copies[0] || null, incidents: incidents || {} };
    st.summaryDay = today;
    if (worthSending(o)) {
      const lines = ['The shop\'s checks for the last day, as Admin > Infrastructure Health shows them.']
        .concat(await summaryLines(o))
        .concat(['Admin > Infrastructure Health: ' + P.siteOrigin({ headers: {} }) + '/admin.html#/health',
                 'This summary comes once a day, only when there is something to say. It can be switched off on the same page.']);
      const r = await send(settings, { subject: 'The shop\'s daily check, ' + M.whenIn(now, tz).replace(/,? \d\d:\d\d$/, '') + ' ({shop})', lines },
                           { emailOnly: true });
      out.summary = r.email ? 'sent' : 'not sent';
    } else {
      out.summary = 'nothing to say';
    }
  }

  st.lastRunAt = new Date(now).toISOString();
  st.history = history;
  st.errorsTotal = errorsTotal;
  st.mailFails = mailFails;
  st.probes = pr.probes;
  st.probeMode = pr.mode;
  await quiet(savePrivate('monitor-state', st));
  return out;
}

// At most once in 5 minutes, however it is reached (_limits.js); each run
// recorded like every other job's (_monitor.js).
exports.handler = M.recorded('monitor', async function () {
  try {
    if (await require('./_limits').tooSoon('monitor')) {
      return { statusCode: 200, body: JSON.stringify({ skipped: 'ran less than 5 minutes ago' }) };
    }
    return { statusCode: 200, body: JSON.stringify(await run()) };
  } catch (e) {
    return { statusCode: 500, body: JSON.stringify({ error: String((e && e.message) || e).slice(0, 200) }) };
  }
});
exports._internals = { run, probeAll, summaryLines, worthSending, send, recipients };
