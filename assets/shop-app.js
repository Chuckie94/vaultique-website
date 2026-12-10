/* =====================================================================
   Vaultique Boutique Point — build 99 · the customer app, on the shop's
   own pages
   ---------------------------------------------------------------------
   Settings > Shop app (assets/admin/settings/shop-app.js), off as
   delivered, lets the shop install on a phone as Vaultique. This file
   reads that switch on every visit and does what it says. It is the only
   file on the shop's side that does, and it changes nothing else: with
   the switch off, the page is the website it was in build 98.

   ON
   - The page links to the app's details and carries Apple's home-screen
     tags (assets/app-window.js adds them; this file remembers the switch
     there for the next visit, vbp_app in localStorage).
   - The site's worker (sw.js) is registered, and told the switch is on.
     From then on it keeps the shop's pages, scripts, product list and
     pictures already seen, for reading offline, and nothing else.
   - A phone left open is told when a new upload is live
     ("A new version is ready · Refresh"). It is never refreshed by
     itself, so nothing half done is lost.
   - Customers are invited to install it, if Settings says so: on
     Android, Chrome's own install window behind an "Install the
     Vaultique app" offer; on an iPhone or iPad, a short guide, since
     Safari has no install button. Either is shown only to somebody
     returning (a second visit, or after an order), never during checkout
     or on the account, an order or a payment's page, and never again
     once dismissed.
   - Account shows "Installed on this phone", or offers to install,
     wherever the browser can tell (window.VBP_APP.accountLine, drawn by
     assets/account.js at the foot of the dashboard, and drawn again here
     when the browser says more).

   OFF
   - The tags come out again if a remembered "on" put them in, and the
     worker, if this phone has one (customers who asked for chat
     notifications do), is told: it empties its stores and keeps nothing.
     The page empties them as well, in case the worker cannot be told. No
     worker is registered by this file.

   NOT READ (offline, or the database did not answer): the page keeps
   what it last knew and tells the worker nothing.

   THE ADMIN NOTE. A window that began as the customer app and was sent
   back from /admin.html (assets/app-window.js) says once that the admin
   opens in a browser or in the Shop Desk.
   ===================================================================== */
(function () {
  'use strict';
  var W = window, d = document;
  var CFG = W.VBP_CONFIG || null;
  var AW = W.VBP_APP_WINDOW || { installed: false, addTags: function () {}, removeTags: function () {} };
  var SW = ('serviceWorker' in navigator) ? navigator.serviceWorker : null;
  /* Whether a worker looked after this page when it opened. The first
     worker to take a page over is not a new version of anything. */
  var hadWorker = !!(SW && SW.controller);

  var settings = null;      // { on, offer } once known
  var deferred = null;      // Chrome's install window, kept for the shop's own offer
  var sheet = null;         // the one bar shown at a time
  var watching = false;

  function local(k, v) {
    try {
      if (v === undefined) return W.localStorage.getItem(k);
      if (v === null) W.localStorage.removeItem(k); else W.localStorage.setItem(k, v);
    } catch (e) { /* no storage: nothing is remembered */ }
    return null;
  }
  function session(k, v) {
    try {
      if (v === undefined) return W.sessionStorage.getItem(k);
      if (v === null) W.sessionStorage.removeItem(k); else W.sessionStorage.setItem(k, v);
    } catch (e) { /* no storage */ }
    return null;
  }

  var api = W.VBP_APP = {
    ready: null,            // the worker's answer, once told (for the checks)
    accountLine: accountLine
  };

  /* Chrome says the page can be installed, possibly before the switch has
     been read. Its own small banner is held back either way: the shop's
     offer follows the shop's rules (above). */
  W.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferred = e;
    if (settings) maybeOffer();
    redrawAccountLines();
  });
  W.addEventListener('appinstalled', function () {
    local('vbp_app_offer', 'installed');
    deferred = null;
    closeSheet('install');
    redrawAccountLines();
  });

  /* ------------------------------------------------------ the switch */
  function readSwitch() {
    if (!CFG || !CFG.SUPABASE_URL || !CFG.SUPABASE_ANON_KEY || typeof fetch !== 'function') return Promise.resolve(null);
    var base = String(CFG.SUPABASE_URL).replace(/\/+$/, '');
    var key = CFG.SUPABASE_ANON_KEY;
    return fetch(base + '/rest/v1/site_settings?key=eq.app&select=data', {
      headers: { apikey: key, Authorization: 'Bearer ' + key }
    }).then(function (r) {
      if (!r.ok) throw new Error('settings');
      return r.json();
    }).then(function (rows) {
      var data = rows && rows[0] && rows[0].data;
      return data && typeof data === 'object' ? data : {};
    });
  }

  readSwitch().then(function (s) {
    if (s === null) return;
    settings = { on: s.enabled === true, offer: s.installOffer !== false };
    if (settings.on) switchedOn(); else switchedOff();
    redrawAccountLines();
  }, function () {
    var on = local('vbp_app') === '1';
    settings = { on: on, offer: local('vbp_app_invite') !== '0' };
    if (on) { countVisit(); watchForUpdates(null); maybeOffer(); }
    redrawAccountLines();
  });

  showAdminNote();

  function bucket() {
    return String((CFG && CFG.IMAGE_BUCKET) || 'product-images');
  }
  /* The shop's own picture store: the worker keeps product pictures from
     there and from nowhere else. */
  function pictureStore() {
    try { return new URL(String((CFG && CFG.SUPABASE_URL) || '')).origin; } catch (e) { return ''; }
  }

  /* The worker's answer comes back on a port of its own. */
  function tell(worker, on) {
    if (!worker || typeof MessageChannel !== 'function') return Promise.resolve(null);
    return new Promise(function (resolve) {
      var ch = new MessageChannel();
      var timer = setTimeout(function () { resolve(null); }, 20000);
      ch.port1.onmessage = function (e) { clearTimeout(timer); resolve(e.data || null); };
      try {
        worker.postMessage({ type: 'vbp-app', on: on, bucket: bucket(), pictures: pictureStore(),
                             page: String(location.pathname || '/') }, [ch.port2]);
      } catch (err) { clearTimeout(timer); resolve(null); }
    });
  }

  function switchedOn() {
    local('vbp_app', '1');
    local('vbp_app_invite', settings.offer ? '1' : '0');
    AW.addTags();
    countVisit();
    if (SW && SW.register) {
      api.ready = SW.register('/sw.js', { scope: '/' }).then(function (reg) {
        watchForUpdates(reg);
        return SW.ready;
      }).then(function (reg) {
        return tell(reg && reg.active, true);
      }).catch(function () { return null; });
    }
    maybeOffer();
  }

  function switchedOff() {
    local('vbp_app', null);
    local('vbp_app_invite', null);
    deferred = null;
    closeSheet('install');
    AW.removeTags();
    emptyStores();
    if (!SW || !SW.getRegistration) return;
    api.ready = SW.getRegistration('/').then(function (reg) {
      var w = reg && (reg.active || reg.waiting || reg.installing);
      return w ? tell(w, false) : null;
    }).catch(function () { return null; });
  }

  /* The worker empties the app's stores when it is told the switch is off.
     The page does the same itself, for a phone whose worker cannot be told
     (build 98's sw.js put back has no stores and does not listen). */
  function emptyStores() {
    try {
      if (!W.caches || typeof W.caches.keys !== 'function') return;
      W.caches.keys().then(function (names) {
        return Promise.all(names.filter(function (n) {
          return n === 'vbp-switch' || /^vbp-(files|pages|pictures)-/.test(n);
        }).map(function (n) { return W.caches.delete(n); }));
      }).catch(function () {});
    } catch (e) { /* nothing kept here to empty */ }
  }

  /* ------------------------------------------- a new version, uploaded */
  function watchForUpdates(reg) {
    if (!SW || watching) return;
    watching = true;
    SW.addEventListener('controllerchange', function () {
      if (!hadWorker) { hadWorker = true; return; }
      showRefresh();
    });
    /* A phone left open asks again when it is looked at, at most every
       half hour, rather than waiting for its next visit. */
    var asked = Date.now();
    d.addEventListener('visibilitychange', function () {
      if (d.visibilityState !== 'visible' || Date.now() - asked < 30 * 60 * 1000) return;
      asked = Date.now();
      (reg ? Promise.resolve(reg) : SW.getRegistration('/')).then(function (r) {
        if (r && r.update) return r.update();
      }).catch(function () {});
    });
  }

  function showRefresh() {
    openSheet({
      kind: 'refresh',
      role: 'status',
      title: 'A new version is ready',
      text: 'Refresh when it suits you; nothing you are doing is lost until then.',
      go: 'Refresh',
      onGo: function () { location.reload(); }
    });
  }

  /* ------------------------------------------------- inviting customers */
  function countVisit() {
    if (session('vbp_app_seen')) return;
    session('vbp_app_seen', '1');
    var n = parseInt(local('vbp_app_visits') || '0', 10) || 0;
    local('vbp_app_visits', String(Math.min(n + 1, 999)));
  }
  function returning() {
    var n = parseInt(local('vbp_app_visits') || '0', 10) || 0;
    /* vbp_buyer is kept by the shop when an order's details are sent,
       and vbp_pay when a payment is started (assets/app.js). */
    return n >= 2 || !!local('vbp_buyer') || !!local('vbp_pay');
  }
  function apple() {
    var ua = navigator.userAgent || '';
    return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }
  /* Facebook's and Instagram's own browsers cannot add to a home screen. */
  function insideAnotherApp() {
    return /FBAN|FBAV|Instagram/.test(navigator.userAgent || '');
  }
  function appName() {
    var t = d.querySelector('meta[name="apple-mobile-web-app-title"]');
    return (t && t.getAttribute('content')) || 'Vaultique';
  }

  /* Never during checkout, the account, an order or a payment's page, nor
     over anything open, nor beside the shop's own notes and bars at the
     foot of the screen. */
  function calm() {
    if (d.visibilityState === 'hidden') return false;
    if (/^\/(?:order|payment-return|account|gift)(?:\/|$)/.test(String(location.pathname || ''))) return false;
    return !d.querySelector('.modal.open, .lightbox.open, .search-overlay.open, .mobile-menu.open, ' +
                            '.chat-panel.open, .chat-toast.in, .cart-toast.show, .cmp-bar:not(.hide), body.wq-on');
  }

  var waiting = null;
  function maybeOffer() {
    if (!settings || !settings.on || !settings.offer || AW.installed) return;
    var said = local('vbp_app_offer');
    if (said === 'no' || said === 'installed' || !returning()) return;
    var show = deferred ? showInstall : (apple() && !insideAnotherApp() ? showGuide : null);
    if (!show || waiting) return;
    var tries = 0;
    waiting = setInterval(function () {
      tries++;
      if (calm()) { clearInterval(waiting); waiting = null; show(); }
      else if (tries > 40) { clearInterval(waiting); waiting = null; }
    }, 4000);
  }

  function showInstall() {
    if (!deferred) return;
    openSheet({
      kind: 'install',
      title: 'Install the ' + appName() + ' app',
      text: 'It opens full screen from your home screen, and shows pages you have seen even without a connection.',
      go: 'Install',
      onGo: function () {
        var p = deferred;
        deferred = null;
        closeSheet('install');
        if (!p) return;
        try {
          p.prompt();
          p.userChoice.then(function (c) {
            local('vbp_app_offer', c && c.outcome === 'accepted' ? 'installed' : 'no');
          }, function () {});
        } catch (e) { /* the browser's own menu still installs it */ }
      },
      onClose: function () { local('vbp_app_offer', 'no'); }
    });
  }

  function showGuide() {
    openSheet({
      kind: 'install',
      title: 'Install the ' + appName() + ' app',
      text: 'Tap Share, then Add to Home Screen.',
      share: true,
      go: 'Got it',
      onGo: function () { local('vbp_app_offer', 'no'); closeSheet('install'); },
      onClose: function () { local('vbp_app_offer', 'no'); }
    });
  }

  /* --------------------------------------------------------- the bar */
  function el(tag, cls, text) {
    var e = d.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }
  /* Apple's share symbol, drawn here: a square with an arrow out of it. */
  function shareIcon() {
    var NS = 'http://www.w3.org/2000/svg';
    var svg = d.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'vs-share');
    var p = d.createElementNS(NS, 'path');
    p.setAttribute('d', 'M12 3v12M8 7l4-4 4 4M6 11H5v10h14V11h-1');
    svg.appendChild(p);
    return svg;
  }

  function openSheet(o) {
    /* One bar at a time; a new version outranks an invitation. */
    if (sheet && sheet.kind === 'refresh' && o.kind !== 'refresh') return;
    closeSheet();
    var box = el('div', 'vbp-sheet vbp-sheet-' + o.kind);
    box.setAttribute('role', o.role || 'region');
    box.setAttribute('aria-label', o.title);
    if (o.role === 'status') box.setAttribute('aria-live', 'polite');
    var img = el('img');
    img.src = '/images/icon-192.png';
    img.alt = '';
    img.width = 44; img.height = 44;
    box.appendChild(img);
    var words = el('div', 'vs-words');
    words.appendChild(el('div', 'vs-t', o.title));
    var line = el('div', 'vs-s', o.text);
    if (o.share) line.appendChild(shareIcon());
    words.appendChild(line);
    box.appendChild(words);
    var go = el('button', 'vs-go', o.go);
    go.type = 'button';
    go.addEventListener('click', function () { o.onGo(); });
    box.appendChild(go);
    {
      var x = el('button', 'vs-x', '×');
      x.type = 'button';
      x.setAttribute('aria-label', 'Not now');
      x.addEventListener('click', function () { if (o.onClose) o.onClose(); closeSheet(); });
      box.appendChild(x);
    }
    d.body.appendChild(box);
    clearOfCorner(box);
    sheet = { kind: o.kind, box: box };
  }

  /* The bar ends short of whatever sits in the bottom right-hand corner
     (the chat button, the WhatsApp button), however wide it is drawn. */
  function clearOfCorner(box) {
    var right = 0;
    var els = d.querySelectorAll('.chat-fab, .fab');
    for (var i = 0; i < els.length; i++) {
      var r = els[i].getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.top > W.innerHeight / 2) right = Math.max(right, W.innerWidth - r.left);
    }
    if (right > 0) box.style.setProperty('--vbp-corner', Math.ceil(right + 12) + 'px');
  }

  function closeSheet(kind) {
    if (!sheet || (kind && sheet.kind !== kind)) return;
    if (sheet.box.parentNode) sheet.box.parentNode.removeChild(sheet.box);
    sheet = null;
  }

  /* ------------------------------------------------- Account's line */
  /* "Phone" in the words a phone shows, and the right word elsewhere:
     Chrome installs the shop on a computer too. */
  function device() {
    try {
      if (!W.matchMedia || !W.matchMedia('(pointer: coarse)').matches) return 'computer';
      return Math.min(W.screen.width || 0, W.screen.height || 0) >= 600 ? 'tablet' : 'phone';
    } catch (e) { return 'phone'; }
  }

  /* The dashboard may be drawn before the browser has said whether the
     shop can be installed, or before the switch is read: the line is
     drawn again when either is known, and when the app is installed. A
     line with nothing to say yet is kept, hidden, as the place for it. */
  function redrawAccountLines() {
    var old = d.querySelectorAll('.pt-app');
    for (var i = 0; i < old.length; i++) {
      var fresh = accountLine();
      if (!old[i].parentNode) continue;
      if (fresh) old[i].parentNode.replaceChild(fresh, old[i]);
      else old[i].parentNode.removeChild(old[i]);
    }
  }

  /* Nothing to say yet: an empty place in Account, filled in or taken out
     once the switch has been read, or once the browser has said it can
     install the shop. */
  function waitingLine() {
    var box = el('div', 'pt-app');
    box.hidden = true;
    box.setAttribute('data-app', 'waiting');
    return box;
  }

  function accountLine() {
    var on = settings ? settings.on : local('vbp_app') === '1';
    /* Before the switch is read, a place is kept, so a first visit to
       Account shows the line as soon as the switch turns out to be on. */
    if (!on) return settings ? null : waitingLine();
    var box = el('div', 'pt-app');
    box.appendChild(el('span', 'pt-app-t', 'The ' + appName() + ' app'));
    if (AW.installed || local('vbp_app_offer') === 'installed') {
      box.appendChild(el('span', 'pt-app-s', 'Installed on this ' + device()));
      box.setAttribute('data-app', 'installed');
      return box;
    }
    if (deferred) {
      var b = el('button', 'btn btn-outline btn-sm pt-app-go', 'Install it on this ' + device());
      b.type = 'button';
      b.addEventListener('click', function () {
        var p = deferred;
        deferred = null;
        if (!p) return;
        try {
          p.prompt();
          p.userChoice.then(function (c) {
            if (c && c.outcome === 'accepted') {
              local('vbp_app_offer', 'installed');
              if (b.parentNode) b.parentNode.replaceChild(el('span', 'pt-app-s', 'Installed on this ' + device()), b);
            }
          }, function () {});
        } catch (e) {}
      });
      box.appendChild(b);
      box.setAttribute('data-app', 'offer');
      return box;
    }
    if (apple() && !insideAnotherApp()) {
      box.appendChild(el('span', 'pt-app-s', 'To install it: tap Share, then Add to Home Screen.'));
      box.setAttribute('data-app', 'guide');
      return box;
    }
    return waitingLine();
  }

  /* ---------------------------------------------------- the admin note */
  function showAdminNote() {
    if (session('vbp_note') !== 'admin') return;
    session('vbp_note', null);
    var show = function () {
      openSheet({
        kind: 'note',
        role: 'status',
        title: 'The admin opens elsewhere',
        text: 'The admin opens in a browser, or in the Shop Desk app, not in the ' + appName() + ' app.',
        go: 'OK',
        onGo: function () { closeSheet('note'); }
      });
    };
    if (d.body) show(); else d.addEventListener('DOMContentLoaded', show);
  }
})();
