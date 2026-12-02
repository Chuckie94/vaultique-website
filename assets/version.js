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
  version: '1.63.0',
  build: 93,
  builtAt: '2026-12-02T17:13:00Z',
  notes: 'Staff accounts and leaving the list. Every sign-in to a staff account written down (the kind of device, the network, the country); a new device or country, or five wrong passwords for one account, emailed to the owner. Sign out everywhere for any member of staff, and for your own other devices, refused by the database at once. Two factor for everybody, a switch (D9), off. Turning your own two factor off asks your password; Log out signs out this device only. Coming off the newsletter in one press: /unsubscribe without signing in, a one-press link and the mail clients\' own Unsubscribe button in every email that is not about an order, product alerts stopped from the email, and how each person left shown in Subscribers. One SQL file: supabase-accounts.sql. Holds builds 92 to 84.'
};
