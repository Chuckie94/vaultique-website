/* ===========================================================================
   THE WELCOME EMAIL -- netlify/functions/_welcome.js (build 97)

   The owner: "The welcome email for subscribers is not going through."
   Until build 97 it went only when somebody pressed "Send welcome" in
   Admin > Subscribers; nobody who joined on the website was sent one, and
   the button could answer "not on the list" for a missing key. Now it goes
   by itself when somebody joins, within a time limit, each try is recorded
   on the subscriber's row, and the ones that can pass are tried again by
   the product-alerts job.

   Run as Netlify runs it, against a stand-in for this website's Supabase
   and a small mail server of its own that can be slow, or hang up, on cue.
   =========================================================================== */
const http = require('http');
const net = require('net');
const path = require('path');
const vm = require('vm');
const fs = require('fs');

let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x ? '\n      ' + x : '')); } };
const J = (o) => JSON.stringify(o);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---- a mail server: records each email; slow or rude when told -------- */
let SMTP;
function smtpReset() { SMTP = { seen: [], mode: 'ok', hold: 1500 }; }
smtpReset();
const smtp = net.createServer((sock) => {
  const mode = SMTP.mode;
  let data = false, msg = '', mail = { lines: [] };
  const say = (t) => { try { sock.write(t + '\r\n'); } catch (e) { /* gone */ } };
  if (mode === 'slow-greeting') setTimeout(() => say('220 mail.test ready'), SMTP.hold);
  else say('220 mail.test ready');
  sock.on('data', (chunk) => {
    for (const line of String(chunk).split('\r\n')) {
      if (!line && !data) continue;
      if (data) {
        if (line === '.') {
          data = false; mail.body = msg; SMTP.seen.push(mail);
          if (mode === 'slow-confirm') { setTimeout(() => say('250 queued'), SMTP.hold); continue; }
          say('250 queued');
          if (mode === 'hang-up') { setTimeout(() => sock.destroy(), 5); }
          continue;
        }
        msg += line + '\n'; continue;
      }
      mail.lines.push(line);
      if (/^EHLO/.test(line)) say('250-mail.test\r\n250 AUTH LOGIN');
      else if (line === 'AUTH LOGIN') { mail.auth = []; say('334 VXNlcm5hbWU6'); }
      else if (mail.auth && mail.auth.length < 2) { mail.auth.push(line); say(mail.auth.length === 1 ? '334 UGFzc3dvcmQ6' : '235 ok'); }
      else if (/^MAIL FROM/.test(line)) say('250 ok');
      else if (/^RCPT TO:<refuse@/.test(line)) say('550 5.1.1 mailbox unavailable on relay-internal-9');
      else if (/^RCPT TO/.test(line)) say('250 ok');
      else if (line === 'DATA') { data = true; msg = ''; say('354 go'); }
      else if (line === 'QUIT') { if (mode !== 'hang-up') say('221 bye'); sock.end(); }
    }
  });
  sock.on('error', () => {});
});
const bodyOf = (m) => Buffer.from(m.body.split('\n\n').slice(1).join(''), 'base64').toString();

/* ---- this website's Supabase ------------------------------------------- */
let SETTINGS, SUBS, PRIV, HITS, BUSY, OLD_DB, LIST_DOWN, PATCHES, GETS;
const now = Date.now();
const ago = (ms) => new Date(Date.now() - ms).toISOString();
function reset() {
  SETTINGS = {
    notifications: { emailEnabled: true, smtpHost: '127.0.0.1', smtpPort: 0, encryption: 'none', smtpUser: 'shop@shop.test',
                     senderEmail: 'shop@shop.test', senderName: 'Vaultique', signature: 'Vaultique, Lusaka' },
    general: { businessName: 'Vaultique' },
  };
  SUBS = [];
  PRIV = { mail_secret: { smtpPassword: 'stored-secret' } };
  HITS = {}; BUSY = false; OLD_DB = false; LIST_DOWN = false; PATCHES = []; GETS = [];
}
reset();
const WELCOME_COLS = ['welcomed_at', 'welcome_tried_at', 'welcome_error', 'welcome_tries'];
function sub(email, extra) {
  const r = Object.assign({ email, created_at: ago(3600e3), unsubscribed_at: null, welcomed_at: null, welcome_tried_at: null,
                            welcome_error: null, welcome_tries: 0 }, extra || {});
  SUBS.push(r);
  return r;
}
function matches(row, q) {
  for (const [k, raw] of q.entries()) {
    if (['select', 'order', 'limit'].includes(k)) continue;
    const m = /^(eq|neq|lt|gt|is|in)\.(.*)$/.exec(raw);
    if (!m) continue;
    const [, op, v] = m, x = row[k];
    if (op === 'eq' && String(x) !== v) return false;
    if (op === 'is' && v === 'null' && x != null) return false;
    if (op === 'in' && !v.replace(/^\(|\)$/g, '').split(',').includes(String(x))) return false;
    if (op === 'lt' && !(x != null && (typeof x === 'number' ? x < Number(v) : String(x) < v))) return false;
    if (op === 'gt' && !(x != null && (typeof x === 'number' ? x > Number(v) : String(x) > v))) return false;
  }
  return true;
}
const PEOPLE = { 'subs-tok': { id: 'u-subs', may: ['subscribers'] }, 'agent-tok': { id: 'u-agent', may: ['chats'] } };
const read = (req) => new Promise((r) => { let d = ''; req.on('data', (c) => d += c); req.on('end', () => r(d)); });
const api = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname.replace(/^\/web/, ''), raw = await read(req);
  const send = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(o === undefined ? '' : J(o)); };
  const tok = String(req.headers.authorization || '').replace('Bearer ', '');
  const service = tok === 'service-key';
  const b = raw ? JSON.parse(raw) : {};
  if (p === '/auth/v1/user') return PEOPLE[tok] ? send(200, { id: PEOPLE[tok].id }) : send(401, {});
  if (p === '/rest/v1/rpc/may') return send(200, !!PEOPLE[tok] && PEOPLE[tok].may.includes(b.p_perm));
  if (p === '/rest/v1/site_settings') {
    const key = (u.searchParams.get('key') || '').replace('eq.', '');
    return send(200, SETTINGS[key] ? [{ data: SETTINGS[key] }] : []);
  }
  if (!service) return send(401, { message: 'permission denied' });
  if (p === '/rest/v1/site_settings_private') {
    if (req.method === 'POST') { PRIV[b.key] = b.data; return send(201); }
    const keys = (u.searchParams.get('key') || '').replace(/^(eq|in)\./, '').replace(/[()]/g, '').split(',');
    return send(200, keys.filter((k) => PRIV[k]).map((k) => ({ key: k, data: PRIV[k] })));
  }
  if (p === '/rest/v1/rpc/throttle') {
    const k = b.p_bucket + '|' + b.p_key;
    HITS[k] = (HITS[k] || 0) + 1;
    if (BUSY || HITS[k] > b.p_max) return send(400, { code: 'P0429', message: 'Too many tries just now.' });
    return send(204);
  }
  if (p === '/rest/v1/subscribers') {
    if (req.method === 'GET') {
      GETS.push(u.search);
      if (LIST_DOWN) return send(503, { message: 'unavailable' });
      const sel = u.searchParams.get('select') || '*';
      if (OLD_DB && WELCOME_COLS.some((c) => sel.includes(c) || u.search.includes(c + '='))) {
        return send(400, { code: '42703', message: 'column subscribers.welcome_tries does not exist' });
      }
      let rows = SUBS.filter((r) => matches(r, u.searchParams));
      rows.sort((a, c) => (a.created_at < c.created_at ? -1 : 1));
      const lim = Number(u.searchParams.get('limit') || 0);
      if (lim) rows = rows.slice(0, lim);
      return send(200, rows.map((r) => {
        const o = Object.assign({}, r);
        if (OLD_DB) WELCOME_COLS.forEach((c) => delete o[c]);
        return o;
      }));
    }
    if (req.method === 'PATCH') {
      if (OLD_DB && WELCOME_COLS.some((c) => c in b)) {
        return send(400, { code: 'PGRST204', message: "Could not find the 'welcome_error' column of 'subscribers' in the schema cache" });
      }
      const hit = SUBS.filter((r) => matches(r, u.searchParams));
      hit.forEach((r) => Object.assign(r, b));
      PATCHES.push({ q: u.search, body: b, rows: hit.length });
      return /return=minimal/.test(req.headers.prefer || '') ? send(204) : send(200, hit);
    }
  }
  send(404, { path: p });
});

(async () => {
  await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
  await new Promise((r) => api.listen(0, '127.0.0.1', r));
  const port = smtp.address().port;
  const base = 'http://127.0.0.1:' + api.address().port;
  Object.assign(process.env, { WEB_SUPABASE_URL: base + '/web', WEB_SUPABASE_ANON_KEY: 'anon-key',
                               SUPABASE_SERVICE_ROLE_KEY: 'service-key', URL: 'https://shop.example' });
  const F = path.join(__dirname, '..', 'netlify', 'functions');
  const SE = require(path.join(F, 'send-email'));
  const W = require(path.join(F, '_welcome'));
  const cfg = (extra) => Object.assign({ smtpHost: '127.0.0.1', smtpPort: port, encryption: 'none', senderEmail: 'shop@shop.test',
                                         to: 'ann@mail.test', subject: 'Hello', text: 'x' }, extra || {});
  const settle = (pr) => pr.then((v) => ({ ok: true, v }), (e) => ({ ok: false, e }));
  const stored = () => { SETTINGS.notifications.smtpPort = port; };

  try {
    stored();
    /* ------------------------------------------------------------------ */
    console.log('\nThe mail sender, within a time limit (send-email.js, sendMail)');
    let t0 = Date.now();
    let r = await settle(SE._internals.sendMail(cfg({ deadlineMs: 4000 })));
    is(r.ok && SMTP.seen.length === 1 && Date.now() - t0 < 2000, 'a mail server that answers: sent, as before, well inside the limit', r.e && r.e.message);
    SMTP.mode = 'slow-greeting'; SMTP.hold = 1500;
    t0 = Date.now();
    r = await settle(SE._internals.sendMail(cfg({ deadlineMs: 400 })));
    let took = Date.now() - t0;
    is(!r.ok && SE._internals.category(r.e) === 'slow' && took < 1000,
       'one that does not even say hello within the limit: given up at the limit, as "slow" (nothing was handed over)', (r.e && r.e.message) + ' after ' + took + ' ms');
    is(/too long to answer, so the email was not sent/.test(SE._internals.SAYS.slow), 'and says so in words that say what happened');
    SMTP.mode = 'slow-confirm'; SMTP.hold = 1500;
    let n0 = SMTP.seen.length;
    t0 = Date.now();
    r = await settle(SE._internals.sendMail(cfg({ deadlineMs: 600 })));
    took = Date.now() - t0;
    is(!r.ok && SE._internals.category(r.e) === 'unconfirmed' && SMTP.seen.length === n0 + 1 && took < 1200,
       'one that takes the message but does not confirm it in time: "unconfirmed", because it may have arrived', (r.e && r.e.message) + ' after ' + took + ' ms');
    is(/may have arrived/.test(SE._internals.SAYS.unconfirmed), 'and says to check before sending it again');
    SMTP.mode = 'hang-up';
    r = await settle(SE._internals.sendMail(cfg({ deadlineMs: 3000 })));
    is(r.ok, 'one that confirms the message and hangs up during the goodbye: sent (saying otherwise would send it twice)', r.e && r.e.message);
    r = await settle(SE._internals.sendMail(cfg()));
    is(r.ok, 'the same without a time limit: sent', r.e && r.e.message);
    /* The line already gone when the goodbye is written: writing QUIT
       fails, as it does on a connection the server has dropped (EPIPE).
       Whether a real server's hang-up reaches the write first is a matter
       of timing, so here the write is made to fail every time. Until build
       97 this failure was passed on, and the shop was told an email that
       had gone had not. */
    const proto = net.Socket.prototype, ownWrite = Object.prototype.hasOwnProperty.call(proto, 'write'), realWrite = proto.write;
    proto.write = function (chunk, enc, cb) {
      if (String(chunk) === 'QUIT\r\n') {
        const done = typeof enc === 'function' ? enc : cb;
        const e = Object.assign(new Error('write EPIPE'), { code: 'EPIPE' });
        process.nextTick(() => { if (typeof done === 'function') done(e); });
        return false;
      }
      return realWrite.apply(this, arguments);
    };
    let r2;
    try {
      SMTP.mode = 'ok';
      n0 = SMTP.seen.length;
      r = await settle(SE._internals.sendMail(cfg({ deadlineMs: 3000 })));
      r2 = await settle(SE._internals.sendMail(cfg()));
    } finally {
      if (ownWrite) proto.write = realWrite; else delete proto.write;
    }
    is(r.ok && r2.ok && SMTP.seen.length === n0 + 2,
       'the line already gone when the goodbye is written: sent, with or without a time limit (until build 97 this counted as a failure)',
       ((r.e || r2.e) || {}).message);
    SMTP.mode = 'slow-confirm'; SMTP.hold = 300;
    r = await settle(SE._internals.sendMail(cfg()));
    is(r.ok, 'without a time limit, a slow server is waited for, as before', r.e && r.e.message);
    smtpReset();
    t0 = Date.now();
    r = await settle(SE._internals.sendMail(cfg({ smtpPort: 1, deadlineMs: 3000 })));
    is(!r.ok && SE._internals.category(r.e) === 'connect' && Date.now() - t0 < 2000,
       'nothing listening: "could not be reached", at once, as before', r.e && r.e.message);

    /* ------------------------------------------------------------------ */
    console.log('\nThe words (Settings > Newsletter)');
    const A = { pub: SETTINGS.notifications, shop: 'Vaultique' };
    let w = W.words({}, 'ann@mail.test', 'https://shop.example', 'Vaultique, Lusaka');
    is(w.subject === 'Welcome to the list' && /^Thank you for joining us\./.test(w.text), 'the starting words when the shop has written none');
    const parts = w.text.split('\n\n');
    is(parts.indexOf('Vaultique, Lusaka') > -1 && parts.indexOf('Vaultique, Lusaka') < parts.findIndex((x) => /^You are receiving this/.test(x)) &&
       /^Unsubscribe in one press: https:\/\/shop\.example\/\.netlify\/functions\/unsubscribe\?t=n\./.test(parts[parts.length - 1]),
       'the message, the signature underneath it, then the footer, then the one-press link: as Settings > Newsletter says', J(parts.map((x) => x.slice(0, 30))));
    is(/^<https:\/\/shop\.example\/\.netlify\/functions\/unsubscribe\?t=n\./.test(w.extra.listUnsubscribe) && w.extra.listUnsubscribePost === 'List-Unsubscribe=One-Click',
       'with the header for the mail client\'s own Unsubscribe button');
    w = W.words({ welcomeSubject: '  ', welcomeEmail: 'Our words.', footer: '' }, 'ann@mail.test', 'https://shop.example', 'Sig');
    is(w.subject === 'Welcome to the list' && /^Our words\.\n\nSig\n\nUnsubscribe in one press: /.test(w.text),
       'a subject left empty falls back; an empty footer is left out; the one-press link never is', J(w.text.slice(0, 60)));
    is(W.autoOn({}) && W.autoOn({ welcomeOnJoin: true }) && !W.autoOn({ welcomeOnJoin: false }) && !W.autoOn({ enabled: false }),
       'goes by itself unless switched off, or the shop runs no list');
    /* The admin's own starting words, read from its file. */
    let captured = null;
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'assets', 'admin', 'settings', 'newsletter.js'), 'utf8'), {
      window: { VBP_ADMIN: { store: { registerDefaults: (k, d) => { captured = d; } }, registerSetting: () => {} } },
    });
    is(captured && captured.welcomeSubject === W.WELCOME.welcomeSubject && captured.welcomeEmail === W.WELCOME.welcomeEmail &&
       captured.footer === W.WELCOME.footer && captured.welcomeOnJoin === true,
       'the website\'s starting words are Settings > Newsletter\'s own, word for word; the switch starts on', J(captured && captured.welcomeOnJoin));

    /* ------------------------------------------------------------------ */
    console.log('\nOne welcome, sent and recorded (_welcome.js, send)');
    reset(); stored(); smtpReset();
    let row = sub('ann@mail.test');
    let out = await W.send(row, 'https://shop.example', { deadlineMs: 4000, by: 'test' });
    let m = SMTP.seen[0];
    is(out.sent === true && out.recorded === true && m && m.lines.includes('RCPT TO:<ann@mail.test>') && m.auth[1] === Buffer.from('stored-secret').toString('base64'),
       'sent with the account as stored, password and all, to that address', J(out));
    is(row.welcomed_at && row.welcome_tried_at === row.welcomed_at && row.welcome_error === null && row.welcome_tries === 1,
       'and recorded on the row: when, and one try', J(row));
    is(/Subject: Welcome to the list/.test(m.body) && /List-Unsubscribe: <https:\/\/shop\.example\//.test(m.body) &&
       /List-Unsubscribe-Post: List-Unsubscribe=One-Click/.test(m.body) && /Vaultique, Lusaka/.test(bodyOf(m)),
       'the email carries its subject, the Unsubscribe header and the signature');
    is(PRIV['mail-health'] && PRIV['mail-health'].lastOkAt, 'and Infrastructure Health\'s email line notes that a send worked (build 95)');
    row = sub('refuse@mail.test', { welcome_tries: 1, welcome_error: 'connect' });
    out = await W.send(row, 'https://shop.example', { deadlineMs: 4000 });
    is(!out.sent && out.reason === 'recipient' && row.welcome_error === 'recipient' && row.welcome_tries === 2 && !row.welcomed_at,
       'refused by the mail server: recorded as the address refused, the try counted', J(row));
    /* The server's reply is searched for everywhere except the record's
       two times, which are checked to be times and nothing else: a time
       written at .550 seconds holds "550" without being the server's
       reply (about two runs in a thousand failed on it, until build 97's
       own checks found it). */
    const mh = PRIV['mail-health'];
    const isTime = (t) => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(t);
    const besideTimes = J(Object.assign({}, PRIV, { 'mail-health': Object.assign({}, mh, { lastOkAt: null, lastFailAt: null }) }));
    is(mh.failsInRow === 1 && /refused the address/.test(mh.lastError) && isTime(mh.lastOkAt) && isTime(mh.lastFailAt) &&
       !/550|5\.1\.1|mailbox unavailable|relay-internal/.test(besideTimes),
       'Infrastructure Health hears of it in the website\'s words, never the server\'s', J(mh));
    SETTINGS.notifications.emailEnabled = false;
    row = sub('bea@mail.test');
    n0 = SMTP.seen.length;
    out = await W.send(row, 'https://shop.example', {});
    is(!out.sent && out.reason === 'not-set-up' && row.welcome_error === 'not-set-up' && row.welcome_tries === 0 && SMTP.seen.length === n0,
       'email not set up: nothing sent, recorded as such, and not counted as a try (nothing reached a mail server)', J(row));
    SETTINGS.notifications.emailEnabled = true;
    OLD_DB = true;
    row = sub('cat@mail.test');
    out = await W.send(row, 'https://shop.example', { deadlineMs: 4000 });
    is(out.sent === true && out.recorded === false, 'before supabase-agreement.sql: sent all the same, and nothing recorded', J(out));
    OLD_DB = false;

    /* ------------------------------------------------------------------ */
    console.log('\nWhen somebody joins (_welcome.js, onJoin)');
    reset(); stored(); smtpReset();
    row = sub('dan@mail.test');
    out = await W.onJoin('dan@mail.test', 'https://shop.example');
    is(out.sent && row.welcome_tries === 1 && HITS['welcome_auto|shop'] === 1, 'sent at once, and counted against the hour\'s thirty', J([out, HITS]));
    BUSY = true;
    row = sub('eve@mail.test');
    n0 = SMTP.seen.length;
    out = await W.onJoin('eve@mail.test', 'https://shop.example');
    is(!out.sent && out.reason === 'busy' && row.welcome_error === 'busy' && row.welcome_tries === 0 && SMTP.seen.length === n0,
       'the hour\'s thirty gone: not sent now, recorded as waiting, for the job', J(row));
    BUSY = false;
    SETTINGS.newsletter = { welcomeOnJoin: false };
    row = sub('fay@mail.test');
    out = await W.onJoin('fay@mail.test', 'https://shop.example');
    is(!out.sent && out.reason === 'off' && !row.welcome_tried_at && SMTP.seen.length === n0, 'switched off: nothing sent, nothing recorded');
    delete SETTINGS.newsletter;
    SMTP.mode = 'slow-greeting'; SMTP.hold = W.JOIN_MS + 2000;
    row = sub('gus@mail.test');
    t0 = Date.now();
    out = await W.onJoin('gus@mail.test', 'https://shop.example');
    took = Date.now() - t0;
    is(!out.sent && out.reason === 'slow' && row.welcome_error === 'slow' && took < W.JOIN_MS + 1500,
       'a mail server too slow: the form waits ' + (W.JOIN_MS / 1000) + ' seconds at most, then the try is recorded as slow', took + ' ms ' + J(row));
    smtpReset();

    /* ------------------------------------------------------------------ */
    console.log('\nTried again by the product-alerts job (_welcome.js, retry)');
    reset(); stored(); smtpReset();
    const due1 = sub('h1@mail.test', { created_at: ago(5 * 3600e3), welcome_tried_at: ago(40 * 60e3), welcome_error: 'connect', welcome_tries: 1 });
    const due2 = sub('h2@mail.test', { created_at: ago(4 * 3600e3), welcome_tried_at: ago(40 * 60e3), welcome_error: 'not-set-up', welcome_tries: 0 });
    const due3 = sub('h3@mail.test', { created_at: ago(3 * 3600e3), welcome_tried_at: ago(40 * 60e3), welcome_error: 'busy', welcome_tries: 0 });
    const tooSoon = sub('h4@mail.test', { created_at: ago(2 * 3600e3), welcome_tried_at: ago(5 * 60e3), welcome_error: 'slow', welcome_tries: 1 });
    const maybe = sub('h5@mail.test', { created_at: ago(2 * 3600e3), welcome_tried_at: ago(40 * 60e3), welcome_error: 'unconfirmed', welcome_tries: 1 });
    const fixIt = sub('h6@mail.test', { created_at: ago(2 * 3600e3), welcome_tried_at: ago(40 * 60e3), welcome_error: 'login', welcome_tries: 1 });
    const tired = sub('h7@mail.test', { created_at: ago(2 * 3600e3), welcome_tried_at: ago(40 * 60e3), welcome_error: 'connect', welcome_tries: 3 });
    const old = sub('h8@mail.test', { created_at: ago(50 * 3600e3), welcome_tried_at: ago(40 * 60e3), welcome_error: 'connect', welcome_tries: 1 });
    const left = sub('h9@mail.test', { created_at: ago(2 * 3600e3), welcome_tried_at: ago(40 * 60e3), welcome_error: 'connect', welcome_tries: 1, unsubscribed_at: ago(60e3) });
    const done = sub('h10@mail.test', { created_at: ago(2 * 3600e3), welcomed_at: ago(3600e3), welcome_tried_at: ago(3600e3), welcome_tries: 1 });
    out = await W.retry({ stopAt: Date.now() + 15000, endBy: Date.now() + 25000 });
    const sentTo = SMTP.seen.map((x) => (x.lines.find((l) => /^RCPT TO/.test(l)) || '').replace(/^RCPT TO:<|>$/g, ''));
    is(out && out.tried === 3 && out.sent === 3 && J(sentTo) === J(['h1@mail.test', 'h2@mail.test', 'h3@mail.test']),
       'the ones that can pass are sent, oldest first: the server could not be reached, email was not set up, the hour was full', J([out, sentTo]));
    is(due1.welcomed_at && due1.welcome_tries === 2 && due2.welcome_tries === 1 && due3.welcomed_at && due3.welcome_error === null,
       'each recorded as sent, its tries counted', J([due1, due2]));
    is(!tooSoon.welcomed_at && !maybe.welcomed_at && !fixIt.welcomed_at && !tired.welcomed_at && !old.welcomed_at && !left.welcomed_at,
       'not tried: one tried in the last 25 minutes, one that may have arrived, one that needs a setting changed, ' +
       'one tried three times, one that joined more than two days ago, one that has left the list');
    is(done.welcome_tries === 1 && SMTP.seen.length === 3, 'and one already welcomed is never sent it again');
    is(PATCHES.filter((x) => /welcome_tried_at=eq\./.test(x.q)).length === 3 && PATCHES.every((x) => !/welcome_tried_at=eq\./.test(x.q) || /welcomed_at=is\.null/.test(x.q)),
       'each is taken before it is sent (only if nobody took it first), so two runs at once cannot both send it', J(PATCHES.map((x) => x.q)));
    const g = decodeURIComponent(GETS[GETS.length - 1] || '');
    is(/welcome_error=in\.\(connect,slow,greeting,other,not-set-up,busy\)/.test(g) && /welcome_tries=lt\.3/.test(g) && /limit=10/.test(g),
       'it asks the database for at most ten a run, under three tries, for the reasons that can pass', g);

    reset(); stored(); smtpReset();
    for (let i = 0; i < 4; i++) sub('k' + i + '@mail.test', { created_at: ago((10 - i) * 3600e3), welcome_tried_at: ago(40 * 60e3), welcome_error: 'connect', welcome_tries: 1 });
    HITS['welcome_auto|shop'] = 28;
    out = await W.retry({ stopAt: Date.now() + 15000, endBy: Date.now() + 25000 });
    is(out.sent === 2 && SMTP.seen.length === 2, 'the hour\'s thirty reached part way: it stops there, and the rest wait', J(out));
    reset(); stored(); smtpReset();
    sub('m1@mail.test', { created_at: ago(3600e3), welcome_tried_at: ago(40 * 60e3), welcome_error: 'connect', welcome_tries: 1 });
    out = await W.retry({ stopAt: Date.now() - 1, endBy: Date.now() + 25000 });
    is(out.tried === 0 && SMTP.seen.length === 0, 'out of time (the job\'s own work took it): nothing started');
    SETTINGS.notifications.emailEnabled = false;
    out = await W.retry({ stopAt: Date.now() + 15000, endBy: Date.now() + 25000 });
    is(out.tried === 0 && out.waiting === 1, 'email not set up: nothing tried, and the job says how many are waiting', J(out));
    SETTINGS.notifications.emailEnabled = true;
    SETTINGS.newsletter = { welcomeOnJoin: false };
    out = await W.retry({});
    is(out === null && SMTP.seen.length === 0, 'switched off in Settings > Newsletter: none tried again');
    delete SETTINGS.newsletter;
    OLD_DB = true;
    out = await W.retry({});
    is(out === null, 'before supabase-agreement.sql: nothing to go on, nothing tried, nothing broken');
    OLD_DB = false;

    /* The job itself, as Netlify runs it. */
    reset(); stored(); smtpReset();
    sub('n1@mail.test', { created_at: ago(3600e3), welcome_tried_at: ago(40 * 60e3), welcome_error: 'slow', welcome_tries: 1 });
    const PA = require(path.join(F, 'product-alerts'));
    const res = await PA.handler({});
    let jb = {};
    try { jb = JSON.parse(res.body); } catch (e) { jb = {}; }
    is(res.statusCode === 200 && jb.welcomes === '1 of 1 sent' && SMTP.seen.length === 1,
       'the product-alerts job tries them after its own work, and says so in its record', J(jb));

    /* ------------------------------------------------------------------ */
    console.log('\nThe Subscribers tab\'s button (send-email.js, kind welcome)');
    reset(); stored(); smtpReset();
    const call = (tok, b) => SE.handler({ httpMethod: 'POST', headers: { authorization: 'Bearer ' + tok }, body: J(b) })
      .then((x) => ({ code: x.statusCode, body: JSON.parse(x.body || '{}') }));
    row = sub('on@list.test', { welcome_tries: 0 });
    let a = await call('subs-tok', { kind: 'welcome', to: 'on@list.test' });
    is(a.code === 200 && a.body.sent === true && a.body.recorded === true && a.body.welcomedAt === row.welcomed_at && row.welcome_tries === 1,
       'sent, and the answer carries what was recorded, for the tab to show', J(a.body));
    a = await call('subs-tok', { kind: 'welcome', to: 'on@list.test' });
    is(a.body.sent === true && row.welcome_tries === 2, 'sent again when asked again (the tab asks first), the tries counted');
    SMTP.mode = 'slow-greeting'; SMTP.hold = W.ADMIN_MS + 2000;
    t0 = Date.now();
    a = await call('subs-tok', { kind: 'welcome', to: 'on@list.test' });
    took = Date.now() - t0;
    is(a.code === 200 && a.body.sent === false && a.body.reason === 'slow' && /too long/.test(a.body.error) && took < W.ADMIN_MS + 1500,
       'a mail server too slow: an answer in words within ' + (W.ADMIN_MS / 1000) + ' seconds, never Netlify\'s own timeout page', took + ' ms ' + J(a.body));
    smtpReset();
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    a = await call('subs-tok', { kind: 'welcome', to: 'on@list.test' });
    process.env.SUPABASE_SERVICE_ROLE_KEY = key;
    is(a.code === 503 && /SUPABASE_SERVICE_ROLE_KEY/.test(a.body.error) && !/not on the list/.test(a.body.error),
       'without the service key in Netlify: says so, where before build 97 it said "not on the list"', J(a.body));
    LIST_DOWN = true;
    a = await call('subs-tok', { kind: 'welcome', to: 'on@list.test' });
    LIST_DOWN = false;
    is(a.code === 502 && /could not be checked/.test(a.body.error), 'the list cannot be read just now: says so, rather than "not on the list"', J(a.body));
    a = await call('subs-tok', { kind: 'welcome', to: 'not an address' });
    is(a.code === 400 && /not a complete email address/.test(a.body.error), 'something that is not an address: says that');
    a = await call('subs-tok', { kind: 'welcome', to: 'stranger@else.test' });
    is(a.code === 400 && /not on the list/.test(a.body.error), 'an address not on the list: still only to somebody on it');
    a = await call('agent-tok', { kind: 'welcome', to: 'on@list.test' });
    is(a.code === 403, 'and only for somebody whose role is ticked for Subscribers');
    OLD_DB = true;
    a = await call('subs-tok', { kind: 'welcome', to: 'on@list.test' });
    is(a.code === 200 && a.body.sent === true && a.body.recorded === false,
       'before supabase-agreement.sql: the button works exactly as before, with nothing recorded', J(a.body));
    OLD_DB = false;
  } catch (e) {
    is(false, 'the test itself failed: ' + (e && e.stack || e));
  } finally {
    smtp.close(); api.close();
  }
  console.log(failures ? '\n  ✗ ' + failures + ' of ' + checks + ' checks FAILED' : '\n  the welcome email: all ' + checks + ' checks passed');
  process.exit(failures ? 1 : 0);
})();
