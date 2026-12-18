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
  version: '1.73.0',
  build: 103,
  builtAt: '2026-12-18T02:38:00Z',
  notes: "Each delivery order now keeps its tracking history: every step (the courier and tracking number, dispatched, at the hub, out for delivery, could not deliver, a problem, delivered, an update), each kept as it was written, with a correction recorded beside the step it corrects. In Admin > Orders, staff with Orders ticked add each step with Add a tracking step; Dispatched and Delivered move the order as the till's buttons do, once it has been rung up; a step saying the courier could not deliver it, or a problem, holds the order (no reminder, and not marked delivered by itself) until a later step. An order can go in more than one parcel. The customer's order page and the order's private link show the history in place of the short updates, never who in the team wrote a step. Run supabase-tracking.sql once; until then everything works as in build 102."
};
