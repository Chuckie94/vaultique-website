/* =====================================================================
   Vaultique Boutique Point — build 99 · which window this is
   ---------------------------------------------------------------------
   Loaded in the <head> of index.html and admin.html, before anything is
   drawn, and kept small for that reason. Nothing in it can stop a page
   from loading: every step is guarded, and a browser that refuses
   storage is treated as one that remembers nothing.

   THE SHOP (index.html). While Settings > Shop app is on, the shop
   installs as the customer app, Vaultique. A phone reads what it needs
   for that from the page's <head>, some of it before the page draws:
     - the link to the app's details (/customer-manifest.webmanifest),
       which is what makes Chrome, Samsung Internet and Edge offer to
       install it. With the switch off there is no link, so nothing
       offers to install;
     - Apple's home-screen tags: full screen, a navy status bar, the name,
       the icon, and a navy launch picture for each iPhone screen size
       (images/launch/), because Safari has none of the manifest's;
     - viewport-fit=cover and the class vbp-app on <html>, so the page
       is laid out around the notch and the home bar (assets/styles.css,
       "Build 99 · the customer app").
   assets/shop-app.js reads the switch from the database on every visit
   and remembers it here (localStorage vbp_app), so a second visit has the
   tags from the first moment; if the switch has been turned off, it takes
   them out again. A window that was opened as the installed app has them
   whatever is remembered: an installed app is laid out as one.

   THE ADMIN (admin.html). The customer app never links to the admin. But
   an address pasted from elsewhere could still open /admin.html inside
   the customer app's window. Each window remembers, for as long as it is
   open (sessionStorage vbp_window), which app it began as: 'shop' when
   the shop is the first page it shows as an installed app, 'desk' when
   the admin is. The admin page, opened in a window that began as the
   shop, sends it back to the shop's home page, which says that the admin
   opens in a browser or in the Shop Desk (vbp_note, shown by
   assets/shop-app.js). In a browser tab, and in the Shop Desk, nothing
   changes.

   WHAT THIS CANNOT TELL. A link to /admin.html opened straight into the
   customer app by the phone itself, from another app, starts that window
   on the admin, so the window is taken to be the desk's. The admin still
   asks for a staff sign-in, as it always has. The notes say so.
   ===================================================================== */
(function () {
  'use strict';
  var d = document;
  var html = d.documentElement;
  var path = String(location.pathname || '/');

  function installed() {
    try {
      if (window.navigator.standalone === true) return true;
      return !!(window.matchMedia && (window.matchMedia('(display-mode: standalone)').matches ||
                                      window.matchMedia('(display-mode: fullscreen)').matches));
    } catch (e) { return false; }
  }
  function session(key, value) {
    try {
      if (value === undefined) return window.sessionStorage.getItem(key);
      window.sessionStorage.setItem(key, value);
    } catch (e) { /* no storage: nothing is remembered */ }
    return null;
  }

  var app = installed();

  /* The iPhone launch pictures, made from the app icon on navy: width and
     height in pixels, and pixels to the point. */
  var LAUNCH = [
    [1320, 2868, 3], [1290, 2796, 3], [1260, 2736, 3], [1206, 2622, 3],
    [1179, 2556, 3], [1284, 2778, 3], [1170, 2532, 3], [1125, 2436, 3],
    [1242, 2688, 3], [828, 1792, 2], [1242, 2208, 3], [750, 1334, 2]
  ];

  /* ---------------------------------------------------------- the admin */
  if (path.indexOf('/admin') === 0) {
    if (!app) return;
    var began = session('vbp_window');
    if (began === 'shop') {
      session('vbp_note', 'admin');
      try { html.style.visibility = 'hidden'; } catch (e) {}
      location.replace('/');
      return;
    }
    if (!began) session('vbp_window', 'desk');
    return;
  }

  /* ----------------------------------------------------------- the shop */
  if (app && !session('vbp_window')) session('vbp_window', 'shop');
  if (app) { try { html.classList.add('vbp-installed'); } catch (e) {} }

  /* For assets/shop-app.js, which reads the switch itself and adds or
     takes out the same tags when it finds this page's guess was wrong. */
  window.VBP_APP_WINDOW = { installed: app, addTags: addTags, removeTags: removeTags };

  var on = app, said = false;
  try { said = window.localStorage.getItem('vbp_app') === '1'; } catch (e) {}
  on = on || said;
  if (on) addTags();
  /* Build 100: vbp-app-on says the switch itself is on (as this phone
     last heard), for the app's tabs and its way of moving between pages
     (styles.css, assets/app.js). An installed window keeps vbp-app with
     the switch off, but not this. assets/shop-app.js puts it right once
     the switch is read. */
  if (said) { try { html.classList.add('vbp-app-on'); } catch (e) {} }

  function add(head, tag, attrs) {
    var e = d.createElement(tag);
    for (var k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) e.setAttribute(k, attrs[k]);
    e.setAttribute('data-vbp-app', '');
    head.appendChild(e);
  }

  function addTags() {
    var head = d.head || d.getElementsByTagName('head')[0];
    if (!head || d.querySelector('[data-vbp-app]')) return;
    try {
    html.classList.add('vbp-app');
    var vp = d.querySelector('meta[name="viewport"]');
    if (vp && !/viewport-fit/.test(vp.getAttribute('content') || '')) {
      vp.setAttribute('content', (vp.getAttribute('content') || 'width=device-width, initial-scale=1.0') + ', viewport-fit=cover');
      vp.setAttribute('data-vbp-fit', '');
    }
    if (!d.querySelector('link[rel="manifest"]')) add(head, 'link', { rel: 'manifest', href: '/customer-manifest.webmanifest' });
    add(head, 'meta', { name: 'apple-mobile-web-app-capable', content: 'yes' });
    add(head, 'meta', { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' });
    add(head, 'meta', { name: 'apple-mobile-web-app-title', content: 'Vaultique' });
    add(head, 'link', { rel: 'apple-touch-icon', href: '/images/icon-192.png' });
    for (var i = 0; i < LAUNCH.length; i++) {
      var w = LAUNCH[i][0], h = LAUNCH[i][1], r = LAUNCH[i][2];
      add(head, 'link', {
        rel: 'apple-touch-startup-image',
        media: 'screen and (device-width: ' + (w / r) + 'px) and (device-height: ' + (h / r) +
               'px) and (-webkit-device-pixel-ratio: ' + r + ') and (orientation: portrait)',
        href: '/images/launch/launch-' + w + 'x' + h + '.png'
      });
    }
    } catch (e) { /* the page draws as a website */ }
  }

  /* The switch is off after all: the page goes back to being a website.
     A window opened as the installed app keeps its layout (vbp-app and
     viewport-fit=cover), since it is still full screen. */
  function removeTags() {
    try {
      var tags = d.querySelectorAll('[data-vbp-app]');
      for (var i = 0; i < tags.length; i++) tags[i].parentNode.removeChild(tags[i]);
      if (app) return;
      html.classList.remove('vbp-app');
      var vp = d.querySelector('meta[data-vbp-fit]');
      if (vp) {
        vp.setAttribute('content', String(vp.getAttribute('content') || '').replace(/,\s*viewport-fit=cover/, ''));
        vp.removeAttribute('data-vbp-fit');
      }
    } catch (e) { /* nothing to undo */ }
  }
})();
