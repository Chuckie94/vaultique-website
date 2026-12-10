/* =====================================================================
   Vaultique Boutique Point — build 99 · the offline page (offline.html)
   ---------------------------------------------------------------------
   sw.js shows offline.html, at the address that was asked for, when the
   phone has no connection and that page has no copy on it. This opens
   the page that was asked for as soon as the site answers again:
     - when the phone says it is back online;
     - every 15 seconds while the phone believes it is online (a weak
       signal, or a Wi-Fi that has not let it through yet);
     - when the visitor presses Try again.
   To see whether the site answers, it asks for one small picture of this
   site, never from a kept copy (cache: no-store, which sw.js leaves to
   the network). Nothing else is sent anywhere. It reloads by itself at
   most once in 20 seconds, so a site that answers the picture but not
   the page cannot keep reloading it; after that, Try again still works.
   ===================================================================== */
(function () {
  'use strict';
  var wait = document.getElementById('offWait');
  var tryBtn = document.getElementById('offTry');
  var busy = false;
  var STILL = 'Still no connection. This page opens by itself once there is one.';

  function say(text) { if (wait) wait.textContent = text; }

  function lastReload(set) {
    try {
      if (set) { window.sessionStorage.setItem('vbp_off_reload', String(Date.now())); return 0; }
      return parseInt(window.sessionStorage.getItem('vbp_off_reload') || '0', 10) || 0;
    } catch (e) { return 0; }
  }

  function open(asked) {
    if (!asked && Date.now() - lastReload() < 20000) { say('Connected. Press Try again to open the page.'); return; }
    lastReload(true);
    say('Connected. Opening the page…');
    window.location.reload();
  }

  function check(asked) {
    if (busy) return;
    busy = true;
    if (asked) say('Trying…');
    fetch('/images/badge-96.png?online=' + Date.now(), { cache: 'no-store', credentials: 'omit' }).then(function (r) {
      busy = false;
      if (r && r.ok) open(asked);
      else if (asked) say(STILL);
    }, function () {
      busy = false;
      if (asked) say(STILL);
    });
  }

  if (tryBtn) tryBtn.addEventListener('click', function () { check(true); });
  window.addEventListener('online', function () { check(false); });
  setInterval(function () { if (navigator.onLine !== false) check(false); }, 15000);
})();
