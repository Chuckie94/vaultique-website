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
  version: '1.67.0',
  build: 97,
  builtAt: '2026-12-04T08:49:00Z',
  notes: 'The welcome email, and the checkout agreement. The welcome email is now sent by itself to each new subscriber (the homepage, the tick when opening an account, the account page) within 5.5 seconds; each try is recorded on the subscriber and shown in Admin > Subscribers, and one that could not go is tried again by the product-alerts job (three tries in all, within two days); at most 30 an hour go by themselves; Settings > Newsletter switches it off. Send welcome answers in words within eight seconds and asks before sending again; a goodbye the mail server dropped after taking the email no longer counts as a failure. Each order (WhatsApp, the cart, paid online) keeps the checkout agreement, written once by the website: when the box was ticked (worked out on the website\'s clock), when the order arrived, the IP address and the shop\'s words at that moment; shown in Admin > Orders in Lusaka time, and in the customer\'s data download. PayGate left as it is. One SQL file, supabase-agreement.sql.'
};
