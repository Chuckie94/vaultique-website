/* =====================================================================
   Vaultique Boutique Point — making the phone buzz
   ---------------------------------------------------------------------
   The database calls this when a customer writes, or when a conversation
   is handed to somebody. It works out who ought to know, and sends each
   of their devices a push.

   WHY IT IS WRITTEN OUT BY HAND. Web Push is two specifications — RFC
   8291 for the encryption and RFC 8292 for proving the shop sent it —
   and both are short. This package ships no dependencies at all;
   send-email.js speaks SMTP down a raw socket for the same reason. A
   library here would be one more thing to keep up to date for eighty
   lines of arithmetic.

   WHAT IS ENCRYPTED AND TO WHOM. The message is encrypted to a key that
   only the subscribing browser holds. Google's and Mozilla's push
   services carry it and cannot read it. Neither can Netlify's logs: the
   body is ciphertext by the time it leaves here.

   AND THE CUSTOMER (build 83). When somebody in the shop replies, the
   database calls this with kind "reply" (supabase-chat-reply-push.sql),
   and the browsers the customer allowed for that conversation are told
   that the shop has replied, and nothing else: not the reply, not who
   wrote it. A notification shows on a locked screen.

   WHO MAY CALL IT. Only the database, which sends a secret in a header.
   That secret lives in site_settings_private — a table with no public
   read policy — and this function reads it with the service role key.
   Nobody has to copy it into two places, so nobody can get it wrong in
   one of them.
   ===================================================================== */
const crypto = require('crypto');
const { readConfig, serviceKey: siteServiceKey, keyHeaders } = require('./_seo-data');

const TTL = 86400;                 // a day. Longer than any shift.
const RECORD_SIZE = 4096;

function json(status, body) {
  return {
    statusCode: status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: JSON.stringify(body)
  };
}

const b64u = (b) => Buffer.from(b).toString('base64url');
const unb64u = (s) => Buffer.from(String(s), 'base64url');

/* ------------------------------------------------------------ the shop */
function site() {
  const { url, key } = readConfig();
  return { url: String(url || '').replace(/\/+$/, ''), key };
}

function db(cfgUrl, serviceKey, path, init) {
  return fetch(`${cfgUrl}/rest/v1/${path}`, Object.assign({
    // BUILD 95 (D12): as Supabase asks for each kind of key (_seo-data.js).
    headers: Object.assign(keyHeaders(serviceKey), { 'Content-Type': 'application/json' })
  }, init || {}));
}

/* ------------------------------------------------------- RFC 8291, §3.3
   One HKDF step. Web Push never asks for more than 32 bytes, so the
   expand loop that a general implementation needs is one block here. */
function hkdf(salt, ikm, info, len) {
  const prk = crypto.createHmac('sha256', salt).update(ikm).digest();
  const okm = crypto.createHmac('sha256', prk)
    .update(Buffer.concat([info, Buffer.from([1])])).digest();
  return okm.subarray(0, len);
}

const label = (s) => Buffer.concat([Buffer.from(s, 'ascii'), Buffer.from([0])]);

/* The body of one push, encrypted to one browser.

   sub.p256dh is that browser's public key and sub.auth is a secret it
   shares with us alone; both came from the browser when it subscribed.
   A fresh key pair is made for every message, which is what stops two
   pushes to the same device from being linkable by anyone watching. */
function encrypt(plaintext, sub) {
  const uaPublic = unb64u(sub.p256dh);          // 65 bytes, 0x04 || x || y
  const authSecret = unb64u(sub.auth);          // 16 bytes

  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();         // ours, sent in the clear
  const shared = ecdh.computeSecret(uaPublic);

  const keyInfo = Buffer.concat([label('WebPush: info'), uaPublic, asPublic]);
  const ikm = hkdf(authSecret, shared, keyInfo, 32);

  const salt = crypto.randomBytes(16);
  const cek = hkdf(salt, ikm, label('Content-Encoding: aes128gcm'), 16);
  const nonce = hkdf(salt, ikm, label('Content-Encoding: nonce'), 12);

  /* 0x02 marks the last record. One record is all we ever send: a push
     payload the services will carry is far smaller than one block. */
  const padded = Buffer.concat([Buffer.from(plaintext, 'utf8'), Buffer.from([2])]);
  const gcm = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([gcm.update(padded), gcm.final(), gcm.getAuthTag()]);

  const header = Buffer.alloc(5);
  header.writeUInt32BE(RECORD_SIZE, 0);
  header.writeUInt8(asPublic.length, 4);

  return Buffer.concat([salt, header, asPublic, body]);
}

/* ------------------------------------------------------- RFC 8292, §2
   Proof that this shop sent it, signed with the shop's own key pair:
   made by the owner's browser and stored in the database (build 76;
   until then every copy of the website shipped the same pair). The
   audience is the push service's own origin, so a token taken from one
   is no use at another. The contact given to the push service is the
   website's own address, not a person's email. */
function vapidHeader(endpoint, keys) {
  const aud = new URL(endpoint).origin;
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claim = b64u(JSON.stringify({
    aud,
    exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
    sub: keys.subject || keys.siteUrl || undefined
  }));

  const pub = unb64u(keys.vapidPublic);
  const key = crypto.createPrivateKey({
    format: 'jwk',
    key: {
      kty: 'EC', crv: 'P-256',
      d: keys.vapidPrivate,
      x: b64u(pub.subarray(1, 33)),
      y: b64u(pub.subarray(33, 65))
    }
  });

  /* Raw r||s, not DER. A push service will not accept the DER form that
     Node signs with by default, and the failure it gives back says only
     "unauthorized". */
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${claim}`),
                          { key, dsaEncoding: 'ieee-p1363' });

  return `vapid t=${head}.${claim}.${b64u(sig)}, k=${keys.vapidPublic}`;
}

/* RFC 8030 §5.4: the push service keeps only the newest undelivered push
   with the same Topic. A phone that was off for an hour gets one line per
   conversation, the latest, not every message in turn. At most 32
   characters of the URL-safe alphabet, so the tag is hashed into one. */
function topicFor(tag) {
  return crypto.createHash('sha256').update(String(tag || 'chat')).digest('base64url').slice(0, 32);
}

/* BUILD 94 · where a push may go. A subscription names its browser's push
   service, and a customer's comes from the customer's own browser, so it
   could name any address at all, one inside a network included. The
   server posts only to the push services browsers use, over HTTPS on the
   usual port: Chrome, Opera, Samsung Internet and the others built on
   Chromium (Google), Firefox (Mozilla), Safari (Apple) and Edge
   (Microsoft). A subscription naming anything else is left alone: not
   posted to, not counted as failing, not deleted. */
const PUSH_SERVICES = [/(^|\.)fcm\.googleapis\.com$/, /(^|\.)android\.googleapis\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];
function pushAllowed(endpoint) {
  let u;
  try { u = new URL(String(endpoint || '')); } catch (e) { return false; }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return false;
  const host = u.hostname.toLowerCase();
  return PUSH_SERVICES.some((re) => re.test(host));
}

async function pushOne(sub, payload, keys) {
  const body = encrypt(JSON.stringify(payload), sub);
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      TTL: String(TTL),
      /* RFC 8030 §5.3. Without it a push is "normal", and a resting
         Android phone holds normal pushes back to save its battery and
         hands them over in a batch later -- which is how a customer's
         message came to buzz the shop's phone after the customer had
         gone. A customer waiting in chat is what "high" is for: the
         phone is woken now. */
      Urgency: 'high',
      Topic: topicFor(payload.tag),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(body.length),
      Authorization: vapidHeader(sub.endpoint, keys)
    },
    body
  });
  return res.status;
}

/* Every subscription told, the ones a push service has given up on
   dropped. `table` is chat_push for the shop's people, chat_reply_push for
   a customer's browsers (build 83). */
async function sendAll(s, serviceKey, table, subs, payload, keys) {
  let sentCount = 0;
  const dead = [];
  await Promise.all(subs.map(async (sub) => {
    let status = 0;
    if (!pushAllowed(sub.endpoint)) {
      let host = '';
      try { host = new URL(String(sub.endpoint)).host; } catch (e) { host = 'an address that is not one'; }
      console.log('[chat-push] not sent: ' + String(host).slice(0, 80) + ' is not a browser push service (' + table + ' ' + sub.id + ')');
      return;
    }
    try { status = await pushOne(sub, payload, keys); }
    catch (e) { status = 0; }

    if (status >= 200 && status < 300) {
      sentCount++;
      // build 104: a customer's phones for their orders keep the time too.
      const done = table === 'chat_push' || table === 'order_push'
        ? { last_ok_at: new Date().toISOString(), fails: 0 } : { fails: 0 };
      await db(s.url, serviceKey, `${table}?id=eq.${sub.id}`, {
        method: 'PATCH',
        body: JSON.stringify(done)
      }).catch(() => {});
      return;
    }
    /* 404 and 410 are the push service saying this browser is gone for
       good — uninstalled, or notifications turned off. Anything else
       might be a bad afternoon, so it is counted rather than acted on. */
    if (status === 404 || status === 410 || sub.fails >= 2) {
      dead.push(sub.id);
    } else {
      await db(s.url, serviceKey, `${table}?id=eq.${sub.id}`, {
        method: 'PATCH', body: JSON.stringify({ fails: (sub.fails || 0) + 1 })
      }).catch(() => {});
    }
  }));

  if (dead.length) {
    await db(s.url, serviceKey,
      `${table}?id=in.(${dead.map(encodeURIComponent).join(',')})`,
      { method: 'DELETE' }).catch(() => {});
  }
  return { sent: sentCount, dropped: dead.length };
}

/* The shop has replied: tell the customer's browsers, for this
   conversation only, and only while it is open. Nothing of what was said
   goes in it. */
/* BUILD 102 · THE NOTIFICATIONS' WORDS are the shop's own, written in
   Settings > Live Chat (the 'chat' settings, the names below). Until the
   shop writes its own, each is word for word what this file said before
   build 102. A box left empty, or holding a {word} that notification
   cannot fill in (or a stray bracket), says the original words; so does
   anything that comes out empty. Always one line, and never longer than
   a phone shows. {who}: the customer's name, phone or email ("A customer"
   or "Someone browsing" when there is none); {author}: the colleague who
   wrote the note. The values go in as they are: what a customer typed is
   never read again for {words}. assets/admin/settings/chat.js shows the
   same words as its defaults (tests/chat-push.test.cjs checks they agree). */
const WORDS = {
  notifyReplyText:    { text: 'We have replied to your message. Tap to read it.', fills: [], max: 240 },
  notifyNewTitle:     { text: '{who} wrote to the shop', fills: ['who'], max: 120 },
  notifyNewText:      { text: 'Tap to answer.', fills: ['who'], max: 240 },
  notifyPassedTitle:  { text: 'A conversation was passed to you', fills: ['who'], max: 120 },
  notifyPassedText:   { text: '{who} is waiting for an answer.', fills: ['who'], max: 240 },
  notifyMentionTitle: { text: '{author} mentioned you', fills: ['author', 'who'], max: 120 },
  notifyMentionText:  { text: 'In the chat with {who}.', fills: ['author', 'who'], max: 240 }
};
function oneLine(t) {
  return String(t == null ? '' : t).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
}
function wordsFits(text, fills) {
  const rest = text.replace(/\{([a-z]+)\}/g, (m, k) => (fills.indexOf(k) > -1 ? '' : '\u0000'));
  return !/[{}\u0000]/.test(rest);
}
function words(chatSet, name, values) {
  const w = WORDS[name];
  const put = (t) => t.replace(/\{([a-z]+)\}/g, (m, k) => String(values && values[k] != null ? values[k] : ''));
  const saved = chatSet && typeof chatSet[name] === 'string' ? oneLine(chatSet[name]) : '';
  const own = saved && wordsFits(saved, w.fills) ? oneLine(put(saved)) : '';
  if (!own) return put(w.text);               // exactly as before build 102
  return own.length > w.max ? own.slice(0, w.max - 1).trimEnd() + '\u2026' : own;
}

const BROWSER_KEEPS_HOURS = 72;
async function replyToCustomer(s, serviceKey, keys, conversationId) {
  const id = encodeURIComponent(conversationId);
  const [convRes, setRes, genRes, subsRes] = await Promise.all([
    db(s.url, serviceKey, `chat_conversations?id=eq.${id}&select=id,status`),
    db(s.url, serviceKey, 'site_settings?key=eq.chat&select=data'),
    db(s.url, serviceKey, 'site_settings?key=eq.general&select=data'),
    db(s.url, serviceKey, `chat_reply_push?conversation_id=eq.${id}&select=id,endpoint,p256dh,auth,fails,created_at`)
  ]);
  const conv = convRes.ok ? (await convRes.json())[0] : null;
  if (!conv) return json(200, { sent: 0, why: 'no such conversation' });
  const subs = subsRes.ok ? await subsRes.json() : [];
  if (!subs.length) return json(200, { sent: 0, why: 'nobody is subscribed' });

  /* A conversation that has ended has nobody waiting in it, and a
     browser's address older than a week is let go: the customer is told
     about one conversation, not kept on a list. */
  const week = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const stale = subs.filter((x) => conv.status !== 'open' || new Date(x.created_at).getTime() < week);
  if (stale.length) {
    await db(s.url, serviceKey,
      `chat_reply_push?id=in.(${stale.map((x) => encodeURIComponent(x.id)).join(',')})`,
      { method: 'DELETE' }).catch(() => {});
  }
  const live = subs.filter((x) => stale.indexOf(x) < 0);
  if (!live.length) return json(200, { sent: 0, why: conv.status !== 'open' ? 'conversation ended' : 'nobody is subscribed' });

  const chatSet = (setRes.ok ? ((await setRes.json())[0] || {}).data : null) || {};
  if (chatSet.replyPush === false) return json(200, { sent: 0, why: 'switched off' });

  /* The owner: "notify if the customer closed the chat but did not end it
     and the shop responds to the message within an hour". So a reply is
     announced only when it comes within that long of the customer's last
     message: Settings > Live Chat, an hour unless the shop says otherwise,
     and 0 for any time while the chat is open. */
  // An emptied box is saved as '' and Number('') is 0, which would mean
  // "any time": blank, unset or nonsense is the hour.
  const raw = chatSet.replyPushWithin;
  const within = raw === '' || raw === null || raw === undefined || typeof raw === 'boolean' ? NaN : Number(raw);
  const hours = isFinite(within) && within >= 0 ? within : 1;
  /* 0, "any time", still ends before the customer's browser can have let
     the conversation go: it keeps it three days from their last visit
     while they have notifications on (NOTIFY_KEEP in assets/chat.js), and
     this counts from their last message, which is never later. After
     that, tapping the notification would open an empty chat. */
  const limit = Math.min(hours > 0 ? hours : BROWSER_KEEPS_HOURS, BROWSER_KEEPS_HOURS);
  const lastRes = await db(s.url, serviceKey,
    `chat_messages?conversation_id=eq.${id}&sender=eq.customer&order=created_at.desc&limit=1&select=created_at`);
  const last = lastRes.ok ? (await lastRes.json())[0] : null;
  const at = last && last.created_at ? new Date(last.created_at).getTime() : 0;
  if (!at || Date.now() - at > limit * 60 * 60 * 1000) {
    return json(200, { sent: 0, why: 'the reply came more than ' + limit + ' hour(s) after their message' });
  }
  const general = (genRes.ok ? ((await genRes.json())[0] || {}).data : null) || {};
  const shop = String(general.businessName || '').trim() || 'Vaultique Boutique';

  const out = await sendAll(s, serviceKey, 'chat_reply_push', live, {
    title: shop,
    body: words(chatSet, 'notifyReplyText', {}),          // build 102: Settings > Live Chat
    url: '/?chat=open',
    tag: 'reply-' + conv.id,
    /* Build 99: what kind of notification this is, so the phone's worker
       (sw.js) opens it on the shop's side and only on the shop's side. */
    type: 'chat-reply'
  }, keys);
  return json(200, out);
}

/* ------------------------------------------------------------- the job */
exports.handler = async function (event) {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Use POST.' });

  const s = site();
  const serviceKey = siteServiceKey();
  if (!s.url || !serviceKey) {
    /* Said, but said quietly: whoever called this is not a person, and
       the only reader is a log. */
    return json(500, { error: 'not configured' });
  }

  let body;
  try { body = JSON.parse(event.body || '{}'); }
  catch (e) { return json(400, { error: 'bad request' }); }

  const keysRes = await db(s.url, serviceKey,
    'site_settings_private?key=eq.chat_push&select=data');
  const keysRows = keysRes.ok ? await keysRes.json() : [];
  const keys = (keysRows[0] && keysRows[0].data) || null;
  if (!keys || !keys.vapidPrivate) return json(500, { error: 'not configured' });

  const sent = (event.headers &&
    (event.headers['x-chat-hook'] || event.headers['X-Chat-Hook'])) || '';
  /* Compared in constant time. The comparison is cheap and the habit is
     the point: a secret checked with === leaks its length and its first
     differing byte to anyone patient. */
  const a = Buffer.from(String(sent));
  const b = Buffer.from(String(keys.secret || ''));
  if (!b.length || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return json(403, { error: 'no' });
  }

  const conversationId = body.conversation;
  if (!conversationId) return json(400, { error: 'bad request' });

  if (body.kind === 'reply') return replyToCustomer(s, serviceKey, keys, conversationId);

  // ---- what to say -----------------------------------------------------
  /* The conversation, the chat settings and the message itself do not
     depend on one another, so they are asked for together: one wait on
     the database instead of three, before the phone is told. */
  const wantsBody = body.kind !== 'mention' && body.kind !== 'handover' && body.message;
  const [convRes, setRes, msgRes] = await Promise.all([
    db(s.url, serviceKey,
      `chat_conversations?id=eq.${encodeURIComponent(conversationId)}` +
      '&select=id,name,phone,email,customer_id,assigned_to,shop_unread,status'),
    db(s.url, serviceKey, 'site_settings?key=eq.chat&select=data'),
    wantsBody
      ? db(s.url, serviceKey, `chat_messages?id=eq.${encodeURIComponent(body.message)}&select=body`)
      : Promise.resolve(null)
  ]);
  const conv = convRes.ok ? (await convRes.json())[0] : null;
  if (!conv) return json(200, { sent: 0, why: 'no such conversation' });

  const chatSet = (setRes.ok ? ((await setRes.json())[0] || {}).data : null) || {};
  const showPreview = chatSet.pushPreview !== false;
  const tellEveryone = chatSet.pushAll !== false;

  const who = conv.name || conv.phone || conv.email ||
              (conv.customer_id ? 'A customer' : 'Someone browsing');

  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  let title, text;
  let url = '/admin.html#/chats';
  if (body.kind === 'mention') {
    /* A colleague named this person in a note. Read from the note itself
       rather than trusting the request for who or what, so the only thing
       the caller decides is which note. */
    const nRes = await db(s.url, serviceKey,
      `chat_notes?id=eq.${encodeURIComponent(body.note || '')}&select=author_id,body,mentions`);
    const note = nRes.ok ? (await nRes.json())[0] : null;
    if (!note || !Array.isArray(note.mentions) || !note.mentions.length) {
      return json(200, { sent: 0, why: 'no such mention' });
    }
    const aRes = await db(s.url, serviceKey,
      `chat_agents?id=eq.${encodeURIComponent(note.author_id || '')}&select=display_name`);
    const author = aRes.ok ? ((await aRes.json())[0] || {}).display_name : '';
    const names = { author: author || 'A colleague', who };     // build 102: the words, Settings > Live Chat
    title = words(chatSet, 'notifyMentionTitle', names);
    const said = String(note.body || '').trim();
    text = showPreview && said
      ? (said.length > 120 ? said.slice(0, 117) + '…' : said)
      : words(chatSet, 'notifyMentionText', names);
    body.to = note.mentions.filter((m) => UUID.test(String(m)));
    url = '/admin.html#/chats/' + conv.id;
  } else if (body.kind === 'handover') {
    title = words(chatSet, 'notifyPassedTitle', { who });
    text = words(chatSet, 'notifyPassedText', { who });
    url = '/admin.html#/chats/' + conv.id;
  } else {
    title = words(chatSet, 'notifyNewTitle', { who });
    text = words(chatSet, 'notifyNewText', { who });
    if (showPreview && msgRes && msgRes.ok) {
      const m = (await msgRes.json())[0];
      const said = String((m && m.body) || '').trim();
      if (said) text = said.length > 120 ? said.slice(0, 117) + '…' : said;
    }
  }

  // ---- who to tell -----------------------------------------------------
  /* A conversation somebody is holding is that person's to answer, so
     only they are woken. One nobody has taken is everybody's, which is
     the case where waiting actually happens. */
  let people = null;
  if (body.kind === 'mention') {
    people = body.to;
    if (!people.length) return json(200, { sent: 0, why: 'nobody to tell' });
  } else if (body.kind === 'handover' && body.to) {
    people = [body.to];
  } else if (conv.assigned_to) {
    people = [conv.assigned_to];
  } else if (!tellEveryone) {
    /* The shop has asked that a loose conversation wake only the owner.
       There can be more than one row with that role, and all of them
       are told: "owner" is a job, not a person. If the migration that
       adds roles has not been run, this comes back empty — and an empty
       list here would mean nobody is ever told about a new customer,
       which is worse than telling too many. So it falls back to
       everybody, which is what the setting's own default says. */
    const ownRes = await db(s.url, serviceKey, 'admins?role=eq.owner&select=id');
    const owners = ownRes.ok ? await ownRes.json() : [];
    if (owners.length) people = owners.map((o) => o.id);
  }

  let path = 'chat_push?select=id,endpoint,p256dh,auth,fails';
  if (people) {
    path += `&person=in.(${people.map(encodeURIComponent).join(',')})`;
  }
  const subsRes = await db(s.url, serviceKey, path);
  const subs = subsRes.ok ? await subsRes.json() : [];
  if (!subs.length) return json(200, { sent: 0, why: 'nobody is subscribed' });

  const payload = {
    title,
    body: text,
    url,
    /* One notification per conversation rather than a pile of them: a
       second message from the same person replaces the first. A mention
       has its own, so it is not swallowed by the customer's next message. */
    tag: (body.kind === 'mention' ? 'mention-' : 'chat-') + conv.id,
    /* Build 99: the admin's side (sw.js). */
    type: body.kind === 'mention' ? 'mention' : 'chat'
  };

  return json(200, await sendAll(s, serviceKey, 'chat_push', subs, payload, keys));
};

/* BUILD 95 · An alert from the shop's monitor (monitor.js, monitor-test.js),
   to the owner's own devices: the ones where the owner pressed "Notify me
   here" in Live Chats. The same keys, the same subscriptions and the
   same rules as a customer's message; nothing is said about a customer.
   { sent, dropped } or { sent: 0, why } in words for Infrastructure Health. */
async function toOwners(payload) {
  const s = site();
  const serviceKey = siteServiceKey();
  if (!s.url || !serviceKey) return { sent: 0, why: 'the website is not set up (no service key)' };
  try {
    const keysRes = await db(s.url, serviceKey, 'site_settings_private?key=eq.chat_push&select=data');
    const keysRows = keysRes.ok ? await keysRes.json() : [];
    const keys = (keysRows[0] && keysRows[0].data) || null;
    if (!keys || !keys.vapidPrivate) return { sent: 0, why: 'phone notifications are not set up yet (Live Chats, the button “Notify me here”, on the phone)' };
    const ownRes = await db(s.url, serviceKey, 'admins?role=eq.owner&select=id');
    const owners = ownRes.ok ? await ownRes.json() : [];
    if (!owners.length) return { sent: 0, why: 'no owner is recorded' };
    const subsRes = await db(s.url, serviceKey, 'chat_push?select=id,endpoint,p256dh,auth,fails' +
      `&person=in.(${owners.map((o) => encodeURIComponent(o.id)).join(',')})`);
    const subs = subsRes.ok ? await subsRes.json() : [];
    if (!subs.length) return { sent: 0, why: 'no device of the owner\'s has allowed notifications (Live Chats, the button “Notify me here”, on the phone)' };
    const out = await sendAll(s, serviceKey, 'chat_push', subs, {
      title: String(payload.title || 'Vaultique Boutique').slice(0, 120),
      body: String(payload.body || '').slice(0, 240),
      url: payload.url || '/admin.html#/health',
      tag: payload.tag || 'monitor',
      type: 'monitor',                       // build 99: the admin's side (sw.js)
    }, keys);
    return out.sent ? out : Object.assign({ why: 'the push service did not take it' }, out);
  } catch (e) {
    return { sent: 0, why: 'the push could not be sent just now' };
  }
}
exports.toOwners = toOwners;

/* BUILD 104 · A step of a customer's order, to the phones the customer
   turned on for their orders (order_push, Account › Notifications).
   _order-messages.js finds the phones and the keys; this sends with the
   same encryption, to the same push services only, and tidies the same
   way: a phone its push service has given up on is dropped. Nothing about
   the order is in it but the words the shop wrote for the step. */
async function toPhones(subs, payload, keys) {
  const s = site();
  const serviceKey = siteServiceKey();
  if (!s.url || !serviceKey || !keys || !keys.vapidPrivate || !Array.isArray(subs) || !subs.length) {
    return { sent: 0, dropped: 0 };
  }
  return sendAll(s, serviceKey, 'order_push', subs, {
    title: String((payload && payload.title) || 'Vaultique Boutique').slice(0, 120),
    body: String((payload && payload.body) || '').slice(0, 240),
    url: (payload && payload.url) || '/',
    tag: (payload && payload.tag) || 'order',
    type: 'shipment-step',                  // the shop's side (sw.js)
  }, keys);
}
exports.toPhones = toPhones;

/* For the tests. Nothing else reads this. */
exports._internals = { hkdf, encrypt, vapidHeader, label, b64u, unb64u, topicFor, pushAllowed, WORDS, words };
