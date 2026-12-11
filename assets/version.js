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
  version: '1.70.0',
  build: 100,
  builtAt: '2026-12-10T13:48:00Z',
  notes: "App 2, the app feel, with the fixes the owner's phone showed in build 99. A new upload is now loaded quietly: customers are never told; the next page they open is loaded whole from the site, or the page they come back to after ten minutes away, and never over an open window, in checkout or while a box is being typed in. Pages still open from build 99 make the new worker wait instead of showing their notice. The install bar no longer squeezes beside a wide chat button: where the room is too narrow it spans the screen above the corner buttons. With Settings > Shop app on, phones and the installed app have tabs at the foot (Home, Shop, Wishlist, Orders and Account); the shop's filters open in a sheet; Back returns to the same place on the page; /orders is the Orders tab; for a guest, and on a shop without accounts, the Account tab is a list of rows (signed in, the portal as before); an order's page shows its timeline (placed, confirmed, paid, on its way or ready, delivered or collected, completed) from what the order already records. The announcement strip has no built-in words: it shows only what Settings > Homepage says, switched on, and nothing otherwise; words saved in the older Site Content tab are shown there to keep or change. supabase-status.sql no longer asks for chat_staff_set_active, which nothing on the website uses. A Shop Desk installed before build 99 covers the whole site and stops the shop offering its own app: Settings > Shop app says how to put it right. No SQL to run."
};
