/* ===========================================================================
   THE PHONE BUZZ, AS IT LEAVES -- netlify/functions/chat-push.js

   THE OWNER: "chat notifications ... come late on my side long after the
   customer is gone."

   The push left the shop at once, but marked "normal", and a resting Android
   phone holds normal pushes back and hands them over later in a batch. Run
   here against a push service of its own, this checks what every push now
   carries: Urgency: high, so the phone is woken; one Topic per conversation,
   so a phone that was off gets the newest message rather than a backlog; and
   a body that still decrypts, with the browser's own key, to what was meant.

   BUILD 94: a push goes only to a browser push service (Google's, Mozilla's,
   Apple's, Microsoft's), over HTTPS. The subscriptions here name Google's
   and Mozilla's, and this test hands those addresses to its own push
   service; one naming an address inside a network, or any other site, is
   never posted to, never counted as failing and never deleted.

   BUILD 102: the words of each notification are the shop's own, from
   Settings > Live Chat; with nothing written, exactly the words before.
   =========================================================================== */
const http = require('http');
const path = require('path');
const crypto = require('crypto');
let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x ? '\n      ' + x : '')); } };

/* A browser's subscription: its key pair, and the secret it shares. */
const ua = crypto.createECDH('prime256v1'); ua.generateKeys();
const authSecret = crypto.randomBytes(16);
/* The shop's VAPID key pair, as the migration makes one. */
const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const jwk = privateKey.export({ format: 'jwk' });
const vapidPublic = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]).toString('base64url');

let chatSettings = {};
const pushes = [];
/* Build 83: a customer's browsers, and when they last wrote. */
let replySubs = [], lastCustomerAt = new Date().toISOString(), convStatus = 'open';
const replyDeleted = [];
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname;
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const send = (o, st) => { res.writeHead(st || 200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (p.indexOf('/push/') === 0) { pushes.push({ headers: req.headers, body: Buffer.concat(chunks) }); res.writeHead(201); return res.end(); }
    if (p.endsWith('/site_settings_private')) return send([{ data: { vapidPrivate: jwk.d, vapidPublic, secret: 'hook', subject: 'mailto:shop@test' } }]);
    if (p.endsWith('/chat_conversations')) {
      const id = (u.searchParams.get('id') || '').replace('eq.', '');
      return send([{ id, name: id === 'c1' ? 'Precious' : 'Mutale', assigned_to: null, status: id === 'r1' ? convStatus : 'open' }]);
    }
    if (p.endsWith('/site_settings')) {
      if (u.searchParams.get('key') === 'eq.general') return send([{ data: { businessName: 'Vaultique Boutique Point' } }]);
      return send([{ data: chatSettings }]);
    }
    if (p.endsWith('/chat_messages')) {
      if (u.searchParams.get('sender') === 'eq.customer') return send([{ created_at: lastCustomerAt }]);
      return send([{ body: 'Is the black tote still available in Livingstone?' }]);
    }
    if (p.endsWith('/chat_reply_push')) {
      if (req.method === 'DELETE') { replyDeleted.push(u.searchParams.get('id')); return send([]); }
      if (req.method === 'GET') return send(replySubs);
      return send([]);
    }
    if (p.endsWith('/chat_notes')) return send([{ author_id: 'a1', body: '@you can you take this', mentions: ['11111111-1111-1111-1111-111111111111'] }]);
    if (p.endsWith('/chat_agents')) return send([{ display_name: 'Mwila' }]);
    if (p.endsWith('/chat_push') && req.method === 'GET') {
      return send([{ id: 1, endpoint: 'https://fcm.googleapis.com/fcm/send/a',
                     p256dh: ua.getPublicKey().toString('base64url'), auth: authSecret.toString('base64url'), fails: 0 }]);
    }
    send([]);
  });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  Object.assign(process.env, { WEB_SUPABASE_URL: base, WEB_SUPABASE_ANON_KEY: 'a', SUPABASE_SERVICE_ROLE_KEY: 'svc' });
  /* Build 94: Google's and Mozilla's push services, answered by this test's
     own; every other address goes where it says (and would fail). */
  const realFetch = globalThis.fetch;
  const SERVICES = /^https:\/\/(fcm\.googleapis\.com\/fcm\/send|updates\.push\.services\.mozilla\.com\/wpush\/v2)\//;
  const posted = [];
  globalThis.fetch = (url, opts) => {
    const u = String(url);
    if (SERVICES.test(u)) return realFetch(base + '/push/' + u.replace(SERVICES, ''), opts);
    if (!u.startsWith(base)) { posted.push(u); return Promise.reject(new Error('this test lets nothing else out: ' + u)); }
    return realFetch(url, opts);
  };
  const mod = require(path.join(__dirname, '..', 'netlify', 'functions', 'chat-push'));
  const { hkdf, label } = mod._internals;
  const call = (b) => mod.handler({ httpMethod: 'POST', headers: { 'x-chat-hook': 'hook' }, body: JSON.stringify(b) });

  /* What the phone's browser does with what arrives (RFC 8291). */
  function open(buf) {
    const salt = buf.subarray(0, 16);
    const idlen = buf.readUInt8(20);
    const asPublic = buf.subarray(21, 21 + idlen);
    const data = buf.subarray(21 + idlen);
    const shared = ua.computeSecret(asPublic);
    const ikm = hkdf(authSecret, shared, Buffer.concat([label('WebPush: info'), ua.getPublicKey(), asPublic]), 32);
    const cek = hkdf(salt, ikm, label('Content-Encoding: aes128gcm'), 16);
    const nonce = hkdf(salt, ikm, label('Content-Encoding: nonce'), 12);
    const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
    d.setAuthTag(data.subarray(data.length - 16));
    const plain = Buffer.concat([d.update(data.subarray(0, data.length - 16)), d.final()]);
    return JSON.parse(plain.subarray(0, plain.lastIndexOf(2)).toString('utf8'));
  }

  try {
    console.log('\nA customer writes');
    let r = await call({ kind: 'message', conversation: 'c1', message: 'm1' });
    is(r.statusCode === 200 && JSON.parse(r.body).sent === 1, 'the push is sent', r.body);
    const first = pushes[0] || { headers: {} };
    is(first.headers.urgency === 'high', 'marked Urgency: high, so a resting phone is woken now rather than later', first.headers.urgency);
    is(/^[A-Za-z0-9_-]{1,32}$/.test(first.headers.topic || ''), 'with a Topic the push services accept', first.headers.topic);
    is(first.headers.ttl === '86400' && /^vapid t=/.test(first.headers.authorization || ''), 'still with its time to live and the shop\'s signature');
    const said = open(first.body);
    is(said.title === 'Precious wrote to the shop' && /black tote/.test(said.body) && said.tag === 'chat-c1',
       'and it still opens, with the phone\'s own key, to what the customer wrote', JSON.stringify(said));
    is(said.type === 'chat', 'build 99: marked as the admin\'s chat, so a tap opens the admin (sw.js) and nothing else', said.type);

    console.log('\nThe same customer again, and somebody else');
    await call({ kind: 'message', conversation: 'c1', message: 'm2' });
    await call({ kind: 'message', conversation: 'c2', message: 'm3' });
    is(pushes[1].headers.topic === first.headers.topic, 'a second message in the same chat has the same Topic, so a backlog becomes the newest one');
    is(pushes[2].headers.topic !== first.headers.topic, 'another customer\'s chat has its own, and is never swallowed');

    console.log('\nA mention');
    await call({ kind: 'mention', conversation: 'c1', note: 'n1' });
    const m = pushes[3] || { headers: {} };
    is(m.headers.urgency === 'high' && m.headers.topic && m.headers.topic !== first.headers.topic,
       'is urgent too, and not swallowed by the customer\'s next message', JSON.stringify(m.headers.topic));
    is(open(m.body).type === 'mention', 'build 99: marked as a mention, the admin\'s side', open(m.body).type);

    console.log('\nWith previews switched off');
    chatSettings = { pushPreview: false };
    await call({ kind: 'message', conversation: 'c1', message: 'm4' });
    is(open(pushes[4].body).body === 'Tap to answer.', 'the message itself stays off the lock screen');

    /* ---- build 83: the customer told the shop has replied ---- */
    console.log('\nThe shop replies, and the customer asked to be told');
    chatSettings = {};
    const here = 'https://updates.push.services.mozilla.com/wpush/v2/customer';
    replySubs = [{ id: 'rs1', endpoint: here, p256dh: ua.getPublicKey().toString('base64url'),
                   auth: authSecret.toString('base64url'), fails: 0, created_at: new Date().toISOString() }];
    lastCustomerAt = new Date(Date.now() - 20 * 60000).toISOString();     // they wrote twenty minutes ago
    let before = pushes.length;
    r = await call({ kind: 'reply', conversation: 'r1', message: 'm9' });
    const told = pushes[before];
    const says = told ? open(told.body) : {};
    is(JSON.parse(r.body).sent === 1 && told && /\/wpush\/v2\/customer$/.test(here),
       'their browser is told (and nobody in the shop is)', r.body);
    is(says.title === 'Vaultique Boutique Point' && says.body === 'We have replied to your message. Tap to read it.' &&
       says.url === '/?chat=open' && says.tag === 'reply-r1',
       'that the shop has replied, opening the chat when tapped', JSON.stringify(says));
    is(!/black tote/.test(JSON.stringify(says)), 'and never what was said: it shows on a locked screen');
    is(says.type === 'chat-reply', 'build 99: marked as the customer\'s, so a tap opens the shop\'s own pages and never the admin', says.type);

    console.log('\nWithin the hour, as the owner asked');
    lastCustomerAt = new Date(Date.now() - 90 * 60000).toISOString();     // an hour and a half ago
    before = pushes.length;
    r = await call({ kind: 'reply', conversation: 'r1', message: 'm10' });
    is(JSON.parse(r.body).sent === 0 && pushes.length === before, 'a reply more than an hour after their message is not announced', r.body);
    chatSettings = { replyPushWithin: 3 };
    r = await call({ kind: 'reply', conversation: 'r1', message: 'm11' });
    is(JSON.parse(r.body).sent === 1, 'with three hours set in Settings > Live Chat, it is', r.body);
    chatSettings = { replyPushWithin: 0 };
    lastCustomerAt = new Date(Date.now() - 20 * 3600000).toISOString();   // yesterday
    r = await call({ kind: 'reply', conversation: 'r1', message: 'm12' });
    is(JSON.parse(r.body).sent === 1, 'and with 0, at any time while the chat is open', r.body);
    /* But not after the customer's own browser has let the conversation go
       (chat.js keeps it three days while notifications are on): tapping it
       would only open an empty chat. */
    lastCustomerAt = new Date(Date.now() - 4 * 24 * 3600000).toISOString();   // four days ago
    before = pushes.length;
    r = await call({ kind: 'reply', conversation: 'r1', message: 'm12a' });
    is(JSON.parse(r.body).sent === 0 && pushes.length === before,
       'and with 0, not four days after their last message, when their browser no longer has the chat', r.body);
    /* An emptied box is saved as '' (settings-ui.js), and Number('') is 0:
       it must mean the hour, not "any time". */
    lastCustomerAt = new Date(Date.now() - 90 * 60000).toISOString();
    for (const blank of ['', null]) {
      chatSettings = { replyPushWithin: blank };
      before = pushes.length;
      r = await call({ kind: 'reply', conversation: 'r1', message: 'm12b' });
      is(JSON.parse(r.body).sent === 0 && pushes.length === before,
         'a box left ' + (blank === '' ? 'empty' : 'unset') + ' means the hour, not any time', r.body);
    }

    console.log('\nSwitched off, or the chat ended');
    chatSettings = { replyPush: false };
    lastCustomerAt = new Date().toISOString();
    r = await call({ kind: 'reply', conversation: 'r1', message: 'm13' });
    is(JSON.parse(r.body).sent === 0, 'Settings > Live Chat off: nobody is told', r.body);
    chatSettings = {};
    convStatus = 'closed';
    before = pushes.length;
    r = await call({ kind: 'reply', conversation: 'r1', message: 'm14' });
    is(JSON.parse(r.body).sent === 0 && pushes.length === before && replyDeleted.some((x) => /rs1/.test(x || '')),
       'a chat the customer ended tells nobody, and its browsers are let go', JSON.stringify([r.body, replyDeleted]));
    convStatus = 'open';

    /* ---- build 94: only to a browser push service ---- */
    console.log('\nBuild 94: a push goes only to a browser push service');
    const { pushAllowed } = mod._internals;
    const yes = ['https://fcm.googleapis.com/fcm/send/abc', 'https://android.googleapis.com/gcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc', 'https://web.push.apple.com/QGx', 'https://wns2-par02p.notify.windows.com/w/?token=x',
      'https://FCM.GoogleAPIs.com:443/fcm/send/abc'];
    const no = ['http://fcm.googleapis.com/fcm/send/abc', 'https://fcm.googleapis.com:8443/fcm/send/abc', 'https://user:pw@fcm.googleapis.com/x',
      'https://fcm.googleapis.com.evil.example/x', 'https://evilfcm.googleapis.com.example/x', 'https://notfcm-googleapis.com/x',
      'https://127.0.0.1/push', 'https://10.0.0.5/push', 'https://169.254.169.254/latest/meta-data/', 'https://[::1]/push',
      'https://localhost/push', 'https://push.example/send/x', 'file:///etc/passwd', 'data:text/plain,hello', 'not an address', '', null];
    is(yes.every(pushAllowed), 'Google\'s, Mozilla\'s, Apple\'s and Microsoft\'s push services, over HTTPS: allowed',
       yes.filter((x) => !pushAllowed(x)).join(' '));
    is(no.every((x) => !pushAllowed(x)), 'plain http, another port, a name and password, a look-alike name, an address inside a network, ' +
       'this computer, any other site, a file: refused', no.filter((x) => pushAllowed(x)).join(' '));
    const bad = ['https://10.0.0.5/push', 'http://127.0.0.1:' + server.address().port + '/push/inside', 'https://push.example/send/x'];
    replySubs = bad.map((endpoint, i) => ({ id: 'bad' + i, endpoint, p256dh: ua.getPublicKey().toString('base64url'),
      auth: authSecret.toString('base64url'), fails: 0, created_at: new Date().toISOString() }))
      .concat([{ id: 'good', endpoint: here, p256dh: ua.getPublicKey().toString('base64url'), auth: authSecret.toString('base64url'), fails: 0,
                 created_at: new Date().toISOString() }]);
    lastCustomerAt = new Date().toISOString();
    replyDeleted.length = 0;
    before = pushes.length;
    const postedBefore = posted.length;
    const quiet = console.log; const logged = []; console.log = (m) => logged.push(String(m));
    try { r = await call({ kind: 'reply', conversation: 'r1', message: 'm15' }); } finally { console.log = quiet; }
    is(JSON.parse(r.body).sent === 1 && pushes.length === before + 1, 'a customer with four browsers on the list, three of them odd: ' +
       'only the one at a push service is told', r.body);
    is(posted.length === postedBefore && !pushes.slice(before).some((x) => /inside/.test(x.url || '')),
       'nothing was posted to the address inside the network, this computer, or the other site', posted.slice(postedBefore).join(' '));
    is(replyDeleted.length === 0, 'and none of them is deleted or counted as failing: they are simply not used', JSON.stringify(replyDeleted));
    is(logged.filter((m) => /not sent: .* is not a browser push service/.test(m)).length === 3 && !logged.some((m) => /wpush|send\/x|\/push\//.test(m)),
       'each is named in the log by its host alone, never its whole address', logged.join(' | '));

    /* ---- build 102: the notifications' words, the shop's own ---- */
    console.log('\nBuild 102: the words, in Settings > Live Chat');
    const { WORDS, words } = mod._internals;
    const W = (set, name, values) => words(set, name, values);
    is(W({}, 'notifyNewTitle', { who: 'Precious' }) === 'Precious wrote to the shop' &&
       W({}, 'notifyNewText', { who: 'Precious' }) === 'Tap to answer.' &&
       W({}, 'notifyPassedTitle', { who: 'Precious' }) === 'A conversation was passed to you' &&
       W({}, 'notifyPassedText', { who: 'Precious' }) === 'Precious is waiting for an answer.' &&
       W({}, 'notifyMentionTitle', { author: 'Mwila', who: 'Precious' }) === 'Mwila mentioned you' &&
       W({}, 'notifyMentionText', { author: 'Mwila', who: 'Precious' }) === 'In the chat with Precious.' &&
       W({}, 'notifyReplyText', {}) === 'We have replied to your message. Tap to read it.',
       'nothing written: each notification says exactly what it said before build 102');
    /* The page's defaults are what the shop sees in the boxes; saving the
       page unchanged must change nothing the phones show. */
    const fs = require('fs'), vm = require('vm');
    let pageDefaults = null, pageSetting = null;
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'assets', 'admin', 'settings', 'chat.js'), 'utf8'), {
      window: { VBP_ADMIN: { store: { registerDefaults: (k, d) => { if (k === 'chat') pageDefaults = d; } },
                             registerSetting: (x) => { pageSetting = x; } } },
      document: {}
    });
    const differ = Object.keys(WORDS).filter((k) => !pageDefaults || pageDefaults[k] !== WORDS[k].text);
    is(pageSetting && !differ.length, 'Settings > Live Chat shows the same words in its boxes, so saving it unchanged changes nothing',
       differ.join(', '));
    const chatSrc = fs.readFileSync(path.join(__dirname, '..', 'assets', 'chat.js'), 'utf8');
    const note = (k) => chatSrc.indexOf(k + ": '" + pageDefaults[k] + "'") > -1 &&
                        chatSrc.indexOf('ownWords(SET.' + k + ", '" + pageDefaults[k] + "')") > -1;
    is(!!pageDefaults && note('replyNoteText') && note('offerNoteText'),
       'and the chat window\'s two notes by its button say the page\'s words until the shop writes its own');

    const OWN = { pushPreview: false,
      notifyNewTitle: 'New message from {who}', notifyNewText: 'Open Live Chats to answer {who}.',
      notifyPassedTitle: 'Yours now: {who}', notifyPassedText: '{who} needs you.',
      notifyMentionTitle: '{author} needs you', notifyMentionText: 'About {who}.',
      notifyReplyText: 'The shop has answered you.' };
    chatSettings = OWN;
    before = pushes.length;
    await call({ kind: 'message', conversation: 'c1', message: 'm20' });
    let got = pushes[before] ? open(pushes[before].body) : {};
    is(got.title === 'New message from Precious' && got.body === 'Open Live Chats to answer Precious.',
       'a customer writes: the shop\'s words, {who} filled in, as the phone opens it', JSON.stringify(got));
    before = pushes.length;
    await call({ kind: 'handover', conversation: 'c1', to: '11111111-1111-1111-1111-111111111111' });
    got = pushes[before] ? open(pushes[before].body) : {};
    is(got.title === 'Yours now: Precious' && got.body === 'Precious needs you.',
       'a conversation passed to somebody: the shop\'s words', JSON.stringify(got));
    before = pushes.length;
    await call({ kind: 'mention', conversation: 'c1', note: 'n1' });
    got = pushes[before] ? open(pushes[before].body) : {};
    is(got.title === 'Mwila needs you' && got.body === 'About Precious.',
       'named in a colleague\'s note: the shop\'s words, {author} and {who} filled in', JSON.stringify(got));
    replySubs = [{ id: 'rs1', endpoint: here, p256dh: ua.getPublicKey().toString('base64url'),
                   auth: authSecret.toString('base64url'), fails: 0, created_at: new Date().toISOString() }];
    lastCustomerAt = new Date().toISOString();
    before = pushes.length;
    await call({ kind: 'reply', conversation: 'r1', message: 'm21' });
    got = pushes[before] ? open(pushes[before].body) : {};
    is(got.title === 'Vaultique Boutique Point' && got.body === 'The shop has answered you.' && got.url === '/?chat=open',
       'the customer\'s notification that the shop has replied: the shop\'s words, under the shop\'s name', JSON.stringify(got));

    chatSettings = Object.assign({}, OWN, { pushPreview: true });
    before = pushes.length;
    await call({ kind: 'message', conversation: 'c1', message: 'm22' });
    got = pushes[before] ? open(pushes[before].body) : {};
    is(got.title === 'New message from Precious' && /black tote/.test(got.body || ''),
       'with "Show what the customer wrote" on, the words under it are still what they wrote', JSON.stringify(got));

    chatSettings = { pushPreview: false, notifyNewTitle: '{shop} has a message from {who}', notifyNewText: '  \n ' };
    before = pushes.length;
    await call({ kind: 'message', conversation: 'c1', message: 'm23' });
    got = pushes[before] ? open(pushes[before].body) : {};
    is(got.title === 'Precious wrote to the shop' && got.body === 'Tap to answer.',
       'a {word} it cannot fill in, or a box left empty: the original words, never the brackets', JSON.stringify(got));
    is(W({ notifyNewTitle: 'Hi {who' }, 'notifyNewTitle', { who: 'P' }) === 'P wrote to the shop' &&
       W({ notifyNewTitle: 'Hi who}' }, 'notifyNewTitle', { who: 'P' }) === 'P wrote to the shop' &&
       W({ notifyNewTitle: '{WHO} wrote' }, 'notifyNewTitle', { who: 'P' }) === 'P wrote to the shop' &&
       W({ notifyReplyText: 'Hello {who}' }, 'notifyReplyText', { who: 'P' }) === 'We have replied to your message. Tap to read it.' &&
       W({ notifyNewTitle: 42 }, 'notifyNewTitle', { who: 'P' }) === 'P wrote to the shop',
       'a stray bracket, a {WORD} in capitals, {who} where the customer\'s notification fills nothing in, or not words at all: the original words');
    is(W({ notifyNewTitle: 'Message\nfrom  {who}\u2028now\u0007' }, 'notifyNewTitle', { who: 'P' }) === 'Message from P now',
       'always one line: line breaks and control characters become one space');
    is(W({ notifyMentionTitle: '{who} via {author}' }, 'notifyMentionTitle', { who: '{author}', author: 'Mwila' }) === '{author} via Mwila',
       'what a customer typed as their name goes in as it is, never read again for {words}');
    const long = W({ notifyNewTitle: 'x'.repeat(200) + ' {who}' }, 'notifyNewTitle', { who: 'P' });
    is(long.length === 120 && /\u2026$/.test(long) && W({ notifyReplyText: 'y'.repeat(400) }, 'notifyReplyText', {}).length === 240,
       'never longer than a phone shows: titles 120 characters, the words under them 240, cut with "…"', String(long.length));
    chatSettings = {};
  } catch (e) { is(false, 'threw: ' + (e && e.stack)); }
  server.close();
  console.log(failures ? '\n  ✗ ' + failures + ' of ' + checks + ' checks FAILED' : '\n  the phone buzz: all ' + checks + ' checks passed');
  process.exit(failures ? 1 : 0);
})();
