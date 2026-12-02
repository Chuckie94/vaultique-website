/* ===========================================================================
   THE STAFF SIGN-IN WATCH -- build 93

   netlify/functions/_staff.js, staff-signin.js (the admin page's check-in
   and its wrong passwords) and staff-watch.js (every fifteen minutes,
   Supabase's own record of sign-ins). Run as Netlify runs them, against a
   stand-in for this website's Supabase: the staff, their sign-ins as
   supabase-accounts.sql keeps them, Supabase's record as
   staff_sessions_since() hands it out, and the throttle's counts.
   =========================================================================== */
const http = require('http');
const path = require('path');

let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x ? '\n      ' + x : '')); } };
const J = JSON.stringify;

const OWNER = { id: '0a0a0a0a-0000-0000-0000-0000000000a1', email: 'owner@shop.test', role: 'owner', active: true };
const AGENT = { id: '0b0b0b0b-0000-0000-0000-0000000000b2', email: 'agent@shop.test', role: 'agent', active: true };
const CUSTOMER = { id: '0c0c0c0c-0000-0000-0000-0000000000c3', email: 'customer@mail.test' };
const TOKENS = {};   // token -> user
function jwt(user, sid) {
  const t = 'h.' + Buffer.from(J({ sub: user.id, session_id: sid, aal: 'aal1' })).toString('base64url') + '.s';
  TOKENS[t] = user;
  return t;
}

let ROWS, SESSIONS, THROTTLE, MAILS, OLD_DB, NEXT;
function reset() { ROWS = []; SESSIONS = []; THROTTLE = {}; MAILS = []; OLD_DB = false; NEXT = 1; }
reset();

const read = (req) => new Promise((r) => { let d = ''; req.on('data', (c) => { d += c; }); req.on('end', () => r(d)); });
function filterRows(rows, sp) {
  let out = rows.slice();
  for (const [k, v] of sp) {
    if (k === 'select' || k === 'order' || k === 'limit') continue;
    if (k === 'or') {
      const m = /^\(session_id\.is\.null,session_id\.neq\.([0-9a-f-]+)\)$/.exec(v);
      out = out.filter((r) => r.session_id === null || r.session_id !== m[1]);
      continue;
    }
    const m = /^(eq|lt|in|ilike)\.(.*)$/.exec(v);
    if (!m) throw new Error('filter not understood ' + k + '=' + v);
    if (m[1] === 'eq') out = out.filter((r) => String(r[k]) === m[2]);
    if (m[1] === 'ilike') out = out.filter((r) => String(r[k]).toLowerCase() === m[2].replace(/\\(.)/g, '$1').toLowerCase());
    if (m[1] === 'lt') out = out.filter((r) => Date.parse(r[k]) < Date.parse(m[2]));
    if (m[1] === 'in') { const set = m[2].replace(/^\(|\)$/g, '').split(','); out = out.filter((r) => set.indexOf(String(r[k])) > -1); }
  }
  if (sp.get('order') === 'at.desc') out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return out;
}
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname;
  const body = await read(req);
  const send = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(o === undefined ? '' : J(o)); };
  const auth = req.headers.authorization || '';
  if (p === '/web/auth/v1/user') {
    const who = TOKENS[auth.replace(/^Bearer /, '')];
    return who ? send(200, who) : send(401, { msg: 'invalid JWT' });
  }
  if (p === '/web/rest/v1/site_settings') {
    const key = (u.searchParams.get('key') || '').replace('eq.', '');
    if (key === 'general') return send(200, [{ data: { businessName: 'Vaultique', timezone: 'Africa/Lusaka' } }]);
    if (key === 'notifications') return send(200, [{ data: { emailEnabled: true, smtpHost: 'smtp.example', senderEmail: 'shop@example.com' } }]);
    return send(200, []);
  }
  if (auth !== 'Bearer service-key') return send(401, { message: 'service key only' });
  if (p === '/web/rest/v1/site_settings_private') return send(200, [{ data: { smtpPassword: 'x' } }]);
  const b = body ? JSON.parse(body) : {};
  if (p === '/web/rest/v1/rpc/throttle') {
    const k = b.p_bucket + '|' + b.p_key;
    if ((THROTTLE[k] || 0) >= b.p_max) return send(400, { code: 'P0429', message: 'Too many tries just now. Please wait a little and try again.' });
    THROTTLE[k] = (THROTTLE[k] || 0) + 1;
    return send(204);
  }
  if (p === '/web/rest/v1/rpc/staff_sessions_since') {
    if (OLD_DB) return send(404, { code: 'PGRST202', message: 'Could not find the function public.staff_sessions_since' });
    return send(200, SESSIONS.filter((s) => Date.parse(s.at) > Date.parse(b.p_since)));
  }
  if (p === '/web/rest/v1/admins') {
    const all = [OWNER, AGENT];
    return send(200, filterRows(all, u.searchParams).slice(0, Number(u.searchParams.get('limit') || 99)));
  }
  if (p === '/web/rest/v1/staff_signins') {
    if (OLD_DB) return send(404, { code: 'PGRST205', message: 'Could not find the table public.staff_signins in the schema cache' });
    if (req.method === 'GET') return send(200, filterRows(ROWS, u.searchParams));
    if (req.method === 'POST') {
      if (b.session_id && ROWS.some((r) => r.session_id === b.session_id)) {
        return send(409, { code: '23505', message: 'duplicate key value violates unique constraint "staff_signins_session"' });
      }
      const row = Object.assign({ id: NEXT++, alerted_at: null, detail: {} }, b);
      ROWS.push(row);
      return send(201, [row]);
    }
    if (req.method === 'PATCH') {
      const hit = filterRows(ROWS, u.searchParams);
      hit.forEach((r) => Object.assign(r, b));
      return send(200, hit);
    }
    if (req.method === 'DELETE') {
      const gone = filterRows(ROWS, u.searchParams);
      ROWS = ROWS.filter((r) => gone.indexOf(r) < 0);
      return send(200, gone);
    }
  }
  send(404, { path: p });
});

const UA_PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const UA_PC_NEWER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';
const UA_PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const geo = (code, city) => Buffer.from(J({ city, country: { code, name: code } })).toString('base64');

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  Object.assign(process.env, {
    WEB_SUPABASE_URL: base + '/web', WEB_SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-key', URL: 'https://shop.example',
  });
  const F = path.join(__dirname, '..', 'netlify', 'functions');
  require(path.join(F, 'send-email'))._internals.sendMail = async (m) => { MAILS.push(m); };
  const S = require(path.join(F, '_staff'));
  const signin = require(path.join(F, 'staff-signin')).handler;
  const watch = require(path.join(F, 'staff-watch'))._internals;
  const checkIn = (token, ua, ip, g) => signin({
    httpMethod: 'POST', body: J({ event: 'signin' }),
    headers: Object.assign({ authorization: token ? 'Bearer ' + token : '', 'user-agent': ua || UA_PC,
                             'x-nf-client-connection-ip': ip || '41.72.10.9' }, g ? { 'x-nf-geo': g } : {}),
  }).then((r) => ({ code: r.statusCode, body: JSON.parse(r.body || '{}') }));
  const wrong = (email, ip) => signin({ httpMethod: 'POST', body: J({ event: 'failed', email }),
                                        headers: { 'x-nf-client-connection-ip': ip || '41.72.10.9' } })
    .then((r) => JSON.parse(r.body || '{}').wait);

  try {
    console.log('\nThe kind of device, and the network');
    is(S.deviceOf(UA_PC).label === 'Chrome on Windows' && S.deviceOf(UA_PHONE).label === 'Safari on iPhone',
       'a browser and a system, in plain words', S.deviceOf(UA_PC).label + ' / ' + S.deviceOf(UA_PHONE).label);
    is(S.deviceOf(UA_PC).key === S.deviceOf(UA_PC_NEWER).key, 'a browser updating itself is not a new device');
    is(S.deviceOf('curl/8.5.0').label === 'a program (curl)' && S.deviceOf('').label === 'an unknown device',
       'a program asking directly says so');
    is(S.networkOf('203.0.113.45') === '203.0.113.x' && S.networkOf('::ffff:41.72.10.9') === '41.72.10.x' &&
       S.networkOf('2c0f:fc88:1:2:3::5') === '2c0f:fc88:1::/48' && S.networkOf('nonsense') === null,
       'only the network is kept, never the whole address');

    console.log('\nThe admin page, entered');
    let r = await checkIn(null);
    is(r.code === 401, 'without a sign-in: refused');
    r = await checkIn(jwt(CUSTOMER, '5e550000-0000-0000-0000-0000000000c3'));
    is(r.code === 403 && ROWS.length === 0, 'a customer: refused, nothing written');
    r = await checkIn(jwt(AGENT, '5e550000-0000-0000-0000-000000000001'), UA_PC, '41.72.10.9', geo('ZM', 'Lusaka'));
    const first = ROWS[0] || {};
    is(r.code === 200 && first.seen_by === 'admin' && first.device === 'Chrome on Windows' && first.country === 'ZM' &&
       first.city === 'Lusaka' && first.network === '41.72.10.x' && first.session_id === '5e550000-0000-0000-0000-000000000001',
       'the first sign-in is written down: the device, the network, the country and town', J(first));
    is(MAILS.length === 0, 'and nobody is emailed: there is nothing to compare it with yet');
    is(!J(first).includes('41.72.10.9') && !J(first).includes('AppleWebKit'),
       'neither the whole address nor the browser\'s own description is kept');
    r = await checkIn(jwt(AGENT, '5e550000-0000-0000-0000-000000000002'), UA_PC_NEWER, '41.72.11.3', geo('ZM', 'Kitwe'));
    is(ROWS.length === 2 && MAILS.length === 0, 'the same kind of device in the same country: written down, nobody bothered');
    r = await checkIn(jwt(AGENT, '5e550000-0000-0000-0000-000000000002'), UA_PC_NEWER, '41.72.11.3', geo('ZM', 'Kitwe'));
    is(ROWS.length === 2 && MAILS.length === 0, 'the page opened again in the same sign-in: nothing more');

    console.log('\nSomething new');
    r = await checkIn(jwt(AGENT, '5e550000-0000-0000-0000-000000000003'), UA_PHONE, '41.72.12.1', geo('ZM', 'Lusaka'));
    const toOwner = MAILS.find((m) => m.to === 'owner@shop.test');
    const toAgent = MAILS.find((m) => m.to === 'agent@shop.test');
    is(r.body.alerted && toOwner && /New sign-in to the admin: agent@shop\.test/.test(toOwner.subject) &&
       /a kind of device this account has not signed in from before/.test(toOwner.text) && /Safari on iPhone/.test(toOwner.text) &&
       /Lusaka, ZM/.test(toOwner.text), 'a new kind of device: the owner is emailed, with what, where and when', toOwner && toOwner.text);
    is(/Sign out everywhere/.test(toOwner.text) && /New password/.test(toOwner.text), 'and told what to do if it was not them');
    is(toAgent && /If this was you, there is nothing to do/.test(toAgent.text), 'the person themselves is told too');
    is(!!(ROWS.find((x) => x.session_id === '5e550000-0000-0000-0000-000000000003') || {}).alerted_at, 'and the alert is noted, so it is sent once');
    MAILS = [];
    r = await checkIn(jwt(AGENT, '5e550000-0000-0000-0000-000000000004'), UA_PC, '102.68.1.1', geo('ZA', 'Johannesburg'));
    const ownerZA = MAILS.find((m) => m.to === 'owner@shop.test');
    is(ownerZA && /a country this account has not signed in from before/.test(ownerZA.text) && /Johannesburg, ZA/.test(ownerZA.text),
       'a new country: the owner is emailed', ownerZA && ownerZA.text);
    MAILS = [];
    await checkIn(jwt(OWNER, '5e550000-0000-0000-0000-0000000000a1'), UA_PC, '41.72.10.9', geo('ZM', 'Lusaka'));
    await checkIn(jwt(OWNER, '5e550000-0000-0000-0000-0000000000a2'), UA_PHONE, '41.72.10.9', geo('ZM', 'Lusaka'));
    is(MAILS.length === 1 && MAILS[0].to === 'owner@shop.test', 'the owner\'s own new device: one email, to the owner', J(MAILS.map((m) => m.to)));

    console.log('\nThe fifteen-minute watch');
    MAILS = [];
    const now = Date.now();
    SESSIONS = [
      { session_id: '5e550000-0000-0000-0000-000000000003', user_id: AGENT.id, email: AGENT.email, role: 'agent',
        at: new Date(now - 30 * 60000).toISOString(), user_agent: UA_PHONE, ip: '41.72.12.1' },
      { session_id: '5e550000-0000-0000-0000-000000000009', user_id: AGENT.id, email: AGENT.email, role: 'agent',
        at: new Date(now - 10 * 60000).toISOString(), user_agent: 'python-requests/2.31', ip: '185.220.101.4' },
      { session_id: '5e550000-0000-0000-0000-00000000000a', user_id: AGENT.id, email: AGENT.email, role: 'agent',
        at: new Date(now - 30000).toISOString(), user_agent: UA_PC, ip: '41.72.10.9' },
    ];
    const before = ROWS.length;
    let w = await watch.run(now);
    const found = ROWS.find((x) => x.session_id === '5e550000-0000-0000-0000-000000000009') || {};
    is(w.recorded === 1 && ROWS.length === before + 1 && found.seen_by === 'watch' && found.device === 'a program (python-requests)'
       && found.network === '185.220.101.x', 'a sign-in that never opened the admin page is found and written down', J(w) + ' ' + J(found));
    const wm = MAILS.find((m) => m.to === 'owner@shop.test');
    is(wm && /the admin page was not opened/.test(wm.text) && /a program \(python-requests\)/.test(wm.text),
       'a new kind of device found that way: the owner is told it never opened the admin page', wm && wm.text);
    is(ROWS.filter((x) => x.session_id === '5e550000-0000-0000-0000-000000000003').length === 1,
       'a sign-in the admin page already wrote down is passed over');
    is(!ROWS.some((x) => x.session_id === '5e550000-0000-0000-0000-00000000000a'),
       'one younger than two minutes is left for the admin page, which knows where it is');
    MAILS = [];
    w = await watch.run(now + 60000);
    is(w.recorded === 0 && MAILS.length === 0, 'the next run: nothing twice');
    r = await checkIn(jwt(AGENT, '5e550000-0000-0000-0000-000000000009'), 'python-requests/2.31', '185.220.101.4', geo('DE', 'Frankfurt'));
    const upd = ROWS.find((x) => x.session_id === '5e550000-0000-0000-0000-000000000009') || {};
    is(upd.seen_by === 'admin' && upd.country === 'DE' && ROWS.filter((x) => x.session_id === upd.session_id).length === 1,
       'that sign-in opening the admin later: the same line, now with its country', J(upd));
    ROWS.push({ id: 999, at: new Date(now - 200 * 86400000).toISOString(), user_id: AGENT.id, session_id: null,
                seen_by: 'admin', device: 'old', device_key: 'old', network: null, country: null });
    w = await watch.run(now + 120000);
    is(w.pruned === 1 && !ROWS.some((x) => x.id === 999), 'kept for 180 days, then let go');
    OLD_DB = true;
    w = await watch.run(now);
    is(w.skipped === 'supabase-accounts.sql has not been run', 'before supabase-accounts.sql: it says so and does nothing');
    r = await checkIn(jwt(AGENT, '5e550000-0000-0000-0000-0000000000ff'));
    is(r.code === 200 && r.body.skipped, 'and the admin page carries on, its check-in quietly skipped', J(r));
    OLD_DB = false;

    console.log('\nWrong passwords on the admin\'s sign-in page');
    MAILS = []; THROTTLE = {};
    const waits = [];
    for (let i = 0; i < 4; i++) waits.push(await wrong('Agent@Shop.test', '41.72.10.' + (i + 1)));
    is(J(waits) === '[0,0,0,0]' && MAILS.length === 0, 'four wrong in fifteen minutes, from four devices: nothing yet', J(waits));
    const fifth = await wrong('agent@shop.test', '41.72.10.9');
    const alarm = MAILS.find((m) => m.to === 'owner@shop.test');
    is(fifth === 900 && alarm && /5 wrong passwords in fifteen minutes for agent@shop\.test/.test(alarm.text),
       'the fifth, on any device: everybody trying that account waits fifteen minutes, and the owner is told', fifth + ' ' + (alarm && alarm.text));
    is((await wrong('agent@shop.test', '41.72.10.9')) === 900 && MAILS.length === 1, 'the sixth: still waiting, and no second email within the hour');
    const strangerWaits = [];
    for (let i = 0; i < 6; i++) strangerWaits.push(await wrong('nobody@else.test', '41.72.20.' + i));
    is(J(strangerWaits) === J(waits.concat([900, 900])) && MAILS.length === 1,
       'an address that is not on the staff gets exactly the same answers, and nobody is emailed: the page tells nobody who works here',
       J(strangerWaits));
    let flood = 0;
    for (let i = 0; i < 61; i++) flood = await wrong('x' + i + '@else.test', '198.51.100.99');
    is(flood === 900, 'one connection reporting endlessly is itself made to wait');
    is((await wrong('not an address')) === 0, 'something that is not an address changes nothing');
    const bad = await signin({ httpMethod: 'POST', body: J({ event: 'nonsense' }), headers: {} });
    is(bad.statusCode === 400, 'anything else is refused');
  } catch (e) {
    failures++; console.log('  ✗ the test itself failed: ' + (e && e.stack || e));
  } finally {
    server.close();
  }
  console.log('\n  ' + (failures ? failures + ' of ' + checks + ' checks FAILED' : 'the staff sign-in watch: all ' + checks + ' checks passed'));
  process.exit(failures ? 1 : 0);
})();
