/* =====================================================================
   Vaultique Boutique Point — the storefront's own record of its traffic
   ---------------------------------------------------------------------
   Records that somebody looked at a page. Nothing else, and nothing
   about who.

   WHAT IT SENDS. Four fields carry the whole thing: a random token for
   this browser, a random token for this visit, which page, and when.
   Alongside them, only what the shop actually asked to see — the word
   'mobile', 'tablet' or 'desktop', the sku of a piece that was opened,
   and the HOST of the site a visitor arrived from. That is the complete
   list. There is no name, no email, no account, no cart, no internet
   address and no browser string: the user agent is read once, turned
   into one of three words, and thrown away.

   AND ONE THING A VISITOR CHOOSES TO SAY. If they answer "Where are you
   browsing from?" (assets/where.js), the id of the town they picked from
   the shop's list is remembered on their phone and sent with each visit,
   so the map shows the town they named instead of the network's guess.
   Somebody who does not answer is counted exactly as before.

   THE TWO TOKENS ARE NOT AN IDENTITY. They are random numbers made in
   this browser. They are not derived from anything about the person,
   they mean nothing on any other website, and they are never sent
   anywhere but this shop's own database. Clearing site data ends them
   and the visitor counts as somebody new, which is the honest answer:
   after that there is genuinely no way to tell.

   IT ASKS FIRST. A browser sending Global Privacy Control, or Do Not
   Track, is asking not to be counted, and this honours that and records
   nothing at all for that visit. A shop that would rather it did not
   can set ANALYTICS_HONOUR_DNT to false in config.js. Automated
   browsers are skipped too, so a crawler is not counted as a customer.

   HOW LITTLE IT COSTS. There is no library — this file talks to the
   REST endpoint with fetch and is the only thing it loads, ever. Events
   are gathered and sent as one request rather than one each. Nothing is
   sent while the page is still drawing. If the analytics tables have
   not been created, the first request says so and this file stops for
   the rest of the visit and never speaks again.

   NOTHING HERE CAN BREAK THE SHOP. Every entry point is wrapped, every
   failure is silent, and the whole file is one guard away from doing
   nothing at all. A storefront with this file deleted behaves in every
   respect as it does now.
   ===================================================================== */
(function () {
  'use strict';

  var cfg = window.VBP_CONFIG || {};
  var URL_BASE = String(cfg.SUPABASE_URL || '').replace(/\/+$/, '');
  var KEY = String(cfg.SUPABASE_ANON_KEY || '');
  /* BUILD 95 (D12). Supabase's newer publishable key (sb_publishable_...)
     is read from the apikey header, and from the address only for the live
     connection (WebSocket), Supabase says. So with it, nothing here puts
     the key in an address: the two beacons below step aside and the
     keepalive request each already has does the work. With the legacy anon
     key everything goes exactly as before. */
  var KEY_IN_ADDRESS = !/^sb_publishable_/.test(KEY);

  /* Nothing to record to. This is the ordinary state of a shop that has
     not run supabase-analytics.sql, and it is not an error. */
  if (!URL_BASE || !KEY) return;

  /* ---- may we count this visit at all? ------------------------------ */

  /* Global Privacy Control is the one a browser sends on purpose; Do Not
     Track is the older one, and is read in all three of the places
     browsers have put it over the years. Either means no. */
  function askedNotToBe() {
    if (cfg.ANALYTICS_HONOUR_DNT === false) return false;
    try {
      if (navigator.globalPrivacyControl === true) return true;
      var dnt = navigator.doNotTrack || window.doNotTrack || navigator.msDoNotTrack;
      return dnt === '1' || dnt === 'yes' || dnt === 1;
    } catch (e) { return false; }
  }

  /* A crawler or a test runner is not a customer, and counting one as a
     customer makes every number on the page a little bit of a lie. */
  function isRobot() {
    try {
      if (navigator.webdriver) return true;
      return /bot|crawl|spider|slurp|headless|lighthouse|preview/i.test(navigator.userAgent || '');
    } catch (e) { return false; }
  }

  /* The shop looking at its own shop front.

     Every visit from a phone or a computer that has opened the admin is
     the shop checking its own work, and counting those makes every
     number on this page a little bit of a lie -- worse than a lie,
     because the shop is the one browsing most days and would be most of
     its own traffic.

     admin.html leaves this mark the moment somebody signs in, and it
     stays: a device that has been used to run the shop is a shop
     device. To count a device again -- a laptop sold on, a phone handed
     to somebody else -- clear the site data for the website in that
     browser and the mark goes with it. */
  function isTheShop() {
    try { return localStorage.getItem('vbp_staff') === '1'; }
    catch (e) { return false; }
  }

  /* One quiet line in the developer console saying why this browser is
     not counted, so a shop testing its own site from its own phone is
     told rather than left wondering. Customers never see the console. */
  (function () {
    var why = isTheShop() ? 'this device has been used to sign in to the admin (a shop device)'
            : askedNotToBe() ? 'the browser asks not to be tracked (Do Not Track or Global Privacy Control)'
            : isRobot() ? 'this looks like an automated browser' : '';
    if (why) { try { console.info('Vaultique analytics: this visit is not counted because ' + why + '.'); } catch (e) {} }
  })();
  if (askedNotToBe() || isRobot() || isTheShop()) return;

  /* ---- who and when, as far as this browser is concerned ------------- */

  var VISITOR_KEY = 'vbp_an_v';
  var SESSION_KEY = 'vbp_an_s';
  var VISIT_GAP = 30 * 60 * 1000;      // half an hour idle ends a visit

  /* Random, and made here. crypto is used where it exists because it is
     the right tool; the fallback is not a security boundary — nothing
     about this token needs to be unguessable, only unique enough not to
     collide with the shop's other visitors. */
  function token() {
    try {
      var a = new Uint8Array(16);
      crypto.getRandomValues(a);
      var out = '';
      for (var i = 0; i < a.length; i++) out += (a[i] + 256).toString(16).slice(1);
      return out;
    } catch (e) {
      return (Date.now().toString(36) + Math.random().toString(36).slice(2) +
              Math.random().toString(36).slice(2)).slice(0, 32);
    }
  }

  /* Storage that is switched off, full, or refused in a private window
     is not a reason to fail. It is a reason to count this visit and
     forget it afterwards, which is what the fallbacks below do. */
  function readStore(store, key) {
    try { return store.getItem(key); } catch (e) { return null; }
  }
  function writeStore(store, key, value) {
    try { store.setItem(key, value); return true; } catch (e) { return false; }
  }

  var isNewVisitor = false;
  var visitor = (function () {
    var have = readStore(localStorage, VISITOR_KEY);
    if (have && have.length >= 8) return have;
    isNewVisitor = true;
    var made = token();
    writeStore(localStorage, VISITOR_KEY, made);
    return made;
  })();

  var session = (function () {
    var raw = readStore(sessionStorage, SESSION_KEY);
    var now = Date.now();
    if (raw) {
      var parts = raw.split('|');
      if (parts[0] && parts[0].length >= 8 && (now - Number(parts[1] || 0)) < VISIT_GAP) {
        return parts[0];
      }
    }
    var made = token();
    writeStore(sessionStorage, SESSION_KEY, made + '|' + now);
    return made;
  })();

  function touchSession() {
    writeStore(sessionStorage, SESSION_KEY, session + '|' + Date.now());
  }

  /* ---- what kind of screen this is ----------------------------------- */

  /* Read once, reduced to one of three words, and the original never
     leaves this function. A user agent string is close enough to a
     fingerprint that there is no version of "we only kept it for
     analytics" worth writing down. */
  var device = (function () {
    var ua = '';
    try { ua = navigator.userAgent || ''; } catch (e) {}
    if (/iPad|Tablet|PlayBook|Silk|Kindle/i.test(ua)) return 'tablet';
    /* Android says "Mobile" on a phone and leaves it out on a tablet,
       which is the only reliable thing it says about its own size. */
    if (/Android/i.test(ua) && !/Mobile/i.test(ua)) return 'tablet';
    if (/Mobi|iPhone|iPod|Windows Phone/i.test(ua)) return 'mobile';
    /* An iPad running recent iPadOS calls itself a Mac, and the only
       thing that gives it away is that a Mac has no touch screen. */
    try {
      if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return 'tablet';
    } catch (e) {}
    return 'desktop';
  })();

  /* ---- where we are, said safely -------------------------------------- */

  /* The path and nothing else: no query string, no hash, no fragment.
     Those are where a search term, a discount code or an email address
     ends up, and none of them belong in a table anybody may write to.
     Cut to the length the database will accept, so a long path is
     shortened here rather than refused there. */
  function currentPath() {
    var p = '/';
    try {
      p = location.pathname || '/';
      var base = window.VBP_BASE || '/';
      if (base !== '/' && p.indexOf(base) === 0) p = p.slice(base.length - 1);
    } catch (e) {}
    p = String(p).replace(/index\.html?$/i, '') || '/';
    if (p.length > 1) p = p.replace(/\/+$/, '') || '/';
    return p.slice(0, 300);
  }

  /* The host of the site somebody arrived from, and never the rest of
     the address: a referring URL carries the search they typed, and
     sometimes who they are. Our own pages are not a referrer. */
  var referrer = (function () {
    try {
      var r = document.referrer;
      if (r) {
        var host = new URL(r).hostname;
        if (host && host === location.hostname) return null;
        if (host) return host.replace(/^www\./, '').slice(0, 120);
      }
    } catch (e) {}
    /* NO REFERRER, BUT PLAINLY FROM AN ADVERT OR A POST. Facebook's and
       Instagram's own browsers often leave the referrer empty, which made
       ad visitors look as though they had typed the address. Three things
       still give them away, and only the answer is kept -- one word --
       never the user agent or the link's parameters themselves:
         - the app's browser names itself in the user agent;
         - a link out of Facebook or Instagram carries an fbclid;
         - a link the shop tagged carries utm_source. */
    try {
      var ua = navigator.userAgent || '';
      if (/Instagram/i.test(ua)) return 'instagram.com';
      if (/FBAN|FBAV|FB_IAB|FBIOS|FB4A/i.test(ua)) return 'facebook.com';
      var q = location.search || '';
      if (/[?&]fbclid=/.test(q)) return 'facebook.com';
      var utm = /[?&]utm_source=([a-z0-9._-]{1,40})/i.exec(q);
      if (utm) return utm[1].toLowerCase();
    } catch (e) {}
    return null;
  })();

  /* What to call this page. document.title is what the shop has already
     decided this page is called, so there is nothing to invent and
     nothing to keep in step with Settings > SEO. */
  function pageLabel() {
    try {
      return String(document.title || '').split(/\s+[|–—-]\s+/)[0].slice(0, 200) || null;
    } catch (e) { return null; }
  }

  /* ---- sending ------------------------------------------------------- */

  var EVENTS_URL = URL_BASE + '/rest/v1/site_events';
  var BEAT_URL = URL_BASE + '/rest/v1/rpc/site_beat';
  var GONE_URL = URL_BASE + '/rest/v1/rpc/site_gone';
  var queue = [];
  var timer = null;
  var stopped = false;          // the tables are not there; say no more about it
  /* A QUARTER OF A SECOND, NOT ONE AND A HALF. Gathering is only there so
     that a page view and the product view that comes with it travel as
     one request. Waiting longer lost the visitor who arrived from an
     advert and left within a couple of seconds: they were gone before
     anything was sent. The first event of all is sent at once. */
  var FLUSH_AFTER = 250;
  var sentAny = false;
  var MAX_QUEUE = 20;

  function headers() {
    return {
      apikey: KEY,
      Authorization: 'Bearer ' + KEY,
      'Content-Type': 'application/json',
      /* Nothing is read back. Without this the database returns every
         row it just wrote, which is a reply nobody reads. */
      Prefer: 'return=minimal'
    };
  }

  /* try: 0 on the first attempt. A batch that does not arrive is not
     simply let go any more -- that is how visits went uncounted:

       - REFUSED (400): one row the database would not take must not
         cost the rest, so each row is sent again on its own, once.
       - A BAD MOMENT (5xx, or no connection): the same batch is sent
         once more a few seconds later.

     One retry and no more, so a database that is genuinely down is not
     asked over and over by every open page. */
  var RETRY_AFTER = 4000;
  function send(rows, leaving, attempt) {
    if (!rows.length || stopped) return;
    attempt = attempt || 0;
    var body = JSON.stringify(rows);

    /* ON THE WAY OUT, NOT A BEACON. This used to send leaving events with
       sendBeacon, which cannot carry headers and asks the database's
       permission in a way it does not always grant: the browser said
       "sent", only the permission check arrived, and the visit was lost.
       Somebody who tapped an advert and left a few seconds later was
       never counted. A fetch marked keepalive carries the proper headers
       and is finished by the browser after the page has gone, so it is
       used for every send; the beacon is kept only for a browser with no
       fetch at all. */
    if (typeof fetch !== 'function') {
      if (leaving && navigator.sendBeacon && KEY_IN_ADDRESS) {
        try {
          navigator.sendBeacon(EVENTS_URL + '?apikey=' + encodeURIComponent(KEY),
            new Blob([body], { type: 'application/json' }));
        } catch (e) {}
      }
      return;
    }

    function again() {
      if (attempt > 0 || stopped) return;
      setTimeout(function () { send(rows, false, 1); }, RETRY_AFTER);
    }

    try {
      fetch(EVENTS_URL, {
        method: 'POST',
        headers: headers(),
        body: body,
        /* Lets the request outlive the page it started on. */
        keepalive: true,
        mode: 'cors',
        /* No cookie is sent and none is wanted: this is not an account. */
        credentials: 'omit'
      }).then(function (res) {
        if (!res) return;
        /* 404 and 401 mean the tables or the rules are not there, and
           they will not appear during this visit. Stop, quietly. */
        if (res.status === 404 || res.status === 401 || res.status === 403) { stopped = true; return; }
        if (res.status < 300) { whereFrom(); return; }
        /* A COLUMN THE TABLE DOES NOT HAVE. The database names it; it is
           left out of every row for the rest of the visit and the whole
           batch goes again at once. Product views, adds to cart and
           checkouts are still counted, just without the piece's name. */
        if (res.status === 400 && attempt === 0) {
          return res.text().then(function (t) {
            var m = /'([a-z_]+)' column/i.exec(String(t || ''));
            if (m && ALLOWED_COLS[m[1]]) {
              noCols[m[1]] = true;
              send(rows.map(trim), false, 1);
              return;
            }
            rows.forEach(function (r) { send([bare(r)], false, 1); });
          }, function () {
            rows.forEach(function (r) { send([bare(r)], false, 1); });
          });
        }
        /* REFUSED. Each row goes again on its own, and without its empty
           fields: a database whose table was made before one of those
           columns existed (sku, for one) refuses any row that mentions it,
           even as null -- which is how build 52, sending sku on every row,
           stopped the count altogether on such a shop. Without the empty
           fields a page view is exactly what it always was. */
        if (res.status === 400 && attempt === 0) {
          rows.forEach(function (r) { send([bare(r)], false, 1); });
          return;
        }
        if (res.status >= 500) again();
      }, again);
    } catch (e) { /* nothing here is worth an error in a shop's console */ }
  }

  /* Columns the database has told this visit it does not have. Only an
     optional one can be learned this way; kind, visitor and session are
     never dropped. */
  var ALLOWED_COLS = { sku: 1, label: 1, referrer: 1, device: 1, is_new: 1, path: 1 };
  var noCols = {};
  function trim(row) {
    var out = {};
    for (var k in row) {
      if (Object.prototype.hasOwnProperty.call(row, k) && !noCols[k]) out[k] = row[k];
    }
    return out;
  }

  /* WHERE THE VISIT CAME FROM. Asked once per visit, after the first
     event has been accepted, of the shop's own Netlify function. The
     function reads the country and town Netlify already knows from the
     connection, checks that this visit really is recorded, and writes
     those words and nothing else: no internet address is sent, read into
     the database or kept. This page sends only the visit's random token. */
  var WHERE_KEY = 'vbp_an_w';
  function whereFrom() {
    if (readStore(sessionStorage, WHERE_KEY) === session) return;
    writeStore(sessionStorage, WHERE_KEY, session);
    sendWhere(chosenPlace());
  }
  /* The town this phone's visitor once picked in "Where are you browsing
     from?", if they did: only its id on the shop's list. */
  var PLACE_KEY = 'vbp_place';
  function chosenPlace() {
    try {
      var v = JSON.parse(readStore(localStorage, PLACE_KEY) || 'null');
      return v && v.id ? String(v.id).slice(0, 40) : '';
    } catch (e) { return ''; }
  }
  function sendWhere(place) {
    var body = { session: session };
    if (place) body.place = place;
    try {
      fetch('/.netlify/functions/visit-where', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        keepalive: true,
        credentials: 'omit'
      }).catch(function () {});
    } catch (e) {}
  }

  function bare(row) {
    var out = {};
    for (var k in row) {
      if (Object.prototype.hasOwnProperty.call(row, k) && row[k] !== null && row[k] !== undefined) out[k] = row[k];
    }
    return out;
  }

  function flush(leaving) {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!queue.length) return;
    var rows = queue;
    queue = [];
    send(rows, !!leaving);
  }

  function record(kind, extra) {
    if (stopped) return;
    var row = {
      kind: kind,
      path: currentPath(),
      label: pageLabel(),
      visitor: visitor,
      session: session,
      device: device,
      is_new: isNewVisitor,
      referrer: referrer,
      /* ALWAYS PRESENT, even empty. The database takes a batch only if
         every row in it has exactly the same fields, and a page view
         sent without this beside a product view sent with it was a mixed
         batch -- refused whole, so opening a piece (a page view and a
         product view a moment apart) was never counted at all. That is
         why Product views and Most viewed pieces stayed empty. */
      sku: null
    };
    if (extra) {
      if (extra.sku) row.sku = String(extra.sku).slice(0, 64);
      if (extra.label) row.label = String(extra.label).slice(0, 200);
    }
    queue.push(trim(row));
    touchSession();
    /* A visitor who opens twenty pages in one go is not twenty
       requests, and is not an unbounded queue either. */
    if (queue.length >= MAX_QUEUE || !sentAny) { sentAny = true; flush(false); return; }
    if (!timer) timer = setTimeout(function () { flush(false); }, FLUSH_AFTER);
  }

  /* ---- the heartbeat, for the live count ------------------------------ */

  /* One small write every twenty seconds while somebody is actually
     looking at the page. It stops the moment the tab goes into the
     background, which is what makes "seven people on the site" mean
     seven people and not seven forgotten tabs.

     TWENTY SECONDS, NOT SIXTY. The shop said the live count felt slow --
     somebody arriving took a while to appear and somebody leaving
     lingered. A minute between beats meant the database had to wait two
     before it could safely call anybody gone, because one missed beat
     must never drop somebody who is sitting there reading. Beating three
     times as often lets that window come down to forty-five seconds and
     still tolerate a missed beat.

     It is one row upserted, not a row inserted: a visit is one row
     however long it lasts, so beating oftener costs writes and not
     storage. */
  /* Fifteen seconds (it was twenty), so "here now" can let somebody go
     after thirty-five rather than forty-five. */
  var BEAT_EVERY = 15 * 1000;
  var beatTimer = null;
  var beatsLeft = 240;         // an hour of beating, then this visit is over

  var beatStopped = false;
  function beat() {
    if (stopped || beatStopped || beatsLeft <= 0) return;
    if (document.hidden) return;
    beatsLeft--;
    goneSaid = false;           // here again, so a later goodbye is a new one
    try {
      fetch(BEAT_URL, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ p_session: session, p_device: device }),
        mode: 'cors',
        credentials: 'omit'
      }).then(function (res) {
        /* The live count not being set up stops the live count, and only
           that. It once stopped everything, so a problem with "here now"
           silently cost the shop every page view after the first. */
        if (res && (res.status === 404 || res.status === 401 || res.status === 403)) beatStopped = true;
      }, function () {});
    } catch (e) {}
  }

  /* A browser knows exactly when it is leaving. Saying so is the
     difference between the shop seeing somebody go and the shop working
     it out from silence a minute later.

     sendBeacon because this is sent as the page goes away, and it is the
     one kind of request a browser will still deliver after that. fetch
     is the fallback for the visibility case, where the page is still
     there and there is something to fall back to.

     Quiet either way. Failing to say goodbye costs forty-five seconds of
     being counted, which is where this started. */
  /* GOODBYE, TWICE OVER AND ONCE PER DEPARTURE.
     First a beacon in PLAIN TEXT to site_bye: plain text needs no
     permission check, so the browser delivers it as the page closes (a
     JSON beacon only ever sent the check, which is why departures used
     to be missed). Then the keepalive fetch to site_gone as a backup.
     Deleting a row twice is harmless. goneSaid stops hiding the tab and
     then closing it from sending four of these; the next heartbeat
     clears it. */
  var BYE_URL = URL_BASE + '/rest/v1/rpc/site_bye';
  var goneSaid = false;
  function sayGone() {
    if (stopped || !session || goneSaid) return;
    goneSaid = true;
    try {
      if (navigator.sendBeacon && KEY_IN_ADDRESS) {
        navigator.sendBeacon(BYE_URL + '?apikey=' + encodeURIComponent(KEY),
          new Blob([session], { type: 'text/plain' }));
      }
    } catch (e) {}
    try {
      if (typeof fetch === 'function') {
        fetch(GONE_URL, {
          method: 'POST', headers: headers(), body: JSON.stringify({ p_session: session }),
          mode: 'cors', credentials: 'omit', keepalive: true
        }).catch(function () {});
      }
    } catch (e) {}
  }


  function startBeating() {
    if (beatTimer) return;
    beat();
    beatTimer = setInterval(beat, BEAT_EVERY);
  }
  function stopBeating() {
    if (!beatTimer) return;
    clearInterval(beatTimer);
    beatTimer = null;
  }

  /* ---- page views, without the storefront having to say so ------------ */

  var lastPath = null;

  var pagesSeen = 0;
  function pageView() {
    var here = currentPath();
    /* The storefront rewrites an old #/ address into the real one as it
       routes, which is two changes and one page. */
    if (here === lastPath) return;
    lastPath = here;
    pagesSeen++;
    /* Drawn first, counted after: the title is what names the page, and
       it is set while the page renders. */
    setTimeout(function () { record('page_view'); }, 0);
  }

  /* Every way this site changes page goes through one of these. The two
     history methods are wrapped rather than replaced: the original is
     called first, with everything it was given, and its answer is
     handed back — so a caller cannot tell the difference, and a failure
     in the counting cannot stop a navigation. */
  function watchHistory(name) {
    var original = history[name];
    if (typeof original !== 'function') return;
    history[name] = function () {
      var out = original.apply(this, arguments);
      try { pageView(); } catch (e) {}
      return out;
    };
  }

  /* ---- what the storefront tells us itself ---------------------------- */

  /* Three things cannot be seen from the outside: which piece was
     opened, which was gathered, and when somebody set off to buy.
     assets/app.js says so through here, in one guarded line each. */
  /* EVENTS FROM BEFORE THIS FILE LOADED. This file is deferred and runs
     last; somebody arriving straight on a piece's own page (from an
     advert, or a link sent on WhatsApp) had the piece drawn before it
     ran, and that product view was simply missed. index.html now keeps
     a small list of what happened in the meantime, handed over below,
     after this page's own page view so the order stays true. */
  var early = (window.VBP_TRACK && window.VBP_TRACK.q) || [];
  window.VBP_TRACK = {
    event: function (kind, detail) {
      try {
        if (kind !== 'product_view' && kind !== 'add_to_cart' && kind !== 'checkout_start') return;
        record(kind, detail || null);
      } catch (e) {}
    },
    pages: function () { return pagesSeen; },
    /* The visitor has just picked a town (already remembered on the phone
       by where.js). Sent now if this visit has been recorded; otherwise
       it goes with the visit's first report, as a remembered town does. */
    where: function (place) {
      try { if (!stopped && readStore(sessionStorage, WHERE_KEY) === session) sendWhere(String(place || '').slice(0, 40)); } catch (e) {}
    }
  };

  /* For "Where are you browsing from?" (assets/where.js). It asks only a
     visitor this file is counting, so never the shop's own devices, a
     browser that asked not to be tracked, or a robot -- and nobody once the
     database has said it cannot take the visits (stopped), because then an
     answer would have nowhere to go. */
  try {
    Object.defineProperty(window.VBP_TRACK, 'counting', { get: function () { return !stopped; } });
  } catch (e) {}

  /* ---- start ---------------------------------------------------------- */

  try {
    watchHistory('pushState');
    watchHistory('replaceState');
    window.addEventListener('popstate', function () { try { pageView(); } catch (e) {} });
    window.addEventListener('hashchange', function () { try { pageView(); } catch (e) {} });

    /* Sent as the page goes away, when a browser will still finish a
       beacon. pagehide covers the back-forward cache, which is where
       unload is never fired at all on a phone. */
    window.addEventListener('pagehide', function () { flush(true); sayGone(); });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { flush(true); stopBeating(); sayGone(); }
      else { touchSession(); startBeating(); }
    });

    pageView();
    setTimeout(function () {
      early.slice(0, 10).forEach(function (e) {
        try { window.VBP_TRACK.event(e[0], e[1]); } catch (x) {}
      });
      early = [];
    }, 0);
    startBeating();
  } catch (e) {
    /* Whatever went wrong here, the shop is still a shop. */
  }
})();
