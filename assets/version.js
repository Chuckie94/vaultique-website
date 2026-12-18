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
  version: '1.74.0',
  build: 104,
  builtAt: '2026-12-18T08:24:00Z',
  notes: "Each step of a delivery is now told to the customer: within fifteen minutes of each step added in Admin > Orders, by email and, when they ask for it in Account > Notifications, on their phone; never twice for one step. On its way, the delivery details, the reminder and delivered are the emails they always were, now steps of the same list. What happened to each message is kept and shown on the order (Told to the customer). Customers choose every step by email or only the main ones, and which phones are told. Each step's email, its phone title and line, and the steps' names are in Settings > Emails; each step can be switched off, and all phone messages at once. Run supabase-tracking-messages.sql once; until then everything works as in build 103."
};
