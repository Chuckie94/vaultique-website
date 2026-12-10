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
  version: '1.68.0',
  build: 98,
  builtAt: '2026-12-10T02:14:00Z',
  notes: 'The review\'s fixes, and the customer portal\'s greeting and fit. The portal says "Welcome" on an account\'s first visit, for the whole of that visit, and "Welcome back" after it, with the customer\'s first name; the account keeps the time of its first visit (portal_since), so devices agree. From 1,024 pixels wide the dashboard uses the site\'s width, the figures beside the greeting and the three groups side by side, the lists in two columns. Each backup copy records the live-update list, the picture-storage rules and pg_net, and the restore check puts them back and compares; supabase-status.sql (it only reads) says what the database has, file by file, and each copy asks it, shown in Infrastructure Health. CALLERS.md lists who may call each of the 39 functions; the deploy stops if one is missing or no longer checks its caller as listed. Node 22 named in netlify.toml (the version already in use), in the deploy log and in Infrastructure Health. Measured, nothing changed: the shop on a slowed phone, the town lists\' first answer. No SQL to run.'
};
