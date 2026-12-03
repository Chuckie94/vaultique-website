/* =====================================================================
   Vaultique Boutique Point — /.netlify/functions/staff-signin (build 93)
   ---------------------------------------------------------------------
   The admin page tells the watch about a sign-in (_staff.js):

   POST { event: 'signin' }          with the sign-in's own token, the
                                     moment the admin opens: written down
                                     with the device and where Netlify says
                                     the connection is; a new device or
                                     country is emailed to the owner
   POST { event: 'failed', email }   a wrong password typed on the admin's
                                     sign-in page: counted for that account
                                     across every device; after five in
                                     fifteen minutes everybody trying it is
                                     asked to wait, and the owner is told.
                                     The same answer for any address.

   Before supabase-accounts.sql has been run there is nowhere to write a
   sign-in: the page carries on exactly as before.

   BUILD 94 · a sign-in written down: 30 in ten minutes from one
   connection (_limits.js). Wrong passwords keep their own limits
   (_staff.js: 60 an hour from one connection, five in fifteen minutes
   for one account).
   ===================================================================== */
'use strict';
const P = require('./_pay');
const S = require('./_staff');
const LIM = require('./_limits');

exports.handler = async function (event) {
  if (event.httpMethod !== 'POST') return P.json(405, { error: 'Use POST.' });
  if (!P.serviceKey()) return P.json(200, { skipped: 'not set up' });
  let b;
  try { b = JSON.parse(event.body || '{}') || {}; } catch (e) { return P.json(400, { error: 'That request could not be read.' }); }
  if (b.event === 'signin' && await LIM.over(event, 'staff_checkin')) return LIM.refused('staff_checkin');
  try {
    const r = b.event === 'signin' ? await S.checkIn(event)
            : b.event === 'failed' ? await S.failed(event, b.email)
            : { status: 400, body: { error: 'Unknown request.' } };
    return P.json(r.status, r.body);
  } catch (e) {
    const why = String((e && e.message) || e);
    if (/staff_signins|PGRST205|database: 404/i.test(why)) return P.json(200, { skipped: 'supabase-accounts.sql has not been run' });
    console.error('[staff-signin]', why);
    return P.json(200, { skipped: 'not recorded' });
  }
};
