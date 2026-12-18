/* ===========================================================================
   COMING OFF THE LIST, IN ONE PRESS -- build 93

   netlify/functions/unsubscribe.js (the page and the mail clients' own
   button), _unsubscribe.js (the signed links), the headers in
   send-email.js, the one-press links in the welcome email and in product
   alerts, and the account's own switch recording how somebody left. Run
   as Netlify runs them, against a stand-in for this website's Supabase
   that answers newsletter_leave and the throttle the way
   supabase-accounts.sql and supabase-hardening.sql do.
   =========================================================================== */
const http = require('http');
const path = require('path');
const fs = require('fs');

let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x ? '\n      ' + x : '')); } };
const J = JSON.stringify;

let SUBS, ALERTS, MAILS, OLD_DB, THROTTLE, CALLS;
function reset() {
  SUBS = [
    { email: 'Ann@Mail.test', unsubscribed_at: null, unsubscribed_via: null, rejoin_hash: 'waiting', rejoin_at: null },
    { email: 'annXmail@mail.test', unsubscribed_at: null, unsubscribed_via: null },
    { email: 'bo_b@mail.test', unsubscribed_at: null, unsubscribed_via: null },
    { email: 'boXb@mail.test', unsubscribed_at: null, unsubscribed_via: null },
    { email: 'customer@mail.test', unsubscribed_at: null, unsubscribed_via: null },
  ];
  ALERTS = [
    { id: 'al1', customer_id: '11111111-2222-3333-4444-555555555555', sku: 'A', sent_at: null },
    { id: 'al2', customer_id: '11111111-2222-3333-4444-555555555555', sku: 'B', sent_at: '2026-11-30T00:00:00Z' },
    { id: 'al3', customer_id: '99999999-2222-3333-4444-555555555555', sku: 'A', sent_at: null },
  ];
  MAILS = []; OLD_DB = false; THROTTLE = {}; CALLS = [];
}
reset();

const read = (req) => new Promise((r) => { let d = ''; req.on('data', (c) => { d += c; }); req.on('end', () => r(d)); });
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname;
  const body = await read(req);
  const send = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(o === undefined ? '' : J(o)); };
  const auth = req.headers.authorization || '';
  const service = auth === 'Bearer service-key';
  CALLS.push({ method: req.method, path: p + u.search, body });
  if (p === '/web/auth/v1/user') {
    if (auth === 'Bearer subs-tok') return send(200, { id: 'aaaaaaaa-0000-0000-0000-000000000001', email: 'staff@shop.test' });
    if (auth === 'Bearer cust-tok') return send(200, { id: 'cccccccc-0000-0000-0000-000000000003', email: 'customer@mail.test' });
    return send(401, { msg: 'invalid JWT' });
  }
  if (p === '/web/rest/v1/site_settings') {
    const key = (u.searchParams.get('key') || '').replace('eq.', '');
    if (key === 'general') return send(200, [{ data: { businessName: 'Vaultique' } }]);
    if (key === 'notifications') return send(200, [{ data: { emailEnabled: true, smtpHost: 'smtp.example', senderEmail: 'shop@example.com' } }]);
    if (key === 'newsletter') return send(200, [{ data: { welcomeSubject: 'Welcome', welcomeEmail: 'Thank you for joining us.', footer: 'You joined at our website.' } }]);
    return send(200, []);
  }
  if (p === '/web/rest/v1/rpc/may' && auth === 'Bearer subs-tok') return send(200, true);
  if (!service) return send(401, { message: 'service key only' });
  if (p === '/web/rest/v1/site_settings_private') return send(200, [{ data: { smtpPassword: 'x' } }]);
  const b = body ? (() => { try { return JSON.parse(body); } catch (e) { return {}; } })() : {};
  if (p === '/web/rest/v1/rpc/throttle') {
    const k = b.p_bucket + '|' + b.p_key;
    if ((THROTTLE[k] || 0) >= b.p_max) return send(400, { code: 'P0429', message: 'Too many tries just now. Please wait a little and try again.' });
    THROTTLE[k] = (THROTTLE[k] || 0) + 1;
    return send(204);
  }
  if (p === '/web/rest/v1/rpc/newsletter_leave') {
    if (OLD_DB) return send(404, { code: 'PGRST202', message: 'Could not find the function public.newsletter_leave(p_email, p_via) in the schema cache' });
    const r = SUBS.find((x) => x.email.toLowerCase() === String(b.p_email).toLowerCase() && !x.unsubscribed_at);
    if (!r) return send(200, false);
    Object.assign(r, { unsubscribed_at: new Date().toISOString(), unsubscribed_via: b.p_via, rejoin_hash: null, rejoin_at: null });
    return send(200, true);
  }
  if (p === '/web/rest/v1/subscribers') {
    const em = u.searchParams.get('email') || '';
    if (req.method === 'PATCH') {
      // ilike, with its own wildcards escaped as the function escapes them
      const pat = em.replace(/^ilike\./, '');
      const rx = new RegExp('^' + pat.replace(/\\([\\%_*])|([%_*])|([.+?^${}()|[\]\\/-])/g,
        (m, esc, wild, other) => esc ? esc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : wild ? (wild === '_' ? '.' : '.*') : '\\' + other) + '$', 'i');
      const hit = SUBS.filter((x) => rx.test(x.email) && !x.unsubscribed_at);
      hit.forEach((x) => Object.assign(x, b));
      return send(200, hit);
    }
    if (req.method === 'GET') {
      const want = em.replace(/^(eq|ilike)\./, '').toLowerCase();
      return send(200, SUBS.filter((x) => x.email.toLowerCase() === want && (u.searchParams.get('unsubscribed_at') !== 'is.null' || !x.unsubscribed_at))
                           .map((x) => ({ email: x.email, created_at: '2026-10-01T00:00:00Z', unsubscribed_at: x.unsubscribed_at })));
    }
  }
  if (p === '/web/rest/v1/product_alerts' && req.method === 'DELETE') {
    const cid = (u.searchParams.get('customer_id') || '').replace('eq.', '');
    const gone = ALERTS.filter((a) => a.customer_id === cid && a.sent_at === null);
    ALERTS = ALERTS.filter((a) => gone.indexOf(a) < 0);
    return send(200, gone);
  }
  send(404, { path: p });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  Object.assign(process.env, {
    WEB_SUPABASE_URL: base + '/web', WEB_SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-key', URL: 'https://shop.example',
  });
  const F = path.join(__dirname, '..', 'netlify', 'functions');
  const SE = require(path.join(F, 'send-email'));
  SE._internals.sendMail = async (m) => { MAILS.push(m); };
  const U = require(path.join(F, '_unsubscribe'));
  const fn = require(path.join(F, 'unsubscribe')).handler;
  const form = (obj, q, ip, type) => fn({
    httpMethod: 'POST', queryStringParameters: q || {},
    headers: { 'content-type': type || 'application/x-www-form-urlencoded', 'x-nf-client-connection-ip': ip || '203.0.113.9' },
    isBase64Encoded: true, body: Buffer.from(typeof obj === 'string' ? obj : new URLSearchParams(obj).toString()).toString('base64'),
  });
  const open = (q) => fn({ httpMethod: 'GET', headers: {}, queryStringParameters: q || {} });
  const sub = (email) => SUBS.find((x) => x.email.toLowerCase() === email.toLowerCase());

  try {
    console.log('\nThe links, signed by the website');
    const t = U.token('n', 'Ann@Mail.test');
    const who = U.read(t);
    is(who && who.kind === 'n' && who.subject === 'ann@mail.test', 'a newsletter link names its address, in small letters', J(who));
    const parts = t.split('.');
    const forged = parts[0] + '.' + Buffer.from('bo_b@mail.test').toString('base64url') + '.' + parts[2];
    is(U.read(forged) === null, 'the same signature on another address is refused: a link cannot be made for somebody else');
    is(U.read(U.token('n', 'ann@mail.test', 'another-service-key')) === null, 'a link signed with another key is refused');
    is(U.read(t.slice(0, -1) + (t.slice(-1) === 'A' ? 'B' : 'A')) === null, 'one character changed in the signature: refused');
    const ta = U.token('a', '11111111-2222-3333-4444-555555555555');
    is(U.read(ta) && U.read(ta).kind === 'a', 'a product-alerts link names the account');
    is(U.read('a.' + Buffer.from('not-an-account').toString('base64url') + '.' + 'x'.repeat(32)) === null, 'nonsense is refused');
    is(U.masked('ann@mail.test') === 'a••••@mail.test', 'the page shows enough of the address to know it, not all of it', U.masked('ann@mail.test'));
    const l = U.link('n', 'ann@mail.test');
    is(l && l.url === 'https://shop.example/.netlify/functions/unsubscribe?t=' + U.token('n', 'ann@mail.test') &&
       l.header === '<' + l.url + '>' && l.post === 'List-Unsubscribe=One-Click',
       'the link goes to the website itself, with the header values for the mail client\'s own button', J(l));

    console.log('\nThe page on its own: an address typed in');
    let r = await open();
    is(r.statusCode === 200 && /<form method="post"/.test(r.body) && /type="email"/.test(r.body) && /Unsubscribe/.test(r.body),
       'opening /unsubscribe shows one box and one button');
    is(/noindex/.test(r.body) && r.headers['X-Robots-Tag'] === 'noindex' && /default-src 'none'/.test(r.headers['Content-Security-Policy']) &&
       !/<script/i.test(r.body), 'not for search engines, and nothing on it runs or loads from elsewhere');
    r = await form({ email: 'BO_B@mail.test' });
    is(r.statusCode === 200 && /it is off now/.test(r.body) && !!sub('bo_b@mail.test').unsubscribed_at && sub('bo_b@mail.test').unsubscribed_via === 'page',
       'an address on the list is off it at once, and it says how: on the website\'s page', J(sub('bo_b@mail.test')));
    is(!sub('boXb@mail.test').unsubscribed_at, 'an address the underscore would match by mistake is left alone');
    const onList = r.body.replace(/BO_B@mail.test|bo_b@mail.test/gi, 'X');
    const r2 = await form({ email: 'nobody@else.test' });
    is(r2.statusCode === 200 && r2.body.replace(/nobody@else.test/g, 'X') === onList,
       'an address that was never on it gets exactly the same page: nobody can find out who subscribes');
    r = await form({ email: 'not an address' });
    is(r.statusCode === 400 && /does not look like an email/.test(r.body), 'something that is not an address is asked again');
    for (let i = 0; i < 20; i++) await form({ email: 'flood' + i + '@x.test' }, null, '198.51.100.77');
    r = await form({ email: 'flood-more@x.test' }, null, '198.51.100.77');
    is(r.statusCode === 429 && /Too many/.test(r.body), 'twenty an hour from one connection, then it waits');
    r = await form({ email: 'customer@mail.test' }, null, '198.51.100.78');
    is(r.statusCode === 200 && !!sub('customer@mail.test').unsubscribed_at, 'another connection is not held up by that one');

    console.log('\nThe link in an email');
    reset();
    r = await open({ t });
    is(r.statusCode === 200 && /Stop the newsletter\?/.test(r.body) && /a••••@mail\.test/.test(r.body) && /Yes, unsubscribe/.test(r.body),
       'opening it shows the address, masked, and one button');
    is(!sub('ann@mail.test').unsubscribed_at, 'and changes nothing by itself, so an email service checking links cannot take anybody off');
    is(/Emails about your own orders keep coming/.test(r.body), 'it says order emails are not the newsletter');
    r = await form({ t }, { t });
    is(r.statusCode === 200 && /You are off the list/.test(r.body) && sub('ann@mail.test').unsubscribed_via === 'link'
       && sub('ann@mail.test').rejoin_hash === null,
       'the button takes it off, says how (the link), and cancels a link to come back that was still waiting', J(sub('ann@mail.test')));
    is(!sub('annXmail@mail.test').unsubscribed_at, 'and only that address');
    r = await form({ t }, { t });
    is(r.statusCode === 200 && /had already left/.test(r.body), 'pressed again: it says it had already left');
    r = await open({ t: t.slice(0, -3) + 'abc' });
    is(r.statusCode === 400 && /does not work any more/.test(r.body) && /type="email"/.test(r.body),
       'a link that does not prove itself shows the box instead, which works just as well');

    console.log('\nThe mail client\'s own Unsubscribe button (RFC 8058)');
    reset();
    r = await form('List-Unsubscribe=One-Click', { t });
    is(r.statusCode === 200 && r.body === 'Unsubscribed.' && sub('ann@mail.test').unsubscribed_via === 'link',
       'one POST with List-Unsubscribe=One-Click: off at once, no page');
    reset();
    const mp = '--b\r\nContent-Disposition: form-data; name="List-Unsubscribe"\r\n\r\nOne-Click\r\n--b--\r\n';
    r = await form(mp, { t }, null, 'multipart/form-data; boundary=b');
    is(r.statusCode === 200 && !!sub('ann@mail.test').unsubscribed_at, 'sent as multipart form data: the same');
    r = await form('List-Unsubscribe=One-Click', { t: 'n.bad.' + 'x'.repeat(32) });
    is(r.statusCode === 400, 'with a link that does not prove itself: refused, nothing changed');

    console.log('\nProduct alerts');
    reset();
    r = await open({ t: ta });
    is(r.statusCode === 200 && /Stop your product alerts\?/.test(r.body) && ALERTS.length === 3, 'the page, and nothing stopped yet');
    r = await form({ t: ta }, { t: ta });
    is(r.statusCode === 200 && /Your alerts are stopped/.test(r.body) &&
       J(ALERTS.map((a) => a.id)) === J(['al2', 'al3']),
       'the button lets go of that customer\'s waiting alerts only: the one already sent stays as history, another customer\'s stays',
       J(ALERTS));
    r = await form({ t: ta }, { t: ta });
    is(/There were no alerts waiting/.test(r.body), 'pressed again: nothing was waiting');

    console.log('\nBefore supabase-accounts.sql has been run');
    reset(); OLD_DB = true;
    r = await form({ t }, { t });
    is(r.statusCode === 200 && !!sub('ann@mail.test').unsubscribed_at && !sub('annXmail@mail.test').unsubscribed_at,
       'the address is marked as left directly, as Admin > Subscribers does, and only that one', J(SUBS.slice(0, 2)));

    console.log('\nThe emails that carry the link');
    const msg = SE._internals.buildMessage({ senderEmail: 'shop@example.com', to: 'ann@mail.test', subject: 'Hi', text: 'x',
                                              listUnsubscribe: l.header, listUnsubscribePost: l.post });
    const head = msg.split('\r\n\r\n')[0];
    is(head.indexOf('List-Unsubscribe: ' + l.header) > -1 && /\r\nList-Unsubscribe-Post: List-Unsubscribe=One-Click(\r\n|$)/.test(head),
       'the headers that make Gmail, Outlook and the rest show their own Unsubscribe button', head);
    is(!/List-Unsubscribe/.test(SE._internals.buildMessage({ senderEmail: 'shop@example.com', to: 'a@b.c', subject: 'x', text: 'x' }).split('\r\n\r\n')[0]),
       'an order email carries none: it is not the newsletter');
    const bad = SE._internals.buildMessage({ senderEmail: 'shop@example.com', to: 'a@b.c', subject: 'x', text: 'x',
                                             listUnsubscribe: '<https://e.example/x>\r\nBcc: someone@else.test' });
    is(!/Bcc:/i.test(bad.split('\r\n\r\n')[0]) && !/List-Unsubscribe/.test(bad.split('\r\n\r\n')[0]),
       'a value with a line break in it is dropped, never written into the email');
    MAILS = [];
    const M = require(path.join(F, '_mail'));
    await M.shopMail('ann@mail.test', 'x', ['y'], { unsubscribe: l });
    is(MAILS[0] && MAILS[0].listUnsubscribe === l.header && MAILS[0].listUnsubscribePost === l.post,
       'the shop\'s own email passes them on when asked to');
    const PA = require(path.join(F, 'product-alerts'))._internals;
    const stop = U.link('a', '11111111-2222-3333-4444-555555555555', 'https://shop.example');
    const mail = await PA.compose([{ a: { kind: 'back', sku: 'A', name: 'Bag' }, p: { sku: 'A', name: 'Bag' }, now: 100 }], 'Ann', (v) => 'K' + v,   // build 102: its words are read from Settings > Emails, so it waits
                            'https://shop.example', stop);
    const line = mail.lines.find((x) => /one press/.test(x)) || '';
    const linked = (/https:\/\/\S+\?t=(\S+)$/.exec(line) || [])[1];
    is(!!linked && U.read(linked) && U.read(linked).subject === '11111111-2222-3333-4444-555555555555',
       'a product alert carries a one-press link that stops that customer\'s alerts', line);

    console.log('\nThe welcome email');
    reset(); MAILS = [];
    const send = (await SE.handler({ httpMethod: 'POST', headers: { authorization: 'Bearer subs-tok', 'content-type': 'application/json' },
                                     body: J({ kind: 'welcome', to: 'Ann@Mail.test' }) }));
    const wm = MAILS[0] || {};
    const wl = (/Unsubscribe in one press: (https:\/\/\S+)/.exec(wm.text || '') || [])[1] || '';
    is(send.statusCode === 200 && !!wl && U.read(new URL(wl).searchParams.get('t')).subject === 'ann@mail.test',
       'it carries a one-press link for that address', (wm.text || '') + ' ' + send.body);
    is(wm.listUnsubscribe === '<' + wl + '>' && wm.listUnsubscribePost === 'List-Unsubscribe=One-Click',
       'and the header for the mail client\'s own button');

    console.log('\nLeaving from the account');
    reset(); CALLS = [];
    const portal = require(path.join(F, 'account-portal')).handler;
    r = await portal({ httpMethod: 'POST', headers: { authorization: 'Bearer cust-tok', 'content-type': 'application/json' },
                       body: J({ action: 'newsletter-set', on: false }) });
    const leave = CALLS.find((c) => /rpc\/newsletter_leave/.test(c.path));
    is(r.statusCode === 200 && leave && JSON.parse(leave.body).p_via === 'account' && sub('customer@mail.test').unsubscribed_via === 'account',
       'switched off in the account, it is recorded as left from the account', r.body + ' ' + J(leave));

    console.log('\nWhere it is, and what the newsletter says');
    const toml = fs.readFileSync(path.join(__dirname, '..', 'netlify.toml'), 'utf8');
    is(/\[\[redirects\]\]\s*\n\s*from = "\/unsubscribe"\s*\n\s*to = "\/\.netlify\/functions\/unsubscribe"\s*\n\s*status = 200/.test(toml),
       '/unsubscribe is the page, at a short address the newsletter can print');
    const nl = fs.readFileSync(path.join(__dirname, '..', 'assets', 'admin', 'settings', 'newsletter.js'), 'utf8');
    // Build 97: the welcome's starting words moved from send-email.js to _welcome.js.
    is(/To stop these emails: vaultiqueboutique\.com\/unsubscribe/.test(nl) &&
       /To stop these emails: vaultiqueboutique\.com\/unsubscribe/.test(fs.readFileSync(path.join(F, '_welcome.js'), 'utf8')),
       'the newsletter\'s footer, as it starts, points at the page');
  } catch (e) {
    failures++; console.log('  ✗ the test itself failed: ' + (e && e.stack || e));
  } finally {
    server.close();
  }
  console.log('\n  ' + (failures ? failures + ' of ' + checks + ' checks FAILED' : 'opting out: all ' + checks + ' checks passed'));
  process.exit(failures ? 1 : 0);
})();
