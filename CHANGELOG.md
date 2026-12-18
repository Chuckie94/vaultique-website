# Vaultique Boutique Point website: what each build changed

One entry per build, newest first. Each build holds every one before it, so
the newest is the one to upload. Its own notes (the build's `.md` file) and
START-HERE.txt say what to do; `assets/version.js` says which build is live,
and GitHub tags every build that passes its checks (`website-84`, …).

Builds before 84 are described in their own notes and in the `notes` line of
`assets/version.js` as each was released.

## Build 104 · 1.74.0 · Each step told to the customer, by email and on their phone

The owner: "Start build 104", and before it: "Why do you need to write the
plan for me? Just plan and build, let me know if there's any concern". So
the plan's next build (PLAN-CUSTOMER-APP-7, §8, build 104) was planned and
built as it stood, and the concerns are in the build's notes.

- **Each step is told** (`netlify/functions/_order-messages.js`, new; run
  by `order-progress.js` every fifteen minutes): each step written in an
  order's tracking history (at the courier's hub, out for delivery, could
  not deliver it, a problem, delivered, a short update, a correction,
  another parcel's courier or handing over) is emailed to the customer and,
  when they asked for it, sent to their phones. The emails the website
  always sent (on its way, the delivery details, the reminder, delivered or
  collected) are now steps of the same record and go to the phone too; a
  step those emails already tell (the first parcel's courier, handed to
  the courier with the order, delivered as the order was marked) is not
  told again.
- **Never twice; each outcome kept** (`supabase-tracking-messages.sql`,
  new; table `order_messages`, one row for each step and channel, unique):
  the row is claimed before anything is sent (`order_message_claim`), so a
  second run, or two at once, never sends it again; an interrupted send is
  never repeated. An email that does not go is tried again each run for
  two days, as the emails always were; a phone message up to three times,
  and only when no phone's service took it or the phones could not be
  read. Each row says sent, not sent yet, or not sent and why (switched
  off, the customer's choice, corrected before it was told, the order had
  moved on, the shop's email not set up, no phone reached).
- **Only steps written after the file is run** are told; a step more than
  two days old, copied from before the history began, or on a cancelled
  order, never. A correction is told only where the step it corrects was.
  When the record cannot be read, no customer email goes that run (the
  marking of delivered orders, refunds, requests and instructions go on);
  before the file, the website sends exactly what build 103 sent.
- **The customer chooses** (Account > Notifications, "Order updates";
  `assets/account.js`, `styles.css`): every step by email, or only the main
  ones (not at the hub, out for delivery or short updates); "Tell me on
  this phone", with the shop's notification key (the chat's, Live Chats >
  Notify me here), each phone named as people know it ("Chrome on
  Android"), listed, stopped one at a time or all at once; on an iPhone,
  how to add the shop to the Home Screen first. Signing out of a browser
  forgets it for that account's orders; signing out everywhere, every
  phone. Four doors, for the signed-in customer only (`order_updates_mine`,
  `_emails`, `_device_on`, `_device_off`); the phones (`order_push`, ten at
  most each) and the choice (`order_update_prefs`) are read by nobody else
  but the website's server. A customer without an account is emailed every
  step.
- **In the shop's words** (Settings > Emails; `assets/admin/emails.js`,
  `settings/emails.js`, `_emails.js`): nine new emails for the steps, each
  with its phone title and line (sixty and 180 characters, one line each,
  checked like the emails' words), each can be switched off; the emails of
  on its way, the details, the reminder, delivered (by the shop or by
  itself) and collected gain their phone words too (they cannot be
  switched off). The steps' names as customers
  read them, used by the emails, the phone messages and the order's page
  (`progress.js`, read by `app.js`), and one switch for every phone message
  about orders. Empty boxes keep the original words.
- **Admin > Orders** (`assets/admin/shell.js`, `admin.css`): under each
  delivery order's history, "Told to the customer": each step, its email
  and its phone message, sent (to how many phones) or why not, newest
  first.
- **The phone message** (`chat-push.js`, `sw.js` unchanged): sent the way
  the chat's are, to the phones' own services only (Google, Mozilla,
  Apple, Microsoft); a phone that has gone is dropped; pressing it opens
  the order (its private link, or the account's order page).
- **The personal data** (`account-portal.js`, `account.js`): their choice,
  their phones (by name, when turned on and last reached; never the
  address or keys that reach them) and what was sent about each order, in
  the data file and its A4 document ("Order updates", and "Messages to
  you" under each order).
- `tests/feed-refresh.browser.cjs` waits for the next minute when it would
  open its two tabs in the last ten seconds of one, as build 103's notes
  promised.
- Infrastructure Health lists the new file (`health.js`);
  `supabase-status.sql` reports it (48 files); `netlify.toml` hides it.
- Tests: `tests/tracking-messages.sql` (51; a new chain in
  `tools/sql-tests.sh`, the file run twice, the moment the messages began
  kept by the second run), `order-messages.test.cjs` (82: the claim, two
  runs at once, the choices, the switches, in doubt not sent, a phone
  message encrypted and read back as a phone would) and
  `order-messages.browser.cjs` (37), new. Changed: `emails.test.cjs` (40
  to 52), `emails-settings.browser.cjs` (44 to 58), `account-portal.test.cjs`
  (44 to 54), `data-pdf.test.cjs` (51 to 58), `health.test.cjs` (64 to 66),
  `tracking.test.cjs` (28 to 29), the privacy proof (the three tables and
  the four functions: 142 functions, 390 lines),
  `tools/db-check.sh`, `security-scan` (two pieces of an address
  reviewed), `status-file`, `backup-cycle` and `status-report` (the
  report's 48 files; 47 as db-check runs them). 25 drills, each caught (at
  first 21 of 24: the three tests that missed one were made to see it, and
  a 25th drill added). One SQL file to run
  (`supabase-tracking-messages.sql`); nothing to set in Netlify.

## Build 103 · 1.73.0 · Each order's tracking history, and the staff side

The owner: "Why do you need to write the plan for me? Just plan and build,
let me know if there's any concern". So the plan's next build
(PLAN-CUSTOMER-APP-6, §8, build 103) was planned and built as it stood, and
the concerns are in the build's notes.

- **Each delivery order keeps its tracking history** (`supabase-tracking.sql`,
  new; table `order_tracking`): every step, with when it happened and when it
  was written; its parcel (1 to 9: an order sent in one parcel is parcel 1,
  as every order before); what it was (the courier, dispatched, at the hub,
  out for delivery, could not deliver, a problem, delivered, an update, a
  correction); the shop's words; the courier, tracking number and link
  (https only); and where it came from (staff, the till, the website, a
  courier) with that place's own id for it, so the same step is never kept
  twice. Kept as written: no change and no removal (but with the order
  itself, or by the database's owner in Supabase's SQL Editor); a mistake
  is put right by a correction, shown beside the step it corrects. The courier details and short updates orders already have are
  copied in once, marked as kept before the history began; what the till's
  door and the older courier box write is copied in as they write it.
- **Who reads and writes it.** Staff with Orders ticked read every order's
  history; a customer only their own orders' (`order_tracking_mine`); a
  visitor one order's, through its private link with its own key
  (`order_tracking_link`); never who in the team wrote a step. Staff add
  steps through `order_tracking_admin` (Orders ticked, and the second step
  at sign-in); the website's server through `order_tracking_add`, for build
  105's couriers (nothing calls it yet).
- **The order moves as the till moves it.** Dispatched moves an order that
  is Preparing to On its way, with the till's usual days counted from now (7;
  two extensions of 3; a reminder 2 days before); Delivered marks it
  delivered by the shop once every parcel's newest step says delivered; both
  only once it has been rung up at the till. Each step also writes a line in
  the order's short updates (the newest 20), naming the step it copies, so
  the till and older pages read it. Collection orders never take courier
  steps.
- **A step can hold the order** (`orders.tracking_hold_at`): could not
  deliver, or a problem. No reminder goes, and the 15-minute check does not
  mark it delivered by itself, until a later step; when the hold lifts after
  the day has passed, the customer has the order's extra days again from
  then. `order-progress.js` leaves held orders out, its write asks the
  database again, and the database refuses that write while the order is
  held. Before the SQL, it reads as build 102 did.
- **Admin › Orders** (`assets/admin/shell.js`, `admin.css`): each delivery
  order has its tracking box: the courier line (a link only when it is an
  https page), the hold, the history (the newest six, then *Show all*), who
  wrote each step, *Correct* beside each, and **Add a tracking step**: the
  step, the parcel, when, the courier details (filled in from the parcel)
  and the shop's words. A second press keeps it once (the page's own id for
  it); the card is read again and says what happened ("On its way: the
  customer is emailed within 15 minutes.", "Marked delivered by the shop.",
  "It stays On its way until every parcel's newest step is Delivered.").
  Before the SQL, the box is build 102's courier box. Fixed in passing: a
  filter changed while the list was still loading was lost; and the older
  courier box made a link of the order's tracking link without asking
  whether it was an https page (the database already refused any other).
- **The customer's timeline reads the history** (`assets/progress.js`,
  `assets/account.js`, `assets/app.js`, `styles.css`): the order page and the
  private link show the history in place of the short updates, newest
  first, the two matched so that no step shows twice; a corrected step
  struck through, "(corrected)"; a step from the courier marked so; a second
  parcel's own tracking link; more than five steps, *Show all*. Before the
  SQL, or with no step yet, the short updates as before.
- **The personal data** (`account-portal.js`, `account.js`): each order's
  tracking steps in the data file and its A4 document, with what was
  corrected; never who in the team wrote them, nor any id.
- Infrastructure Health lists the new file (`health.js`);
  `supabase-status.sql` reports it (47 files); the hardening keeps the
  private link's function open to visitors and nothing else of the history;
  `netlify.toml` hides the file.
- Tests: `tests/tracking.sql` (95; a new chain in `tools/sql-tests.sh`: 28
  chains, 1,011 checks), `tracking.test.cjs` (28) and `tracking.browser.cjs`
  (43), new. Changed: `order-progress.test.cjs` (56 to 63; its stand-in now
  answers only the columns asked for, as Supabase does),
  `account-portal.test.cjs` (40 to 44), `data-pdf.test.cjs` (48 to 51),
  `health.test.cjs` (62 to 64), `tests/after-the-hardening.sql` (114 to
  123), `tools/db-check.sh` (step 14, and the private link asked straight
  after the hardening), the privacy proof (`order_tracking` and its three
  functions; 29 checks), `status-file`, `security-scan` (two pieces of an
  address reviewed), `backup-cycle` and `status-report` (47 files). 42
  drills, each caught. One SQL file to run (`supabase-tracking.sql`);
  nothing to set in Netlify.

## Build 102 · 1.72.0 · Every message in the shop's words; the personal data on A4; passkeys, built and off

The owner: "check and continue with build 102. In the same build, check the
customer details download, it's mediocre. Let the download be on an a4 paper
and properly arranged. Also, add sections to edit newsletter or any other
email/messages in settings", and "All, even automated ones should be
editable".

- **Every email in the shop's words** (`assets/admin/emails.js`, new: the
  54 emails, each with its original words, what it fills in and where its
  words are kept; `netlify/functions/_emails.js`, new: the functions' side,
  reading `site_settings` key `emails`, and `newsletter` for two). 52 are in
  **Settings › Emails** (`assets/admin/settings/emails.js`, new), each folded
  under its name with a subject box, a words box, the `{words}` it fills in,
  a preview made by the code that sends it, and *Send me a test of this one*
  (`send-email` kind `template`: staff allowed Settings, an email on the
  list, made-up details, `[TEST]`, ten an hour). The newsletter itself
  (Subscribers › Email all, `shell.js`) and asking somebody back are in
  **Settings › Newsletter**. An empty box is the original words; `[[ … ]]`
  is left out when what it holds is empty; a subject is always one line;
  words that do not check out send the original. Never editable: a TEST
  payment's emails and `[TEST]`, `[CHECK STOCK]`, the late payment's
  warning, the one-press stop link, who each goes to and when. Every
  sender reads its words from the list: `order-progress`, `_pay`,
  `product-alerts`, `account-signup`, `newsletter`, `rewards`, `_risk`,
  `_staff`, `_monitor`, `monitor`, `monitor-test`, `after-restore`,
  `send-email`; `netlify.toml` carries `assets/admin/emails.js` to them;
  `pay-status` says `emails: true` for `tools/live-check.cjs`. With nothing
  written, all 138 recorded cases are build 101's, letter for letter
  (`emails-same.test.cjs`, recorded from build 101's own code).
- **The chat's own messages** (`assets/admin/settings/chat.js`,
  `assets/chat.js`, `netlify/functions/chat-push.js`, `WORDS`): the offer of
  a notification, the customer's notification when the shop replies, the
  note by the chat button, and the team's three notifications (a customer
  writes, passed to you, mentioned), with `{who}` and `{author}`; an empty
  box, or a `{word}` that cannot be filled, says the original words.
- **A fold with a mistake in it is opened on Save** (`settings-ui.js`), as
  its comment had always said.
- **Download my personal data is an A4 PDF** (`assets/account.js`,
  `dataPages`, `dataPdf`): made on the device; the shop's band, the
  contents with page numbers, thirteen sections, tables with figures on
  their columns' right edges, every page numbered, "(continued)"; times in
  the shop's zone; letters the standard fonts lack printed as "?" and said
  so. *The same as a data file (JSON)* under it. Passkeys (name, added,
  last used) are in both, where passkeys are on.
- **Passkeys, built and switched off** (`assets/account.js`, the passkeys
  block; `assets/app.js`, `passkeys: false`, `passkeyDomain`, and
  `hooks.checkClient`; Settings › Customer Accounts › Passkeys). Supabase's
  own (`signInWithPasskey`, `registerPasskey`, `passkey.list/update/delete`
  in supabase-js 2.120.0). *Continue with passkey* on the sign-in; the
  account's Passkeys page (Security and privacy) to add (named for the
  device), rename (60 characters, one line,
  no invisible marks) and remove; the last one removable with the password
  only; the password changeable by passkey. Offered only on the address set
  (`vaultiqueboutique.com`), never on a preview. Every failure in the
  customer's words (unsupported, cancelled, expired, duplicate, another
  account's, switched off in Supabase, too many tries, no connection).
- **A fresh check** before adding or removing a passkey, changing the
  password by passkey, and closing the account: a sign-in of its own on a
  second client that is never saved (`checkClient`), by passkey or
  password; another account's stops the action and is signed out.
- **Closing an account asks who it is, on the server too**
  (`account-delete.js`): the check's token (`fresh`) is asked of Supabase,
  must be the same login and signed in within ten minutes (`amr`); without
  one, nothing is removed and an old page is told to reload. Passkeys on or
  off.
- Tests: `emails.test.cjs` (40), `emails-same.test.cjs` (3, over 138
  cases), `emails-settings.browser.cjs` (44), `data-pdf.test.cjs` (48) and
  `passkeys.browser.cjs` (65, a real exchange with Chromium's test
  authenticator against a stand-in that checks the signatures), new.
  Changed: `account-delete.test.cjs` (16 to 32), `order-progress.browser.cjs`
  (33 to 34), `portal.browser.cjs` (68 to 70), `chat-push.test.cjs` (29 to
  42), `chat-settings.browser.cjs` (24 to 36), `chat-notify.browser.cjs` (18
  to 21), `payments.test.cjs` (69 to 70), `build-site.test.cjs` (97 to 98;
  74 addresses fingerprinted); `optout.test.cjs` and `monitor.test.cjs` wait
  for the words. No SQL; nothing to set in Netlify; nothing changed in
  Supabase.

## Build 101 · 1.71.0 · One size sold is not the piece sold; a payment made in Test mode holds nothing

The owner, testing Lenco's sandbox: "if one product was listed with
different sizes and colors, selling one would prompt sold out. This is
wrong, products should be sold out when they're completely done".

- **A payment made in Test mode holds nothing** (`netlify/functions/_pay.js`,
  `heldPieces`). Since build 77 a paid online order holds its pieces for up
  to seven days, until the till rings it up, so that nobody pays for a piece
  already paid for. The till never rings up a Test-mode order (build 85), so
  a test payment held its piece for the whole seven days, and the next
  person to pay for it was told it had just sold out. A card's Buy and Add
  to cart take the first size and colour on the shelf, the one a test had
  bought. An order marked Test (`pay_mode`, written by `pay-start.js` from
  the shop's own setting, and settable by the payment service only) now
  holds nothing. A Live one holds what it held before; an order with no
  mode written down is held, as before.
- **The checkout names the size and colour** (`_pay.js`, `variationNamer`):
  "Kitenge Wrap Dress (Black, size S) has just sold out", "Only 1 of
  Kitenge Wrap Dress (Red, size L) is available". The colour where the
  piece's colours differ, the size where its sizes do; a size written
  "Size 6" is not made "size Size 6"; the pieces of another category or
  name are not counted. The name kept on the order is unchanged.
- **The shop's words** (`assets/app.js`, `soldOutText`, `cardOutText`): a
  product page on a sold-out size or colour says "Sold out in Black, size
  L. Other sizes and colours are in stock.", naming only what is on the
  shelf ("Other sizes", "Other colours", or both); the quick view the
  same; "Currently sold out" and "Sold out" only when every variation is.
  A card showing a sold-out variation (a size or colour filtered for, or
  one on the wishlist) says "Size Sold Out", "Colour Sold Out" or, where
  the same size and colour was entered twice and the other is on the
  shelf, "Another In Stock"; "Sold Out" only when every variation is.
- **The same size and colour entered twice** (two consignors' identical
  belts): a link to the sold one opens the other (`inStockSibling`), and
  choosing that size and colour opens the one on the shelf (`pickSibling`).
- **The cart and the payment's summary say which one**: the colour and
  size under the name ("Red, size M"), in what a screen reader says of the
  cart's buttons, and on the summary's lines ("Kitenge Wrap Dress (Black,
  size S) × 1"). `.cart-var` in `assets/styles.css`.
- Tests: `variant-sold-out.test.cjs` (18 checks) and
  `variant-sold-out.browser.cjs` (32), new. `payments-77.test.cjs` changed:
  its hold is now tried with a Live-mode payment, and three checks were
  added (45 to 48). No SQL; nothing to set in Netlify.

## Build 100 · 1.70.0 · App 2, the app's feel; a new version without a word; the strip in the shop's own words

- **A new upload, without a word** (`sw.js`, `assets/shop-app.js`). Build
  99's *A new version is ready · Refresh* is gone. The worker takes over at
  once only when every shop page open answers that it updates quietly
  (`vbp-quiet?`, on a port of its own); a page that does not answer within
  three seconds (build 99's, the offline page) is left alone, and the new
  version waits, as browsers make it wait by default. A build 100 page asks
  a waiting version to take over (`vbp-take-over`) as it opens, three
  seconds after it has loaded, and each time it is looked at again. The
  page notes the new version and loads it at the next page the customer
  opens (`VBP_APP.freshLoad`, from `go()` in `assets/app.js`), or when they
  come back after ten minutes away; never over an open window or while a
  box is being typed in, and the return never reloads an account, order,
  gift or payment page. The admin's windows are not asked. Build 99's
  `skip-waiting` message still works, for its Refresh button.
- **The install offer on a narrow phone** (`assets/shop-app.js`,
  `assets/styles.css`): where the room beside the corner's buttons (Live
  chat, WhatsApp) would leave its words under 200 pixels wide, the bar
  spans the screen just above them, with its button on a line of its own
  (`.vs-lift`); above the app's tabs where there are tabs.
- **Settings › Shop app** (`assets/admin/settings/shop-app.js`): two notes,
  *When you upload a new build*, and *A Shop Desk installed before build
  99* (why such a phone shows the admin as Vaultique and is not offered the
  customer app, and how to put it right).
- **The app's tabs** (`index.html` `#appTabs`, `assets/app.js`,
  `assets/styles.css`): Home, Shop, Wishlist, Orders and Account at the
  foot, with Settings › Shop app on (`html.vbp-app-on`: `assets/app-window.js`
  as the page opens, `assets/shop-app.js` once the switch is read), on a
  phone (up to 760 pixels wide) or in the installed app on a touch screen;
  never on a computer's screen and never with the switch off. 58 pixels
  tall; hidden while a box is being typed in (not for a list or a date);
  the open tab marked by `aria-current`, heavier words, a gold dot and a
  gold icon; the Wishlist tab follows Settings › Shopping. What floats at
  the foot of the screen is lifted clear of them (`--vbp-foot`).
- **`/orders`, the Orders tab** (`route_` in `assets/app.js`,
  `renderOrdersTab` in `assets/account.js`): signed in, the account's own
  Orders page; a guest, how to open an order from the link in its emails,
  and *Sign in to see all your orders*; a shop without accounts, the
  first of those. Drawn again once the sign-in is known
  (`renderOrdersAgain`). Not indexed, titled *Your orders*
  (`assets/seo.js`); the app's Orders shortcut opens it (`manifest.js`,
  `customer-manifest.webmanifest`, until now `/account/orders`); never kept
  offline (`sw.js`).
- **The Account tab** (`appRows`, `renderAppAccount` in `assets/account.js`):
  a guest has signing in, then *Help and chat* and the app's line as rows;
  a shop without accounts has a screen of its own, *Your orders* and *Help
  and chat*; signed in, the customer portal as before.
- **Filters in a sheet** (`index.html` `#refineBtn`, `#refineSheet`;
  `assets/app.js`): in the app on a phone the toolbar's filters and sort
  are one button, *Filter and sort*, which moves those same controls into
  a sheet from the foot of the screen and back. The number of filters
  chosen is on the button; the keyboard starts on Close and stays inside;
  Done, Close, Escape, a tap above it and Back close it, and the keyboard
  goes back to the button.
- **Each page keeps its place** (`assets/app.js`): Back and Forward return
  to where the page was left (`history.state.vbpY`), and so does a reload
  (`sessionStorage` `vbp_place`: the address and how far down, read once,
  and only for a reload, Back or Forward); a new page starts at the top.
  Never for an order, the account, the Orders tab or a gift list. With the
  switch off, the browser's own scrolling, as before.
- **Fades** (`assets/styles.css`): in the app the page's own fade takes
  0.22 seconds (the website keeps 0.45), also between two tabs drawn on
  one view; none at all with reduce motion; the app scrolls at once.
- **The order timeline** (`timeline`, `timelineSteps` and `fromLink` in
  `assets/progress.js`; `assets/account.js`; `assets/app.js`): on the
  account's order page and behind an order's private link, each step the
  order has passed with its date, the one reached marked *Now*, and what is
  to come plainly so: placed, confirmed, paid (when paid, or paying
  online), on its way or ready to collect, delivered or collected, and
  completed only once the shop has completed it; a cancelled order, placed
  then cancelled. It takes the place of build 86's rail of five steps and
  build 78's list of steps. Confirmed is the earlier of paid and being
  prepared.
- **The announcement strip** (`index.html`, `assets/app.js`,
  `assets/admin/settings/homepage.js`): no words of its own (build 99's
  *Nationwide delivery where possible · Shop & buy on WhatsApp* is out of
  `index.html`). It shows what Settings › Homepage › Announcement bar says,
  switched on, and nothing otherwise; a shop that never saved that section
  keeps the strip its old Site Content tab held, shown in the section to
  change or switch off. The section starts off and empty. The strip last
  shown is remembered (`localStorage` `vbp_announce`), put up at once on
  the next visit and taken down at once if the settings say otherwise.
- **`supabase-status.sql`** no longer asks for `chat_staff_set_active`.
  Every copy of `supabase-chat-phase6.sql` from website 88 on makes it,
  nothing on the website calls it (staff are switched on and off with
  `user_set_active`), and a shop that ran an older copy was told PART
  MISSING and sent to run that file again, which refuses once
  `supabase-hardening.sql` has run. Such a shop's report now says all 45
  present.
- Tests: `app-feel.test.cjs` (187) and `app-feel.browser.cjs` (83), new;
  `customer-app.test.cjs` (240), `customer-app.browser.cjs` (114, with
  `tests/shop-app-build99.js`, build 99's page script byte for byte),
  `pwa-icons.cjs`, `portal.browser.cjs`, `order-progress.browser.cjs` and
  `status-report.js` changed, each change named in
  WEBSITE-100-APP-FEEL.md, section 9. SECURITY-REVIEW.md, item 15. No SQL
  file to run.

## Build 99 · 1.69.0 · the customer app, Vaultique (App 1)

- **Settings › Shop app** (`assets/admin/settings/shop-app.js`, new; the
  row `app` in `site_settings`, no SQL): *Let the shop install as an app*,
  off as delivered, and *Invite customers to install it*, on. Recorded in
  the activity record as *Settings · Shop app*. The shop treats anything
  but a saved "on" as off.
- **The customer app's details** (`netlify/functions/manifest.js`, the
  same function as the desk's; fallback `customer-manifest.webmanifest`,
  new): id, start and scope `/`, standalone, the shop's colour, name and
  icons, shortcuts Shop (`/shop`), Orders (`/account/orders`) and
  Wishlist (`/wishlist`), nothing naming the admin. `netlify.toml` sends
  `/customer-manifest.webmanifest` to the function (`?app=shop`); the
  function also recognises the path. Both apps now read the shop's name
  from `businessName`, which Settings › General saves (it asked for
  `shopName`, which nothing saves), then `shopName`.
- **The Shop Desk** (`manifest.js`, `manifest.webmanifest`, `admin.html`):
  short name *Shop Desk*, scope `/admin.html`, id `/admin.html` written out
  (what browsers worked out before, so installs keep their identity);
  `apple-mobile-web-app-title` *Shop Desk*.
- **Which window this is** (`assets/app-window.js`, new, in the `<head>` of
  both pages): while the switch is on (remembered as `localStorage`
  `vbp_app`) the shop gets the manifest link, Apple's home-screen tags,
  twelve launch pictures (`images/launch/`, new) and `viewport-fit=cover`;
  never with the switch off, not even before it is read. Each installed
  window remembers in `sessionStorage` `vbp_window` whether it began as
  the shop or the desk; the admin in a window that began as the shop goes
  back to `/` with a note.
- **The customer app in the page** (`assets/shop-app.js`, new): reads the
  switch on every visit, registers `sw.js` and tells it the switch; the
  install offer after a second visit or an order, never in checkout, the
  account, an order or a payment, not again once dismissed; the iPhone
  guide, never inside Facebook's or Instagram's browser; Account's line
  (`accountLine()`, with an empty place until the switch is read); *A new
  version is ready · Refresh*, never a reload; turning off empties the
  stores from the page as well. Styles: `assets/styles.css`, "Build 99 ·
  the customer app" (safe areas, the navy strip, the sheet).
- **The worker** (`sw.js`): offline copies only while the switch is on,
  in stores named by the build's version (`vbp-files-…`, `vbp-pages-…`;
  pictures in `vbp-pictures-1`; the switch in `vbp-switch`). Pages from
  the network, the copy offline only; fingerprinted files kept once their
  SHA-256 matches; the product list and pictures (the shop's own project,
  product buckets, no cookies, at most 100) the network first. Never the
  admin, the account, an order's link, a gift list, a payment's return,
  functions, Supabase, a signed-in request, `no-store` or `private`, chat
  photos. Every write through `whileOn()`, and switching off waits for
  writes under way before emptying the stores. Notifications carry a type
  (`chat`, `mention`, `monitor`: the admin; `chat-reply`, `shipment-…`:
  the shop's pages), each destination checked against its side's list.
  `tools/build-site.cjs` writes the version (`const BUILD`), worked out
  from the shop side's published files, and the deploy log says it.
- **The way back** (`tools/build-site.cjs`, RECOVERY.md case 11, SETUP.md):
  the switch off; or Netlify's `VBP_WORKER` = `98`, which publishes build
  98's worker (`tests/sw-build98.js`, only if its SHA-256 is build 98's,
  otherwise the deploy stops) in place of `sw.js`, with a `!` line in every
  deploy's log until it is deleted. The checks still test the folder's
  own `sw.js`, so putting build 98's file there by hand would stop the
  deploy; this is the way to do it.
- **`offline.html`** and `assets/offline.js` (new): *You are offline*,
  *Try again*, and the page asked for opens by itself once the connection
  is back. `X-Robots-Tag: noindex`.
- `netlify/functions/chat-push.js` and the monitor mark each notification's
  type. `assets/account.js` shows the app's line above *Signed in as*.
- **`tools/live-check.cjs`, section 11** (new): both apps' details, the
  worker's version, the offline page, and whether the switch is on.
- Tests: `customer-app.test.cjs` (239), `customer-app.browser.cjs` (96),
  `live-check-apps.test.cjs` (14), new; more in `pwa-icons.cjs`,
  `build-site.test.cjs`, `chat-push.test.cjs`, `monitor.test.cjs` and
  `portal.browser.cjs`; changed checks named in
  WEBSITE-99-CUSTOMER-APP.md, section 12. SECURITY-REVIEW.md, item 14.
  No SQL file to run.

## Build 98 · 1.68.0 · the review's fixes, and the portal's greeting and fit

- **The portal's greeting** (`assets/account.js`): "Welcome back" only to
  an account that has been to the portal before; "Welcome" for the whole
  of the first visit (the tab remembers it, `sessionStorage`
  `vbp_portal_first_<id>`, forgotten on signing out), with the line "Your
  account is ready: …". The account keeps the time of its first visit in
  its Supabase details (`user_metadata.portal_since`, set once through
  `auth.updateUser`), so devices agree. An account without it that was
  confirmed (or made) more than a day ago has signed in before, and is
  greeted as returning. The first name from the profile or the name given
  at sign-up, left out past 24 characters. The data download includes
  `first_portal_visit_at` (`account-portal.js`).
- **The portal on a computer** (`assets/styles.css`, "BUILD 98"): from
  1,024 pixels the dashboard is 1,240 pixels wide, the figures beside the
  greeting and the three groups side by side (`ac-dash`, `pt-cols`); the
  list pages 1,040 with the list in two columns (`ac-wide`); the forms as
  before. The gap under the header 20 pixels instead of 118. The account
  pages' text boxes drawn as the order form's, through `:where()`, 16
  pixels on a phone.
- **A restore brings back everything** (`tools/backup/extras.cjs`, new):
  each copy records, with a query that only reads, the tables in
  Supabase's live-update list (`supabase_realtime`), the picture-storage
  rules (the policies on `storage.objects` and `storage.buckets`) and the
  extensions, pg_net among them. The restore check and
  the drill put them back and compare (`restore.cjs`, step 4; pg_net
  recorded only, since plain PostgreSQL cannot load it); a copy made before
  98 says it carries none and names `supabase-status.sql`. `backup.cjs`
  writes the three and the PostgreSQL versions (Supabase's, the tools',
  the check's) into GitHub's run summary and the copy's record; Admin ›
  Settings › Backups shows them.
- **`supabase-status.sql`** (new; it only reads): each of the 46 SQL files
  present, MISSING or PART MISSING by 129 markers, the newest per file;
  four files contained in an earlier one; under *After a restore* the six
  live-update tables, nine storage rules and pg_net, each with the
  statement that puts it back. Hidden from visitors (`netlify.toml`).
  `tools/backup/status.cjs` asks it with each backup copy; Admin ›
  Infrastructure Health shows the newest copy's answer. `health.js`'s
  list of SQL files gains build 97's `supabase-agreement.sql`.
- **Who may call each function** (`CALLERS.md`, `tools/callers.cjs`, new):
  the 39 functions, eight kinds of caller, the code that checks each.
  `build-site.cjs` step 11 stops the deploy for a function not listed or
  listed twice, a listed check missing from its code, a schedule not as
  listed, or a write in a function listed as writing nothing; the log
  says "Who may call each function: all 39 check their callers as
  CALLERS.md lists."
- **Node** (`netlify.toml`): `[build.environment] NODE_VERSION = "22"`,
  the version Netlify was already using (build 97's deploy log, v22.23.5).
  The deploy log says "Node: v22.… (NODE_VERSION = 22)"; `/api/health`
  gives administrators `node`, and Infrastructure Health shows *Node, for
  the functions*, in red below 18.
- **Measured, nothing changed**: the shop on a slowed phone, and the places
  function's first answer (WEBSITE-98-REVIEW-FIXES.md, section 8). On slow
  4G, photos are 97% of a first visit, 72% less at card size (step Z); the
  hero photo waits behind the product photos on a first visit; a fresh
  start of `places` costs about 0.1 s.
- Tests: `callers.test.cjs` (60, critical), `status-file.test.cjs` (30),
  `status-report.js` (43, `tools/db-check.sh` step 12); more in
  `backup-cycle.js` (four drills), `health.test.cjs`,
  `build-site.test.cjs`, `infra-health.browser.cjs`,
  `backups-admin.browser.cjs`, `account-portal.test.cjs` and
  `portal.browser.cjs`; changed checks
  named in WEBSITE-98-REVIEW-FIXES.md, section 12. No SQL file to run.
- **Two test mistakes mended** (the website was right both times): the
  dates in `infra-health.browser.cjs` and `order-progress.browser.cjs`
  allow "Sept", as British English writes September. Infrastructure
  Health's check of a drill 100 days old, there since build 95, fails on
  every run from 10 December to 8 January, GitHub's included.
  `password-reset.browser.cjs` allows the first-visit save that follows a
  reset link's new password.

## Build 97 · 1.67.0 · the welcome email, and the checkout agreement

- **Why the welcome was not going**: until 97 only Admin › Subscribers'
  **Send welcome** sent it (`send-email.js`, kind `welcome`); joining
  (`newsletter.js`) sent nothing, and the tick when opening an account
  joined through the database directly (`subscribe_email`).
- **The welcome on joining** (`netlify/functions/_welcome.js`, new):
  `newsletter.js` sends it to a new address before answering, within 5.5
  seconds. The homepage box, the account tick (now through `newsletter.js`
  when the service key is set; the old way, without an email, when it is
  not) and the account page (`account-portal.js`) all join that way; an
  address that left the list is still sent a link, never put back. At most
  30 an hour go by themselves (the database's `throttle`, `welcome_auto`);
  past that the try is recorded as `busy`. Settings › Newsletter › *Send it
  by itself when somebody joins* (`welcomeOnJoin`, on as delivered). The
  welcome's words moved from `send-email.js` to `_welcome.js`, unchanged.
- **Recorded and tried again**: `subscribers.welcomed_at`,
  `welcome_tried_at`, `welcome_error` (the website's own reasons only, never
  the mail server's reply) and `welcome_tries`. `product-alerts.js` tries
  again after its own work, up to 10 a run: the reasons `connect`, `slow`,
  `greeting`, `other`, `not-set-up` and `busy`; fewer than 3 tries; 25
  minutes since the last; joined within 48 hours; each taken before it is
  sent. `unconfirmed`, and the reasons a setting must fix, are never tried
  again by themselves.
- **The mail sender's time limit** (`send-email.js`, `sendMail`): `slow`
  when the server had not taken the email in time, `unconfirmed` when it
  took it but did not confirm it. A line dropped after the server accepted
  the email now counts as sent; until 97 it counted as a failure. **Send
  welcome** answers within 8 seconds, in words for each case (the service
  key missing, the list unreadable, not on the list, too slow, may have
  arrived), and asks before sending to somebody who has it already; Admin ›
  Subscribers shows each address's record. The test email in Settings ›
  Notifications also answers within 8 seconds.
- **The checkout agreement on each order** (`netlify/functions/_agreement.js`,
  new; `place-order.js`, `pay-start.js`): `orders.agreed_at`, the website's
  clock when the order arrived; `agreed_click_at`, that less how long before
  sending the box was last ticked, as the page measured it on the device's
  steady clock (left empty when unknown or over a day); `agreed_ip`,
  `x-nf-client-connection-ip`, kept only when it is an IPv4 or IPv6
  address; `agreed_text`, the shop's words from Settings › Shopping at that
  moment, or the standard words, never words sent by the page. Written once,
  before any payment request; a failure to write it never stops an order.
  Admin › Orders shows it in Lusaka time, the words as text; the customer's
  data download includes it. None of it goes to Lenco or Flutterwave.
- **`supabase-agreement.sql`** (new, START-HERE step K2): the four columns on
  `orders`, a check on their shape and a trigger
  (`orders_agreement_guard_t`) that lets only the service key write them,
  once; the four on `subscribers`, a check, a trigger
  (`subscribers_welcome_guard_t`) and an index. It refuses the platform's
  database, one that is not the website's, and a website before the
  hardening, making nothing. The website works before it is run, keeping
  neither record.
- PayGate: nothing built (DPO is not in this phase); its rules are noted in
  plan 16. Flutterwave's and Lenco's own checks did not change.
- Tests: `welcome.test.cjs` (49), `agreement.test.cjs` (37, critical),
  `agreement.sql` (34, `tools/db-check.sh` step 11); more in
  `lenco.test.cjs`, `payments.browser.cjs`, `delivery.browser.cjs`,
  `accounts-admin.browser.cjs` and `newsletter.browser.cjs`; changed checks
  in `newsletter.test.cjs`, `account-portal.test.cjs` and `optout.test.cjs`
  (WEBSITE-97-WELCOME-AND-AGREEMENT.md, section 9). 42 drills, each
  caught.

## Build 96 · 1.66.0 · scale, measured

- **The load test** (`tests/load/`, `node tests/load/run.cjs`, Node 20 or
  newer, nothing to install): the website's real functions against
  stand-ins for both Supabase projects, Lenco, email and Netlify's cache
  (`cdn.cjs`, Netlify's published rules and nothing more). Scenarios:
  browsing by 1,000, 5,000 and 10,000 visitors at once, made-up addresses,
  500 checkouts as far as the payment page, 100 orders at the same moment.
  `guard.cjs` refuses the live shop, a site's main Netlify address,
  Supabase, Lenco and Flutterwave before a request is sent (exit 3).
  `.github/workflows/load.yml`: Actions › Load test, started by hand only.
  k6, the plan's tool, could not be run where the build was made, so the
  runner is plain Node.
- **The product list** (`products.js`): `Netlify-Vary: query=preview|since`
  and `Netlify-CDN-Cache-Control: public, s-maxage=120, durable`; the
  requests the cache cannot answer limited to 300 in 10 minutes per
  connection (`_limits.js`, `products`); the closed shop, the limit, 503
  and both 502s `no-store` in both headers. At 10,000 visitors the
  platform's database was read 21 times in 20 seconds (build 95: 1,303 to
  1,971).
- **The storefront** (`app.js`): opening the shop asks for
  `?since=minute<n>`, one address a minute, without `no-store`; a change
  is fetched as `?since=<the pulse's time>`, so the first tab fills the
  cache for the rest; a Realtime connection opening still asks once past
  the cache, as before.
- **Photos at the size the shop shows them** (Settings › Shopping,
  `photoSizes`, off): a card asks `/.netlify/images?url=…&w=600` for a
  photo in this website's Supabase Storage, and falls back to the
  original whatever Netlify cannot give. `netlify.toml`'s `[images]` line
  names the project (`YOUR-PROJECT-REF` until it is filled in);
  `build-site.cjs` says in the deploy log whether it names the project in
  `config.js`. `build-site.test.cjs` accepts the line as delivered or with
  the project written in, and stops the deploy for a pattern in place of
  the name, dots not escaped or a second address. Tried by writing a
  project into the line on the zip pasted over build 95 and running
  Netlify's build step on it.
- **Second photo only when pointed at** (Settings › Shopping,
  `secondPhotoOnPoint`, off): a card's hover photo is fetched the first
  time a mouse comes over the card; a phone never fetches it.
- **Busy days** (Settings › General, `liveCountAbove`, 0 = never): past
  that many people here now, Admin › Analytics counts every 15 seconds
  instead of listening to Realtime, and goes back below four fifths of
  it; from 20 messages a second it shows the rate Realtime is delivering.
- **supabase-js 2.120.0** (`assets/vendor/supabase-js-2.120.0.js`, npm's
  file byte for byte, sha256 in `assets/vendor/README.txt`), in place of
  2.118.0; `admin.html`, `app.js`, `chat.js` and nine browser tests.
- **An older copy left by an upload**: `build-site.cjs`,
  `dependencies.test.cjs` and the byte-for-byte check in
  `build-site.test.cjs` pass over an older supabase-js or Leaflet copy in
  `assets/vendor` that no page loads (it stays in the repository after a
  paste); the deploy log names it and it is not published. A page that
  loads it, or a build that publishes it, still fails the checks. Tried by
  pasting the zip over build 95 and running Netlify's build step on it.
- No SQL. Nothing of Flutterwave, Lenco, the checkout's functions or the
  orders changed.
- Tests: `products-cache.test.cjs`, `load-guard.test.cjs`,
  `feed-refresh.browser.cjs`, `photo-sizes.browser.cjs`,
  `analytics-busy.browser.cjs`; more in `build-site`, `dependencies` and
  `workflows`. 36 drills, each caught. The measurements and the plans'
  limits: WEBSITE-96-SCALE.md.

## Build 95 · 1.65.0 · monitoring and alerts

- **Each scheduled job records every run** (`_monitor.js`, `recorded()`):
  when, how long, worked or failed and why, through `job_note()` into
  `job_runs` (kept 14 days) and `job_health` (one row a job). The eight:
  the product pulse, the payment check-up, an order's progress, the fraud
  check's watch, the staff sign-in watch, product alerts, the nightly
  tidy-up and the monitor.
- **The monitor** (`netlify/functions/monitor.js`, every fifteen minutes, at
  most once in five): reads the jobs' records, the payment webhooks' record,
  email, the backups, errors and `pg_stat_statements` (`monitor_slow()`,
  placeholders only), asks each gateway that is switched on about once an
  hour (a payment that does not exist, so nobody is charged), and keeps each
  problem in `monitor_alerts` (`monitor_sync()`); problems put right are kept
  90 days. The rules are in `_monitor.js` (SETUP.md, "What raises an
  alert").
- **Alerts**: a critical problem at once, by email and to the owner's phone
  (web push), and again after the quiet time (six hours unless changed);
  warnings in one daily summary from 07:00 Lusaka, only when there is
  something in it (`monitor_sent()`). Off until "Send alerts" is ticked.
  *Send a test alert* (`monitor-test.js`): the owner, or a role with
  Settings, 5 an hour per connection.
- **Admin › Infrastructure Health** (`assets/admin/infra.js`): what is
  wrong now, the website and its database, the gateways (as each reports
  itself, and as the website measured), the platform link, email, the jobs,
  backups and the drill, the last seven days' security counts
  (`monitor_incidents()`), the slowest requests, and the alerts' settings.
  The owner, or a role with Settings.
- **`/api/health`** adds `monitor`: "on time", "late", "not set up" or "not
  known", for an outside monitor (UptimeRobot, three monitors; SETUP.md,
  "The site is down").
- **Nothing changes the live shop by itself**: the monitor reads, and writes
  only its own record. Back: untick "Send alerts", or publish the previous
  deploy.
- **D12, Supabase's newer keys**: the publishable key (in `config.js`) and
  the secret key (`SUPABASE_SECRET_KEY`, in Netlify and GitHub) work beside
  the legacy pair; a newer key is sent on `apikey` only; anything else in
  `SUPABASE_SECRET_KEY` is ignored, and the health check says so; the
  backups choose the same way. *Check Supabase's keys*
  (`supabase-keys.js`): six questions to Supabase with the keys in use, the
  owner or a role with Settings, 6 an hour per connection. KEYS.md, part 3,
  rewritten: the move in nine steps, nothing going down.
- **D13**: Flutterwave's webhook (`pay-webhook.js`): the wrong secret hash
  limited to 30 in 10 minutes per connection (`flw_unsigned`), and past that
  not even counted; with the right hash, never limited. Nothing else of
  Flutterwave changed.
- **The mailer** (`send-email.js`): one `RCPT TO` per address. Several in
  one, as before, are refused by real mail servers, which stopped build 93's
  sign-in alerts whenever the shop has more than one owner.
- **The activity log** no longer writes the preview key (written in full
  since build 76) or the alerts' addresses, only that they changed. The
  settings backup leaves out the monitor's working records (`monitor-state`,
  `mail-health`, `key-check`). RECOVERY.md names `SUPABASE_SECRET_KEY`.
- **What GitHub showed after build 94**:
  `.github/workflows/backup.yml` named its container through the `job`
  context in the job's own settings, which GitHub allows only in steps, so
  GitHub refused the whole file from build 92 on: no backup ran, and each
  push showed a failed run. It is set in each step now.
  `assets/vendor/leaflet-1.9.4/leaflet.css` and `LICENSE.txt` are kept with
  plain line endings: npm gives them with CR LF, Git on Windows converted
  them as it committed, so the copies on GitHub no longer matched their
  sha256, the checks failed there, and Netlify's build step stopped build
  94. The new hash is in `assets/vendor/README.txt`.
- **Sent again the same day.** GitHub's push protection stopped the first
  upload of build 95: `tests/supabase-keys.test.cjs` held the example
  secret key that Supabase's local tool prints for everybody (not the
  shop's key, and nothing reached GitHub). The tests' stand-in keys are
  now put together as they run, and `secure-publish.test.cjs` reads every
  file an upload carries for a key in a real one's shape (a Supabase
  secret key or access token, a Flutterwave secret key, a private key).
  Nothing of the website itself changed.
- Tests: `monitor.test.cjs` (131), `monitor.sql` (59),
  `infra-health.browser.cjs` (110), `supabase-keys.test.cjs` (43),
  `newer-keys.browser.cjs` (6), `workflows.test.cjs` (18: every
  expression in every workflow against GitHub's rules for where it stands);
  more in `health`, `limits`, `send-email`, `vendor-npm`, `secure-publish`
  (no key in a real one's shape in any file) and `dependencies`
  (no file in `assets/vendor` with Windows line endings). `tools/db-check.sh` step 10.
  63 drills, each caught.

## Build 94 · 1.64.0 · limits, headers and the proof of privacy

- **A limit on every open door**, counted per connection in the database's
  one counter (`rate_events`, `throttle()`), from one place
  (`netlify/functions/_limits.js`): the page that waits for a payment (120 a
  minute), the ways of paying on offer (60 a minute), Cancel payment (20 in
  ten minutes), Test the keys (20 an hour), the price before paying, the
  places lists (60 in ten minutes each), where a visit came from, the
  security policy's reports, Lenco's unsigned calls and the record of a
  staff sign-in (30 in ten minutes each), and whether the rewards reach the
  platform (20 in ten minutes). Refused with 429 and `Retry-After` (at most
  ten minutes); open when nothing can be counted. Lenco's own signed calls
  are never limited.
- **The visit record and "here now"** (E-15): 600 page events a minute and
  60 new visits in ten minutes from one connection (`site_events`,
  `site_beat()`), on top of the 60 a minute per browser.
- **Each scheduled job runs at most once in its gap** (two minutes to an
  hour, under half its schedule), however its address is called.
- **The security policy's week**: reports kept seven days (`csp_reports`,
  one line per kind per day, never a `?query`), whether the browser blocked
  or only reported kept apart, 20 a call and 500 kinds a day at most, and
  shown in Admin > Settings > Security with a verdict (`csp_week()`): Watching,
  Not clean yet, Waiting for a card payment (Lenco's cards on offer and no
  Live card payment through its window that week), A clean week. With no
  Lenco cards on offer, the card says to go back to watching before they are
  switched on.
- **`CSP_ENFORCE` = `on`** (Netlify): the whole policy enforced at the next
  deploy, in one header; `CSP_SCRIPTS` = `report` still outranks it. The
  health check says which the next deploy writes.
- **HSTS**: `tools/hsts.cjs` and the live check's section 10 measure its
  length and readiness for the browsers' preload list; `HSTS_PRELOAD` =
  `on` adds the header the list asks for, only when set.
- **The privacy proof** (`tests/privacy-proof.sql`, `PRIVACY-PROOF.md`):
  six people, 58 tables, four ways, 132 functions. Fixed in
  `supabase-limits.sql`: the chat photos listable by anybody; refunds and
  payment histories readable by any staff (now Orders); TRUNCATE, TRIGGER
  and REFERENCES on every table, and on tables made later (the default for
  the `postgres` role); deleting chats without the tick; writing activity,
  chat replies and notes under another's name, and changing a sent message;
  published answers hidden from visitors (`pq_admin`, `cs_owner` for
  signed-in people only). `supabase-online-refund.sql`,
  `supabase-payment-history.sql` and `supabase-shopping.sql`, run again,
  keep the new rules.
- **The security review** (`SECURITY-REVIEW.md`, §3.3): push sent only to
  the browsers' own push services (`chat-push.js`, SSRF); the gateways'
  references encoded after a restore (`after-restore.js`, `_refund.js`);
  the sitemap's feed address checked; two picture addresses escaped
  (`assets/app.js`). Standing checks: `security-scan.test.cjs`.
- **Dependency watch** (`.github/dependabot.yml`): weekly proposals for the
  served libraries, the test tools and the actions, after seven days out;
  never merged by itself. `tests/package.json` names supabase-js;
  `assets/vendor/README.txt` has each file's sha256.
- **`KEYS.md`**: the steps for changing each key. The platform's door key
  statement in `supabase-pos-orders.sql` corrected (it reset the door's
  date).
- Tests: `limits.test.cjs` (50), `limits.sql` (44), `privacy-proof.sql`
  (29), `csp-week.browser.cjs` (21), `hsts.test.cjs` (39),
  `dependencies.test.cjs` (25), `security-scan.test.cjs` (15),
  `vendor-npm.test.cjs` (12); more in `csp-report`, `health`, `build-site`,
  `chat-push` and `visit-where`. `tools/db-check.sh` steps 8 and 9. 42
  drills, each caught.

## Build 93 · 1.63.0 · staff accounts, and leaving the list in one press

- **Coming off the newsletter without signing in**: `/unsubscribe`
  (`netlify/functions/unsubscribe.js`). An address typed there is off the
  list at once; the page answers the same for any address, so it tells
  nobody who subscribes; twenty an hour from one connection. Plain, with no
  script, not for search engines.
- **A one-press link** in every email the website sends that is not about an
  order: the welcome to the newsletter and product alerts. Each is signed
  for that address or that customer's alerts (`_unsubscribe.js`, a key made
  from the service key already in Netlify: nothing new to set), opens a page
  with one button (email services that open links to check them change
  nothing), and has no expiry. The emails also carry `List-Unsubscribe` and
  `List-Unsubscribe-Post` (RFC 8058), so mail clients can show their own
  button. Product alerts are stopped from the email, without signing in.
- **How each person left**, kept (`subscribers.unsubscribed_via`) and shown
  in Admin > Subscribers: the link in an email, the unsubscribe page, their
  account, or the shop. The newsletter's footer starts with the unsubscribe
  page, and Email all (BCC) adds the line when a footer does not say how to
  leave.
- **Staff sign-ins written down** (`staff_signins`): the kind of device, the
  network (never the whole address), the country and town when the admin
  page was opened (`staff-signin.js`), and, every fifteen minutes, every
  sign-in from Supabase's own record, read and never changed
  (`staff-watch.js`). A new kind of device or a new country for an account
  that has signed in before is emailed to the owner, and to the person. Kept
  180 days; the owner only. Users & Roles shows each person's last sign-in.
- **Five wrong passwords for one account** on the admin's sign-in page in
  fifteen minutes, from any devices: everybody trying it waits fifteen
  minutes, and the owner is told, once an hour. The same answer for an
  address that is not on the staff.
- **Sign out everywhere**: for any member of staff, by the owner (Users &
  Roles), and for your own other devices (Security). The database refuses
  the admin to every earlier sign-in at once (`staff_session_ok()`, in
  `is_admin()` and `is_shop_owner()`), not when its hour runs out. It reads
  Supabase's sign-ins and changes nothing of Supabase's own.
- **Two factor for everybody** (decision D9): the owner's switch, off until
  turned on (`staff_security`, `mfa_ok()`).
- **Turning your own two factor off asks your password**, as changing the
  email or password already did. **Log out signs out this device only**: it
  signed out every device of the account.
- `supabase-accounts.sql`: the new tables and functions, and `is_admin()`,
  `is_shop_owner()`, `mfa_ok()` and `admin_gate()` with the two rules; the
  same copies are in `supabase-hardening.sql`, and the database check makes
  sure the two are word for word the same.
- Tests: `optout.test.cjs` (40), `staff-watch.test.cjs` (33),
  `accounts-admin.browser.cjs` (28), all critical; 30 more checks in
  `tests/after-the-hardening.sql`. 25 drills, each caught.

## Build 92 · 1.62.0 · backups and recovery, on free services (decision D8: before the rest)

- **A copy of the website off Supabase** (`.github/workflows/backup.yml`,
  `tools/backup/`), made by GitHub every two hours, or every hour
  (`BACKUP_EVERY_HOURS`, D2): the shop's tables with their rules, the
  customers' and the team's logins (without sign-in sessions), and the
  pictures' records, read with PostgreSQL 17's own `pg_dump` through
  Supabase's session pooler; and every picture in the website's Storage,
  new or changed ones only.
- **Every copy checked by restoring it** before it is kept: into an empty
  PostgreSQL on GitHub's machine; every table must come back, with exactly
  the rows the copy holds, and the newest order. A copy that does not is
  kept all the same, marked, and the run fails, so GitHub tells you.
- **Sealed so only you can open it**: each file with its own key, locked
  with the public half of your backup key (RSA-OAEP 4096, AES-256-GCM).
  The key pair is made in your browser (Admin > Settings > Backups); the
  private half is saved on your computer and goes nowhere else. GitHub
  holds the public half only. Names, tables and paths are inside the seal.
- **Kept in your own storage account**, any S3-compatible service (SETUP.md
  walks through Backblaze B2, 10 GB free): every file read back and its
  fingerprint compared. Every copy for two days, then one a day for thirty
  days; the newest good copy is never let go.
- **Off until you switch it on** (`BACKUP_ON`), so it never fails for lack
  of a secret.
- **The drill**, every three months: GitHub opens the newest copy with your
  private key (added for the drill, then deleted) and restores it. **The
  first drill was run here**, on the stand-in: a whole copy of the
  hardened database made, checked, sealed, kept, opened and restored into a
  new (stand-in) Supabase project, logins, rules and the sealed record of
  build 91 included, every count agreeing.
- **RECOVERY.md**: the ten cases of your brief, each with what you see,
  what to do and when it is done; restoring step by step
  (`tools/backup/restore.cjs`, which refuses to restore over a working
  shop); the drill; and every Netlify and GitHub setting by name (never a
  value), checked against the code by the tests.
- **After a restore** (Admin > Settings > Backups, `after-restore.js`, the
  owner only): refunds are held until you finish (`_refund.js`); payments
  waiting in the copy are confirmed on the gateway's word; payments Lenco
  and Flutterwave took after the copy, and refunds Flutterwave made after
  it, are found on their own lists and emailed to you. Nothing is paid or
  refunded twice.
- **Admin > Settings > Backups**: how the copies are doing (the last one,
  whether it checked out, what it holds, the copies kept, the GitHub
  minutes it uses, the last drill), the key maker, and the check after a
  restore.
- One SQL file: `supabase-backup.sql` (backup_runs, restore_findings).
- Tests: `tests/backups.test.cjs` (47) and `tests/backups-admin.browser.cjs`
  (23), both critical; `tests/backup-cycle.js` (26, run by
  `tools/db-check.sh` on the whole hardened database, with the first drill
  and four fault drills); `tests/backup.sql` (9); 4 more in
  `tests/after-the-hardening.sql`; 20 drills, each caught. Changed, each said
  why: `build-site.test.cjs` (66 addresses fingerprinted, was 65: the new
  admin script); `tools/db-check.sh` (the twelfth file, and step 7, the
  backup cycle). Upload: five drags now (HOW-TO-UPLOAD.txt).

## Build 91 · 1.61.0 · payments and fraud: the fraud check, the review queue, the sealed record

- **The fraud check** (`netlify/functions/_risk.js`), on the server only, asked
  at four moments: before a payment starts (`pay-start`, a first try and a try
  again, Lenco's way and Flutterwave's), when a gateway says a payment is made
  (`settleLenco` and `settleFlutterwave` in `_pay.js`, before it is marked
  paid), when a WhatsApp order is recorded (`place-order`), and when the
  platform asks for a refund (`_refund.js`, before anything is sent).
- **The signals**, from records the website already keeps: orders in a day
  from one phone, one email, one connection or one account; failed payments
  from one phone; payment attempts on one order; a delivery address added just
  before; an email or phone that does not look real; an order far above the
  shop's usual (once there are 20 orders to tell); a piece or quantity no
  checkout page sends, refused from the same connection; refunds for one
  customer, a refund soon after its payment, many refunds by one person, a
  refund far above the usual; and the team's own deletions, role and settings
  changes in an hour. **No single signal decides**: with the starting points
  none reaches High on its own, even at twice its limit. Every score is kept
  with its reasons, the order and the time (`risk_cases`).
- **What each level does, acting**: Low nothing; Medium recorded and shown;
  High held for review (a payment is marked "needs attention" when it comes in,
  which the platform's till leaves alone, and the customer is told it is being
  checked; a refund is not sent; a WhatsApp order is marked); Critical refused
  before a payment starts, with words that say nothing about why and that
  nothing was charged, and an email to the shop. **It starts by watching
  (decision D5)**: everything scored and recorded, nothing held or refused,
  each case saying what acting would have done. Settings › Fraud & Risk
  switches it to Act, or Off. Off, before its SQL is run, or anything going
  wrong in the check itself: the payment goes on exactly as before. A payment
  already held stays held if its case cannot be read for a moment.
- **Approving a held payment never marks it paid by itself**: the website asks
  the gateway again (Lenco's status, Flutterwave's verify) and marks it paid
  on that word, with the customer's confirmation email, once
  (`risk-release`, at once; the fifteen-minute `risk-watch` as the back-up).
  Rejecting leaves it held, to refund from the gateway's account; Escalating
  emails the owner. A refund the check held goes through when the platform
  asks again after it is approved.
- **Admin › Fraud & Risk** (`assets/admin/risk.js`): what the check is doing
  (watching, day n of 14), the totals (scored, by level, held, refused, what
  acting would have held and refused, waiting, failed payments, orders tried
  more than once, paid twice, refunds), the spread of scores, cases per day by
  level (with a legend and every figure in a table), the cases waiting with
  every reason and Approve, Reject or Escalate, the latest cases, and the
  sealed record's check. Suspicious sign-ins are counted from build 92.
  Admin › Orders shows the order's level, and a held payment says so.
- **The sealed record** (E-07): every decision of the check, and every change
  to orders, payments, refunds, the team and settings, written by the
  database itself (`audit_chain`), each entry sealed with the one before it
  (SHA-256), anchored every fifteen minutes, and frozen: nobody signed in, nor
  the server, can change, remove or empty it. A customer's details are named
  as changed, never written down; settings, by name only. Checking it shows
  an entry changed, taken out, cut off the end or added by hand.
- **Who sees it**: the owner, and any role with **Fraud & Risk** ticked in
  Users & Roles, which must use two-factor (added to `two_factor_required` in
  both `supabase-risk.sql` and `supabase-hardening.sql`). Settings › Fraud &
  Risk is kept private: never in the public settings, never a value in the
  activity log.
- One SQL file: `supabase-risk.sql` (risk_cases, orders.risk_level,
  audit_chain, audit_anchors, the record's triggers, and the functions). Safe
  to run twice.
- **A payment being checked**, on the customer's account: an order whose
  payment came in and is being checked (it did not match, or the check held
  it) says *Payment being checked*, no longer *Awaiting payment*, which
  invited paying again.
- Tests: `tests/risk.test.cjs` (79) and `tests/risk.browser.cjs` (35), both
  critical; `tests/risk.sql` (58, with four tampering drills); new checks in
  `tests/after-the-hardening.sql` (9), `tests/portal.browser.cjs` (1) and
  `tools/db-check.sh`; 23 drills, each caught. Changed, each said why: `build-site.test.cjs`, 65 script and
  stylesheet addresses fingerprinted (was 63: the two new admin scripts).

## Build 90 · 1.60.0 · shopping, and the policies entered in a window

- **Admin › Policies** (`assets/admin/policies.js`), as the owner asked: "Adding
  a new policy shouldn't take the windows to the bottom, instead, a policy
  window should just appear on the screen. Also, the numbers in order should
  auto correct when a new policy is added, instead of editing all the
  numbers." The list is now compact, under the same section headings as the
  policies page, each policy numbered 1, 2, 3 ... in the order customers see
  it. **Add policy** and **Edit** open one window over the list: title,
  section, number and text; choosing a number puts the policy there, and the
  window says which numbers move before anything is saved. Saved: the others
  renumber themselves, the page stays where it was, and the policy is marked
  (with *Show it* when it is out of sight). Arrows move a policy, or a whole
  section, one place; Delete closes the gap. Each section stays together, as
  on the policies page; a number among another section's policies is brought
  to the nearest place in the policy's own section, and the window says so.
  One row is written when there is room between two numbers; otherwise every
  number is written again as 10, 20, 30 ... in one step
  (`policies_set_order`), or row by row before `supabase-shopping.sql`.
  *Load starter policies* now adds them after the ones already there.
- **Compare** (`assets/shopping.js`): a Compare button on each piece, a small
  bar while some are chosen, and `/compare`: two to four pieces side by side,
  price, availability and every detail, with Add to cart. Kept on the
  customer's device. Settings › Shopping, *Compare pieces side by side*.
- **Product alerts**: *Email me when it's back* on a sold-out piece, *Email me
  if the price drops* on one in stock, for a signed-in customer, to their
  account's own address. The new half-hourly job
  (`netlify/functions/product-alerts.js`) emails each once, at the price the
  shop shows (its own prices and hidden pieces, as the checkout prices), one
  email for all of a customer's pieces; a piece priced on request never; an
  alert left waiting 180 days is let go. The customer sees and stops them in
  *Product alerts* in their account.
- **Reviews from buyers**: a piece is reviewed by a signed-in customer who
  bought it (sent, delivered or rung up at the till, not cancelled or
  refunded in full), once, marked *Verified buyer* (`review_by_buyer`, which
  checks the purchase in the database). Signed out: *Bought this piece? Sign
  in to review it.* Settings › Reviews, *Who can review a piece*: customers
  who bought it (the default) or anyone. A review of the whole shop is as
  before. The database holds the same rule.
- **Questions & answers**: *Ask a question* on each piece opens the live chat
  with the piece named; the shop publishes the answers worth keeping in
  **Admin › Reviews › Questions & answers** (`assets/admin/questions.js`),
  shown on the piece's page under its reviews.
- **The gift list**: a customer shares their wishlist as a link
  (`/gift/<key>`, a 64-character key made by the database); whoever has it
  sees the pieces and the customer's first name, nothing else, until they
  stop sharing. Not indexed by search engines.
- **Shopping preferences**: sizes and categories on the account. Their
  categories come first in the shop; *My sizes* shows pieces in their sizes
  (and one-size pieces); their size is marked on a piece's size picker.
- **Recently purchased** and **Order again**: every piece they bought, as the
  shop's own cards; on a past order, *Order again* puts its pieces back in
  the cart at today's prices, never more than the shop has, and says what
  is not on sale.
- **Settings › Customer Accounts › Shopping**: *Order again*, *Email alerts*,
  *Share the wishlist as a gift list*, *Shopping preferences*, each on unless
  switched off.
- **Download my personal data** includes their alerts, their gift list
  (whether it is shared, never its key), their preferences and the reviews
  they wrote as buyers.
- **The admin's top bar fits a phone**: at 390 pixels *Log out* ran a few
  pixels past the edge.
- One SQL file: `supabase-shopping.sql` (product_alerts, product_questions,
  gift_lists, review_owners, customers.preferences, the review rule, and the
  functions). The hardening's list keeps the gift list's link and the review
  rule open to visitors when it is run again.
- Tests: `tests/shopping.browser.cjs` (40) and `tests/product-alerts.test.cjs`
  (14), both critical; `tests/policies.browser.cjs` (33),
  `tests/policies-order.test.cjs` (25), `tests/questions.browser.cjs` (10),
  `tests/shopping.sql` (45), and new checks in `tests/after-the-hardening.sql`
  (3). Changed, each said why: `build-site.test.cjs`, 63 script and
  stylesheet addresses fingerprinted (was 60: the three new scripts);
  `portal.browser.cjs`, the dashboard's three new cards and Shopping
  preferences (its own wording had said alerts come with build 90); the
  hardening's lists and `tools/db-check.sh`, the gift list's link, the
  review rule and the tenth file.

## Build 89 · 1.59.0 · delivery: instructions, the courier and tracking number, the invoice

- **Delivery instructions at checkout** (`assets/app.js`): under the address,
  *Delivery instructions (optional)*, "For the courier: a landmark, the gate,
  the best time to deliver". Shown only for delivery, up to 300 characters,
  kept on one line. They go in the WhatsApp message (*Delivery instructions:
  …*) and are saved on the order, on both ways of checking out
  (`place-order.js`, `pay-start.js`), and remembered on the device with the
  address. **Settings › Shopping › Ask for delivery instructions** (on unless
  switched off). The order notes box now asks only for a gift message or
  anything else.
- **On the customer's order page** (`assets/account.js`): the instructions,
  with **Change instructions** (or **Add instructions**) until the order is
  on its way; saved by the database for the signed-in customer's own order
  only (`order_set_instructions`), at most 20 changes an hour; then *Saved ✓
  We have let the shop know.* Once it is on its way they are shown and can
  no longer be changed. The shop is emailed each change (*Delivery
  instructions changed: order VB-…*), once, by the fifteen-minute job.
- **The courier and tracking number**: the courier, the tracking number, the
  courier's tracking page (an https address only) and short updates for the
  customer (the newest twenty kept). Recorded in **Admin › Orders**, under a
  delivery order once it is confirmed (**Add courier and tracking**), or by
  the platform when it sends the order (platform 512, through a new door
  behind the till's own key, `vbp_pos_order_shipping`). Never on an order
  for collection, one cancelled or completed, or one not yet confirmed.
- **The customer sees them** on their order (Courier, Tracking number,
  **Track your delivery**, opening the courier's page in a new tab, and
  *Delivery updates*, newest first) and on the private progress link sent
  by email. The *on its way* email carries them; given or changed after
  that email went, the customer gets one more (*Delivery details for your
  order VB-…*), once for each change.
- **The till** receives the instructions, the courier, the tracking number
  and the updates with each order (`pos_order_out`), ready for platform 512
  to show them.
- **Download invoice** (`assets/account.js`): on the order list and the
  order's page, once the till has rung the order up and given it an invoice
  number. An A4 PDF made on the customer's device from the till's own record
  (`orders.pos_receipt`), nothing typed: the shop, its address and TPIN;
  INVOICE with its number, the date, the receipt number and the online
  order; who it is for; each piece with its quantity, unit price and amount;
  the subtotal before VAT, VAT, delivery, the total, points, what was paid,
  any balance; how it was paid. A long order runs onto more pages, each
  numbered. Named `Invoice-<number>.pdf`.
- **Cards, Zambian or international** (`assets/app.js`): the question *Where
  was your card issued?* is replaced, in the owner's words, by two buttons,
  **Pay with Zambian card** and **Pay with international card**, each paying
  at once. As before, they appear only once a second card gateway (DPO) is
  connected; today a card has one Pay button and goes to Lenco. No card
  detail is ever typed on the website.
- **Mended: a "Refunded K0" line on orders with no refund.** Since build 86
  an order's page showed a *Refunds* heading over an empty *Refunded* line
  whenever the order had no refund. It now shows nothing until there is one.
- One SQL file: `supabase-delivery.sql` (the instructions, when they were
  given and when the shop was told; the courier, tracking number, tracking
  page, updates and when they were set and emailed; the limits each is
  held to; the customer's function, the administrator's, the platform's
  door). The hardening's list keeps the new door open to the till's key when
  it is run again. `supabase-pos-orders.sql`, `supabase-test-orders.sql` and
  `supabase-order-progress.sql` carry the same changes, so running any of
  them again keeps the delivery details.
- Tests: `tests/delivery.sql` (34), `tests/delivery-kept.sql` (3),
  `tests/delivery.browser.cjs` (20) and `tests/invoice-pdf.test.cjs` (23),
  both critical; new checks in `order-progress.test.cjs` (56),
  `place-order.test.cjs` (22), `lenco.test.cjs` (112),
  `account-portal.test.cjs` (38) and `portal.browser.cjs` (51, the refund
  line). Changed, each said why: `lenco-checkout.browser.cjs`, the two card
  buttons in place of the question; `tests/pos-orders.sql`, the till's list
  of an order's parts now has *delivery*; the hardening's lists and
  `tools/db-check.sh`, the new door and the ninth file.

## Build 88 · 1.58.0 · Lenco, and one checkout for every way of paying

- **Lenco by BroadPay Zambia, the primary gateway** (`netlify/functions/_lenco.js`,
  built from Lenco's API reference, version 2.0): Mobile Money on Airtel
  Money, MTN MoMo and Zamtel Kwacha, by a request to the customer's phone
  (`POST /collections/mobile-money`), approved there with their PIN; Debit
  / Credit Cards in Lenco's own secure window (`pay.lenco.co`), so no card
  number or security code ever reaches this website. Lenco's direct card
  API needs PCI DSS certification and the card number on the server, and
  is not used.
- **One checkout** (`assets/app.js`): after the total, *How would you like
  to pay?* with **Mobile Money**, **Debit / Credit Card**, and **Instant Bank
  Transfer** once a gateway can take one (neither Lenco's API nor its window
  takes bank transfers, so it is not shown). No gateway is named on a
  button. Mobile money: the network and the number, checked here (a number
  for another network is caught before any phone rings).
- **The payment screens, in the owner's words**: under the number, *A
  payment approval request will be sent to this number. Please check and
  verify the phone number is correct before proceeding.* and *Payments are
  processed securely by Lenco.*; under a card, only *Your card details are
  entered in a secure payment window and are never kept by this website.*
  (Lenco is named once its window opens, where the card number goes).
  **Payment Authorisation Required** (the number shown as 09******28) with
  **Check payment status**, **Choose another payment method** and **Cancel
  payment**; once a new request can be sent, *Didn't receive approval
  request? Please try again or use another payment method.* with **Try
  again** and a **Contact us** link to the website chat (WhatsApp when the
  chat is off). **Payment Successful** with **View order details** (the
  account's order page when signed in; the order on the screen otherwise)
  and **Continue shopping**. **Payment Unsuccessful** with the reason
  (*...due to insufficient funds in your mobile money account. Please load
  your account to complete the transaction.*, a wrong PIN, a time-out, a
  decline, a limit), **Try again**, **Choose another payment method** and
  **Complete your order via WhatsApp**. **Payment Cancelled**, **Payment
  Not Completed** (a card window closed), **Payment Confirmation Pending**
  (a card the bank has not confirmed in two minutes), **Payment Already
  Received** and **Payment Under Review**. A dropped line is said plainly
  (*We were unable to connect to the payment service...*), and the next
  press is the same payment, never a second one.
- **Nobody is asked or charged twice for one order**: no second request is
  sent while the first can still be approved (on the phone, or in a card's
  check with the bank), even after **Cancel payment** (Lenco's API cannot
  withdraw a request already on a phone): 90 seconds from the request, or
  until Lenco says it failed. Cancel payment works only from the page that
  started the payment, asks Lenco first (money already taken is never
  "cancelled"), and the check-up keeps asking Lenco about a cancelled
  request until Lenco answers, so one approved after all is still the
  order's payment.
- **Cards ready to be routed, Zambian or international, by the customer's
  answer** (`netlify/functions/_cardroute.js`): no card detail is ever typed
  on the website, not even a card's first six digits. Once DPO is connected
  (a later build, not this one), the checkout asks *Where was your card
  issued?* (**Card issued in Zambia** / **International card**): Zambian
  cards to Lenco, international cards to DPO. Today every card goes to Lenco
  and the checkout asks nothing more. After a card payment, the BIN Lenco
  gives (first six digits, beside the last four; never the whole number) is
  kept, and once `CARD_BINS_ZM` lists the Zambian banks' BINs, whether the
  customer's answer was right.
- **Paid only on Lenco's word**: `GET /collections/status/:reference`, with
  the secret token, naming our reference, exactly our amount and our
  currency. Anything else is never paid: another amount or currency *needs
  attention* (the shop is told once); another reference says nothing.
- **Lenco's webhook** (`netlify/functions/lenco-webhook.js`): signed in
  `X-Lenco-Signature` (HMAC SHA512, keyed with the SHA256 of the API token),
  checked in constant time; unsigned calls are refused and counted; a
  signed notice is only a reason to ask Lenco. The same notice twice changes
  nothing twice. Each signed notice is kept (`payment_webhooks`).
- **Each try kept, an order paid once**: a second try at an order is a
  payment of its own; the same press of Pay arriving twice is one payment;
  never a second request while the first may still be on the phone; if two
  tries were ever both paid, the second is held for the shop to refund
  (*Paid twice, refund one*), and the database itself refuses a second paid
  payment for an order.
- **The fifteen-minute check-up** asks Lenco about every payment not heard
  back about (Lenco's own advice: a webhook can be missed), and keeps each
  run for Settings. A Lenco payment Lenco called failed is final.
- **Refunds**: Lenco's API has no refund. The platform's Online Refund of a
  Lenco payment is refused with the reason (`no_refund_api`); the shop
  refunds it from its Lenco account. A second lock in `_refund.js` never
  sends a Lenco payment to Flutterwave.
- **Flutterwave kept, exactly as it was, and off** until switched on in its
  own setting (*Use Flutterwave*), for when its account is approved. Its
  payments are still checked and can still be refunded. Its emails and
  history keep their words; Lenco's say Lenco.
- **Settings › Payments**: a switch for each gateway; under Lenco, what Lenco
  has activated (each network, cards); Lenco's readiness (each key there
  or not, the database file, the webhook address, unsigned calls, the last
  error, *Check the keys with Lenco*); and **Payment activity**: recent,
  waiting, failed, needing attention, Lenco's notices, the check-up and
  errors, and every change to the page (`payment_settings_audit`, written by
  the database).
- **Security** (the four protections the owner passed on): cards only in the
  gateway's own window or page; the secret keys only in Netlify, and a
  deploy stops if a secret key, a Supabase service key or a card field is
  in anything it would publish (`tools/build-site.cjs`, step 8); webhooks
  verified by signature and by asking the gateway; and which scripts may
  run is now **enforced** (step 7: this site, its own inline scripts and
  Lenco's window; `CSP_SCRIPTS = report` puts it back). Two-factor stays
  required by the database for every admin role that can see payments,
  orders or settings.
- One SQL file: `supabase-lenco.sql` (each payment's way of paying, network,
  the gateway's reference, status, failure reason, confirmation and last
  verification times and answer; one payment per press; an order paid once;
  the notices; the settings record; the three-hour tidy-up counted from the
  latest try; the refund rule). `supabase-online-refund.sql` carries the
  refund rule too. The plan's later builds are renumbered (the customer
  portal's 88 and 89 become 89 and 90; the enterprise plan's 90 to 95 become
  91 to 96).
- Tests: `tests/lenco.test.cjs` (110), `tests/lenco-checkout.browser.cjs` (60),
  `tests/lenco-admin.browser.cjs` (30), `tests/secure-publish.test.cjs` (17),
  `tests/lenco.sql` (31), and new checks in `csp.browser.cjs` (5). Changed,
  each said why: the Flutterwave tests switch Flutterwave on; the check-up's
  "no gateway key"; the policy's second header and Lenco's two addresses in
  `build-site.test.cjs`; the monitoring build's new number in
  `health.test.cjs`; and in `payments.browser.cjs`, the quote's WhatsApp
  button, which now says *Complete your order via WhatsApp*, as the payment
  screens do.

## Build 87 · 1.57.0 · customers' requests

- **A customer asks, from their own order** (`assets/account.js`):
  **Cancel this order**, before the shop has started on it; **Return or
  exchange**, within the days after it arrived that Settings allows (7
  unless set); **Report a problem**, once it is on its way and up to 30 days
  after it arrived. Each with a reason, the pieces and how many, what they
  would like instead (an exchange), and their own words. Photos go in the
  chat, with the request's number.
- **Each is a request, and the shop decides**: accept or decline, with a word
  for the customer, then mark it done. The business platform does that in
  its Online Orders (platform 512, through a door behind the till's own
  key); until then, and whenever it suits, **Admin › Orders** shows each
  request under its order with Accept, Decline and Mark done.
- **Accepting a cancel** cancels an order that is not paid online and not
  rung up at the till. One paid online is cancelled by its refund (the
  platform's Online Refund, as every refund), never here; one already rung
  up is undone at the till.
- **The customer sees each step** on the order and in Returns & refunds, and
  can withdraw a request the shop has not answered (two taps). One open
  request of each kind per order.
- **Emails** (the 15-minute check, `netlify/functions/order-progress.js`):
  the shop, for each new request, at its Contact address; the customer, for
  each answer, once each.
- **Download my personal data** includes their requests and the shop's
  answers, never who in the team answered.
- **Settings › Customer Accounts**: *Let customers ask to cancel, return or
  exchange, or report a problem* (off until switched on) and *Days after
  delivery to ask for a return or exchange* (7).
- One SQL file: `supabase-customer-requests.sql`. The hardening's report has
  a line for it.

## Build 86 · 1.56.0 · the customer portal

- **A signed-in customer's account is a portal** (`assets/account.js`), as in
  the owner's screenshots, with Vaultique navy for the top: Welcome back and
  three figures (orders, wishlist, points, the points asked of the platform),
  then My shopping, My Vault and Security and privacy, each a page of its
  own at `/account/<page>`.
- **An order opened in full** (`/account/orders/<number>`), and its words:
  Requested, Awaiting payment, Payment not completed, Paid, Confirmed,
  Preparing, On its way, Ready for collection, Delivered or Collected,
  Completed, Cancelled; its five steps: Requested, Confirmed, Paid,
  Delivered, Completed.
- **Returns & refunds**: every refund, the one Flutterwave is still sending
  included. **Recently viewed**, **Customer support**, **Notifications**.
- **The password**: the one in use asked first. **Signing out**: this device
  only (it was every device), the other devices, or everywhere.
- **The newsletter**, yes or no, and **Download my personal data**
  (`netlify/functions/account-portal.js`, new: for the signed-in customer
  alone).
- **The account page is no longer drawn again under the customer's hands**
  (by a new sign-in token every hour, or a save): what they type stays, and
  "Saved" can be read.
- **A test with a date in it** (`tests/order-progress.test.cjs`): its order
  was due on 23 November 2026, and from 21 November the check failed, so the
  deploy step of builds 84 and 85 would have stopped. The date is now six
  days from whenever it runs.
- **A database check that read the wrong day** (`tests/payments.sql`): from
  midnight to 02:00 in Lusaka it asked for UTC's date with Lusaka's sums, and
  failed, so GitHub's checks went red at night. It now asks for Lusaka's own
  date. The dashboard itself was right.
- No SQL, no new setting.

## Build 85 · 1.55.0 · checkout, the website or WhatsApp

- **Buy, in gold**, on every piece (the cards, the quick view, the product
  page), without the WhatsApp mark; the cart's **Checkout**, gold.
- **After the details: Website checkout (gold) first, WhatsApp checkout
  (green) beside it.** Website checkout is the online payment of builds 77 to
  81; WhatsApp checkout is exactly the WhatsApp order as before.
- **Website checkout only when Flutterwave is really there**: the page asks
  the server (`pay-status ?check=1`, yes or no, never a key). Switched on
  without the key for the mode, it is not offered.
- **Green is only ever WhatsApp.** A saved "Buy on WhatsApp" reads "Buy".
- **A payment made in Test mode is never rung up at the platform's till**:
  only a Live payment counts as paid there; a Test-mode order is kept off
  the till's list and refused if rung up by hand, marked `test`
  (`supabase-test-orders.sql`, run once; the same in
  `supabase-pos-orders.sql`). The hardening's report has a line for it.
- One SQL file: `supabase-test-orders.sql`.

## Build 84 · 1.54.0 · safe releases

- **A deploy never publishes a build whose own checks fail.** Netlify's build
  step (`tools/build-site.cjs`, step 6) runs the node checks first, with none
  of Netlify's settings; one failure and nothing is published. `VBP_DEPLOY_GATE
  = paused` publishes without them for a day, loudly in the log and in the
  health check.
- **No second try for a critical check** (payments, refunds, orders, sign-in,
  security), and **a skipped check is never counted as passed**
  (`tests/run-tests.js`).
- **The health check**, `/api/health` (`netlify/functions/health.js`): working
  or not working for anybody; for an administrator, the database, the SQL
  files run, every setting set or not (never a value), and whether online
  payment can really start. `tools/live-check.cjs` reads it.
- **A tag for every build that passes** (`.github/workflows/release-tag.yml`),
  and this file.
- SETUP.md section 6: what a stopped deploy looks like, pausing the checks,
  the health check, the tags, who can change the website, and a staging copy
  for when a Supabase project is free.
- No SQL, no new setting. Nothing the shop's customers see changes.
