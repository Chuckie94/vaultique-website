// =====================================================================
// THE STAFF SIGN-IN WATCH: every fifteen minutes (netlify.toml).  BUILD 93
//
// Every sign-in to a member of staff's account in the last two hours, from
// Supabase's own record (auth.sessions, read by staff_sessions_since() in
// supabase-accounts.sql; never changed), that is not written down yet:
// one that never opened the admin page is found this way. A kind of device
// the account has not signed in from before is emailed to the owner
// (_staff.js). Two hours, not fifteen minutes, so that a run that is
// missed or late loses nothing; one already written down is passed over.
// The last two minutes are left to the admin page, which says where the
// sign-in is (staff-signin.js).
//
// And the record is kept to 180 days.
// =====================================================================
'use strict';
const P = require('./_pay');
const S = require('./_staff');

const LOOK_BACK_MS = 2 * 3600 * 1000;
const LEAVE_MS = 2 * 60 * 1000;
const enc = encodeURIComponent;
const iso = (ms) => new Date(ms).toISOString();

async function run(now) {
  now = now || Date.now();
  if (!P.serviceKey()) return { skipped: 'no service key' };
  let list;
  try {
    list = await P.svc('POST', 'rpc/staff_sessions_since', { p_since: iso(now - LOOK_BACK_MS) });
  } catch (e) {
    if (/PGRST202|Could not find the function|database: 404\b/i.test(String(e && e.message))) return { skipped: 'supabase-accounts.sql has not been run' };
    throw e;
  }
  const ripe = (Array.isArray(list) ? list : []).filter((s) => s && s.session_id && Date.parse(s.at) < now - LEAVE_MS);
  const out = { seen: ripe.length, recorded: 0, alerted: 0, pruned: 0 };
  if (ripe.length) {
    const ids = ripe.map((s) => s.session_id);
    const have = new Set(((await P.svc('GET', 'staff_signins?select=session_id&session_id=in.(' + ids.map(enc).join(',') + ')')) || [])
                           .map((r) => r.session_id));
    for (const s of ripe) {
      if (have.has(s.session_id)) continue;
      const r = await S.record({
        staff: { id: s.user_id, email: s.email, role: s.role }, sessionId: s.session_id, at: s.at,
        seenBy: 'watch', ua: s.user_agent, ip: s.ip, geo: null,
      });
      if (r.recorded) out.recorded++;
      if (r.alerted) out.alerted++;
    }
  }
  const gone = await P.svc('DELETE', 'staff_signins?at=lt.' + enc(iso(now - S.KEEP_DAYS * 86400000)), undefined, 'return=representation')
    .catch(() => []);
  out.pruned = Array.isArray(gone) ? gone.length : 0;
  return out;
}

// BUILD 94 · at most once in 5 minutes, however it is reached (_limits.js).
// BUILD 95 · each run recorded: when, how long, worked or not (_monitor.js).
exports.handler = require('./_monitor').recorded('staff-watch', async function () {
  try {
    if (await require('./_limits').tooSoon('staff-watch')) {
      return { statusCode: 200, body: JSON.stringify({ skipped: 'ran less than 5 minutes ago' }) };
    }
    return { statusCode: 200, body: JSON.stringify(await run()) };
  } catch (e) {
    return { statusCode: 500, body: JSON.stringify({ error: String((e && e.message) || e).slice(0, 200) }) };
  }
});
exports._internals = { run, LOOK_BACK_MS, LEAVE_MS };
