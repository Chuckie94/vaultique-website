/* =====================================================================
   Vaultique Boutique Point - Admin > Infrastructure Health    BUILD 95
   ---------------------------------------------------------------------
   One page for whether the shop's machinery works: the website and its
   database, each payment gateway (as it answers when asked, and apart
   from that, what the website itself measured), the platform link,
   email, the scheduled jobs, the backups and the drill, recent security
   events, what is wrong now, and the alerts.

   Read from: the health check (netlify/functions/health.js, as an
   administrator), supabase-monitor.sql (job_health through the health
   check; monitor_alerts, job_runs, monitor_incidents, monitor_slow), the
   private rows the server keeps (pay-health, mail-health, monitor-state)
   and build 92's backup_runs. The monitor (netlify/functions/monitor.js)
   writes them every fifteen minutes; this page only reads, apart from the
   alerts' own settings and "Send a test alert".

   Opened by the owner, or a role with Settings ticked. The database
   decides what each can read; this page only asks.
   ===================================================================== */
(function () {
  'use strict';
  if (!window.VBP_ADMIN) return;
  var A = window.VBP_ADMIN;

  var JOB_WORD = { 'on time': 'On time', late: 'Late', failing: 'Failing', 'not yet': 'Not run yet' };
  var PROBE_WORD = {
    accepted: 'Answered, and accepted the shop’s key',
    refused: 'REFUSED the shop’s key',
    unreachable: 'Did not answer',
    unclear: 'Answered with something the website could not read',
    missing: 'No key in Netlify for this mode',
    'no-address': 'No address for its API in Netlify (Test mode)'
  };

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  /* Times as Lusaka keeps them, whatever the computer's own clock says. */
  function when(t) {
    if (!t) return '';
    try {
      return new Date(t).toLocaleString('en-GB', { timeZone: 'Africa/Lusaka', weekday: 'short', day: 'numeric', month: 'short',
                                                   hour: '2-digit', minute: '2-digit' });
    } catch (e) { return String(t); }
  }
  function ago(t) {
    var s = (Date.now() - new Date(t).getTime()) / 1000;
    if (!isFinite(s)) return '';
    if (s < 90) return 'just now';
    if (s < 5400) return Math.round(s / 60) + ' minutes ago';
    if (s < 129600) return Math.round(s / 3600) + ' hours ago';
    return Math.round(s / 86400) + ' days ago';
  }
  function at(t) { return t ? when(t) + ' (' + ago(t) + ')' : 'never'; }
  var num = function (n) { return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };
  function every(m) {
    return m >= 1440 ? 'once a day' : m === 60 ? 'every hour' : m >= 60 ? 'every ' + (m / 60) + ' hours' : 'every ' + m + ' minutes';
  }
  function badge(word, kind) { return el('span', 'ih-badge ih-' + kind, word); }
  function nodeMajor(v) { var m = /^v?(\d+)\./.exec(String(v || '')); return m ? Number(m[1]) : 0; }
  function facts(rows) {
    var dl = el('dl', 'bk-facts');
    rows.forEach(function (r) {
      if (!r) return;
      dl.appendChild(el('dt', null, r[0]));
      var dd = el('dd');
      if (r[1] && r[1].nodeType) dd.appendChild(r[1]); else dd.textContent = r[1] == null ? '' : String(r[1]);
      if (r[2]) dd.className = r[2];
      dl.appendChild(dd);
    });
    return dl;
  }
  function card(cls, title, sub) {
    var c = el('div', 'card ' + (cls || ''));
    if (title) c.appendChild(el('h3', null, title));
    if (sub) c.appendChild(el('p', 'an-note ih-sub', sub));
    return c;
  }
  function missingTable(e) {
    return /monitor_|job_|does not exist|could not find|schema cache|PGRST20[25]|42P01|42883/i.test(String((e && e.message) || e || ''));
  }

  A.registerPage({
    key: 'health',
    title: 'Infrastructure Health',
    summary: 'Whether the website, its database, the payment gateways, the platform link, email, the scheduled jobs and the backups are working; what is wrong now; and the alerts.',

    render: function (host, ctx) {
      var sb = (ctx && ctx.sb) || A.sb;
      var store = (ctx && ctx.store) || A.store;
      var D = window.VBP_DIALOGS || {};
      var tell = (ctx && ctx.tell) || D.tell || function () {};
      var wrap = el('div', 'ih-wrap bk-wrap');
      host.appendChild(wrap);

      /* Each card is drawn in full once everything has been read (draw). */
      var overall = card('ih-overall');
      var problems = card('ih-problems', 'What is wrong now');
      var site = card('ih-site', 'The website and its database');
      var gateways = card('ih-gateways', 'Payment gateways');
      var platform = card('ih-platform', 'The platform link');
      var email = card('ih-email', 'Email');
      var jobs = card('ih-jobs', 'Scheduled jobs');
      var backups = card('ih-backups', 'Backups and the drill');
      var security = card('ih-security', 'Security, the last seven days');
      var slow = card('ih-slow', 'The slowest database requests');
      var alerts = card('ih-alerts', 'Alerts');
      var upkeep = card('ih-upkeep', 'What looks after itself');
      [overall, problems, site, gateways, platform, email, jobs, backups, security, slow, alerts, upkeep]
        .forEach(function (n) { wrap.appendChild(n); });
      overall.appendChild(el('p', 'an-note', 'Reading…'));

      /* ---- everything, read together; each part copes with its own absence ---- */
      function token() {
        return Promise.resolve(sb.auth.getSession()).then(function (r) {
          return r && r.data && r.data.session && r.data.session.access_token;
        });
      }
      function healthAnswer() {
        return token().then(function (t) {
          if (!t) return null;
          return fetch('/.netlify/functions/health', { headers: { Authorization: 'Bearer ' + t } })
            .then(function (res) { return res.ok ? res.json() : null; });
        }).catch(function () { return null; });
      }
      function rows(q) {
        return Promise.resolve(q).then(function (r) {
          if (r && r.error) return { error: r.error };
          return { data: (r && r.data) || [] };
        }, function (e) { return { error: e }; });
      }
      function priv(key) {
        return store && store.loadPrivate ? store.loadPrivate(key).catch(function () { return null; }) : Promise.resolve(null);
      }
      var weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();

      function load() {
        return Promise.all([
          healthAnswer(),
          rows(sb.from('monitor_alerts').select('id,key,level,title,detail,first_at,last_at,times,sent_at,sent_how,resolved_at')
                 .or('resolved_at.is.null,resolved_at.gt.' + weekAgo).order('last_at', { ascending: false }).limit(80)),
          rows(sb.from('job_runs').select('job,at,ms,result,detail').eq('result', 'failed').order('at', { ascending: false }).limit(20)),
          rows(sb.from('backup_runs').select('at,kind,ok,checked,problems').order('at', { ascending: false }).limit(60)),
          rows(sb.rpc('monitor_incidents', { p_days: 7 })),
          rows(sb.rpc('monitor_slow')),
          priv('pay-health'), priv('mail-health'), priv('monitor'), priv('monitor-state'),
          store && store.load ? store.load('notifications').catch(function () { return null; }) : Promise.resolve(null),
          priv('key-check'),
          /* Build 98: supabase-status.sql's report, as the newest backup copy
             asked it of the database (tools/backup/status.cjs). */
          rows(sb.from('backup_runs').select('at,detail->status').eq('kind', 'copy').not('detail->status', 'is', null)
                 .order('at', { ascending: false }).limit(1))
        ]).then(function (got) {
          draw({ health: got[0], alerts: got[1], failed: got[2], backups: got[3], incidents: got[4], slow: got[5],
                 pay: got[6] || {}, mail: got[7] || {}, settings: got[8] || {}, state: got[9] || {}, notif: got[10] || {},
                 keyCheck: got[11] || {}, dbStatus: got[12] || {} });
        });
      }

      function draw(d) {
        var setUp = !d.alerts.error || !missingTable(d.alerts.error);
        var open = setUp && !d.alerts.error ? d.alerts.data.filter(function (a) { return !a.resolved_at; }) : [];
        var crit = open.filter(function (a) { return a.level === 'critical'; });
        var warn = open.filter(function (a) { return a.level === 'warning'; });
        var h = d.health;
        var jobList = h && h.jobs && h.jobs.known ? h.jobs.list : [];
        var mon = jobList.filter(function (j) { return j.job === 'monitor'; })[0];

        /* ---- 1. overall ---- */
        overall.innerHTML = '';
        var verdict, kind;
        if (!h) { verdict = 'The health check did not answer.'; kind = 'err'; }
        else if (h.status !== 'working') { verdict = 'The website’s database did not answer the health check.'; kind = 'err'; }
        else if (!setUp) { verdict = 'The website answers. The monitor is not set up yet.'; kind = 'warn'; }
        else if (crit.length) { verdict = crit.length === 1 ? 'Needs attention now: ' + crit[0].title + '.' : 'Needs attention now: ' + crit.length + ' problems.'; kind = 'err'; }
        else if (mon && mon.state === 'late') { verdict = 'The monitor itself has not run since ' + when(mon.lastAt) + ': what is shown may be out of date.'; kind = 'warn'; }
        else if (warn.length) { verdict = 'Working, with ' + warn.length + ' thing' + (warn.length > 1 ? 's' : '') + ' worth a look.'; kind = 'warn'; }
        else { verdict = 'Everything checked is working.'; kind = 'ok'; }
        overall.appendChild(el('p', 'ih-verdict ih-' + kind, verdict));
        var alertOn = d.settings && d.settings.send === true;
        overall.appendChild(facts([
          ['Live build', h ? (h.build || '?') + ' (version ' + (h.version || '?') + ')' : 'not known'],
          ['The monitor', !setUp ? 'not set up: run supabase-monitor.sql (it is in the chat), then wait fifteen minutes'
            : mon ? 'last ran ' + at(mon.lastAt) + (mon.state === 'late' ? ', LATE' : '') : 'has not run yet (it runs every fifteen minutes once deployed)',
           mon && mon.state === 'late' ? 'ih-bad' : ''],
          ['Alerts', alertOn ? 'on: problems are sent at once by email and to the owner’s phone' : 'off: watching only (switch on below)'],
          ['Read', when(new Date().toISOString())]
        ]));
        var again = el('button', 'btn btn-out btn-sm', 'Read again');
        again.type = 'button';
        again.addEventListener('click', function () { again.disabled = true; load().then(function () { again.disabled = false; }); });
        overall.appendChild(again);

        /* ---- 2. what is wrong now ---- */
        problems.innerHTML = '';
        problems.appendChild(el('h3', null, 'What is wrong now'));
        if (!setUp) {
          problems.appendChild(el('p', 'an-note', 'Run supabase-monitor.sql in this website’s Supabase SQL Editor (it is in the chat). The monitor then checks every fifteen minutes and lists here what it finds.'));
        } else if (d.alerts.error) {
          problems.appendChild(el('p', 'an-note', 'The monitor’s list could not be read: ' + (d.alerts.error.message || d.alerts.error)));
        } else {
          if (!open.length) problems.appendChild(el('p', 'bk-big ok', 'Nothing. The last check found every part working.'));
          crit.concat(warn).forEach(function (a) { problems.appendChild(alertRow(a, alertOn)); });
          var gone = d.alerts.data.filter(function (a) { return a.resolved_at; });
          if (gone.length) {
            var det = el('details', 'rk-table');
            det.appendChild(el('summary', null, 'Put right in the last seven days (' + gone.length + ')'));
            gone.forEach(function (a) {
              var p = el('p', 'ih-gone');
              p.textContent = a.title + ' — from ' + when(a.first_at) + ' to ' + when(a.resolved_at);
              det.appendChild(p);
            });
            problems.appendChild(det);
          }
        }

        /* ---- 3. the website and its database ---- */
        site.innerHTML = '';
        site.appendChild(el('h3', null, 'The website and its database'));
        if (!h) site.appendChild(el('p', 'an-note', 'The health check did not answer. Try again in a minute; if it still does not, look at Netlify > Logs > Functions > health.'));
        else {
          var sqlFiles = h.sql || [];
          var notRun = sqlFiles.filter(function (f) { return f.run === false; });
          var dbs = statusOf(d.dbStatus);
          site.appendChild(facts([
            ['The website', h.status === 'working' ? 'answering' : 'NOT WORKING', h.status === 'working' ? 'ih-good' : 'ih-bad'],
            ['The database', h.database && h.database.answered ? 'answered in ' + h.database.ms + ' ms' : 'did not answer' + (h.database && h.database.why ? ' (' + h.database.why + ')' : ''),
             h.database && h.database.answered ? 'ih-good' : 'ih-bad'],
            ['SQL files', sqlFiles.length ? (sqlFiles.length - notRun.length) + ' of ' + sqlFiles.length + ' run' +
              (notRun.length ? ' (not yet: ' + notRun.map(function (f) { return f.file; }).join(', ') + ')' : '') : 'not known'],
            dbs.fact,
            ['Checks before each deploy', h.deployChecks === 'paused' ? 'PAUSED (VBP_DEPLOY_GATE is set in Netlify)' : 'on', h.deployChecks === 'paused' ? 'ih-bad' : ''],
            ['Security policy', h.policy || 'not known'],
            /* Build 98: the version of Node the functions run on, as Netlify
               chose it. The website needs 18 or later. */
            ['Node, for the functions', h.node ? String(h.node).replace(/^v/, '') + (nodeMajor(h.node) < 18 ? ' (TOO OLD: the website needs 18 or later)' : '')
              : 'not known (shown from build 98)', h.node && nodeMajor(h.node) < 18 ? 'ih-bad' : ''],
            ['Outside monitor', 'watches the shop and /api/health from outside (SETUP.md, “The site is down”): it is the one that can tell you the whole site is down']
          ]));
          if (dbs.list) site.appendChild(dbs.list);
          drawKeys(h.keys, d.keyCheck);
        }

        /* ---- 4. payment gateways ---- */
        drawGateways(d, h);

        /* ---- 5. the platform link ---- */
        platform.innerHTML = '';
        platform.appendChild(el('h3', null, 'The platform link'));
        var pulse = jobList.filter(function (j) { return j.job === 'product-pulse'; })[0];
        if (!pulse) platform.appendChild(el('p', 'an-note', setUp ? 'The product pulse has not recorded a run yet.' : 'Recorded once supabase-monitor.sql is run.'));
        else {
          platform.appendChild(facts([
            ['Last read the platform', pulse.lastOkAt ? at(pulse.lastOkAt) : 'not yet'],
            ['Now', pulse.failsInRow ? 'FAILING: ' + pulse.failsInRow + ' run' + (pulse.failsInRow > 1 ? 's' : '') + ' in a row (' + (pulse.lastDetail || '') + ')'
              : pulse.state === 'late' ? 'LATE: has not run since ' + when(pulse.lastAt) : 'working (it reads the platform every five minutes)',
             pulse.failsInRow || pulse.state === 'late' ? 'ih-bad' : 'ih-good'],
            ['What it does', 'Tells open pages when a product changed on the platform. If it stops, the shop still works; changes reach open pages more slowly.']
          ]));
        }

        /* ---- 6. email ---- */
        email.innerHTML = '';
        email.appendChild(el('h3', null, 'Email'));
        var n = d.notif || {};
        var ready = !!(n.emailEnabled && n.smtpHost && n.senderEmail);
        var m = d.mail || {};
        email.appendChild(facts([
          ['Set up', ready ? 'yes (Settings > Notifications)' : 'NO: Settings > Notifications needs your email provider’s details', ready ? 'ih-good' : 'ih-bad'],
          ['Last sent', m.lastOkAt ? at(m.lastOkAt) : 'not recorded yet (recorded from this build)'],
          ['Last failure', m.lastFailAt ? at(m.lastFailAt) + ': ' + (m.lastError || '') : 'none recorded'],
          ['Now', (Number(m.failsInRow) || 0) > 0 ? 'FAILING: the last ' + m.failsInRow + ' did not go' : 'working, as far as the last send shows',
           (Number(m.failsInRow) || 0) > 0 ? 'ih-bad' : '']
        ]));

        /* ---- 7. scheduled jobs ---- */
        drawJobs(h, jobList, d.failed);

        /* ---- 8. backups ---- */
        drawBackups(d.backups);

        /* ---- 9. security ---- */
        security.innerHTML = '';
        security.appendChild(el('h3', null, 'Security, the last seven days'));
        security.appendChild(el('p', 'an-note ih-sub', 'Counts only. The details are where they always were: the owner’s sign-in record (Settings > Users & Roles), Fraud & Risk, Settings > Security.'));
        if (d.incidents.error) {
          security.appendChild(el('p', 'an-note', missingTable(d.incidents.error) ? 'Shown once supabase-monitor.sql is run.' : 'Could not be read: ' + (d.incidents.error.message || '')));
        } else {
          var i = d.incidents.data || {};
          var p = d.pay || {};
          security.appendChild(facts([
            i.signins != null ? ['Staff sign-ins', num(i.signins) + (i.signinsNew ? ', ' + num(i.signinsNew) + ' from a new device or place (the last ' + when(i.signinsNewLast) + ')' : ', none from a new device or place'),
                                 i.signinsNew ? 'ih-warn' : ''] : null,
            i.riskHigh != null ? ['The fraud check', num(i.riskHigh) + ' scored high or critical, ' + num(i.riskHeld) + ' held; ' + num(i.riskWaiting) + ' waiting for a decision now'] : null,
            ['Lenco’s webhook', num(p.lencoRefused) + ' unsigned or wrongly signed call' + (Number(p.lencoRefused) === 1 ? '' : 's') + ' refused since the record began' +
              (p.lencoLastRefusedAt ? ' (the last ' + when(p.lencoLastRefusedAt) + ')' : '')],
            ['Flutterwave’s webhook', p.lastRefusedAt ? 'the last notice with the wrong secret hash: ' + when(p.lastRefusedAt) : 'no notice with the wrong secret hash recorded'],
            i.noticeErrors != null ? ['Payment notices not processed', num(i.noticeErrors) + (i.noticeErrors ? ' (the last ' + when(i.noticeErrorLast) + ')' : ''), i.noticeErrors ? 'ih-warn' : ''] : null,
            i.policyReports != null ? ['Security policy reports', num(i.policyReports) + ' (Settings > Security says which)'] : null
          ]));
        }

        /* ---- 10. the slowest requests ---- */
        slow.innerHTML = '';
        slow.appendChild(el('h3', null, 'The slowest database requests'));
        slow.appendChild(el('p', 'an-note ih-sub', 'From Supabase’s own statistics: the kinds of request the website makes that take longest on average. Every value in them is a placeholder ($1): no customer’s details.'));
        if (d.slow.error) slow.appendChild(el('p', 'an-note', missingTable(d.slow.error) ? 'Shown once supabase-monitor.sql is run.' : 'Could not be read: ' + (d.slow.error.message || '')));
        else if (!d.slow.data || !d.slow.data.available) slow.appendChild(el('p', 'an-note', (d.slow.data && d.slow.data.why) || 'Not available.'));
        else if (!(d.slow.data.slowest || []).length) slow.appendChild(el('p', 'an-note', 'None yet: a kind of request appears after it has been made five times.'));
        else {
          var t = el('table', 'ih-table');
          var hr = el('tr');
          ['Request', 'On average', 'Times'].forEach(function (x) { hr.appendChild(el('th', null, x)); });
          t.appendChild(hr);
          d.slow.data.slowest.forEach(function (q) {
            var tr = el('tr', Number(q.mean_ms) >= 1000 ? 'ih-slow-row' : '');
            tr.appendChild(el('td', 'ih-q', q.query));
            tr.appendChild(el('td', null, Math.round(Number(q.mean_ms) || 0) + ' ms'));
            tr.appendChild(el('td', null, num(q.calls)));
            t.appendChild(tr);
          });
          slow.appendChild(t);
        }

        /* ---- 11. the alerts' settings ---- */
        drawAlerts(d.settings || {}, setUp);

        /* ---- 12. what looks after itself ---- */
        upkeep.innerHTML = '';
        upkeep.appendChild(el('h3', null, 'What looks after itself'));
        var ul = el('ul', 'ih-list');
        [
          'Every fifteen minutes the monitor checks each part on this page and records what it finds.',
          'Every scheduled job records each run: kept 14 days, then removed by the monitor.',
          'Problems that have been put right are kept 90 days, then removed.',
          'Visits are kept 400 days (the nightly tidy-up); staff sign-ins 180 days; the security policy’s reports 7 days; the counters behind the limits 2 days. Orders, payments, refunds, the payment notices’ record and the sealed record are never removed.',
          'Each payment gateway is asked about once an hour, without charging anybody.',
          'The backups run on GitHub every two hours once switched on (Settings > Backups).',
          'Nothing updates or changes the live shop by itself: no setting, price, order or payment is changed by any of this. The monitor tells; a person decides.'
        ].forEach(function (x) { ul.appendChild(el('li', null, x)); });
        upkeep.appendChild(ul);
      }

      /* ---- Supabase's keys (build 95, D12): which kind is in use, never
         a key; and "Check Supabase's keys" (netlify/functions/supabase-keys.js). */
      var KIND = {
        'legacy anon': 'the legacy anon key', 'legacy service_role': 'the legacy service_role key',
        publishable: 'a publishable key (sb_publishable_…)', secret: 'a secret key (sb_secret_…)',
        missing: 'none', unknown: 'not a key Supabase makes: check it'
      };
      function drawKeys(k, kc) {
        var box = el('div', 'ih-keys');
        box.appendChild(el('h4', null, 'Supabase\'s keys'));
        if (!k) {
          box.appendChild(el('p', 'an-note', 'Not shown by this health check: the website\'s functions are older than build 95.'));
          site.appendChild(box);
          return;
        }
        var pair = k.pair === 'newer' ? 'Supabase\'s newer keys' : k.pair === 'legacy' ? 'the legacy pair' : 'one of each, while changing over (KEYS.md, part 3)';
        box.appendChild(facts([
          ['In use', pair],
          ['The pages (config.js)', KIND[k.public] || k.public, k.public === 'missing' || k.public === 'unknown' ? 'ih-bad' : ''],
          ['The server (Netlify)', (KIND[k.service] || k.service) + (k.serviceFrom ? ', from ' + k.serviceFrom : ''),
           k.service === 'missing' || k.service === 'unknown' || k.service === 'publishable' || k.service === 'legacy anon' ? 'ih-bad' : '']
        ]));
        (k.wrong || []).forEach(function (w) { box.appendChild(el('p', 'ih-bad ih-why', w)); });
        var out = el('div', 'ih-keycheck');
        function show(r, fresh) {
          out.innerHTML = '';
          if (!r || !r.checks || !r.checks.length) return;
          var total = r.checks.length;
          out.appendChild(el('p', r.failed ? 'ih-bad' : 'ih-good',
            (fresh ? 'Just now: ' : 'Last checked ' + at(r.at) + ': ') + r.passed + ' of ' + total + ' worked' +
            (r.failed ? ', ' + r.failed + ' did not' : '') + (r.notTried ? ', ' + r.notTried + ' not tried' : '') + '.'));
          var ul = el('ul', 'ih-list');
          r.checks.forEach(function (c) {
            var li = el('li', c.ok === true ? 'ih-ok' : c.ok === false ? 'ih-no' : 'ih-skip');
            li.appendChild(el('span', 'ih-mark', c.ok === true ? '✓' : c.ok === false ? '✗' : '–'));
            li.appendChild(el('strong', null, (c.who === 'server' ? 'Server: ' : 'Pages: ') + c.what));
            li.appendChild(document.createTextNode(' — ' + (c.why || '')));
            ul.appendChild(li);
          });
          out.appendChild(ul);
        }
        var row = el('div', 'ih-row');
        var go = el('button', 'btn btn-out btn-sm', 'Check Supabase\'s keys');
        go.type = 'button';
        var said = el('span', 'rk-said');
        row.appendChild(go); row.appendChild(said);
        box.appendChild(el('p', 'ih-hint', 'Asks Supabase, with the keys in use and the way the website sends them, ' +
          'what orders, staff sign-ins, the backups and the pages depend on. Before and after changing keys (KEYS.md, part 3). Changes nothing.'));
        box.appendChild(row);
        box.appendChild(out);
        show(kc && kc.checks ? kc : null, false);
        go.addEventListener('click', function () {
          go.disabled = true;
          said.className = 'rk-said'; said.textContent = 'Asking Supabase…';
          token().then(function (t) {
            if (!t) throw new Error('Sign in again, then try.');
            return fetch('/.netlify/functions/supabase-keys', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: '{}' });
          }).then(function (res) {
            return res.json().catch(function () { return {}; }).then(function (b) { return { ok: res.ok, b: b || {} }; });
          }).then(function (r) {
            if (!r.ok) throw new Error(r.b.error || 'The keys could not be checked.');
            said.textContent = '';
            show(r.b, true);
          }).catch(function (e) {
            said.className = 'rk-said err';
            said.textContent = (e && e.message) || 'The keys could not be checked.';
          }).then(function () { go.disabled = false; });
        });
        site.appendChild(box);
      }

      function alertRow(a, alertOn) {
        var row = el('div', 'ih-alert ih-' + (a.level === 'critical' ? 'crit' : 'warnrow'));
        var top = el('div', 'ih-alert-top');
        top.appendChild(badge(a.level === 'critical' ? 'Critical' : 'Warning', a.level === 'critical' ? 'crit' : 'warn'));
        top.appendChild(el('span', 'ih-alert-title', a.title));
        row.appendChild(top);
        if (a.detail) row.appendChild(el('p', 'ih-alert-detail', a.detail));
        var meta = 'Since ' + when(a.first_at) + '; found by ' + a.times + ' check' + (a.times === 1 ? '' : 's') + '. ';
        if (a.level !== 'critical') meta += 'In the daily summary.';
        else if (a.sent_at) meta += 'Sent ' + when(a.sent_at) + (a.sent_how ? ' by ' + a.sent_how : '') + '.';
        else meta += alertOn ? 'Not sent yet (the next check sends it).' : 'Not sent: alerts are off.';
        row.appendChild(el('p', 'ih-alert-meta', meta));
        return row;
      }

      function drawGateways(d, h) {
        gateways.innerHTML = '';
        gateways.appendChild(el('h3', null, 'Payment gateways'));
        gateways.appendChild(el('p', 'an-note ih-sub', 'Each one as it answers when asked (about once an hour, with the shop’s own key, about a payment that does not exist: nobody is charged), and apart from that, what this website measured itself.'));
        var pay = (h && h.payments) || {};
        var st = d.state || {};
        var probes = st.probes || {};
        var p = d.pay || {};
        var grid = el('div', 'ih-gw-grid');
        [['lenco', 'Lenco'], ['flutterwave', 'Flutterwave']].forEach(function (g) {
          var box = el('div', 'ih-gw');
          box.appendChild(el('h4', null, g[1]));
          var on = pay.gateways ? pay.gateways[g[0]] === 'on' : null;
          box.appendChild(facts([['Switched on', on == null ? 'not known' : on ? 'yes' : 'no (Settings > Payments)']]));
          var pr = probes[g[0]];
          box.appendChild(el('p', 'ih-gw-head', 'As ' + g[1] + ' reports it'));
          box.appendChild(facts([
            ['Answer', pr ? (PROBE_WORD[pr.answer] || pr.answer) : (on ? 'not asked yet (the monitor asks once an hour)' : 'not asked while switched off'),
             pr && pr.answer === 'accepted' ? 'ih-good' : pr ? 'ih-bad' : ''],
            /* Not asked at all without a key or an address; and a gateway
               that did not answer was waited for, not answered by. */
            !pr ? null
              : pr.answer === 'missing' || pr.answer === 'no-address'
                ? ['Checked', at(pr.at) + ', ' + (pr.mode === 'live' ? 'Live' : 'Test') + ' mode; nothing was sent']
                : ['Asked', at(pr.at) + ', ' + (pr.mode === 'live' ? 'Live' : 'Test') + ' mode, ' +
                   (pr.answer === 'unreachable' ? 'no answer after ' : 'answered in ') + num(pr.ms) + ' ms']
          ]));
          box.appendChild(el('p', 'ih-gw-head', 'What the website measured'));
          if (g[0] === 'lenco') {
            box.appendChild(facts([
              ['Last notice from Lenco', p.lencoLastWebhookAt ? at(p.lencoLastWebhookAt) : 'none yet'],
              ['Refused calls', num(p.lencoRefused) + (p.lencoLastRefusedAt ? ', the last ' + when(p.lencoLastRefusedAt) : '')],
              ['Last error from Lenco', p.lencoLastErrorAt ? when(p.lencoLastErrorAt) + ': ' + (p.lencoLastError || '') : 'none recorded']
            ]));
          } else {
            box.appendChild(facts([
              ['Last notice from Flutterwave', p.lastWebhookAt ? at(p.lastWebhookAt) : 'none yet'],
              ['Wrong secret hash', p.lastRefusedAt ? 'the last ' + when(p.lastRefusedAt) : 'none recorded']
            ]));
          }
          grid.appendChild(box);
        });
        gateways.appendChild(grid);
        var rc = p.reconcile || {};
        gateways.appendChild(facts([
          ['The payment check-up', p.reconcileAt ? 'last ran ' + at(p.reconcileAt) + ': ' + num(rc.checked) + ' asked about, ' + num(rc.paid) + ' paid, ' +
            num(rc.failed) + ' failed, ' + num(rc.review) + ' to look at' : 'has not recorded a run yet'],
          ['Customers can pay online', pay.known === false || !h ? 'not known' : pay.ready ? 'yes, in ' + (pay.mode === 'live' ? 'Live' : 'Test') + ' mode' : 'no (Settings > Payments says why)']
        ]));
      }

      function drawJobs(h, list, failed) {
        jobs.innerHTML = '';
        jobs.appendChild(el('h3', null, 'Scheduled jobs'));
        jobs.appendChild(el('p', 'an-note ih-sub', 'Each records every run (from this build). Netlify runs them on their schedule.'));
        if (!h || !h.jobs || !h.jobs.known) {
          jobs.appendChild(el('p', 'an-note', (h && h.jobs && h.jobs.why ? 'Not recorded: ' + h.jobs.why + '.' : 'Not known: the health check did not answer.')));
          return;
        }
        var t = el('table', 'ih-table');
        var hr = el('tr');
        ['Job', 'Runs', 'Last run', 'Took', 'Now'].forEach(function (x) { hr.appendChild(el('th', null, x)); });
        t.appendChild(hr);
        list.forEach(function (j) {
          var tr = el('tr');
          tr.appendChild(el('td', null, j.label));
          tr.appendChild(el('td', null, every(j.every)));
          tr.appendChild(el('td', null, j.lastAt ? when(j.lastAt) : '—'));
          tr.appendChild(el('td', null, j.lastMs != null && j.lastAt ? (j.lastMs < 1000 ? j.lastMs + ' ms' : (j.lastMs / 1000).toFixed(1) + ' s') : ''));
          var now = el('td');
          now.appendChild(badge(JOB_WORD[j.state] || j.state, j.state === 'on time' ? 'ok' : j.state === 'not yet' ? 'quiet' : 'crit'));
          if (j.failsInRow) now.appendChild(el('span', 'ih-why', ' ' + j.failsInRow + ' in a row: ' + (j.lastDetail || '')));
          tr.appendChild(now);
          t.appendChild(tr);
        });
        jobs.appendChild(t);
        if (!failed.error && failed.data.length) {
          var det = el('details', 'rk-table');
          det.appendChild(el('summary', null, 'The last failed runs (' + failed.data.length + ')'));
          failed.data.forEach(function (r) {
            det.appendChild(el('p', 'ih-gone', when(r.at) + ' — ' + r.job + ': ' + (r.detail || 'no reason given')));
          });
          jobs.appendChild(det);
        }
      }

      /* Build 98: what the database has, every SQL file and the parts a
         restore of an older copy can leave out: supabase-status.sql's own
         report, as the newest backup copy asked it of the database. The
         lines that are not present come word for word, with what to run. */
      function statusOf(r) {
        var row = r && !r.error && r.data && r.data[0];
        var st = row && row.status;
        var fact;
        if (!st) {
          fact = ['All SQL files', r && r.error && !/backup_runs|does not exist|schema cache|PGRST20[25]/i.test(String(r.error.message || ''))
            ? 'could not be read: ' + (r.error.message || '')
            : 'asked by each backup copy, once the backups are set up (Settings > Backups). Until then, run supabase-status.sql in the SQL Editor: it only reads.'];
        } else if (st.error) {
          fact = ['All SQL files', 'the copy made ' + at(st.at || row.at) + ' could not ask: ' + st.error + '. Run supabase-status.sql in the SQL Editor.', 'ih-bad'];
        } else {
          var all = st.present === st.files;
          var restore = 'live updates ' + (st.realtime || []).join(' of ') + ', picture-storage rules ' + (st.rules || []).join(' of ') + ', pg_net ' + st.pgNet;
          var gaps = (st.lines || []).length > 0;
          fact = ['All SQL files',
            (all ? 'all ' + st.files + ' present' : st.present + ' of ' + st.files + ' present: ' + st.missing + ' missing, ' + st.partial + ' part missing') +
            '; ' + restore + ' · as the copy made ' + at(st.at || row.at) + ' found (supabase-status.sql)',
            all && !gaps ? 'ih-good' : 'ih-bad'];
        }
        var det = null;
        if (st && st.lines && st.lines.length) {
          det = el('details', 'rk-table ih-status');
          det.open = true;
          det.appendChild(el('summary', null, 'Not present (' + st.lines.length + '): what to run, in this order'));
          st.lines.forEach(function (l) {
            var p = el('p', 'ih-gone');
            p.appendChild(el('strong', null, (l.n ? l.n + '. ' : '') + l.area));
            p.appendChild(document.createTextNode(' — ' + l.item + ' — ' + l.status));
            p.appendChild(el('span', 'ih-todo', l.todo));
            det.appendChild(p);
          });
        }
        return { fact: fact, list: det };
      }

      function drawBackups(b) {
        backups.innerHTML = '';
        backups.appendChild(el('h3', null, 'Backups and the drill'));
        if (b.error) {
          backups.appendChild(el('p', 'an-note', /backup_runs|does not exist|schema cache|PGRST20[25]/i.test(String(b.error.message || ''))
            ? 'Run supabase-backup.sql, then set the backups up (Settings > Backups).' : 'The record could not be read: ' + (b.error.message || '')));
          return;
        }
        var copies = b.data.filter(function (r) { return r.kind === 'copy'; });
        var drills = b.data.filter(function (r) { return r.kind === 'drill'; });
        if (!copies.length) {
          backups.appendChild(el('p', 'bk-big', 'No copy yet: the backups are not set up (Settings > Backups says how).'));
          return;
        }
        var last = copies[0], drill = drills[0];
        var late = Date.now() - new Date(last.at).getTime() > 5 * 3600000;
        backups.appendChild(facts([
          ['The last copy', at(last.at) + (last.ok ? ', checked by restoring it' : ', which DID NOT CHECK OUT'), last.ok && !late ? 'ih-good' : 'ih-bad'],
          late ? ['Late', 'no copy for more than five hours (one is made every two hours)', 'ih-bad'] : null,
          ['The last drill', drill ? at(drill.at) + (drill.ok ? ', passed' : ', DID NOT PASS') : 'not yet']
        ]));
        if (!drill || Date.now() - new Date(drill.at).getTime() > 92 * 86400000) {
          backups.appendChild(el('p', 'bk-due', 'A drill is due: every three months, open a copy with your key and restore it (RECOVERY.md, “The drill”).'));
        }
      }

      function drawAlerts(s, setUp) {
        alerts.innerHTML = '';
        alerts.appendChild(el('h3', null, 'Alerts'));
        alerts.appendChild(el('p', 'an-note ih-sub', 'A critical problem is sent at once, by email and to the owner’s phone, and again after the quiet time while it lasts. ' +
          'The rest wait for the daily summary, sent from seven in the morning, only when there is something to say. Until "Send alerts" is ticked, the monitor only watches.'));
        var form = el('div', 'ih-form');
        function tick(label, on, hint) {
          var l = el('label', 'ih-tick');
          var c = el('input'); c.type = 'checkbox'; c.checked = !!on;
          l.appendChild(c); l.appendChild(document.createTextNode(' ' + label));
          if (hint) l.appendChild(el('span', 'ih-hint', ' ' + hint));
          form.appendChild(l);
          return c;
        }
        var send = tick('Send alerts', s.send === true, '(unticked, the monitor only watches)');
        var byMail = tick('By email', s.email !== false);
        var toWrap = el('label', 'ih-field', 'To ');
        var to = el('input'); to.type = 'text'; to.placeholder = 'the owner’s address'; to.value = String(s.to || '');
        to.setAttribute('aria-label', 'Email the alerts to');
        toWrap.appendChild(to);
        toWrap.appendChild(el('span', 'ih-hint', ' up to five addresses, with commas; empty sends to the owner’s'));
        form.appendChild(toWrap);
        var byPhone = tick('To the owner’s phone', s.phone !== false, '(where “Notify me here” was pressed in Live Chats)');
        var daily = tick('The daily summary', s.summary !== false, '(by email)');
        var qWrap = el('label', 'ih-field', 'Quiet time ');
        var quiet = el('input'); quiet.type = 'number'; quiet.min = '1'; quiet.max = '48'; quiet.value = String(s.quietHours || 6);
        quiet.setAttribute('aria-label', 'Quiet time in hours');
        qWrap.appendChild(quiet); qWrap.appendChild(el('span', 'ih-hint', ' hours before the same problem is sent again'));
        form.appendChild(qWrap);
        alerts.appendChild(form);
        var acts = el('div', 'rk-acts');
        var save = el('button', 'btn btn-gold btn-sm', 'Save');
        var test = el('button', 'btn btn-out btn-sm', 'Send a test alert');
        save.type = test.type = 'button';
        acts.appendChild(save); acts.appendChild(test);
        alerts.appendChild(acts);
        var said = el('p', 'rk-said');
        alerts.appendChild(said);
        if (!setUp) { save.disabled = true; test.disabled = true; said.textContent = 'Run supabase-monitor.sql first.'; }

        save.addEventListener('click', function () {
          var list = to.value.split(/[,;\s]+/).filter(Boolean);
          var bad = list.filter(function (a) { return !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(a); });
          if (bad.length) { said.className = 'rk-said err'; said.textContent = 'Not an email address: ' + bad.join(', '); return; }
          if (list.length > 5) { said.className = 'rk-said err'; said.textContent = 'Five addresses at most.'; return; }
          var q = Math.round(Number(quiet.value));
          if (!(q >= 1 && q <= 48)) { said.className = 'rk-said err'; said.textContent = 'The quiet time is between 1 and 48 hours.'; return; }
          save.disabled = true;
          var values = { send: send.checked, email: byMail.checked, phone: byPhone.checked, to: list.join(', '), summary: daily.checked, quietHours: q };
          store.savePrivate('monitor', values).then(function () {
            said.className = 'rk-said ok';
            said.textContent = values.send ? 'Saved. Alerts are on.' : 'Saved. Alerts are off: the monitor only watches.';
          }, function (e) {
            said.className = 'rk-said err';
            said.textContent = 'Not saved: ' + ((e && e.message) || 'the database refused it');
          }).then(function () { save.disabled = false; });
        });

        test.addEventListener('click', function () {
          test.disabled = true;
          said.className = 'rk-said'; said.textContent = 'Sending…';
          token().then(function (t) {
            if (!t) throw new Error('Sign in again, then try.');
            return fetch('/.netlify/functions/monitor-test', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: '{}' });
          }).then(function (res) {
            return res.json().catch(function () { return {}; }).then(function (b) { return { ok: res.ok, b: b || {} }; });
          }).then(function (r) {
            if (!r.ok) throw new Error(r.b.error || 'The test could not be sent.');
            said.className = 'rk-said ' + (/^sent/.test(r.b.email || '') || /^sent/.test(r.b.phone || '') ? 'ok' : 'err');
            said.textContent = 'Email: ' + (r.b.email || 'off') + '. Phone: ' + (r.b.phone || 'off') + '.' +
              (r.b.alertsOn ? '' : ' (Alerts themselves are still off until "Send alerts" is ticked and saved.)');
          }).catch(function (e) {
            said.className = 'rk-said err';
            said.textContent = (e && e.message) || 'The test could not be sent.';
          }).then(function () { test.disabled = false; });
        });
      }

      load().catch(function (e) {
        overall.innerHTML = '';
        overall.appendChild(el('p', 'ih-verdict ih-err', 'This page could not be read: ' + ((e && e.message) || e)));
        tell && tell('Infrastructure Health could not be read.');
      });
    }
  });
})();
