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
  version: '1.71.0',
  build: 101,
  builtAt: '2026-12-11T03:01:00Z',
  notes: "One size or colour sold no longer shows the whole piece as sold out. A payment made in Test mode holds nothing: the till never rings up a test, so each test payment held its size and colour for seven days and the next customer to pay for it was told it had just sold out; test orders from before this build hold nothing either. A Live payment still holds exactly its own size and colour until the till rings it up, and an order with no mode written is still held. Every refusal at the checkout names the size and colour. A piece's page and quick view say which size or colour is sold out and what else is in stock; a card says Size Sold Out or Colour Sold Out; Sold out alone only once every size and colour is gone. The cart and the payment's summary name each piece's size and colour. A piece entered twice in the same size and colour opens the one still on the shelf. No SQL to run."
};
