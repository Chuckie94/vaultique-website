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
  version: '1.66.0',
  build: 96,
  builtAt: '2026-12-03T20:30:00Z',
  notes: 'Scale, measured. A load test of the website\'s own code (tests/load, on a stand-in; never the live shop, Supabase, Lenco or Flutterwave): browsing by 1,000, 5,000 and 10,000 visitors at once, 500 checkouts as far as the payment page, 100 orders at the same moment. Fixed from its numbers: the product list now lets Netlify\'s cache answer (a pulse\'s time, one address a minute for opening the shop, made-up parameters ignored), so at 10,000 visitors the platform is read 21 times in 20 seconds instead of 1,303 to 1,971; 300 requests in 10 minutes per connection past the cache; no error or closed-shop answer is kept by Netlify. Behind settings, off until switched on: photos at the size the shop shows them (Netlify\'s image service, after one line in netlify.toml), the second photo only when pointed at, and Analytics counting every 15 seconds past a number of visitors (Settings > General > Busy days). Supabase\'s library brought up to 2.120.0; the older copy an upload leaves in the repository is passed over by the deploy\'s checks and not published. The real limits of the Free plans, measured, in WEBSITE-96-SCALE.md. No SQL.'
};
