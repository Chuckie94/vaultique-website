/* =====================================================================
   Vaultique Boutique Point - Admin > Settings > Shop app (build 99)
   ---------------------------------------------------------------------
   Whether the shop installs on a phone as the customer app, Vaultique,
   and whether customers are invited to install it. Both start off.

   WHAT "ON" DOES (PLAN-CUSTOMER-APP, section 5):
   - index.html links to the app's details, /customer-manifest.webmanifest,
     so Chrome, Samsung Internet and Edge offer to install it, and an
     iPhone added from Safari opens full screen with a navy launch picture
     (assets/app-window.js);
   - the site's worker (sw.js) keeps the shop's pages, scripts, product
     list and pictures already seen, so they open offline, and never keeps
     the admin, an account, an order, a payment or any Supabase answer;
   - build 99 told a phone left open when a new upload was live ("A new
     version is ready · Refresh"); build 100 says nothing and loads the
     new upload by itself at the next quiet moment: the next page the
     customer opens, or their return after ten minutes away, never in
     checkout, the account, an order or a payment's page, and never while
     they are typing (assets/shop-app.js).

   WHAT "OFF" DOES. The page has no link to the app's details, so nothing
   offers to install it, and the worker empties its stores, keeps nothing
   and serves nothing from them: the website behaves as it did in build
   98. A phone that already has the app keeps its icon, and opens the
   website in it.

   Who may change it: whoever may change Settings (the database's rule on
   site_settings, may('settings')). Anybody may read it, as every
   storefront setting: it says nothing private. No SQL is needed.
   ===================================================================== */
(function () {
  'use strict';
  if (!window.VBP_ADMIN) return;

  var A = window.VBP_ADMIN;

  var DEFAULTS = {
    enabled: false,
    installOffer: true
  };

  A.store.registerDefaults('app', DEFAULTS);

  A.registerSetting({
    key: 'app',
    title: 'Shop app',
    summary: 'Whether the shop installs on a phone as the customer app, and whether customers are invited to.',
    render: function (host, ctx) {
      ctx.ui.form(host, {
        key: 'app',
        savedMessage: 'Saved ✓ — each phone picks this up the next time the shop is opened on it',

        groups: [
          {
            title: 'The customer app',
            note: 'The shop, installed on a phone’s home screen as Vaultique: full screen, with the ' +
                  'shop’s app icon and a navy launch screen and status bar. Pages, products and ' +
                  'pictures already seen still open without a connection. Its name and icon follow ' +
                  'Settings › General and Settings › Branding & Appearance (App icon).',
            fields: [
              { type: 'toggle', name: 'enabled', label: 'Let the shop install as an app',
                hint: 'Off: the website is exactly as before, nothing offers to install it, and phones ' +
                      'stop keeping pages for offline use. A phone that already has the app keeps its ' +
                      'icon and opens the website in it.' },
              { type: 'toggle', name: 'installOffer', label: 'Invite customers to install it',
                showIf: function (v) { return v.enabled === true; },
                hint: 'Android: an “Install the Vaultique app” offer, shown after a second visit or ' +
                      'an order, never during checkout, and not again once dismissed. iPhone and iPad: ' +
                      'a short guide (Share › Add to Home Screen), because Safari has no install button. ' +
                      'Off: no offer and no guide; the browser’s own install menu still works.' }
            ]
          },
          {
            title: 'What a phone keeps, and what it never keeps',
            note: 'Kept, for reading offline: the shop’s pages already seen, the scripts and styles they ' +
                  'use, the public product list, and up to 100 product pictures. Never kept: the admin, a ' +
                  'customer’s account, orders, laybys, payments, chat photos, or anything from a ' +
                  'sign-in. A new upload replaces everything kept, and turning this off empties it.',
            fields: []
          },
          {
            title: 'When you upload a new build',
            note: 'Customers are not told and need do nothing. A phone with the shop open picks the new ' +
                  'build up by itself: on the next page the customer opens, or when they come back to the ' +
                  'shop after ten minutes or more away. Never during checkout, on an account, order or ' +
                  'payment page, or while they are typing. Anyone opening the shop afresh gets the new ' +
                  'build straight away. (Build 99 showed “A new version is ready · Refresh”; it is gone.)',
            fields: []
          },
          {
            title: 'The Shop Desk',
            note: 'The admin’s own app is separate, and unchanged by this switch. It is called Shop Desk ' +
                  'on the home screen, opens Live chats, and reaches only the admin page, which asks for a ' +
                  'staff sign-in. The customer app never links to the admin.',
            fields: []
          },
          {
            title: 'A Shop Desk installed before build 99',
            note: 'Before build 99 the admin’s app was called Vaultique and reached the whole site. A phone ' +
                  'that still has that copy shows it as Vaultique, opens the admin from it, and is not offered ' +
                  'the customer app, because Chrome counts the shop as already installed there. Customers’ ' +
                  'phones without the admin are not affected. Chrome may update that copy by itself on a later ' +
                  'day once it has been opened, and may ask first. To fix it now: remove it from the home ' +
                  'screen (press and hold, then Uninstall or Remove), open vaultiqueboutique.com/admin.html in ' +
                  'Chrome, sign in, and install it again from Chrome’s menu (⋮ › Install app, or Add to Home ' +
                  'screen). It is then called Shop Desk and opens only the admin. Open the shop in a new Chrome ' +
                  'tab on two separate visits and it offers the Vaultique app.',
            fields: []
          }
        ]
      });
    }
  });
})();
