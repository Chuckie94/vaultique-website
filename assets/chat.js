/* =====================================================================
   Vaultique Boutique Point — live chat, the customer's side
   ---------------------------------------------------------------------
   The button in the corner, the window it opens, and the conversation
   inside it. Phase 1: a customer writes, the shop answers in the admin,
   and each sees the other's words.

   WHAT THIS DOES NOT DO. It takes no payment and asks for no card. It
   does not touch the POS, the cart or the WhatsApp checkout, all of
   which carry on exactly as before. WhatsApp is still where an order is
   sent; this is for the questions that come before one.

   HOW A GUEST CHATS SAFELY. Most people who write to the shop will not
   have an account, so there is no signed-in identity to key a database
   rule on. Instead, supabase-chat.sql keeps both tables shut to the
   anon key entirely, and opens four functions in the wall: start, send,
   poll and seen. Each asks for a token — 24 random bytes the SERVER
   made when the conversation started, handed once to this browser and
   kept in localStorage. Holding the token is what proves this browser
   owns this conversation. It is a password, so it is never put in a
   URL, never sent anywhere else, and never shown on the page.

   WHY IT POLLS RATHER THAN HOLDING A SOCKET. Supabase's realtime feed
   answers to the same row rules as everything else, and those rules
   say a guest may not read these tables directly — which is exactly
   what keeps one customer out of another's conversation. So the window
   asks, every few seconds while it is open and more slowly while it is
   not. At three seconds a reply lands about as fast as one arrives in
   any messaging app, and nothing about the schema would have to change
   to move to a socket later if the shop ever signs its customers in.
   ===================================================================== */
(function () {
  'use strict';

  /* ---------------------------------------------------------- settings */
  var MEMO       = 'vbp_chat';     // { token, at } for this browser

  /* How long a browser goes on remembering a conversation.
  
     The token is what proves this browser owns a conversation, and it
     has to outlive a page load or a customer loses their thread the
     moment they click anything. But a browser is not a person: a shop
     laptop, a tablet on the counter, a shared computer — the next person
     to open the site would otherwise inherit the last one's
     conversation, unread badge and all, and be able to read every word
     of it.
  
     So it is remembered for a working stretch and no longer, and it is
     forgotten outright once the conversation is closed. A customer
     coming back the same afternoon still finds their thread; a stranger
     the next morning gets a clean window. */
  var REMEMBER_FOR = 4 * 60 * 60 * 1000;   // Settings > Live Chat may change this
  var NOTIFY_KEEP  = 72 * 60 * 60 * 1000;  // kept this long while reply notifications are on
  /* THE TIMER IS NO LONGER HOW A REPLY ARRIVES. It is what catches one
     if the socket is not there — a project without the realtime file run,
     Realtime switched off, a browser with no crypto.subtle to work out
     its own channel name, a network that will not hold a socket open.

     The first pair is the rate with no socket, unchanged from what it has
     always been. The second is the rate WITH one, where the ask is a
     safety net rather than the mechanism and can be rare. */
  var OPEN_EVERY = 3000;           // asking, with the window open
  var IDLE_EVERY = 25000;          // asking, with it closed
  var LIVE_OPEN_EVERY = 45000;     // ...and once the socket is carrying it
  var LIVE_IDLE_EVERY = 180000;
  var MAX_LEN    = 2000;           // the database trims here too

  var CFG = (window.VBP_CONFIG &&
             window.VBP_CONFIG.SUPABASE_URL &&
             window.VBP_CONFIG.SUPABASE_ANON_KEY) ? window.VBP_CONFIG : null;

  /* ------------------------------------------------- the shop's answers
     Settings > Live Chat. Read here rather than handed over by app.js,
     for the same reason everything else in this file is: the window is
     self-contained and works on a page that never finished loading the
     rest of the storefront.

     Every one of these has a built-in value identical to the admin
     section's default, so a shop that has never opened that page sees
     exactly what it saw before. */
  var SET = {
    enabled: true,
    fabLabel: true,
    fabText: 'Live chat',
    title: 'Chat with us',
    /* The line under the title before anyone has asked anything, and the
       one most shops want to change first. It used to be written into
       index.html and nowhere else, which is why it could not be found in
       Settings: the default here is that same sentence, word for word, so
       a shop that never opens the page sees exactly what it saw before. */
    openingText: 'Tell us what you are looking for — we would love to help',
    hereText: 'Someone is here now',
    awayText: 'Leave a message — we will reply as soon as we are back',
    intro: 'Ask us anything — sizes, fit, colours, delivery, or a piece you ' +
           'cannot find. A member of the team will reply here.',
    placeholder: 'Write a message',
    askName: true,
    askNameText: 'Who are we speaking to?',
    useHours: false,
    hours: null,
    hideOutsideHours: false,
    outsideHoursText: 'We are closed just now — leave a message and we will reply when we open',
    rememberHours: 4,
    /* Build 83: offer "Notify me when you reply". Settings > Live Chat. */
    replyPush: true,
    /* Build 102: the two notes by the chat button, in the shop's words
       (Settings > Live Chat); an empty box says these. */
    replyNoteText: 'We have replied to your message.',
    offerNoteText: 'We will reply here soon. Get a notification when we do?'
  };
  function ownWords(v, original) {
    var t = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    return t || original;
  }

  /* The shop's own clock, needed the moment chat hours are used. Without
     it nowInZone falls back to UTC, which is two hours off in Lusaka —
     a chat set to open at eight would have been answering at six. */
  var TZ = '';

  function settingsRow(key) {
    return fetch(CFG.SUPABASE_URL + '/rest/v1/site_settings?key=eq.' + key + '&select=data', {
      headers: { apikey: CFG.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + CFG.SUPABASE_ANON_KEY }
    })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) { return (rows && rows[0] && rows[0].data) || null; })
      .catch(function () { return null; });
  }

  function loadSettings() {
    if (!CFG) return Promise.resolve();
    return Promise.all([settingsRow('chat'), settingsRow('general')])
      .then(function (both) {
        var d = both[0];
        if (d) {
          for (var k in d) {
            if (Object.prototype.hasOwnProperty.call(d, k) &&
                d[k] !== null && d[k] !== undefined) SET[k] = d[k];
          }
          var hrs = Number(SET.rememberHours);
          if (isFinite(hrs) && hrs > 0) REMEMBER_FOR = hrs * 60 * 60 * 1000;
        }
        TZ = (both[1] && both[1].timezone) || '';
      })
      /* Unreachable settings are not a reason to have no chat. The
         built-in wording is the wording this file shipped with. */
      .catch(function () {});
  }

  /* Whether chat is being offered at this moment, by the clock the shop
     set. Worked out with the same function the storefront uses for
     trading hours, so "open" means the same thing in both places. */
  function withinHours() {
    if (!SET.useHours || !SET.hours) return true;
    var F = window.VBP_FORMAT;
    if (!F || !F.openState) return true;      // cannot tell, so do not refuse
    var st = F.openState(SET.hours, TZ);
    return st && st.known ? !!st.open : true;
  }

  /* ------------------------------------------------------------- state */
  var token   = null;      // this browser's proof it owns a conversation
  var msgs    = [];        // everything shown, oldest first
  var lastAt  = null;      // the newest timestamp we hold, for the next ask
  var unread  = 0;         // replies that arrived while the window was shut
  var seen    = false;     // the shop has read what was said to it
  var here    = false;     // somebody is at the desk to answer
  var presenceKnown = false;  // ...and whether we have actually asked yet
  var typing  = false;     // somebody at the shop is writing, as of a moment ago
  var typingCheck = null;  // the look again that takes the dot away
  var saidTypingAt = 0;    // when we last told them we are
  var status  = 'open';    // open | closed, as the shop left it
  var open    = false;
  var timer   = null;
  var sending = false;
  var started = false;     // whether a conversation exists yet
  var named   = true;      // whether the shop knows who it is speaking to
  var asked   = false;     // whether we have already offered the name box

  /* ------------------------------------------------------------ helpers */
  function $(s, r) { return (r || document).querySelector(s); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  /* localStorage can be switched off, and in a preview frame it throws
     rather than returning nothing. The chat degrades to this-page-only
     rather than breaking the page it sits on. */
  var mem = {};
  function memoGet() {
    try { return JSON.parse(localStorage.getItem(MEMO) || 'null') || null; }
    catch (e) { return mem[MEMO] || null; }
  }
  function memoSet(v) {
    /* Stamped as it is written, so that reading it can tell a
       conversation somebody is having from one somebody had. Whether the
       customer asked to be told about replies is carried along with the
       same conversation, unless this says otherwise. */
    var prev = v ? memoGet() : null;
    var notify = v && ('notify' in v) ? v.notify === true
               : !!(v && prev && prev.token === v.token && prev.notify === true);
    var withTime = v ? { token: v.token, at: Date.now(), notify: notify } : null;
    try { localStorage.setItem(MEMO, JSON.stringify(withTime)); }
    catch (e) { mem[MEMO] = withTime; }
  }
  /* The remembered conversation, or nothing if it has gone stale. An old
     one is cleared rather than merely ignored, so it cannot come back. */
  function memoFresh() {
    var saved = memoGet();
    if (!saved || !saved.token) return null;
    var at = Number(saved.at) || 0;
    /* A customer who asked to be told when the shop replies is coming
       back for that reply, perhaps the next morning, so the conversation
       is kept for three days rather than a few hours. They chose it, on
       their own device, by allowing notifications. */
    var life = saved.notify === true ? Math.max(REMEMBER_FOR, NOTIFY_KEEP) : REMEMBER_FOR;
    if (!at || (Date.now() - at) > life) { memoSet(null); return null; }
    return saved;
  }

  /* The signed-in customer's own token where there is one, the anon key
     where there is not. It is what lets the database tell a customer
     from a stranger — chat_claim and chat_resume answer only to
     somebody it can recognise, and to a guest they simply do nothing. */
  function bearer() {
    try {
      var A = window.VBP_ACCOUNT;
      var t = A && A.accessToken && A.accessToken();
      if (t) return t;
    } catch (e) {}
    return CFG.SUPABASE_ANON_KEY;
  }

  /* Every call is one POST to a function. The tables behind them cannot
     be reached this way at all, which is the point. */
  function rpc(fn, args) {
    if (!CFG) return Promise.reject(new Error('no backend'));
    return fetch(CFG.SUPABASE_URL + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      headers: {
        'apikey': CFG.SUPABASE_ANON_KEY,
        'Authorization': 'Bearer ' + bearer(),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(args || {})
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error(t || r.status); });
      return r.status === 204 ? null : r.json();
    });
  }

  /* Where the customer is, in words an operator can act on. Read from
     the page rather than tracked: it is whatever the site is already
     showing, and it is only ever sent while a conversation is open. */
  function whereTheyAre() {
    var path = location.pathname + location.hash;
    var m = path.match(/\/product\/([^?#/]+)/);
    if (m) {
      var sku = decodeURIComponent(m[1]);
      var h1 = document.querySelector('#view-detail h1');
      var name = h1 ? h1.textContent.trim() : '';
      return name ? name + ' (' + sku + ')' : 'Product ' + sku;
    }
    var cat = path.match(/\/shop\/([^?#]+)/);
    if (cat) return 'Shop \u00b7 ' + decodeURIComponent(cat[1]);
    if (/\/shop\b/.test(path)) return 'Shop';
    if (/\/wishlist\b/.test(path)) return 'Wishlist';
    if (/\/account\b/.test(path)) return 'Their account';
    if (/\/policies/.test(path)) return 'Policies';
    return 'Home page';
  }

  function timeOf(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var h = d.getHours(), m = d.getMinutes();
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }

  /* ------------------------------------------------------------ markup */
  function build() {
    var btn = $('#chatFab');
    var panel = $('#chatPanel');
    if (!btn || !panel) return false;

    btn.addEventListener('click', function () { open ? close() : show(); });
    /* The cross ends the conversation and the dash puts it away. The
       dash is what the cross used to do; keeping both means nobody
       loses a conversation reaching for the corner of the screen. */
    $('#chatClose', panel).addEventListener('click', endChat);
    var mini = $('#chatMin', panel);
    if (mini) mini.addEventListener('click', close);

    var form = $('#chatForm', panel);
    form.addEventListener('submit', function (e) { e.preventDefault(); send(); });

    var attach = $('#chatAttach', panel), file = $('#chatFile', panel);
    if (attach && file) {
      attach.addEventListener('click', function () { if (!sending) file.click(); });
      file.addEventListener('change', function () {
        var f = file.files && file.files[0];
        file.value = '';                   // so the same photo can be picked again
        if (f) sendPhoto(f);
      });
    }

    var box = $('#chatInput', panel);
    box.setAttribute('maxlength', MAX_LEN);
    /* Enter sends, shift+Enter starts a line: what every messaging app
       does, and what a customer's hands already expect. */
    box.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
    });
    box.addEventListener('input', function () { grow(); sayTyping(); });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && open) close();
    });
    return true;
  }

  /* Telling the shop somebody is writing.

     Once every two seconds at most. A person types many times faster
     than that, and the shop's side only needs to know it happened
     recently — not how many keys were pressed. Nothing is sent before a
     conversation exists, so a visitor who types a word and thinks better
     of it still costs the database nothing. */
  function sayTyping() {
    if (!token || status !== 'open') return;
    var now = Date.now();
    if (now - saidTypingAt < 2000) return;
    saidTypingAt = now;
    rpc('chat_typing', { p_token: token }).catch(function () {});
  }

  /* The box grows with what is being typed, up to a point, so a long
     question is visible while it is being written. */
  function grow() {
    var box = $('#chatInput');
    if (!box) return;
    box.style.height = 'auto';
    /* scrollHeight leaves out the border, so a box set to it came out two
       pixels short and the phone drew a scrollbar down its right edge: the
       grey line. The border is added back, and the scrollbar is allowed
       only once the message is taller than the box can grow. */
    var edge = box.offsetHeight - box.clientHeight;
    var want = box.scrollHeight + edge;
    box.style.height = Math.min(want, 96) + 'px';
    box.style.overflowY = want > 96 ? 'auto' : 'hidden';
  }

  /* ------------------------------------------------------------ drawing */
  function paintBadge() {
    var b = $('#chatCount');
    if (!b) return;
    b.textContent = unread;
    b.style.display = unread ? 'flex' : 'none';
    var fab = $('#chatFab');
    if (fab) {
      fab.setAttribute('aria-label',
        unread ? 'Chat with us, ' + unread + (unread === 1 ? ' new reply' : ' new replies')
               : 'Chat with us');
    }
  }

  /* Whether there is anybody there to answer, said plainly.

     FOUR LINES, ALL OF THEM THE SHOP'S. Before the first ask nothing is
     known about who is at the desk, so the invitation stays — and that
     invitation is now openingText rather than a sentence written into
     index.html, which is the one line a shop could not change and the
     one it most wanted to.

     `known` is what separates "nobody is there" from "we have not asked
     yet". Without it a window that had not asked anything looked exactly
     like a shop with nobody in it.

     The outside-hours line is for a customer nobody is answering. It used
     to win whatever was happening, so somebody who took a chat in the
     evening was answering a customer whose window said the team was
     unavailable, under a green dot. */
  function subLine() {
    if (SET.useHours && !withinHours() && !answering()) return SET.outsideHoursText;
    if (!presenceKnown) return SET.openingText;
    return here ? SET.hereText : SET.awayText;
  }

  /* Somebody at the shop is answering this customer, whatever the clock
     says: at the desk, writing to them, or has already replied in this
     conversation. Any of those and the window says what it says in the
     day. A conversation the shop has closed is finished with, so a reply
     in it no longer counts; the next one starts unanswered. */
  function answering() {
    if (!presenceKnown) return false;
    if (here) return true;
    if (status === 'closed') return false;
    if (typing) return true;
    for (var i = 0; i < msgs.length; i++) {
      if (msgs[i].sender === 'shop') return true;
    }
    return false;
  }

  function paintPresence() {
    var dot = $('#chatDot'), sub = $('#chatSub');
    if (!dot || !sub) return;
    /* The dot says something about the desk, so it stays hidden until
       there is something true to say. */
    dot.hidden = !presenceKnown;
    dot.className = 'chat-dot' + (here ? ' on' : '');
    dot.setAttribute('title', here ? 'Someone is at the desk' : 'Nobody is at the desk right now');
    sub.textContent = subLine();
  }

  function paint() {
    var log = $('#chatLog');
    if (!log) return;

    if (!msgs.length) {
      log.innerHTML = '';
      var intro = el('div', 'chat-intro');
      intro.appendChild(el('p', null, SET.intro));
      log.appendChild(intro);
      return;
    }

    log.innerHTML = '';
    var lastDay = '';
    msgs.forEach(function (m) {
      var d = new Date(m.at);
      var day = isNaN(d.getTime()) ? '' : d.toDateString();
      if (day && day !== lastDay) {
        lastDay = day;
        log.appendChild(el('div', 'chat-day', dayLabel(d)));
      }
      /* Asked the other way round so a message that is neither theirs nor
         an operator's — the automatic notice about job enquiries — is drawn
         on the shop's side and not in the customer's own words. For
         'customer' and 'shop', which is every message that has ever been
         sent, this is the same answer as before. */
      var row = el('div', 'chat-msg ' + (m.sender === 'customer' ? 'from-me' : 'from-shop'));
      if (m.body) row.appendChild(el('div', 'chat-bubble', m.body));
      var card = cardFor(m.meta, m.sender);
      if (card) row.appendChild(card);
      row.appendChild(el('div', 'chat-at', timeOf(m.at)));
      log.appendChild(row);
    });

    /* Where their last message has got to. Only ever under their own,
       because that is the only one whose progress they cannot see for
       themselves, and only the last, because a column of the same word
       tells nobody anything.

       Three states, and they are the three a person actually wants:
       still going, arrived but nobody has picked it up, and read. A
       message still on its way carries an id this page made up. */
    var last = msgs[msgs.length - 1];
    /* Only under something they actually wrote. "Queued" beneath a notice
       the shop never typed would be telling them their message had not
       been picked up when what they are reading IS the answer. */
    if (last && last.sender === 'customer') {
      var state = String(last.id).charAt(0) === 'p' ? 'Sending…'
                : seen ? 'Seen'
                : 'Queued';
      var line = el('div', 'chat-seen' + (state === 'Seen' ? ' is-seen' : ''), state);
      line.setAttribute('title', state === 'Queued'
        ? 'Delivered. Nobody has picked it up yet — we will reply here.'
        : (state === 'Seen' ? 'Somebody at the shop has read this.' : 'Still sending.'));
      log.appendChild(line);
    }

    if (status === 'closed') {
      log.appendChild(el('div', 'chat-day',
        'This conversation was closed. Write again to start a new one.'));
    }
    log.scrollTop = log.scrollHeight;
    /* The log was just emptied and refilled, so the dot goes back if
       somebody is still writing. Last, because it stands where their
       message will land. */
    paintTyping();
    paintHandover();
  }

  /* Somebody at the shop is writing. A dot and nothing else — no words,
     because there is nothing to say that the dot does not. */
  function paintTyping() {
    var log = $('#chatLog');
    if (!log) return;
    var dot = log.querySelector('.chat-typing');
    if (!typing || status === 'closed') {
      if (dot) dot.parentNode.removeChild(dot);
      return;
    }
    if (!dot) {
      dot = el('div', 'chat-typing');
      /* Announced to a screen reader, which cannot see it breathe. */
      dot.setAttribute('role', 'status');
      dot.setAttribute('aria-label', 'Someone at the shop is typing');
      /* Not chat-dot — that is the header's at-the-desk light. */
      dot.appendChild(el('span', 'chat-typing-dot'));
    }
    log.appendChild(dot);
    /* Only follow it down if they were already at the bottom: somebody
       reading back through the conversation should not be dragged
       away from it by a dot. */
    var near = log.scrollHeight - log.scrollTop - log.clientHeight;
    if (near < 80) log.scrollTop = log.scrollHeight;
  }

  /* What the shop attached, if anything. Only the shop can attach: see
     the note in supabase-chat-phase4.sql. An unknown kind draws nothing
     rather than guessing, so an older page meeting a newer message
     shows the words and skips the rest. */
  function cardFor(meta, sender) {
    if (!meta || typeof meta !== 'object') return null;
    if (meta.kind === 'image')   return imageCard(meta, sender);
    if (meta.kind === 'product') return productCard(meta);
    if (meta.kind === 'order')   return orderCard(meta);
    return null;
  }

  /* The address is built here from this shop's own project and the path
     stored on the message, so a row can never point a customer at
     somebody else's server. */
  function imageUrl(path) {
    return CFG.SUPABASE_URL.replace(/\/+$/, '') +
           '/storage/v1/object/public/chat-uploads/' + String(path || '');
  }
  function imageCard(meta, sender) {
    /* meta.local is the customer's own photo while it is still on its
       way: a picture of it on this phone, shown at once. */
    if (!meta.path && !meta.local) return null;
    var src = meta.local || imageUrl(meta.path);
    var wrap = el('a', 'chat-card chat-photo' + (meta.local ? ' is-sending' : ''));
    wrap.href = src;
    wrap.target = '_blank';
    wrap.rel = 'noopener';
    var img = document.createElement('img');
    img.alt = sender === 'customer' ? 'Your photo' : 'Photo from the shop';
    img.loading = 'lazy';
    /* Cleared from storage to save space: say so rather than show a
       broken picture. */
    img.onerror = function () {
      if (meta.local) return;
      wrap.removeAttribute('href');
      wrap.className = 'chat-card chat-photo-gone';
      wrap.textContent = 'Photo removed';
    };
    img.src = src;
    wrap.appendChild(img);
    return wrap;
  }

  function productCard(meta) {
    if (!meta.sku && !meta.name) return null;
    var a = el('a', 'chat-card chat-prod');
    a.href = (window.VBP_BASE || '/') + 'product/' + encodeURIComponent(meta.sku || '');
    if (meta.image) {
      var im = document.createElement('img');
      im.alt = ''; im.loading = 'lazy'; im.src = meta.image;
      a.appendChild(im);
    }
    var txt = el('span', 'chat-card-txt');
    txt.appendChild(el('span', 'chat-card-n', meta.name || meta.sku));
    if (meta.price) txt.appendChild(el('span', 'chat-card-p', meta.price));
    txt.appendChild(el('span', 'chat-card-go', 'View this piece'));
    a.appendChild(txt);
    return a;
  }

  function orderCard(meta) {
    if (!meta.ref) return null;
    var box = el('div', 'chat-card chat-order');
    var txt = el('span', 'chat-card-txt');
    txt.appendChild(el('span', 'chat-card-n', 'Order ' + meta.ref));
    if (meta.status) {
      txt.appendChild(el('span', 'chat-card-s ' + 'is-' + String(meta.status).replace(/\W+/g, ''),
                          orderWords(meta.status)));
    }
    if (meta.total) txt.appendChild(el('span', 'chat-card-p', meta.total));
    box.appendChild(txt);
    return box;
  }
  /* The shop's own words for where an order has got to, matching the
     ones the admin uses, so a customer is not shown a database value. */
  function orderWords(status) {
    var say = {
      pending: 'Received', confirmed: 'Confirmed', ready: 'Ready for you',
      dispatched: 'On its way', delivered: 'Delivered',
      cancelled: 'Cancelled', completed: 'Completed'
    };
    return say[String(status).toLowerCase()] || String(status);
  }

  function dayLabel(d) {
    var today = new Date();
    var same = d.toDateString() === today.toDateString();
    if (same) return 'Today';
    var y = new Date(today.getTime() - 86400000);
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    var F = window.VBP_FORMAT;
    return F && F.date ? F.date(d, 'D MMMM YYYY') : d.toDateString();
  }

  /* Offered once the customer has actually said something, never before:
     a name box in front of the question is a form, and a shop that puts
     a form in front of a question gets fewer questions. It can be
     ignored — the conversation works perfectly well without it — and it
     goes as soon as it is answered or dismissed. */
  /* The WhatsApp link that used to sit at the foot of the conversation
     ("Need to send a photo? Continue on WhatsApp") is gone: photos can be
     sent here now, and the shop asked for it to be removed. Kept as a
     function that only hides, so an older index.html still carrying the
     empty #chatWa box never shows it. */
  function paintHandover() {
    var host = $('#chatWa');
    if (host) host.style.display = 'none';
  }

  function paintAsk() {
    var host = $('#chatAsk');
    if (!host) return;
    var wanted = SET.askName && !named && msgs.length > 0 && !asked && status === 'open';
    if (!wanted) { host.style.display = 'none'; host.innerHTML = ''; return; }
    if (host.dataset.built === '1') { host.style.display = 'block'; return; }

    host.dataset.built = '1';
    host.style.display = 'block';
    host.innerHTML =
      '<span class="chat-ask-q"></span>' +
      '<span class="chat-ask-row">' +
        '<input id="chatWho" type="text" maxlength="60" placeholder="Your name" ' +
               'autocomplete="given-name" aria-label="Your name">' +
        '<button type="button" id="chatWhoOk" class="chat-ask-ok">Save</button>' +
        '<button type="button" id="chatWhoNo" class="chat-ask-no">Not now</button>' +
      '</span>';

    /* Set as text rather than written into the markup: it is the shop's
       wording, and the shop's wording is not this file's HTML. */
    var q = host.querySelector('.chat-ask-q');
    if (q) q.textContent = SET.askNameText;

    var box = $('#chatWho', host);
    function keep() {
      var v = (box.value || '').trim();
      if (!v) { drop(); return; }
      named = true; asked = true;
      paintAsk();
      rpc('chat_identify', { p_token: token, p_name: v }).catch(function () {});
    }
    function drop() { asked = true; paintAsk(); }

    $('#chatWhoOk', host).addEventListener('click', keep);
    $('#chatWhoNo', host).addEventListener('click', drop);
    box.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); keep(); }
    });
  }

  /* "NOTIFY ME WHEN YOU REPLY" (build 83).
     The owner: "the customer who opens a chat should be able to receive a
     notification when there is a response". Offered once the customer has
     written, on a browser that can be told things with the website shut
     (Chrome, Edge and Firefox, and Safari on an iPhone with the site on the
     home screen). Pressing it asks the browser's permission, then gives the
     browser's address for notifications to the database, for this
     conversation only (supabase-chat-reply-push.sql). When somebody in the
     shop replies, the website's notification function tells that browser
     that the shop has replied, and never what was said: a notification
     shows on a locked screen. Tapping it opens the chat. Turning it off
     forgets the address. The browser's own subscription is never
     cancelled here: on the shop's own phone it may be the same one that
     buzzes for new customers. */
  var notifyState = 'unknown';   // unknown | off | on | busy | blocked | none
  var notifyFor = null;          // the conversation that state is about
  var pushKey = null;
  var notifySaid = '';
  function pushWorks() {
    try {
      return !!(navigator.serviceWorker && window.PushManager && window.Notification) &&
             window.isSecureContext !== false;
    } catch (e) { return false; }
  }
  function keyBytes(b64) {
    var pad = '='.repeat((4 - b64.length % 4) % 4);
    var raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  /* Whether a subscription already in this browser (the shop's own phone,
     say, from Live Chats > Notify me here) was made with the shop's key
     as it is now: the same test as madeWith in assets/admin/chat-alerts.js.
     One made with a pair since retired can never be reached again, by the
     shop's notifications or by these, so it is replaced rather than saved
     for a reply that would never arrive. A browser that cannot say is
     taken at its word. */
  function madeWith(sub, key) {
    try {
      var had = sub && sub.options && sub.options.applicationServerKey;
      if (!had) return true;
      var a = new Uint8Array(had), b = keyBytes(key);
      if (a.length !== b.length) return false;
      for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
      return true;
    } catch (e) { return true; }
  }
  function askPermission() {
    return new Promise(function (resolve) {
      try {
        var r = Notification.requestPermission(function (p) { resolve(p); });
        if (r && r.then) r.then(resolve, function () { resolve('default'); });
      } catch (e) { resolve('default'); }
    });
  }
  function worker() {
    return navigator.serviceWorker.register('/sw.js', { scope: '/' })
      .then(function () { return navigator.serviceWorker.ready; });
  }
  /* Where this browser stands for this conversation: once per
     conversation, and only once there is one. */
  function checkNotify() {
    notifyFor = token;
    notifyState = 'busy';
    rpc('chat_reply_push_key', {}).then(function (k) {
      pushKey = typeof k === 'string' && k.length > 20 ? k : null;
      if (!pushKey) { notifyState = 'none'; paintNotify(); return; }
      if (Notification.permission === 'denied') { notifyState = 'blocked'; paintNotify(); return; }
      if (Notification.permission !== 'granted') { notifyState = 'off'; paintNotify(); return; }
      return navigator.serviceWorker.getRegistration('/').then(function (reg) {
        return reg && reg.pushManager ? reg.pushManager.getSubscription() : null;
      }).then(function (sub) {
        if (!sub) { notifyState = 'off'; paintNotify(); return; }
        return rpc('chat_reply_push_has', { p_token: token, p_endpoint: sub.endpoint }).then(function (yes) {
          notifyState = yes === true ? 'on' : 'off';
          paintNotify();
        });
      });
    }).catch(function () { notifyState = 'none'; paintNotify(); });
  }
  function turnNotifyOn() {
    notifyState = 'busy'; notifySaid = ''; paintNotify();
    return askPermission().then(function (p) {
      if (p !== 'granted') {
        notifyState = p === 'denied' ? 'blocked' : 'off';
        paintNotify();
        return;
      }
      return worker().then(function (reg) {
        var fresh = function () {
          return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(pushKey) });
        };
        return reg.pushManager.getSubscription().then(function (sub) {
          if (sub && madeWith(sub, pushKey)) return sub;
          return sub ? Promise.resolve(sub.unsubscribe()).catch(function () {}).then(fresh) : fresh();
        });
      }).then(function (sub) {
        var j = (sub && sub.toJSON) ? sub.toJSON() : {};
        var k = j.keys || {};
        return rpc('chat_reply_push_save', { p_token: token, p_endpoint: sub.endpoint,
                                             p_p256dh: k.p256dh || '', p_auth: k.auth || '' });
      }).then(function (ok) {
        notifyState = ok === true ? 'on' : 'off';
        if (ok === true) memoSet({ token: token, notify: true });
        else notifySaid = 'That did not work just now. Please try again.';
        paintNotify();
      });
    }).catch(function () {
      notifyState = 'off';
      notifySaid = 'Notifications could not be set up in this browser.';
      paintNotify();
    });
  }
  function turnNotifyOff() {
    notifyState = 'busy'; notifySaid = ''; paintNotify();
    navigator.serviceWorker.getRegistration('/').then(function (reg) {
      return reg && reg.pushManager ? reg.pushManager.getSubscription() : null;
    }).then(function (sub) {
      return sub ? rpc('chat_reply_push_drop', { p_token: token, p_endpoint: sub.endpoint }) : null;
    }).then(function () {
      notifyState = 'off';
      memoSet({ token: token, notify: false });
      paintNotify();
    }).catch(function () { notifyState = 'on'; paintNotify(); });
  }
  function paintNotify() {
    var panel = $('#chatPanel'), form = $('#chatForm');
    if (!panel || !form) return;
    var bar = $('#chatNotify');
    var said = msgs.some(function (m) { return m.sender === 'customer'; });
    var wanted = SET.replyPush !== false && !!token && said && status === 'open' && pushWorks();
    if (wanted && notifyFor !== token) checkNotify();
    if (!wanted || notifyState === 'none' || notifyState === 'unknown') {
      if (bar) bar.style.display = 'none';
      return;
    }
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'chat-notify';
      bar.id = 'chatNotify';
      form.parentNode.insertBefore(bar, form);
    }
    bar.style.display = '';
    bar.innerHTML = '';
    var line = document.createElement('span');
    line.className = 'chat-notify-q';
    var act = null;
    if (notifyState === 'on') {
      line.textContent = 'We will send you a notification when we reply.';
      act = document.createElement('button');
      act.type = 'button'; act.className = 'chat-ask-no'; act.textContent = 'Turn off';
      act.addEventListener('click', turnNotifyOff);
    } else if (notifyState === 'blocked') {
      line.textContent = 'Notifications are blocked for this site in your browser\u2019s settings.';
    } else if (notifyState === 'busy') {
      line.textContent = 'One moment\u2026';
    } else {
      line.textContent = notifySaid || 'Get a notification when we reply?';
      act = document.createElement('button');
      act.type = 'button'; act.className = 'chat-ask-ok'; act.textContent = 'Notify me';
      act.addEventListener('click', turnNotifyOn);
    }
    bar.appendChild(line);
    if (act) bar.appendChild(act);
  }

  function say(text, kind) {
    var n = $('#chatNote');
    if (!n) return;
    n.textContent = text || '';
    n.className = 'chat-note' + (kind ? ' ' + kind : '');
    n.style.display = text ? 'block' : 'none';
  }

  /* ------------------------------------------------------------ opening */
  /* On a phone the window takes the whole screen, and a page quietly
     scrolling behind it is disorienting. On a computer it is a card in
     the corner with the shop still visible around it, where locking the
     page would be wrong. */
  function fullScreen() {
    try { return window.matchMedia('(max-width: 560px)').matches; }
    catch (e) { return false; }
  }

  function show() {
    var panel = $('#chatPanel');
    if (!panel) return;
    open = true;
    if (fullScreen()) document.body.style.overflow = 'hidden';
    /* Signed in on a device that has never chatted? This is where their
       conversation comes back, rather than at start-up only: by the time
       somebody opens the window they have usually just signed in. */
    followTheCustomer();
    panel.classList.add('open');
    panel.setAttribute('aria-hidden', 'false');
    hideToast();
    var fab = $('#chatFab');
    if (fab) fab.classList.add('is-open');
    paint();
    markSeen();
    beat();
    var box = $('#chatInput');
    if (box) setTimeout(function () { box.focus(); }, 80);
  }

  /* Minimising is what the cross used to do: the window goes away and
     the conversation does not. Ending it is the new one, and it is a
     different thing, so it asks first — a tap meant for the corner of
     the screen should not throw away what somebody was saying. */
  /* Asked inside the panel rather than through the browser's confirm
     box. The rest of this window is the shop's; a grey system dialog
     saying the site's domain name in the middle of it is not, and on a
     phone it takes over the whole screen for a question about a chat.

     Resolves false if anything is missing, which is the safe way round:
     a question that cannot be asked has not been answered yes. */
  function askInPanel(question, yesText) {
    var panel = $('#chatPanel');
    if (!panel) return Promise.resolve(false);
    return new Promise(function (resolve) {
      /* chat-confirm, not chat-ask: the panel already has a chat-ask —
         the "Who are we speaking to?" box — and reusing the name would
         have put this one's dark backdrop behind that one. */
      var back = el('div', 'chat-confirm');
      var card = el('div', 'chat-confirm-card');
      card.appendChild(el('p', 'chat-confirm-q', question));
      var row = el('div', 'chat-confirm-row');
      var no = el('button', 'chat-confirm-no', 'Keep it open');
      var yes = el('button', 'chat-confirm-yes', yesText || 'Yes');
      no.type = 'button'; yes.type = 'button';
      row.appendChild(no); row.appendChild(yes);
      card.appendChild(row);
      back.appendChild(card);
      panel.appendChild(back);
      no.focus();

      function done(answer) {
        document.removeEventListener('keydown', onKey, true);
        if (back.parentNode) back.parentNode.removeChild(back);
        resolve(answer);
      }
      function onKey(e) {
        if (e.key === 'Escape') { e.preventDefault(); done(false); return; }
        if (e.key !== 'Tab') return;
        /* Two buttons and nothing else: the ring stays between them. */
        if (e.shiftKey && document.activeElement === no) { e.preventDefault(); yes.focus(); }
        else if (!e.shiftKey && document.activeElement === yes) { e.preventDefault(); no.focus(); }
      }
      document.addEventListener('keydown', onKey, true);
      no.addEventListener('click', function () { done(false); });
      yes.addEventListener('click', function () { done(true); });
      back.addEventListener('click', function (e) { if (e.target === back) done(false); });
    });
  }

  function endChat() {
    if (!token) { close(); return; }
    if (!msgs.length) return finishChat();
    askInPanel('End this chat? You can always start another.', 'End it')
      .then(function (yes) { if (yes) finishChat(); });
  }
  function finishChat() {
    var t = token;
    rpc('chat_end', { p_token: t }).catch(function () {});
    token = null; memoSet(null); msgs = []; lastAt = null;
    unread = 0; started = false; seen = false; status = 'open';
    /* The replies went with it, so outside chat hours the next chat
       starts as nobody's again. */
    paintBadge(); paint(); paintPresence();
    close();
  }

  function close() {
    var panel = $('#chatPanel');
    if (!panel) return;
    open = false;
    panel.classList.remove('open');
    panel.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    var fab = $('#chatFab');
    if (fab) { fab.classList.remove('is-open'); fab.focus(); }
    beat();
    offerOnClose();
  }

  /* CLOSED, NOT ENDED (build 83).
     The owner: "Also notify if the customer closed the chat but did not end
     it and the shop responds to the message within an hour." Closing the
     window (the dash, or Escape) keeps the conversation. While the website
     is still open, a reply then shows as a note by the chat button and as
     the count in the tab's title. And a customer who closes the window
     while still waiting for an answer is offered the notification there and
     then, once, because that is when they need it: the notification reaches
     them with the website shut, for a reply within the hour (chat-push.js). */
  var offered = false;
  function offerOnClose() {
    if (offered || liveState === false) return;
    if (!token || status !== 'open' || SET.replyPush === false || !pushWorks()) return;
    if (notifyState !== 'off') return;
    var lastCustomer = -1, lastShop = -1;
    msgs.forEach(function (m, i) {
      if (m.sender === 'customer') lastCustomer = i;
      else if (m.sender === 'shop') lastShop = i;
    });
    if (lastCustomer < 0 || lastShop > lastCustomer) return;    // nothing waiting for an answer
    offered = true;
    toast('offer');
  }
  function toast(kind, words) {
    var fab = $('#chatFab');
    if (!fab) return;
    var t = $('#chatToast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'chatToast';
      t.className = 'chat-toast';
      t.setAttribute('role', 'status');
      document.body.appendChild(t);
    }
    t.innerHTML = '';
    var line = document.createElement('span');
    line.className = 'chat-toast-q';
    var x = document.createElement('button');
    x.type = 'button'; x.className = 'chat-toast-x'; x.setAttribute('aria-label', 'Close'); x.textContent = '\u00d7';
    x.addEventListener('click', hideToast);
    var go = null;
    if (kind === 'reply') {
      line.textContent = ownWords(SET.replyNoteText, 'We have replied to your message.');
      go = document.createElement('button');
      go.type = 'button'; go.className = 'chat-ask-ok'; go.textContent = 'Open chat';
      go.addEventListener('click', function () { hideToast(); show(); });
    } else if (kind === 'offer') {
      line.textContent = ownWords(SET.offerNoteText, 'We will reply here soon. Get a notification when we do?');
      go = document.createElement('button');
      go.type = 'button'; go.className = 'chat-ask-ok'; go.textContent = 'Notify me';
      go.addEventListener('click', function () {
        line.textContent = 'One moment\u2026';
        go.disabled = true;
        turnNotifyOn().then(function () {
          if (notifyState === 'on') toast('said', 'Done. We will send you a notification when we reply.');
          else if (notifyState === 'blocked') toast('said', 'Notifications are blocked for this site in your browser\u2019s settings.');
          else toast('said', notifySaid || 'Notifications were not turned on.');
        });
      });
    } else {
      line.textContent = words || '';
      clearTimeout(toast.t);
      toast.t = setTimeout(hideToast, 6000);
    }
    t.appendChild(line);
    if (go) t.appendChild(go);
    t.appendChild(x);
    // How wide the chat button is now (round, or the Live chat pill), so
    // the note sits just beside it on a computer (styles.css).
    t.style.setProperty('--chat-fab-w', (fab.offsetWidth || 58) + 'px');
    t.classList.add('in');
  }
  function hideToast() {
    var t = $('#chatToast');
    if (t) t.classList.remove('in');
  }
  /* "(1) Vaultique Boutique Point" while a reply waits unread. The page's
     own title is whatever the shop front last set; only the count in front
     of it is this file's. */
  function paintTitle() {
    try {
      var clean = String(document.title || '').replace(/^\(\d+\)\s+/, '');
      var want = unread > 0 && !open ? '(' + unread + ') ' + clean : clean;
      if (document.title !== want) document.title = want;
    } catch (e) {}
  }

  /* --------------------------------------------------------- the talking */
  function send() {
    var box = $('#chatInput');
    if (!box || sending) return;
    var body = box.value.replace(/\s+$/, '');
    if (!body.trim()) return;

    sending = true;
    say('');
    box.value = '';
    grow();

    /* Shown before it is sent. A message that sat there doing nothing
       while the network thought about it would read as a failure. */
    var pending = { id: 'p' + Date.now(), sender: 'customer', body: body, at: new Date().toISOString() };
    msgs.push(pending);
    paint();

    ensureConversation()
      .then(function () { return rpc('chat_send', { p_token: token, p_body: body }); })
      .then(function () {
        sending = false;
        /* Stamped again by the act of saying something, so a
           conversation somebody is actually having does not go stale
           underneath them four hours in. */
        if (token) memoSet({ token: token });
        followTheCustomer();
        /* The row the database actually stored replaces the stand-in on
           the next ask, timestamp and all. */
        return ask();
      })
      .catch(function (e) {
        sending = false;
        /* A conversation the shop closed reopens by being written in
           again, so that is worth one more try rather than an error. */
        if (String(e.message || '').indexOf('no open conversation') > -1) {
          return reopenAndResend(body);
        }
        msgs = msgs.filter(function (m) { return m.id !== pending.id; });
        paint();
        box.value = body;
        grow();
        say(sendTrouble(e), 'err');
      });
  }

  /* Why a message did not go. Since build 76 the database also limits
     how quickly one connection can start conversations and write
     (supabase-hardening.sql), and that is said as what it is: a person
     told to check a connection that is fine would only try harder. */
  function sendTrouble(e) {
    return /Too many/i.test(String((e && e.message) || ''))
      ? 'That is a lot of messages at once. Please wait a minute, then send it again.'
      : 'That did not send. Check your connection and try again.';
  }

  /* The shop closed the thread and the customer has more to say. Rather
     than telling them to start again, start one for them. */
  function reopenAndResend(body) {
    token = null;
    memoSet(null);
    started = false;
    return ensureConversation()
      .then(function () { return rpc('chat_send', { p_token: token, p_body: body }); })
      .then(function () { msgs = []; lastAt = null; status = 'open'; return ask(); })
      .catch(function (e) {
        say(sendTrouble(e), 'err');
      });
  }

  /* ------------------------------------------------------- a photo
     Shrunk on the phone first (assets/image-shrink.js, fetched the first
     time somebody picks a photo, so nobody else downloads it): a phone
     photo of several MB goes up as a JPEG of a few hundred KB. Then the
     database hands out one address to put it at, and sending it attaches
     it to the conversation. See supabase-chat-photos.sql for why it
     cannot be done any other way. */
  var PHOTO_MAX = 1600;                     // long side, pixels
  var PHOTO_LIMIT = 5 * 1024 * 1024;        // what the bucket accepts
  var shrinker = null;
  function loadShrinker() {
    if (window.VBP_SHRINK) return Promise.resolve(window.VBP_SHRINK);
    if (!shrinker) {
      shrinker = new Promise(function (resolve) {
        var tag = document.createElement('script');
        tag.src = (window.VBP_BASE || '/') + 'assets/image-shrink.js';
        tag.onload = function () { resolve(window.VBP_SHRINK || null); };
        tag.onerror = function () { shrinker = null; resolve(null); };
        document.head.appendChild(tag);
      });
    }
    return shrinker;
  }
  function uploadTo(path, blob) {
    return fetch(CFG.SUPABASE_URL.replace(/\/+$/, '') + '/storage/v1/object/chat-uploads/' + path, {
      method: 'POST',
      headers: {
        'apikey': CFG.SUPABASE_ANON_KEY,
        'Authorization': 'Bearer ' + bearer(),
        'Content-Type': blob.type || 'image/jpeg',
        'cache-control': 'max-age=31536000',
        'x-upsert': 'false'
      },
      body: blob
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error(t || r.status); });
    });
  }
  function sendPhoto(file, retried) {
    if (sending) return;
    if (!/^image\//.test(file.type || '')) { say('That file is not a photo.', 'err'); return; }
    sending = true;
    say('');
    var attach = $('#chatAttach');
    if (attach) attach.disabled = true;
    var local = '';
    try { local = URL.createObjectURL(file); } catch (e) {}
    var pending = { id: 'p' + Date.now(), sender: 'customer', body: '', at: new Date().toISOString(),
                    meta: { kind: 'image', local: local } };
    if (local) { msgs.push(pending); paint(); }

    function done() {
      sending = false;
      if (attach) attach.disabled = false;
    }
    var photo = null;
    loadShrinker()
      .then(function (S) { return S ? S.shrink(file, { max: PHOTO_MAX }) : null; })
      .then(function (small) {
        photo = small || file;
        if (photo.size > PHOTO_LIMIT) throw new Error('too big');
        return ensureConversation();
      })
      .then(function () { return rpc('chat_photo_start', { p_token: token }); })
      .then(function (path) {
        return uploadTo(path, photo).then(function () {
          return rpc('chat_send_photo', { p_token: token, p_path: path, p_body: null });
        });
      })
      .then(function () {
        done();
        if (token) memoSet({ token: token });
        followTheCustomer();
        return ask();
      })
      .then(function () {
        /* The stand-in has been replaced by the stored photo by now. */
        if (local) setTimeout(function () { try { URL.revokeObjectURL(local); } catch (e) {} }, 30000);
      }, function (e) {
        done();
        msgs = msgs.filter(function (m) { return m.id !== pending.id; });
        paint();
        var why = String((e && e.message) || '');
        /* Closed by the shop: start a new conversation and try once more,
           the same as a written message does. */
        if (why.indexOf('no open conversation') > -1 && !retried) {
          token = null; memoSet(null); started = false; msgs = []; lastAt = null; status = 'open';
          return sendPhoto(file, true);
        }
        say(why === 'too big' ? 'That photo is too large to send. Try a smaller one.'
          : /too many/i.test(why) ? 'That is a lot of photos at once. Please wait a little and try again.'
          : 'The photo did not send. Check your connection and try again.', 'err');
      });
  }

  function ensureConversation() {
    if (token) return Promise.resolve(token);
    /* Whatever the shop already knows about a signed-in customer travels
       with the conversation, so the operator is not asking a name the
       site could have told them. A guest simply has none of this. */
    var who = {};
    try {
      var A = window.VBP_ACCOUNT;
      if (A && A.signedIn && A.signedIn()) {
        var pr = (A.state && A.state.profile) || {};
        who.p_name = pr.name || null;
        who.p_phone = pr.phone || null;
        who.p_email = (A.state.user && A.state.user.email) || null;
      }
    } catch (e) {}

    who.p_started_on = whereTheyAre();
    /* The database refuses a new conversation while the shop is shut.
       The owner testing carries the key that gets past it. */
    try {
      if (typeof window.VBP_PREVIEW === 'function') who.p_preview = window.VBP_PREVIEW() || null;
    } catch (e) {}

    return rpc('chat_start', who).then(function (t) {
      token = t;
      started = true;
      memoSet({ token: token });
      /* Until now there was no conversation to ask about, so beat() had
         nothing to start. There is one now: without this the first
         conversation a visitor ever has would sit there receiving
         nothing until they reloaded the page. */
      beat();
      followTheCustomer();
      return token;
    });
  }

  /* One ask: whatever is newer than what we hold, and the state around
     it. Nothing is requested before a conversation exists, so a visitor
     who never opens the chat costs the database nothing at all. */
  function ask() {
    if (!token) return Promise.resolve();
    return rpc('chat_poll', { p_token: token, p_after: lastAt, p_viewing: whereTheyAre() })
      .then(function (r) {
        if (!r) {                       // the shop deleted it: start clean
          token = null; memoSet(null); msgs = []; lastAt = null; unread = 0;
          started = false; paintBadge(); paint(); paintPresence();
          dropChannel();
          return;
        }
        var wasSeen = seen;
        var was = status;
        status = r.status || 'open';
        /* Closed is finished. The window still shows it for as long as
           this page is open, so the customer sees what happened, but
           nothing is carried into the next page load — and so nothing is
           carried to whoever opens this browser next. */
        if (status === 'closed') memoSet(null);
        named = r.named !== false;
        seen = r.seen === true;
        here = r.here === true;
        presenceKnown = true;
        var wasTyping = typing;
        typing = r.typing === true;
        /* The shop stopping is not an event anybody can send: it is six
           seconds of nothing. So while the dot is up, look again just
           after it would have lapsed, and it goes when they stop rather
           than whenever the next message or the slow timer comes. */
        clearTimeout(typingCheck);
        if (typing) typingCheck = setTimeout(function () { ask(); }, 6500);
        paintPresence();
        /* On its own, so a dot appearing or going does not redraw the
           conversation underneath it. */
        if (typing !== wasTyping) paintTyping();
        var fresh = r.messages || [];
        if (fresh.length) {
          /* Anything still waiting on the network is dropped in favour
             of what the database says it stored. */
          msgs = msgs.filter(function (m) { return String(m.id).charAt(0) !== 'p'; });
          fresh.forEach(function (m) {
            if (!msgs.some(function (x) { return x.id === m.id; })) msgs.push(m);
          });
          msgs.sort(function (a, b) { return new Date(a.at) - new Date(b.at); });
          lastAt = msgs[msgs.length - 1].at;
          paint();
        } else if (status !== was || seen !== wasSeen) {
          /* The shop closing or reopening the thread changes what the
             window should say without adding a word to it. Drawing only
             on new messages would leave the customer reading a
             conversation that is no longer the one they are in. */
          paint();
        }
        /* After the messages are merged, never before: whether to offer
           the name box depends on whether anything has been said, and
           asking that question too early answers it wrongly. The line
           under the title is drawn again for the same reason: outside
           chat hours, the shop's first reply is what tells it somebody
           is answering. */
        paintPresence();
        paintAsk();
        paintNotify();
        var hadUnread = unread;
        unread = open ? 0 : Number(r.unread) || 0;
        paintBadge();
        if (!open && unread > hadUnread && token) toast('reply');
        paintTitle();
        if (open && Number(r.unread)) markSeen();
      })
      .catch(function () { /* one missed ask is not worth a message */ });
  }

  function markSeen() {
    if (!token || !unread && !open) return;
    unread = 0;
    paintBadge();
    paintTitle();
    rpc('chat_seen', { p_token: token }).catch(function () {});
  }

  /* A customer who signed in after starting as a guest, and a customer
     signing in on a second device. Both are asked of the database
     rather than worked out here: it answers only to a session it can
     recognise, and to a guest it does nothing at all. */
  function followTheCustomer() {
    var A = window.VBP_ACCOUNT;
    if (!A || !A.signedIn || !A.signedIn()) return;
    if (!A.accessToken || !A.accessToken()) return;

    if (token) {
      /* Theirs now, if it was nobody's. A conversation already claimed
         is left alone by the database, not by this. */
      rpc('chat_claim', { p_token: token }).catch(function () {});
      return;
    }
    /* Nothing in this browser: they may have been talking on another. */
    rpc('chat_resume', {}).then(function (t) {
      if (!t || token) return;
      token = t;
      started = true;
      memoSet({ token: token });
      lastAt = null;
      return ask().then(beat);
    }).catch(function () {});
  }

  /* ---------------------------------------------------------- the socket

     WHY THIS IS A NUDGE AND NOT THE MESSAGE. A guest has no policy on
     the chat tables — that is what keeps one customer out of another's
     conversation — and Realtime obeys the same policies as everything
     else. So nothing is subscribed to a table here. The database sends
     an empty signal on a channel named after this conversation, and
     that signal is answered by calling chat_poll: the same function,
     past the same checks, that has always been the only way a customer
     reads a word. Nothing about who may read what has changed.

     THE CHANNEL IS NAMED BY A HASH OF THE TOKEN, not by the token. The
     token is what proves this conversation is ours, so it does not go
     anywhere a channel list would show it. sha256 is in the browser and
     in Postgres, so both work out the same name without either sending
     it. A browser too old to have crypto.subtle simply never subscribes
     and goes on asking, which is what it did before. */
  var CLIENT_SRC = '/assets/vendor/supabase-js-2.120.0.js';   // assets/vendor/README.txt
  var LIVE = { client: null, channel: null, token: null, ok: false, tried: false };

  function sha256Hex(text) {
    try {
      if (!window.crypto || !crypto.subtle || !window.TextEncoder) {
        return Promise.resolve(null);
      }
      return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
        .then(function (buf) {
          var b = new Uint8Array(buf), out = '', i;
          for (i = 0; i < b.length; i++) out += (b[i] + 256).toString(16).slice(1);
          return out;
        }, function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }

  function liveClient() {
    if (LIVE.client) return LIVE.client;
    if (!CFG || !window.supabase || !window.supabase.createClient) return null;
    try {
      LIVE.client = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
    } catch (e) { LIVE.client = null; }
    return LIVE.client;
  }

  /* The library, if the page has it or this site will give it. Asked
     for once: a visitor who cannot load it is not asked again on every
     message, they simply keep the timer they already had. */
  function withClient(then) {
    if (window.supabase && window.supabase.createClient) { then(liveClient()); return; }
    if (LIVE.tried) { then(null); return; }
    LIVE.tried = true;
    var tag = document.createElement('script');
    tag.src = CLIENT_SRC;
    tag.async = true;
    tag.onload = function () { then(liveClient()); };
    tag.onerror = function () { then(null); };
    document.head.appendChild(tag);
  }

  function dropChannel() {
    try {
      if (LIVE.channel && LIVE.client) LIVE.client.removeChannel(LIVE.channel);
    } catch (e) {}
    LIVE.channel = null;
    LIVE.token = null;
    LIVE.ok = false;
  }

  function listen() {
    if (!token) return;
    if (LIVE.token === token && LIVE.channel) return;   // already on this one
    dropChannel();
    var mine = token;
    sha256Hex(mine).then(function (hash) {
      if (!hash || token !== mine) return;
      withClient(function (client) {
        if (!client || token !== mine) return;
        try {
          var ch = client.channel('vbp-chat-' + hash);
          ch.on('broadcast', { event: 'nudge' }, function () { ask(); })
            .subscribe(function (state) {
              /* The timer follows the socket rather than being switched
                 off by it. A socket that drops at four in the afternoon
                 puts the old rate back by itself. */
              LIVE.ok = (state === 'SUBSCRIBED');
              beat();
            });
          LIVE.channel = ch;
          LIVE.token = mine;
        } catch (e) { LIVE.ok = false; }
      });
    });
  }

  /* Fast while somebody is reading, slow while nobody is — and slower
     again once the socket is doing the telling. */
  function beat() {
    if (timer) clearInterval(timer);
    if (!token) { dropChannel(); return; }
    listen();
    timer = setInterval(ask, LIVE.ok ? (open ? LIVE_OPEN_EVERY : LIVE_IDLE_EVERY)
                                     : (open ? OPEN_EVERY : IDLE_EVERY));
  }

  /* Whether this page has a chat to open: null until the settings have
     said, then true or false. The Enquire buttons ask (VBP_CHAT.enquire). */
  var liveState = null;
  var liveWaiters = [];
  var lastFill = '';          // the words the last Enquire put in the box
  function settleLive(on) {
    if (liveState !== null) return;
    liveState = !!on;
    liveWaiters.splice(0).forEach(function (f) { try { f(liveState); } catch (e) {} });
  }

  /* ------------------------------------------------------------ start up */
  function init() {
    /* No website Supabase project, no chat: there would be nowhere for a
       message to go. The button is not drawn rather than drawn dead. */
    if (!CFG) { settleLive(false); return; }
    if (!build()) { settleLive(false); return; }
    /* The window is built either way and shown afterwards, so the shop's
       wording is in place before anybody can open it. A button that
       appears and then changes what it says under the customer's hand is
       worse than one that appears a moment later. */
    loadSettings().then(start);
  }

  function start() {
    if (!SET.enabled) { settleLive(false); return; }        // chat is switched off
    if (SET.useHours && SET.hideOutsideHours && !withinHours()) { settleLive(false); return; }

    var titleEl = document.querySelector('#chatPanel .chat-title');
    if (titleEl && SET.title) titleEl.textContent = SET.title;
    var inputEl = $('#chatInput');
    if (inputEl && SET.placeholder) inputEl.placeholder = SET.placeholder;
    /* Painted from the settings rather than left as whatever index.html
       was built with. This is the line that could not be changed before:
       the old version here assigned sub.textContent to itself unless the
       shop used chat hours, so openingText and awayText never reached the
       window until a conversation had already started. */
    paintPresence();

    var fab = $('#chatFab');
    if (fab) fab.classList.remove('hide');
    settleLive(true);
    /* "Live chat" beside the icon, or just the icon: Settings > Live Chat. */
    var fabWords = $('#chatFabLabel');
    var words = String(SET.fabText || '').trim() || 'Live chat';
    if (fab && fabWords) {
      var labelled = SET.fabLabel !== false;
      fabWords.textContent = words;
      fabWords.classList[labelled ? 'remove' : 'add']('hide');
      fab.classList[labelled ? 'add' : 'remove']('has-label');
    }

    /* The photo button, only once the shop has run supabase-chat-photos.sql.
       Asked once per page; a shop that has not simply never shows it. */
    rpc('chat_photos_on', {}).then(function (yes) {
      var a = $('#chatAttach');
      if (a && yes === true) a.classList.remove('hide');
    }).catch(function () {});

    var saved = memoFresh();
    if (saved && saved.token) {
      token = saved.token;
      started = true;
      ask().then(beat);
    }

    /* Arrived by tapping "the shop has replied" (build 83, sw.js): the
       conversation opens, and the address is tidied so a reload does not
       open it again. A shop tab already open is told instead. */
    if (/[?&]chat=open(&|$)/.test(location.search)) {
      show();
      try {
        var here = new URL(location.href);
        here.searchParams.delete('chat');
        history.replaceState(history.state, '', here.pathname + here.search + here.hash);
      } catch (e) {}
    }
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.addEventListener) {
        navigator.serviceWorker.addEventListener('message', function (e) {
          if (e.data && e.data.type === 'chat-open-customer') { show(); ask(); }
        });
      }
    } catch (e) {}

    /* The account layer arrives after this does, and a customer can sign
       in or out without the page reloading, so this is asked again each
       time that changes rather than once at start-up. */
    try {
      var A = window.VBP_ACCOUNT;
      if (A && A.onChange) A.onChange(followTheCustomer);
      followTheCustomer();
    } catch (e) {}

    /* A tab left open all afternoon should not keep asking. It catches
       up the moment it is looked at again. */
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { if (timer) clearInterval(timer); timer = null; }
      else if (token) { ask(); beat(); }
    });
  }

  /* Said by the storefront when it puts up a closed or maintenance
     notice. The panel is hidden by then; this is what stops it going on
     asking the database for messages nobody can read. */
  window.VBP_CHAT = window.VBP_CHAT || {};
  window.VBP_CHAT.standDown = function () {
    try { if (timer) clearInterval(timer); } catch (e) {}
    timer = null;
    dropChannel();
    try { close(); } catch (e) {}
    liveState = false;
  };

  /* The shop's Enquire buttons (assets/app.js, enquireLink).

     Every "ask us" button on the site opens this window rather than
     WhatsApp. The words the WhatsApp message used to start with are put
     in the box, not sent: the customer reads them, adds to them, and
     presses send themselves. Anything already typed is left alone.

     Answers true when the window opened, false when there is no chat to
     open -- switched off in Settings > Live Chat, hidden outside chat
     hours, or no website database -- so the button can go to WhatsApp as
     it used to, and a customer is never left with a button that does
     nothing. Asked before the settings have arrived, it waits for them,
     a few seconds at most. */
  window.VBP_CHAT.state = function () {
    return liveState === null ? 'unknown' : (liveState ? 'on' : 'off');
  };
  window.VBP_CHAT.enquire = function (text) {
    return new Promise(function (resolve) {
      var done = false;
      function go(on) {
        if (done) return;
        done = true;
        if (!on) { resolve(false); return; }
        try {
          show();
          var box = $('#chatInput');
          /* Replaced when the box is empty, or still holds only what the
             last Enquire put there. Build 82 kept anything at all that was
             in the box, so the first Enquire's words, left unsent when the
             chat was closed, became every other button's words too. What
             the customer has typed or changed is still never touched. */
          var now = box ? box.value : '';
          if (box && text && (!now.trim() || now === lastFill)) {
            box.value = String(text).slice(0, MAX_LEN);
            lastFill = box.value;
            grow();
            try { box.setSelectionRange(box.value.length, box.value.length); } catch (e) {}
          }
          resolve(true);
        } catch (e) { resolve(false); }
      }
      if (liveState !== null) { go(liveState); return; }
      liveWaiters.push(go);
      setTimeout(function () { go(liveState === true); }, 5000);
    });
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
