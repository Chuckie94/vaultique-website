/* =====================================================================
   Vaultique Boutique Point — "Send a test alert"             (build 95)
   ---------------------------------------------------------------------
   Admin > Infrastructure Health > Alerts. One test alert, sent the way a
   real one goes: by email to the alerts' address (the owner's, unless
   another is set), and to the owner's phone, where "Notify me here" was
   pressed in Live Chats. Whether alerts are switched on or not, so the
   two ways can be tried before they are.

   Only the owner, or a role with Settings ticked (may_monitor, from
   supabase-monitor.sql); five an hour from one connection (_limits.js).
   It says only whether each way took it: no address is sent back.
   ===================================================================== */
'use strict';
const P = require('./_pay');
const LIM = require('./_limits');
const M = require('./_monitor');

exports.handler = async function (event) {
  if (event.httpMethod !== 'POST') return P.json(405, { error: 'Use POST.' });
  const h = event.headers || {};
  const token = String(h.authorization || h.Authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (!token || !(await P.callerMay(token, 'may_monitor'))) {
    return P.json(403, { error: 'Only the owner, or a role with Settings ticked, can send a test alert (and supabase-monitor.sql must have been run).' });
  }
  if (await LIM.over(event, 'monitor_test')) {
    return LIM.refused('monitor_test', 'That is a lot of test alerts in an hour. Please wait a little.');
  }

  let raw = {};
  try {
    const got = await P.svc('GET', 'site_settings_private?key=eq.monitor&select=data');
    raw = (got && got[0] && got[0].data) || {};
  } catch (e) { raw = {}; }
  const settings = M.settingsFrom(raw);
  const tz = await require('./_staff').zone();
  const link = P.siteOrigin(event) + '/admin.html#/health';
  const out = { email: 'off', phone: 'off', alertsOn: settings.send };

  if (settings.email) {
    let to = settings.to;
    if (!to.length) {
      const own = await P.svc('GET', 'admins?role=eq.owner&select=email&limit=3').catch(() => []);
      to = (own || []).map((r) => String(r.email || '').trim()).filter((e) => M.MAILISH.test(e));
    }
    if (!to.length) out.email = 'not sent: there is no address to send it to';
    else {
      const m = await testAlertMail(tz, link);
      const sent = await require('./_mail').shopMail(to.join(', '), m.subject, m.lines);
      out.email = sent ? 'sent to ' + to.length + ' address' + (to.length > 1 ? 'es' : '')
                       : 'not sent: the email could not be sent (the Email line on this page says why)';
    }
  }
  if (settings.phone) {
    const r = await require('./chat-push').toOwners({
      title: 'Test alert', body: 'Alerts from the shop\'s monitor reach this device.', url: '/admin.html#/health', tag: 'monitor-test',
    });
    out.phone = r && r.sent ? 'sent to ' + r.sent + ' device' + (r.sent > 1 ? 's' : '') : 'not sent: ' + ((r && r.why) || 'the push could not be sent');
  }
  return P.json(200, out);
};

/* BUILD 102 · the test alert's words are in Settings > Emails. */
async function testAlertMail(tz, link) {
  const m = await require('./_emails').compose('monitorTest', { when: M.whenIn(Date.now(), tz), health_link: link });
  return { subject: m.subject, lines: m.lines };
}
exports._internals = { testAlertMail };
