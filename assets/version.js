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
  version: '1.64.0',
  build: 94,
  builtAt: '2026-12-03T06:00:00Z',
  notes: 'Limits, headers and the proof of privacy. A limit on every open door, in the database\'s own counter: the visit record and "here now" (per connection), the payment status page, the places lists, the security policy\'s reports, unsigned calls to Lenco\'s webhook, the staff sign-in guard, and each scheduled job at most once in its gap. The security policy\'s reports kept seven days and shown in Settings > Security, with the week\'s verdict; after a clean week one Netlify setting (CSP_ENFORCE) enforces the whole policy, and deleting it goes back. HSTS checked for length and for the browsers\' preload list (HSTS_PRELOAD, optional). The privacy proof: six people, every table, every way; six findings closed. The security review, item by item (SECURITY-REVIEW.md), four faults mended. Dependabot proposes updates, tested, never merged by itself. KEYS.md: how to change each key. One SQL file: supabase-limits.sql. Holds builds 93 to 84.'
};
