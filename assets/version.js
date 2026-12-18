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
  version: '1.72.0',
  build: 102,
  builtAt: '2026-12-17T14:35:00Z',
  notes: "Every email the shop sends, the automated ones included, can now be worded in Settings > Emails (the newsletter's own words stay in Settings > Newsletter); with nothing changed, each is word for word what build 101 sent. Download my personal data is now an A4 PDF, arranged in sections, with the full file for other apps one link below it. Passkeys are built and off: once they are switched on in Supabase and then in Settings > Customer Accounts > Passkeys, a customer can sign in with their phone's fingerprint, face or screen lock, and add, rename and remove passkeys in their account (Security and privacy > Passkeys); the email and password work as before. Closing an account now asks the customer to confirm it is them first, with their password (or a passkey, where passkeys are on). No SQL to run."
};
