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
  version: '1.65.0',
  build: 95,
  builtAt: '2026-12-03T15:45:00Z',
  notes: 'Monitoring and alerts. Every scheduled job records each run. A monitor every fifteen minutes checks the jobs, the payment gateways (asked about once an hour; nobody charged), the platform link, email, the backups, errors and slow database requests, and writes down each problem. Admin > Infrastructure Health shows all of it on one page. A critical problem goes by email and to the owner\'s phone at once, and again after the quiet time (six hours); warnings go in one daily summary from 07:00 Lusaka. Alerts start off. /api/health says whether the monitor is on time, for an outside monitor (UptimeRobot, three monitors). Nothing changes the live shop by itself. D12: Supabase\'s newer keys (publishable, secret) work beside the legacy pair, with Check Supabase\'s keys. D13: Flutterwave\'s notices with the wrong secret hash limited to 30 in 10 minutes per connection. Fixed: the backup workflow GitHub had refused since build 92 (no backup ran), and two Leaflet files that Git on Windows changed on upload (build 94\'s deploy stopped). One SQL file: supabase-monitor.sql. Holds builds 94 to 84. Sent again the same day: a test\'s example key, which stopped the upload at GitHub, replaced; every file now checked for a key in a real one\'s shape.'
};
