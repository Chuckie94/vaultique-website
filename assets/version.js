/* =====================================================================
   Vaultique Boutique Point - build stamp
   ---------------------------------------------------------------------
   THIS FILE IS WRITTEN WHEN THE BUILD IS PACKAGED. Do not delete it.

   AND IT IS WRITTEN BY HAND, because there is no packaging tool in this
   folder that writes it. That is worth saying plainly: the 10 September
   package shipped analytics, chat jobs, Realtime and product pulse while
   this file still said build 31 and "Reviews", so the admin reported the
   wrong build for a week and the deployment history recorded the wrong
   thing going live. Whoever packages a build updates the four values
   below in the same breath. It is the only way the admin can tell you
   what is actually running.

   It is the only way the admin can tell you which build of the website
   is actually live. Without it, Settings > System & Maintenance would
   have to guess, and a version number that is a guess is worse than no
   version number at all.

   Nothing on the customer side of the site loads this file, so it costs
   a visitor nothing. Only admin.html reads it.

     version   the human readable release, bumped per settings section
     build     always goes up, never repeats, one per packaged build
     builtAt   when the zip was made (NOT when it went live - the admin
               records that itself, the first time it sees a new build)
     notes     one line on what changed, shown in the deployment history
   ===================================================================== */
window.VBP_VERSION = {
  version: '1.69.0',
  build: 99,
  builtAt: '2026-12-10T07:48:00Z',
  notes: 'The customer app (App 1), behind Settings > Shop app, off as delivered. Switched on, the shop installs as "Vaultique": its own details (/customer-manifest.webmanifest, made by the same function as the desk\'s, with the shortcuts Shop, Orders and Wishlist), full screen, with a navy launch screen and status bar on iPhones. Returning customers are invited to install it on Android; iPhones get a short guide; Account says whether it is installed. Pages already seen open offline; any other shows the offline page, which opens the page by itself once the connection is back. A new upload is announced as "A new version is ready \u00b7 Refresh", never loaded by itself. The worker keeps only the shop\'s public pages, its files and product pictures, in stores named after each upload, never the account, an order, a payment\'s return or the admin, and empties them all when the switch is turned off. The desk is now "Shop Desk", reaching the admin page only; nothing in the customer app links to the admin, and the admin opened inside it goes back to the shop with a note. Each notification opens its own side only. The live check reads both apps. For a fault in the worker itself, VBP_WORKER = 98 in Netlify publishes build 98\'s worker in its place (RECOVERY.md, case 11). No SQL to run.'
};
