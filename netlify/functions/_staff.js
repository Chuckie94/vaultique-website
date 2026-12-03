/* =====================================================================
   Vaultique Boutique Point — the staff sign-in watch (website build 93)
   ---------------------------------------------------------------------
   Every sign-in to a member of staff's account is written down
   (staff_signins, supabase-accounts.sql), from two places:

     staff-signin.js   the admin page, the moment somebody enters it: the
                       device, and the country and town Netlify reads from
                       the connection
     staff-watch.js    every fifteen minutes, Supabase's own record of
                       sign-ins (auth.sessions): one that never opened the
                       admin page is found too

   A device of a kind this account has not signed in from before, or a
   country it has not signed in from before, is emailed to the owner, and
   to the person themselves when they are not the owner. The very first
   sign-in recorded for somebody is not: there is nothing to compare it
   with yet.

   And wrong passwords typed on the admin's sign-in page are counted for
   each account, across every device: after five in fifteen minutes the
   page makes everybody trying that account wait, and the owner is told
   (once an hour). Somebody skipping the page and asking Supabase
   directly is not counted here: Supabase's own limit on sign-ins is the
   floor for that (SETUP.md, "Staff accounts").

   WHAT IS KEPT, AND WHAT IS NOT. The kind of device ("Chrome on
   Windows"), the first three parts of the internet address (the network,
   203.0.113.x, never the whole address), and the country and town. Kept
   180 days. Never a password, never the browser's full description.
   ===================================================================== */
'use strict';
const crypto = require('crypto');
const P = require('./_pay');
const M = require('./_mail');
const { settings } = require('./_seo-data');

const KEEP_DAYS = 180;
const FAILS_ALLOWED = 5;          // wrong passwords for one account ...
const FAILS_WINDOW = '15 minutes'; // ... in this long, then everybody waits
const WAIT_SECONDS = 15 * 60;
const enc = encodeURIComponent;

/* "Chrome on Windows": the kind of device, from the browser's own
   description. The version is left out on purpose, so that a browser
   updating itself is not a new device. */
function deviceOf(ua) {
  const s = String(ua || '');
  if (!s.trim()) return { label: 'an unknown device', key: 'unknown' };
  let browser = null;
  const prog = /\b(curl|Wget|python-requests|python-httpx|aiohttp|Go-http-client|okhttp|node-fetch|undici|axios|PostmanRuntime|Insomnia|supabase-[a-z]+|Deno|Bun)\b/i.exec(s);
  if (prog) browser = 'a program (' + prog[1] + ')';
  else if (/\bEdg(e|A|iOS)?\//.test(s)) browser = 'Edge';
  else if (/\bOPR\/|\bOpera\b/.test(s)) browser = 'Opera';
  else if (/\bSamsungBrowser\//.test(s)) browser = 'Samsung Internet';
  else if (/\bFirefox\/|\bFxiOS\//.test(s)) browser = 'Firefox';
  else if (/\bCriOS\/|\bChrome\//.test(s)) browser = 'Chrome';
  else if (/\bSafari\//.test(s) && /\bVersion\//.test(s)) browser = 'Safari';
  else browser = 'a browser';
  let os = null;
  if (/\biPhone\b/.test(s)) os = 'iPhone';
  else if (/\biPad\b/.test(s)) os = 'iPad';
  else if (/\bAndroid\b/.test(s)) os = 'Android';
  else if (/\bWindows\b/.test(s)) os = 'Windows';
  else if (/\bCrOS\b/.test(s)) os = 'ChromeOS';
  else if (/\bMac OS X\b|\bMacintosh\b/.test(s)) os = 'a Mac';
  else if (/\bLinux\b/.test(s)) os = 'Linux';
  const label = os ? browser + ' on ' + os : browser;
  const key = crypto.createHash('sha256').update(browser + '|' + (os || '')).digest('hex').slice(0, 16);
  return { label: label.slice(0, 80), key };
}

/* The network, never the address: 203.0.113.x, or the first three groups
   of an IPv6 address. */
function networkOf(ip) {
  let s = String(ip || '').trim().replace(/\/\d+$/, '');
  if (!s) return null;
  const v4 = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/i.exec(s);
  if (v4) return v4[1] + '.' + v4[2] + '.' + v4[3] + '.x';
  if (/^[0-9a-f:]+$/i.test(s) && s.indexOf(':') > -1) {
    const groups = s.split('::')[0].split(':').filter(Boolean).slice(0, 3);
    return groups.length ? groups.join(':') + '::/48' : null;
  }
  return null;
}

/* What a sign-in's token says about itself, once Supabase has said the
   token is good (customerFrom checks it there first). */
function claimsOf(token) {
  try {
    return JSON.parse(Buffer.from(String(token || '').split('.')[1] || '', 'base64url').toString('utf8')) || {};
  } catch (e) { return {}; }
}
function bearerOf(event) {
  const h = (event && event.headers) || {};
  return String(h.authorization || h.Authorization || '').replace(/^Bearer\s+/i, '').trim();
}

async function staffById(id) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return null;
  const r = await P.svc('GET', 'admins?id=eq.' + enc(id) + '&select=id,email,role,active');
  return (r && r[0]) || null;
}
async function staffByEmail(email) {
  const e = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || e.length > 200) return null;
  const like = e.replace(/[\\%_]/g, (c) => '\\' + c).replace(/\*/g, '\\*');
  const r = await P.svc('GET', 'admins?email=ilike.' + enc(like) + '&select=id,email,role,active');
  return (r || []).find((x) => String(x.email || '').trim().toLowerCase() === e) || null;
}
async function owners() {
  const r = await P.svc('GET', 'admins?role=eq.owner&select=email&limit=3').catch(() => []);
  return (r || []).map((o) => String(o.email || '').trim()).filter(Boolean);
}

async function zone() {
  try { return ((await settings('general')) || {}).timezone || 'Africa/Lusaka'; } catch (e) { return 'Africa/Lusaka'; }
}
function whenIn(at, tz) {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short',
                                              hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(at)) +
           ' (' + tz.replace(/^.*\//, '').replace(/_/g, ' ') + ' time)';
  } catch (e) { return new Date(at).toISOString(); }
}
const ROLE = (r) => (r === 'owner' ? 'the owner' : r ? 'role ' + r : 'staff');

/* The email about one sign-in, to the owner and to the person. */
async function alertSignIn(row, staff, why) {
  const tz = await zone();
  const where = [row.city, row.country].filter(Boolean).join(', ') || (row.network ? 'network ' + row.network : 'not known');
  const facts = [
    'When: ' + whenIn(row.at, tz),
    'Device: ' + (row.device || 'not known'),
    'Where: ' + where,
    'Seen: ' + (row.seen_by === 'admin' ? 'when the admin page was opened' : 'by the fifteen-minute watch (the admin page was not opened)'),
  ].join('\n');
  const reason = why.join(' and ');
  const toOwners = await owners();
  let sent = false;
  if (toOwners.length) {
    sent = await M.shopMail(toOwners.join(', '), 'New sign-in to the admin: ' + staff.email, [
      staff.email + ' (' + ROLE(staff.role) + ') signed in to {shop}\'s admin from ' + reason + ' this account has not signed in from before.',
      facts,
      'If this was them, there is nothing to do. If it was not: Settings > Users & Roles, "Sign out everywhere" and "New password" for them; ' +
      'for your own account, Settings > Security.',
    ]);
  }
  if (staff.role !== 'owner' && staff.email && toOwners.indexOf(staff.email) < 0) {
    sent = (await M.shopMail(staff.email, 'New sign-in to your {shop} admin account', [
      'Your account signed in to {shop}\'s admin from ' + reason + ' it has not signed in from before.',
      facts,
      'If this was you, there is nothing to do. If it was not, tell the owner at once: they can sign your account out everywhere and give it a new password.',
    ])) || sent;
  }
  return sent;
}

/* Write one sign-in down, and say whether it was new. */
async function record(o) {
  const staff = o.staff;
  const dev = deviceOf(o.ua);
  const network = networkOf(o.ip);
  const geo = o.geo || null;
  const sid = /^[0-9a-f-]{36}$/i.test(String(o.sessionId || '')) ? String(o.sessionId) : null;

  let mine = null;
  if (sid) {
    const r = await P.svc('GET', 'staff_signins?session_id=eq.' + enc(sid) + '&select=id,seen_by,country,city,alerted_at,new_device,new_place');
    mine = (r && r[0]) || null;
  }
  const past = (await P.svc('GET', 'staff_signins?user_id=eq.' + enc(staff.id) +
                                   (sid ? '&or=(session_id.is.null,session_id.neq.' + enc(sid) + ')' : '') +
                                   '&select=device_key,country,network&order=at.desc&limit=200')) || [];
  const known = past.length > 0;
  const newDevice = known && !past.some((p) => p.device_key === dev.key);
  const countries = past.map((p) => p.country).filter(Boolean);
  const newPlace = !!(geo && geo.country && countries.length && countries.indexOf(geo.country) < 0);

  let row;
  if (mine) {
    if (mine.seen_by === 'admin' || !geo) return { recorded: false, alerted: false, row: mine };
    // Found by the watch first; the admin page adds where it is.
    const patch = { seen_by: 'admin', country: geo.country, city: geo.city || null, new_place: newPlace || mine.new_place };
    const r = await P.svc('PATCH', 'staff_signins?id=eq.' + enc(mine.id), patch);
    row = (r && r[0]) || Object.assign({}, mine, patch);
    if (!newPlace || mine.alerted_at) return { recorded: false, alerted: false, row };
  } else {
    const fresh = {
      at: o.at || new Date().toISOString(), user_id: staff.id, email: staff.email || null, session_id: sid,
      seen_by: o.seenBy === 'watch' ? 'watch' : 'admin', device: dev.label, device_key: dev.key,
      network, country: geo && geo.country ? geo.country : null, city: geo && geo.city ? geo.city : null,
      new_device: newDevice, new_place: newPlace,
    };
    try {
      const r = await P.svc('POST', 'staff_signins', fresh);
      row = (r && r[0]) || fresh;
    } catch (e) {
      if (/23505|duplicate key/i.test(String(e && e.message))) return { recorded: false, alerted: false };   // the other way got there first
      throw e;
    }
    if (!newDevice && !newPlace) return { recorded: true, alerted: false, row };
  }
  const why = [];
  if (row.new_device || newDevice) why.push('a kind of device');
  if (newPlace) why.push('a country');
  const sent = await alertSignIn(row, staff, why);
  if (sent && row.id) {
    await P.svc('PATCH', 'staff_signins?id=eq.' + enc(row.id), { alerted_at: new Date().toISOString() }, 'return=minimal').catch(() => {});
  }
  return { recorded: !mine, alerted: sent, row };
}

/* The admin page, entered: this sign-in, with where it is. */
async function checkIn(event) {
  const token = bearerOf(event);
  const id = await P.customerFrom(event);
  if (!id) return { status: 401, body: { error: 'Not signed in.' } };
  const staff = await staffById(id);
  if (!staff) return { status: 403, body: { error: 'Not staff.' } };
  const c = claimsOf(token);
  const h = event.headers || {};
  const r = await record({
    staff, sessionId: c.session_id, seenBy: 'admin', ua: h['user-agent'] || h['User-Agent'],
    ip: P.clientAddr(event), geo: require('./_geo').readGeo(h),
  });
  return { status: 200, body: { recorded: !!r.recorded, alerted: !!r.alerted } };
}

async function countOrStop(bucket, key, max, windowText) {
  if (!key || key === 'unknown') return true;
  try {
    await P.svc('POST', 'rpc/throttle', { p_bucket: bucket, p_key: key, p_max: max, p_window: windowText }, 'return=minimal');
    return true;
  } catch (e) {
    if (/Too many/i.test(String(e && e.message))) return false;
    throw e;
  }
}

/* A wrong password on the admin's sign-in page. The same answer whatever
   the address, so this says nothing about who is on the staff. */
async function failed(event, emailRaw) {
  const email = String(emailRaw || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return { status: 200, body: { wait: 0 } };
  const ip = P.clientAddr(event) || 'unknown';
  // One connection reporting endlessly is itself a guesser.
  if (!(await countOrStop('staff_fail_ip', ip, 60, '1 hour'))) return { status: 200, body: { wait: WAIT_SECONDS } };
  // The database's counter refuses once it holds p_max: four noted, the
  // fifth wrong password is the one that makes everybody wait.
  const under = await countOrStop('staff_fail', email, FAILS_ALLOWED - 1, FAILS_WINDOW);
  if (under) return { status: 200, body: { wait: 0 } };
  const staff = await staffByEmail(email).catch(() => null);
  if (staff && (await countOrStop('staff_fail_alert', email, 1, '1 hour'))) {
    const tz = await zone();
    const geo = require('./_geo').readGeo(event.headers || {});
    const where = geo ? [geo.city, geo.country].filter(Boolean).join(', ') : (networkOf(ip) ? 'network ' + networkOf(ip) : 'not known');
    const lines = [
      FAILS_ALLOWED + ' wrong passwords in fifteen minutes for ' + staff.email + ' (' + ROLE(staff.role) + ') on {shop}\'s admin sign-in page.',
      'Last try: ' + whenIn(Date.now(), tz) + '\nWhere: ' + where,
      'The page now makes everybody trying this account wait fifteen minutes. If it was not ' +
      (staff.role === 'owner' ? 'you' : 'them') + ', the password may be being guessed: change it (Settings > Security, or "New password" in Users & Roles) and make sure two-factor is on.',
    ];
    const to = await owners();
    if (to.length) await M.shopMail(to.join(', '), 'Wrong passwords on the admin: ' + staff.email, lines);
  }
  return { status: 200, body: { wait: WAIT_SECONDS } };
}

module.exports = { deviceOf, networkOf, claimsOf, record, checkIn, failed, staffById, staffByEmail, owners,
                   KEEP_DAYS, FAILS_ALLOWED, WAIT_SECONDS,
                   zone, whenIn };   // build 95: the monitor writes its times the same way
