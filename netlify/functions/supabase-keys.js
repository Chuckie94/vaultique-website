/* =====================================================================
   Vaultique Boutique Point — "Check Supabase's keys"     (build 95, D12)
   ---------------------------------------------------------------------
   Admin > Infrastructure Health > The website and its database. Asks
   Supabase, with the keys the website holds now and in the way the
   website sends them, the questions its own work depends on, and says in
   words what each answer was. For before and after a change of keys
   (KEYS.md, part 3), and whenever in doubt.

   The server's key (SUPABASE_SECRET_KEY when it holds Supabase's newer
   secret key, otherwise SUPABASE_SERVICE_ROLE_KEY), as the functions send
   it (_seo-data.js, keyHeaders):
     1. writes its own row and reads it back (site_settings_private,
        'key-check'): what every order, payment and email needs, and only
        the server's key may do it past the database's row rules;
     2. lists the sign-in service's accounts, as Admin > Users does when
        it makes or removes a member of staff: only the server's key may;
     3. reaches the file store, where the backups copy the pictures from.
   The pages' key (config.js), sent the way the pages send it:
     4. reads the shop's public settings, as every page does;
     5. the sign-in service answers it (customers and staff signing in);
     6. the live connection opens with it (Live Chats, and the figures that
        move by themselves). Tried only where the server has a WebSocket
        (Node 22 or later); otherwise it says it was not tried.

   It never sends back, logs or writes down a key: only its kind (legacy,
   publishable, secret) and which Netlify setting it came from. Its one
   write is its own row, which ends up holding the result, so the page can
   show the last check. Only the owner, or a role with Settings ticked
   (may_monitor, from supabase-monitor.sql); six an hour from one
   connection (_limits.js). Nothing else is changed.
   ===================================================================== */
'use strict';
const crypto = require('crypto');
const P = require('./_pay');
const LIM = require('./_limits');
const { readConfig, serviceKey, serviceKeyFrom, keyHeaders, keyKind } = require('./_seo-data');

const WAIT_MS = 8000;

/* The website's own Supabase (config.js): the only address this asks. */
function siteBase() { return String((readConfig() || {}).url || '').replace(/\/+$/, ''); }

/* One question to Supabase, at a path fixed in check() below. The answer's
   status only: a body is never passed on, because it could hold anything. */
async function ask(path, init) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), WAIT_MS);
  try {
    const res = await fetch(siteBase() + path, Object.assign({}, init, { signal: ctl.signal }));
    let text = '';
    try { text = await res.text(); } catch (e) { text = ''; }
    return { status: res.status, text };
  } catch (e) {
    return { status: 0, text: '', why: e && e.name === 'AbortError' ? 'no answer within 8 seconds' : 'Supabase could not be reached' };
  } finally { clearTimeout(timer); }
}

function words(r) {
  if (!r.status) return r.why || 'no answer';
  if (r.status === 401) return 'Supabase refused the key (401)';
  if (r.status === 403) return 'Supabase refused this with that key (403)';
  if (r.status === 404) return 'not found (404)';
  if (r.status === 429) return 'Supabase asked to wait (429): try again in a few minutes';
  if (r.status >= 500) return 'Supabase had a problem (' + r.status + ')';
  return 'Supabase answered ' + r.status;
}

const json = (t) => { try { return JSON.parse(t); } catch (e) { return null; } };

/* The live connection: open it the way the pages' library does, send one
   heartbeat, and wait for Supabase's "ok". */
function realtime(key) {
  if (typeof WebSocket !== 'function') {
    return Promise.resolve({ ok: null, why: 'not tried: this server has no WebSocket (it comes with Node 22 or later)' });
  }
  const url = siteBase().replace(/^http/i, 'ws') + '/realtime/v1/websocket?apikey=' + encodeURIComponent(key) + '&vsn=1.0.0';
  return new Promise((resolve) => {
    let done = false, ws = null;
    const end = (out) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { ws && ws.close(); } catch (e) { /* already closed */ }
      resolve(out);
    };
    const timer = setTimeout(() => end({ ok: false, why: 'the live connection gave no answer within 8 seconds' }), WAIT_MS);
    try { ws = new WebSocket(url); } catch (e) { return end({ ok: false, why: 'the live connection could not be started' }); }
    ws.onopen = () => {
      try { ws.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: 'kc1' })); }
      catch (e) { end({ ok: false, why: 'the live connection opened but would not take a message' }); }
    };
    ws.onmessage = (m) => {
      const got = json(typeof m.data === 'string' ? m.data : String(m.data || ''));
      if (got && got.ref === 'kc1' && got.event === 'phx_reply') {
        const ok = !!(got.payload && got.payload.status === 'ok');
        end({ ok, why: ok ? 'opened, and answered' : 'opened, but answered with an error' });
      }
    };
    ws.onerror = () => end({ ok: false, why: 'Supabase refused the live connection with that key' });
    ws.onclose = () => end({ ok: false, why: 'Supabase closed the live connection' });
  });
}

async function check() {
  const cfg = readConfig() || {};
  const base = siteBase();
  const pub = String(cfg.key || '').trim();
  const svc = serviceKey();
  const out = {
    at: new Date().toISOString(),
    keys: { public: keyKind(pub), service: keyKind(svc), serviceFrom: serviceKeyFrom() },
    checks: [],
  };
  const add = (who, what, ok, why) => out.checks.push({ who, what, ok, why });

  /* ---- the server's key ---- */
  if (!base || !svc) {
    add('server', 'The server\'s key', false, !base ? 'config.js has no Supabase address' : 'no service key is set in Netlify');
  } else {
    const H = (extra) => Object.assign(keyHeaders(svc), extra || {});
    const stamp = out.at + ' ' + crypto.randomBytes(4).toString('hex');
    const w = await ask('/rest/v1/site_settings_private?on_conflict=key', {
      method: 'POST',
      headers: H({ 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify({ key: 'key-check', data: { stamp, running: true }, updated_at: out.at }),
    });
    let wrote = w.status >= 200 && w.status < 300, why = wrote ? '' : words(w);
    if (wrote) {
      const r = await ask('/rest/v1/site_settings_private?key=eq.key-check&select=data', { headers: H({ Accept: 'application/json' }) });
      const row = r.status === 200 ? (json(r.text) || [])[0] : null;
      wrote = !!(row && row.data && row.data.stamp === stamp);
      why = wrote ? 'wrote its row and read it back' : (r.status === 200 ? 'wrote, but could not read it back' : words(r));
    }
    add('server', 'Write and read the shop\'s private records (orders, payments, email)', wrote, why);

    const u = await ask('/auth/v1/admin/users?page=1&per_page=1', { headers: H({ Accept: 'application/json' }) });
    add('server', 'Manage staff sign-ins (Admin › Users)', u.status === 200,
        u.status === 200 ? 'the sign-in service took the key' : words(u));

    const b = await ask('/storage/v1/bucket', { headers: H({ Accept: 'application/json' }) });
    add('server', 'Reach the file store (the backups\' pictures)', b.status === 200,
        b.status === 200 ? 'the file store took the key' : words(b));
  }

  /* ---- the pages' key, the way the pages send it ---- */
  if (!base || !pub) {
    add('pages', 'The pages\' key', false, 'config.js has no Supabase address or public key');
  } else {
    const H = { apikey: pub, Authorization: 'Bearer ' + pub, Accept: 'application/json' };
    const s = await ask('/rest/v1/site_settings?select=key&limit=1', { headers: H });
    add('pages', 'Read the shop\'s public settings, as every page does', s.status === 200,
        s.status === 200 ? 'the database took the key' : words(s));
    const a = await ask('/auth/v1/health', { headers: { apikey: pub, Accept: 'application/json' } });
    add('pages', 'Signing in (customers and staff)', a.status === 200,
        a.status === 200 ? 'the sign-in service took the key' : words(a));
    const rt = await realtime(pub);
    add('pages', 'The live connection (Live Chats, figures that move by themselves)', rt.ok, rt.why);
  }

  out.passed = out.checks.filter((c) => c.ok === true).length;
  out.failed = out.checks.filter((c) => c.ok === false).length;
  out.notTried = out.checks.filter((c) => c.ok === null).length;

  /* The result, kept in the check's own row for the page. Only if the
     server's key could write at all; nothing else is written. */
  if (base && svc && out.checks[0] && out.checks[0].ok) {
    await ask('/rest/v1/site_settings_private?on_conflict=key', {
      method: 'POST',
      headers: Object.assign(keyHeaders(svc), { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify({ key: 'key-check', updated_at: new Date().toISOString(), data: {
        at: out.at, keys: out.keys, passed: out.passed, failed: out.failed, notTried: out.notTried,
        checks: out.checks.map((c) => ({ who: c.who, what: c.what, ok: c.ok, why: c.why })),
      } }),
    });
  }
  return out;
}

exports.handler = async function (event) {
  if (event.httpMethod !== 'POST') return P.json(405, { error: 'Use POST.' });
  const h = event.headers || {};
  const token = String(h.authorization || h.Authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (!token || !(await P.callerMay(token, 'may_monitor'))) {
    return P.json(403, { error: 'Only the owner, or a role with Settings ticked, can check the keys (and supabase-monitor.sql must have been run).' });
  }
  if (await LIM.over(event, 'supabase_keys')) {
    return LIM.refused('supabase_keys', 'The keys have been checked a lot in the last hour. Please wait a little.');
  }
  return P.json(200, await check());
};
exports.check = check;
