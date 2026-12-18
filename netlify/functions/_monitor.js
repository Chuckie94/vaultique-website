/* =====================================================================
   Vaultique Boutique Point — the monitor's rules              (build 95)
   ---------------------------------------------------------------------
   EVERY SCHEDULED JOB RECORDS EACH RUN. Each job's handler is wrapped in
   recorded(): when the run ends, one line goes to the database (job_note,
   supabase-monitor.sql) with how long it took, whether it worked, and
   what it did or why it failed. A run its gap turned away (_limits.js:
   "ran less than 5 minutes ago") did nothing, and is not recorded.
   Before supabase-monitor.sql has been run the line simply is not
   written: the job itself runs exactly as before.

   WHAT COUNTS AS A PROBLEM. The rules below read what the shop already
   keeps (each job's record, the payment gateways' record, the email
   record, the backups' record) and say what is wrong, in words. They
   only read and decide; monitor.js does the reading and the sending, so
   each rule can be tested on its own. Two levels:

     critical   sent at once, by email and to the owner's phone, and
                again after the quiet time (six hours) while it lasts;
     warning    shown in Admin > Infrastructure Health, and in the daily
                summary.

   NOTHING HERE CHANGES THE SHOP. No rule restarts a job, changes a
   setting, retries a payment or touches an order: the monitor tells, and
   a person decides.
   ===================================================================== */
'use strict';

const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/* Each scheduled job: how often netlify.toml runs it (minutes), and how
   long after its last run it counts as late: about three runs missed for
   the quick ones, two hours for the nightly one. */
const JOBS = {
  'product-pulse':  { label: 'The product pulse (the shop window\'s link to the platform)', every: 5, late: 20 },
  'pay-reconcile':  { label: 'The payment check-up', every: 15, late: 45 },
  'order-progress': { label: 'An order\'s progress (the customers\' emails, marking delivered)', every: 15, late: 45 },
  'risk-watch':     { label: 'The fraud check\'s watch', every: 15, late: 45 },
  'staff-watch':    { label: 'The staff sign-in watch', every: 15, late: 45 },
  'product-alerts': { label: 'Product alerts (back in stock, cheaper)', every: 30, late: 90 },
  'site-prune':     { label: 'The nightly tidy-up of old visit records', every: 1440, late: 1560 },
  'monitor':        { label: 'The monitor (these checks and the alerts)', every: 15, late: 45 },
};

/* The thresholds, in one place. */
const RULES = {
  failsCritical: 3,          // runs in a row that failed: the brief's "failing three times"
  backupLateHours: 5,        // a copy every two hours (or every hour): five hours is at least two missed
  drillDays: 92,             // a drill every three months (RECOVERY.md, "The drill")
  errorsAtLeast: 5,          // errors in an hour before "climbing" is even considered...
  errorsTimes: 3,            // ...and three times the day's usual rate
  refusedCritical: 3,        // unsigned or wrongly signed calls to Lenco's webhook in an hour
  noticeErrorsCritical: 3,   // Lenco's signed notices that could not be processed, in an hour
  slowMs: 1000,              // a kind of database request taking over a second on average
  probeEveryMinutes: 55,     // each gateway is asked about once an hour
};

/* ---- times, in the shop's own zone (Lusaka unless Settings says otherwise) ---- */
function whenIn(at, tz) {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'Africa/Lusaka', weekday: 'short', day: 'numeric', month: 'short',
                                              hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(at));
  } catch (e) { return new Date(at).toISOString(); }
}
function dayIn(now, tz) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'Africa/Lusaka', year: 'numeric', month: '2-digit', day: '2-digit' })
      .format(new Date(now));
  } catch (e) { return new Date(now).toISOString().slice(0, 10); }
}
function hourIn(now, tz) {
  try {
    return Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'Africa/Lusaka', hour: '2-digit', hour12: false })
      .format(new Date(now))) % 24;
  } catch (e) { return new Date(now).getUTCHours(); }
}
const ms = (at) => { const t = Date.parse(at || ''); return isFinite(t) ? t : NaN; };
const minutesSince = (at, now) => { const t = ms(at); return isFinite(t) ? (now - t) / MIN : Infinity; };
const within = (at, span, now) => { const t = ms(at); return isFinite(t) && now - t <= span; };
const after = (a, b) => { const x = ms(a); if (!isFinite(x)) return false; const y = ms(b); return !isFinite(y) || x > y; };
function every(minutes) {
  if (minutes >= 1440) return 'day';
  if (minutes === 60) return 'hour';
  if (minutes >= 60) return (minutes / 60) + ' hours';
  return minutes + ' minutes';
}
function clean(text) {
  return String(text == null ? '' : text).replace(/\s+/g, ' ').trim().slice(0, 200);
}

/* ======================================================================
   1. EACH JOB RECORDS EACH RUN
   ====================================================================== */
let MISSING_UNTIL = 0;   // job_note not there yet (supabase-monitor.sql): ask again in ten minutes

async function note(job, result, detail, took) {
  const P = require('./_pay');
  if (Date.now() < MISSING_UNTIL || !P.serviceKey()) return false;
  try {
    await P.svc('POST', 'rpc/job_note', {
      p_job: job, p_result: result, p_detail: detail ? clean(detail) : null,
      p_ms: Math.max(0, Math.min(3600000, Math.round(Number(took) || 0))),
    }, 'return=minimal');
    return true;
  } catch (e) {
    if (/database: 404|PGRST202/.test(String(e && e.message))) MISSING_UNTIL = Date.now() + 10 * MIN;
    return false;
  }
}

/* What a run's answer says about it: { result, detail }, or null for a run
   its gap turned away, which did nothing. */
function verdict(res, err) {
  if (err) return { result: 'failed', detail: clean((err && err.message) || err) || 'it stopped with an error' };
  let body = null;
  try { body = JSON.parse((res && res.body) || 'null'); } catch (e) { body = null; }
  const b = body && typeof body === 'object' ? body : {};
  if (b.skipped && /ran less than/i.test(String(b.skipped) + ' ' + String(b.message || ''))) return null;
  const code = Number(res && res.statusCode) || 0;
  if (!code || code >= 400) return { result: 'failed', detail: clean(b.error || b.message || ('it answered ' + (code || 'nothing'))) };
  if (b.fault) return { result: 'failed', detail: clean(b.fault) };
  return { result: 'ok', detail: clean(summary(b)) };
}
function summary(b) {
  if (b.message) return b.message;
  if (typeof b.skipped === 'string') return 'nothing to do: ' + b.skipped;
  const parts = [];
  Object.keys(b).forEach((k) => {
    const v = b[k];
    if (typeof v === 'number' && parts.length < 8) parts.push(k + ' ' + v);
    else if (v && typeof v === 'object' && !Array.isArray(v) && parts.length < 8) {
      Object.keys(v).forEach((k2) => { if (typeof v[k2] === 'number' && parts.length < 8) parts.push(k + '.' + k2 + ' ' + v[k2]); });
    }
  });
  return parts.length ? parts.join(', ') : 'done';
}

/* The wrapper each scheduled job's handler goes through. */
function recorded(job, handler) {
  if (!JOBS[job]) throw new Error('No timing is set for the job ' + job);
  return async function (event, context) {
    const t0 = Date.now();
    let res, err;
    try { res = await handler(event, context); } catch (e) { err = e; }
    const v = verdict(res, err);
    if (v) await note(job, v.result, v.detail, Date.now() - t0);
    if (err) throw err;
    return res;
  };
}

/* ======================================================================
   2. WHAT IS WRONG (each rule only reads what it is given)
   ====================================================================== */

/* Each job as it stands: on time, late, failing, or not run yet. `rows`
   are job_health's. Monitoring began with the monitor's own first run: a
   job never seen since then, for longer than its lateness, is late. */
function jobStates(rows, now) {
  const by = {};
  (rows || []).forEach((r) => { if (r && r.job) by[r.job] = r; });
  const began = by.monitor ? ms(by.monitor.first_at) : NaN;
  return Object.keys(JOBS).map((job) => {
    const j = JOBS[job];
    const r = by[job] || null;
    const o = {
      job, label: j.label, every: j.every, late: j.late,
      lastAt: r ? r.last_at : null, lastOkAt: r ? r.last_ok_at : null, lastFailAt: r ? r.last_fail_at : null,
      lastResult: r ? r.last_result : null, lastDetail: r ? r.last_detail : null, lastMs: r ? r.last_ms : null,
      failsInRow: r ? Number(r.fails_in_row) || 0 : 0, runs: r ? Number(r.runs) || 0 : 0, fails: r ? Number(r.fails) || 0 : 0,
    };
    if (!r) o.state = isFinite(began) && (now - began) / MIN > j.late ? 'late' : 'not yet';
    else if (minutesSince(r.last_at, now) > j.late) o.state = 'late';
    else if (o.failsInRow > 0) o.state = 'failing';
    else o.state = 'on time';
    return o;
  });
}

function jobProblems(states, tz) {
  const out = [];
  (states || []).forEach((s) => {
    if (s.job === 'monitor') return;   // it cannot report itself: the outside monitor and the page do (SETUP.md)
    if (s.state === 'late') {
      out.push({
        key: 'job-late:' + s.job, level: 'critical',
        title: s.label + (s.lastAt ? ' has not run since ' + whenIn(s.lastAt, tz) : ' has not run since the monitoring began'),
        detail: 'It runs every ' + every(s.every) + '. Netlify runs it on its schedule (netlify.toml); if it has stopped, ' +
                'look at Netlify > Logs > Functions, and at the last deploy.',
      });
    }
    const n = s.failsInRow;
    if (n >= RULES.failsCritical) {
      if (s.job === 'product-pulse' && /platform/i.test(s.lastDetail || '')) {
        out.push({
          key: 'platform-link', level: 'critical', title: 'The link to the platform is broken',
          detail: 'The product pulse could not read the platform ' + n + ' times in a row (' + clean(s.lastDetail) + '). ' +
                  'A product changed on the platform does not reach open pages until it reads again; the shop itself still works.',
        });
      } else if (s.job === 'pay-reconcile') {
        out.push({
          key: 'job-failing:pay-reconcile', level: 'critical',
          title: 'The payment check-up has failed ' + n + ' times in a row',
          detail: clean(s.lastDetail) + '. A payment whose notice did not reach the website is not confirmed until the check-up works again.',
        });
      } else {
        out.push({ key: 'job-failing:' + s.job, level: 'critical', title: s.label + ' has failed ' + n + ' times in a row',
                   detail: clean(s.lastDetail) });
      }
    } else if (n >= 1 && s.state !== 'late') {
      out.push({ key: 'job-failing:' + s.job, level: 'warning',
                 title: s.label + ' failed' + (n > 1 ? ' ' + n + ' times in a row' : ' on its last run'), detail: clean(s.lastDetail) });
    }
  });
  return out;
}

/* The counters each run samples, kept for a little over a day, so "in the
   last hour" can be told from a running total. */
function sampled(history, counters, now) {
  const h = (Array.isArray(history) ? history : []).filter((x) => x && typeof x.at === 'number' && now - x.at <= 25 * HOUR && x.at <= now);
  h.push({ at: now, c: counters });
  return h.slice(-150);
}
function since(history, name, span, now) {
  const h = Array.isArray(history) ? history : [];
  if (!h.length) return 0;
  const last = Number((h[h.length - 1].c || {})[name]) || 0;
  const start = h.filter((x) => x.at <= now - span).pop() || h[0];
  return Math.max(0, last - (Number((start.c || {})[name]) || 0));
}

/* The payment gateways: what the site measured (the webhooks' record,
   pay-health) and what each gateway answered when asked (probes). */
function gatewayProblems(o, tz) {
  const ph = o.payHealth || {};
  const now = o.now;
  const out = [];
  const refused = since(o.history, 'lencoRefused', HOUR, now);
  if (refused >= 1 && within(ph.lencoLastRefusedAt, HOUR, now)) {
    const nothingSince = after(ph.lencoLastRefusedAt, ph.lencoLastWebhookAt);
    if (refused >= RULES.refusedCritical && nothingSince) {
      out.push({
        key: 'lenco-refused', level: 'critical', title: 'Lenco\'s payment notices are being refused',
        detail: refused + ' calls to Lenco\'s webhook in the last hour were unsigned or wrongly signed, and none signed by Lenco ' +
                'has arrived since ' + (ph.lencoLastWebhookAt ? whenIn(ph.lencoLastWebhookAt, tz) : 'the record began') + '. ' +
                'If Lenco\'s API token was changed, put the new one in Netlify and deploy: Lenco signs its notices with it. ' +
                'Payments are still confirmed by the check-up every fifteen minutes.',
      });
    } else {
      out.push({
        key: 'lenco-refused', level: 'warning', title: 'Calls to Lenco\'s webhook were refused',
        detail: refused + ' unsigned or wrongly signed in the last hour, each refused, nothing changed' +
                (ph.lencoLastWebhookAt ? '; Lenco\'s own signed notices still arrive (the last ' + whenIn(ph.lencoLastWebhookAt, tz) + ')' : '') + '.',
      });
    }
  }
  const flw = since(o.history, 'flwRefusals', HOUR, now);
  if (flw >= 1 && within(ph.lastRefusedAt, HOUR, now)) {
    if (flw >= 2 && after(ph.lastRefusedAt, ph.lastWebhookAt)) {
      out.push({
        key: 'flw-refused', level: 'critical', title: 'Flutterwave\'s payment notices are being refused',
        detail: 'Notices with the wrong secret hash reached the webhook in ' + flw + ' of the last four quarter-hours, and none with ' +
                'the right one since ' + (ph.lastWebhookAt ? whenIn(ph.lastWebhookAt, tz) : 'the record began') + '. ' +
                'If the secret hash was changed in Flutterwave\'s dashboard, put the same in Netlify (FLW_WEBHOOK_HASH) and deploy.',
      });
    } else {
      out.push({ key: 'flw-refused', level: 'warning', title: 'A notice with the wrong secret hash reached Flutterwave\'s webhook',
                 detail: 'At ' + whenIn(ph.lastRefusedAt, tz) + '. It was refused and nothing changed.' });
    }
  }
  const errs = Number(o.noticeErrors) || 0;
  if (errs >= RULES.noticeErrorsCritical) {
    out.push({
      key: 'lenco-notices-failing', level: 'critical', title: 'Lenco\'s payment notices are failing',
      detail: errs + ' in the last hour arrived signed by Lenco but could not be processed. The check-up asks Lenco about each ' +
              'payment every fifteen minutes, so none is lost; the reason is in Admin > Settings > Payments.',
    });
  } else if (errs >= 1) {
    out.push({ key: 'lenco-notices-failing', level: 'warning', title: 'A payment notice from Lenco could not be processed',
               detail: errs + ' in the last hour. The check-up asks Lenco about the payment again.' });
  }
  if (within(ph.lencoLastErrorAt, HOUR, now)) {
    out.push({ key: 'lenco-error', level: 'warning', title: 'Lenco answered with an error',
               detail: '"' + clean(ph.lencoLastError) + '", ' + whenIn(ph.lencoLastErrorAt, tz) + '.' });
  }
  const NAME = { lenco: 'Lenco', flutterwave: 'Flutterwave' };
  Object.keys(NAME).forEach((g) => {
    const p = (o.probes || {})[g];
    if (!p || !p.answer) return;
    const name = NAME[g];
    if (p.answer === 'refused') {
      out.push({ key: g + '-key-refused', level: 'critical', title: name + ' refused the shop\'s key',
                 detail: 'Asked with the ' + (p.mode || '') + ' key ' + whenIn(p.at, tz) + ', ' + name + ' said it is not valid. ' +
                         'Customers cannot pay through ' + name + ' until the key in Netlify is put right.' });
    } else if (p.answer === 'unreachable' || p.answer === 'unclear') {
      out.push({ key: g + '-not-answering', level: (Number(p.misses) || 0) >= 2 ? 'critical' : 'warning',
                 title: name + (p.answer === 'unclear' ? ' gave an answer the website could not read' : ' is not answering'),
                 detail: (Number(p.misses) || 1) + ' hourly check' + ((Number(p.misses) || 1) > 1 ? 's in a row' : '') +
                         ', the last ' + whenIn(p.at, tz) + '. Payments through ' + name + ' may fail meanwhile.' });
    } else if (p.answer === 'missing' || p.answer === 'no-address') {
      out.push({ key: g + '-no-key', level: 'warning', title: name + ' is switched on, but its ' + (p.mode || '') + ' key is not in Netlify',
                 detail: 'Customers are not offered ' + name + ' until it is (Admin > Settings > Payments says which setting).' });
    }
  });
  return out;
}

/* Email: the record _mail.js keeps of the shop's own sends. */
function mailProblems(o, tz) {
  const mh = o.mailHealth || {};
  const now = o.now;
  const out = [];
  const n = Number(mh.failsInRow) || 0;
  if (n >= 2 && within(mh.lastFailAt, DAY, now)) {
    out.push({ key: 'email-failing', level: 'critical', title: 'Email is failing',
               detail: 'The last ' + n + ' emails could not be sent (' + clean(mh.lastError || 'no reason given') + '), the last ' +
                       whenIn(mh.lastFailAt, tz) + '. Customers\' order emails are not reaching them either. ' +
                       'Check Settings > Notifications and press "Send a test email".' });
  } else if (n === 1 && within(mh.lastFailAt, HOUR, now)) {
    out.push({ key: 'email-failing', level: 'warning', title: 'An email could not be sent',
               detail: clean(mh.lastError || 'no reason given') + ', ' + whenIn(mh.lastFailAt, tz) + '.' });
  }
  if (o.mailReady === false && o.byEmail) {
    out.push({ key: 'email-not-set-up', level: 'warning', title: 'Email is not set up, so alerts reach only the owner\'s phone',
               detail: 'Settings > Notifications needs the details your email provider gives you.' });
  }
  return out;
}

/* Errors climbing: the errors the shop records (jobs failing, Lenco's
   notices failing, emails failing), in the last hour against the day's usual. */
function errorProblems(o) {
  const now = o.now;
  const hour = since(o.history, 'errors', HOUR, now);
  const day = since(o.history, 'errors', 25 * HOUR, now);
  const before = Math.max(0, day - hour);
  const h = Array.isArray(o.history) && o.history.length ? o.history : [];
  const spanHours = h.length ? Math.max(1, (now - h[0].at) / HOUR - 1) : 1;
  const usual = before / Math.min(24, spanHours);
  if (hour >= RULES.errorsAtLeast && hour >= RULES.errorsTimes * Math.max(1, usual)) {
    return [{ key: 'errors-climbing', level: 'critical', title: 'Errors are climbing',
              detail: hour + ' in the last hour (jobs failing, payment notices failing, emails failing), against about ' +
                      Math.round(usual * 10) / 10 + ' an hour before. Admin > Infrastructure Health shows which.' }];
  }
  return [];
}

/* The backups (build 92's record): the last copy failed, or none for too
   long; a drill due. Nothing at all before the backups are set up. */
function backupProblems(o, tz) {
  const now = o.now;
  const copy = o.lastCopy;
  const drill = o.lastDrill;
  if (!copy) return [];
  const out = [];
  if (!copy.ok) {
    const why = Array.isArray(copy.problems) && copy.problems.length ? clean(copy.problems[0]) : 'it did not check out when restored';
    out.push({ key: 'backup-failed', level: 'critical', title: 'The last backup failed',
               detail: 'The copy of ' + whenIn(copy.at, tz) + ': ' + why + '. Admin > Settings > Backups has the details; GitHub > Actions has the run.' });
  }
  if (!within(copy.at, RULES.backupLateHours * HOUR, now)) {
    out.push({ key: 'backup-late', level: 'critical', title: 'No backup since ' + whenIn(copy.at, tz),
               detail: 'A copy is made every two hours (or every hour). GitHub may have paused the schedule (it does after sixty days ' +
                       'without a change to the repository), or the run may be failing: GitHub > Actions > "Backup".' });
  }
  if (!drill || !within(drill.at, RULES.drillDays * DAY, now)) {
    out.push({ key: 'drill-due', level: 'warning', title: 'A recovery drill is due',
               detail: (drill ? 'The last was ' + whenIn(drill.at, tz) + '. ' : 'There has not been one yet. ') +
                       'Every three months, open a copy with your key and restore it (RECOVERY.md, "The drill").' });
  }
  return out;
}

/* The slowest kinds of database request (monitor_slow()). */
function slowProblems(o) {
  const s = o.slow;
  if (!s || !s.available || !Array.isArray(s.slowest)) return [];
  const slow = s.slowest.filter((q) => Number(q.mean_ms) >= RULES.slowMs);
  if (!slow.length) return [];
  return [{ key: 'slow-requests', level: 'warning',
            title: slow.length + ' kind' + (slow.length > 1 ? 's' : '') + ' of database request take' + (slow.length > 1 ? '' : 's') + ' over a second on average',
            detail: 'The slowest: ' + Math.round(slow[0].mean_ms) + ' ms on average over ' + slow[0].calls + ' calls. ' +
                    'Admin > Infrastructure Health lists them; build 96 measures and speeds up what needs it.' }];
}

/* ======================================================================
   3. THE ALERTS' SETTINGS (Admin > Infrastructure Health > Alerts)
   ====================================================================== */
const MAILISH = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
function settingsFrom(d) {
  const x = d && typeof d === 'object' ? d : {};
  const to = String(x.to || '').split(/[,;\s]+/).map((a) => a.trim()).filter((a) => MAILISH.test(a) && a.length <= 160).slice(0, 5);
  const q = Number(x.quietHours);
  return {
    send: x.send === true,                 // off until the owner switches it on
    email: x.email !== false,
    phone: x.phone !== false,
    to,
    summary: x.summary !== false,
    quietHours: isFinite(q) && q >= 1 && q <= 48 ? Math.round(q) : 6,
  };
}

/* One message for the alerts due now: a title for the phone, lines for the email. */
/* BUILD 102 · the email's words are in Settings > Emails; the phone's
   push stays as it is. Waits, because the words are read. */
async function compose(due, tz, origin) {
  const all = (due || []).length;
  const list = (due || []).slice(0, 10);
  const link = (origin || '') + '/admin.html#/health';
  const title = all === 1 ? list[0].title : all + ' problems at the shop';
  const problems = list.map((a) => a.title + (a.first_at ? ' (since ' + whenIn(a.first_at, tz) + ')' : '') + (a.detail ? '\n' + a.detail : ''));
  if (all > list.length) problems.push('And ' + (all - list.length) + ' more, listed on the page below.');
  const m = await require('./_emails').compose('monitorAlert', {
    title, health_link: link, problems: problems.join('\n\n'),
    found: all === 1 ? 'The shop\'s monitor found a problem.' : 'The shop\'s monitor found ' + all + ' problems.'
  });
  return {
    subject: m.subject,
    lines: m.lines,
    push: { title: 'Alert: ' + title, body: all === 1 ? (list[0].detail || '').slice(0, 200) : list.map((a) => a.title).join('; ').slice(0, 200),
            url: '/admin.html#/health', tag: 'monitor' },
  };
}

module.exports = {
  JOBS, RULES, recorded, note, verdict, summary,
  jobStates, jobProblems, gatewayProblems, mailProblems, errorProblems, backupProblems, slowProblems,
  sampled, since, settingsFrom, compose, whenIn, dayIn, hourIn, every, within, after, MAILISH,
  _reset: () => { MISSING_UNTIL = 0; },
};
