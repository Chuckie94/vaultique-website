# Security review (website build 94)

*Brought up to date in build 95: row 12 of the table below, and rows 13
and 14, found on GitHub after build 94; items 11 and 13.*

*Brought up to date in build 99 (the customer app): item 14, what a phone
keeps, and row 16, found by the build's own tests before delivery.*

*Brought up to date in build 100 (the app's feel, and a new version without
a word): item 14's "Uploads", and item 15.*

*Brought up to date in build 101 (one size sold is not the piece sold):
item 16.*

*Brought up to date in build 102 (every message in the shop's words, the
personal data on A4, passkeys and the fresh check): item 17, and row 17,
found while building the fresh check.*

*Brought up to date in build 103 (an order's tracking history): item 18,
and row 18, found while working out why one of the build's drills was
missed.*

*Brought up to date in build 104 (each step of a delivery told to the
customer, by email and on their phone): item 19. Nothing was found that
needed a row in the table below; the build's drills found three places
where its tests would not have noticed a fault, each now checked (the
build's notes).*

The brief's §3.3, item by item: what could go wrong, what was checked and
how, what was found, and what keeps it checked from now on.

**What was reviewed:** the website as it is in this folder: the 36 server
functions and their 15 shared helpers (`netlify/functions/`), the page scripts (`assets/`), the 44 SQL
files, the tools, and the GitHub workflows. Read by hand, then tried on this
computer: the Node and browser checks, and the database checks on a
stand-in made to behave like Supabase (the same roles and rules).
2 December 2026.

**What was not tried:** the live services themselves (Supabase, Netlify,
Lenco, Flutterwave, Amazon SES, Backblaze), the platform's own code, and
people (a phone call or an email pretending to be Lenco). See "What this
review does not cover" at the end.

---

## In short

| | Found | Where | Now |
|---|---|---|---|
| 1 | A browser's push address was posted to whatever it said, including addresses inside a network: a customer could make the server send requests where they chose (SSRF). | `chat-push.js` | Only Google's, Mozilla's, Apple's and Microsoft's push services, over HTTPS on port 443. Anything else is not sent, and is written to the function log by its host only. |
| 2 | After a restore, the payment gateways' references were joined into the database's address unencoded: one holding `&`, `#` or `,` could split the query. | `after-restore.js`, `_refund.js` | Each is quoted, escaped and encoded. `_refund.js` dropped a quote inside a reference; it now escapes it. |
| 3 | The sitemap built the address of its product feed from the request's own headers. | `sitemap.js` | The address is checked to be a plain web address before anything is asked of it. |
| 4 | Two picture addresses from the product feed went into the page's HTML unescaped (the quick view, and the product's thumbnails). | `assets/app.js` | Escaped, as every other value is. The enforced script policy would already have stopped a script in them. |
| 5–10 | Six found by the privacy proof (listing chat photos, refunds read by any staff, TRUNCATE, deleting chats without the tick, writing under another's name, published answers hidden). | the database | `supabase-limits.sql`. PRIVACY-PROOF.md. |
| 11 | The written way to change the platform's door key reset the door's date, which would have marked every open order as coming from before the door. | `supabase-pos-orders.sql` (a comment) | Corrected; KEYS.md, part 4. |
| 12 | The service key cannot be changed on its own while the website uses Supabase's legacy keys, and Supabase's newer keys would be refused by the way the functions send keys today. | the functions | Written down (KEYS.md, part 3) in build 94. **Build 95 (D12):** the functions send each kind of key as Supabase asks and use `SUPABASE_SECRET_KEY` when it holds a secret key; Infrastructure Health checks the keys with Supabase; KEYS.md part 3 now moves the shop to the newer keys with nothing going down (`tests/supabase-keys.test.cjs`). |
| 13 | The backup workflow named its database container through the `job` context in the job's own settings, which GitHub allows only in steps, so GitHub refused the whole file from build 92 on: no backup ran (found on GitHub after build 94). | `.github/workflows/backup.yml` | Build 95: set in each step. `tests/workflows.test.cjs` reads every expression in every workflow against GitHub's rules for where it stands. |
| 14 | Two of Leaflet's files come from npm with Windows line endings; Git on Windows converted them as it committed build 94, so the served copies no longer matched their sha256, the checks failed and the deploy stopped (found on GitHub after build 94). | `assets/vendor/leaflet-1.9.4/` | Build 95: kept with plain line endings, the new sha256 in `assets/vendor/README.txt`; `dependencies.test.cjs` names any file in `assets/vendor` with Windows line endings. |
| 15 | Build 95's first upload was stopped by GitHub's push protection: a test held the example secret key Supabase's local tool prints for everybody (not the shop's key; GitHub took nothing). A key in a real one's shape has no place in the folder, whoever's it is. | `tests/supabase-keys.test.cjs`, `tests/secure-publish.test.cjs` | Build 95, sent again: the tests' stand-in keys are put together as they run; `secure-publish.test.cjs` reads every file an upload carries for a Supabase secret key or access token, a Flutterwave secret key or a private key, in a real one's shape. |
| 16 | Build 99, before delivery: a page, file or picture that the customer app's worker was still keeping when Settings › Shop app was turned off could make its store again just after the stores were emptied, so "every store is emptied" did not always hold (the build's browser test caught it). Nothing kept was used: with the switch off the worker answers nothing. | `sw.js` | Every write goes through one place and starts only while the app is on; switching off waits for the writes under way, then empties the stores; looking for a kept copy no longer makes a store. Three checks in `customer-app.test.cjs`, each failing on the worker as it was; three drills. |
| 17 | Build 102, while building the fresh check its plan asked for: closing an account needed only the page's own sign-in, so a phone left signed in (or a session taken from one) was enough to remove a customer's account with its addresses, wishlist and the link to its orders. | `account-delete.js`, `assets/account.js` | The customer confirms it is them first, by password or (where passkeys are on) passkey, with a sign-in of its own; the server asks Supabase about that sign-in and closes the account only for the same login, signed in within the last ten minutes. 11 of the 32 checks in `account-delete.test.cjs` fail on build 101's function (the other 21 are the ones that say "as before"); six drills, each caught: four on the function, two in Chromium. |
| 18 | Build 103, before delivery: the same tracking entry sent for two different orders at the very same moment (one page id, or later one courier's message id) would have been answered with the other order's entry. Only staff allowed Orders, who may read every order's history anyway, and the website's server could have sent one. Found while working out why drill S9 was missed. | `supabase-tracking.sql` | Refused as unreadable, as the same id sent one after the other already was. `tracking.sql` checks both; with the first check taken out (as a race would pass it), the check on another order fails on the function as it was. |

Each of 1 to 4 is a check in `tests/security-scan.test.cjs`, which fails if
the fault comes back. 5 to 10 are checked by the privacy proof in
`tools/db-check.sh`.

---

## The items (thirteen from build 94; the fourteenth from build 99; the fifteenth from build 100; the sixteenth from build 101; the seventeenth from build 102; the eighteenth from build 103; the nineteenth from build 104)

### 1. Injection

*Could go wrong:* a value someone sends becomes part of a command: SQL in
the database, a filter in a database address, a header in an email, or a
command on a computer.

*Checked, and how:*
- **SQL in the database.** About 70 statements in the 44 SQL files build
  SQL at run time (`execute`). Each was read: values are passed with
  `using`, names are quoted with `format`'s `%I` and values with `%L`, or a
  name is taken from the database's own catalogue. None joins a value from
  a caller into SQL text. Every other statement is ordinary SQL with
  parameters.
- **The database's address.** The server functions reach the database
  through its web interface, with filters in the address. All 213 such
  requests were read: every value joined in is encoded, a fixed word of the
  code, or comes from the website's own database. Two were not (finding 2).
- **Email.** Names and subjects lose any line break before they go into an
  email's headers (`send-email.js`), so nobody can add a header or a
  recipient.
- **Commands.** No server function starts a program. The backup tools start
  `pg_dump`, `pg_restore` and `psql` with their arguments as a list, never
  through a shell, and the password through the environment, never on a
  command line.

*Kept checked by:* `security-scan.test.cjs` (section 1: every database
request, read again on every run), `backups.test.cjs`.

### 2. Scripts put into pages (XSS)

*Could go wrong:* text from a customer, a product or another site is shown
as HTML, and runs as script in a customer's or the admin's browser.

*Checked, and how:*
- Every place a page builds HTML as text was read. Values go through the
  page's escaping (`esc`, `escapeHtml`) or are set as text. 48 values put
  inside attributes (`src="…"`, `href="…"`) were each traced: 2 were not
  escaped (finding 4).
- **The script policy is enforced** (since build 88): a browser runs only
  the website's own script files, never a script written into a page or an
  `onclick=` attribute. So an escaping slip shows as text, not as a running
  script. The rest of the policy is enforced once the week is clean
  (`CSP_ENFORCE`, this build).
- Links: addresses from settings or products are checked to be `https:`,
  `mailto:` or `tel:`, never `javascript:` (since build 78).

*Kept checked by:* `security-scan.test.cjs` (section 4, and section 3: no
`eval`), `admin-escaping.browser.cjs` (customer text with HTML in it, shown
in every admin screen), `safe-links.browser.cjs`, `csp.browser.cjs`.

### 3. Forged requests

*Could go wrong:* another website makes a signed-in person's browser send a
request to the shop, using that person's sign-in.

*Checked, and how:* nothing on the website signs anybody in with a cookie.
The functions read none (none of the 51 files mentions a cookie). Every request
that needs a sign-in carries it in the `Authorization` header, which a
browser adds only when the website's own script adds it; another site cannot
make the browser send it. The payment gateways' notices are proved by
signature (Lenco: a hash of the API token; Flutterwave: the secret hash),
and the platform's door by its key.

*Kept checked by:* `payments.test.cjs`, `lenco.test.cjs` (a notice without
the right signature changes nothing), `product-door.test.cjs`,
`rewards-door.test.cjs`.

### 4. Access control

*Could go wrong:* somebody does or reads what their role does not allow.

*Checked, and how:* **the privacy proof** (PRIVACY-PROOF.md): six people (a
visitor, two customers, a chat member of staff, an order clerk, the owner)
each try every way the database's interface allows (read, add, change,
remove) on all 58 tables, and call all 132 functions open to visitors or
customers, 528 calls. What each reached is compared with a table reviewed
line by line. It found six things, all closed by `supabase-limits.sql`. On
the server, each function that acts for staff asks Supabase who the caller
is, then checks their role and permissions in the database: refunds need
the door's key or Orders; *after a restore* needs the owner with two-factor;
staff accounts need the owner.

*Kept checked by:* the privacy proof (`tools/db-check.sh`, step 8, on every
push on GitHub), `sql-hidden.test.cjs`, `accounts-admin.browser.cjs`.

### 5. Other customers' records

*Could go wrong:* a customer sees or changes another customer's orders,
address, gift list or messages, by guessing an id or a reference.

*Checked, and how:* the privacy proof gives Alice everything she could know
of Bob (his account and order ids, his order's reference, phone, email and
name) and watches every call: nothing of Bob's came back, nothing of his
changed, and no row that was not Alice's own changed or disappeared. Given
Bob's order id, Alice's own functions answer "not found", the same as for an
order that does not exist. The account functions (`account-portal`,
`account-delete`) take the person from the sign-in Supabase checks, never
from what the browser says. Private links (chat, gift list, order progress)
carry long random parts.

*Kept checked by:* the privacy proof; `account-portal.test.cjs`,
`portal.browser.cjs`, `account-delete.test.cjs`.

### 6. Getting past sign-in

*Could go wrong:* someone reaches the admin, or a customer's account,
without the password, or without the second step.

*Checked, and how:* signing in is Supabase's own. The admin asks for the
authenticator code straight after the password (build 79), and the
database itself, not only the page, refuses staff work to a sign-in that
has not passed two-factor wherever two-factor applies (`is_admin`,
supabase-hardening.sql). The server
checks a sign-in by asking Supabase, and only then reads what the token
says (`customerFrom`, `ownerFrom` in `_pay.js`). Wrong passwords on the
admin's sign-in are counted per account and per connection (build 93: 5 in
15 minutes for an account, 60 an hour from one connection); asking Supabase
directly meets Supabase's own limits. The password-reset page gives the
same answer whether or not an account exists.

*Kept checked by:* `admin-two-factor.browser.cjs`, `admin-session.browser.cjs`,
`password-reset.browser.cjs`, `account-signup.test.cjs`, `staff-watch.test.cjs`.

### 7. Stolen sessions

*Could go wrong:* someone takes a signed-in person's session (from a lost
laptop, or a script in the page) and acts as them.

*Checked, and how:* the admin keeps its sign-in apart from the shop's, so a
customer's session in the same browser never becomes the admin's (build
80). Every sign-in to a staff account is recorded, and one from a new kind
of device or a new country is emailed to the owner and the person (build
93). A session's access token lasts an hour by Supabase's default; Supabase › Authentication ›
Users › *Sign out* ends all of a person's sessions (RECOVERY.md, case 5).
Sessions live in the browser's storage, where only the website's own
scripts can read them; the enforced script policy is what stops a foreign
script from running there (item 2).

*Kept checked by:* `admin-session.browser.cjs`, `staff-watch.test.cjs`,
`csp.browser.cjs`.

### 8. Raising one's own rights

*Could go wrong:* a member of staff, or a customer, makes themselves an
administrator or ticks permissions they were not given.

*Checked, and how:* roles and permissions are changed only through
`user_set_role` and `user_set_active` (the owner) and `admin-users.js` (the
owner, checked on the server). The privacy proof calls each as a customer:
refused. The staff list itself (`admins`) has a rule for reading only, so
nobody signed in changes a row of it through the database's interface. What
staff write is stamped with who is really signed in (privacy proof, finding
5), so nobody can write under another's name.

*Kept checked by:* the privacy proof, `accounts-admin.browser.cjs`.

### 9. Requests to addresses inside a network (SSRF)

*Could go wrong:* the server is made to send a request to an address
someone chooses, such as a machine inside Netlify's or Supabase's network.

*Checked, and how:* all 42 places where a server function or tool sends a
request were read, and where each address comes from. Every one goes to the
website's own Supabase, the platform's, a payment gateway, this site's own
feed, or a browser push service. Two took part of their address from
outside: the push address (finding 1) and the sitemap's (finding 3). Both
are now checked before anything is sent.

*Kept checked by:* `security-scan.test.cjs` (section 2: a new outgoing
request fails the test until it is reviewed), `chat-push.test.cjs`.

### 10. Uploads

*Could go wrong:* an uploaded file is a script or a page that runs as the
shop, or fills the storage.

*Checked, and how:*
- **Customers' chat photos** go only to an address the database opens for
  that chat (`chat_photo_slot_open`), as images only (JPEG, PNG, WebP, GIF,
  HEIC, HEIF), 5 MB at most: the bucket itself says so. Not SVG, which can carry
  script. Since this build nobody but staff can list them (privacy proof,
  finding 1).
- **Product pictures and videos** can be uploaded only by staff with
  Products or Settings ticked.
- Both buckets are served from Supabase's own address, not the shop's, so a
  file there cannot read the shop's sign-ins even if a browser opened it as
  a page.

*Not limited:* the product pictures bucket has no size or type limit of its
own; only staff can upload to it.

*Kept checked by:* `chat-photos.browser.cjs`, `tests/chat-photos.sql`, the
privacy proof.

### 11. Abuse of the server's jobs and doors

*Could go wrong:* someone calls a scheduled job's address, or an open door
(payments, places, reports), over and over, to run up costs, send mail, or
wear something out.

*Checked, and how:* every door a visitor can knock on now has a limit,
counted in one table of the database (`rate_events`): the table in
SETUP.md, "Every door" (the same as in the build's notes,
WEBSITE-94-LIMITS.md). Each scheduled job refuses to run again
sooner than its shortest gap (two minutes to an hour), however it is called,
so calling its address does not multiply its work or its emails. A door
that refuses says so with "429" and how long to wait.

Build 95 adds four: the monitor itself (at most once in five minutes),
*Send a test alert* (5 an hour per connection), *Check Supabase's keys* (6
an hour), and calls to Flutterwave's webhook with the wrong secret hash (30
in ten minutes per connection, D13; Flutterwave's own notices are never
limited). The monitor reads, and writes only its own record: nothing it
does changes the shop.

*Kept checked by:* `limits.test.cjs`, `csp-report.test.cjs`,
`tests/limits.sql` (in `tools/sql-tests.sh`); from build 95 also
`monitor.test.cjs` and `supabase-keys.test.cjs`.

### 12. Secrets

*Could go wrong:* a key ends up where somebody can read it: in a page, in
the repository, in the database where staff can read it, in a log.

*Checked, and how:*
- Before every deploy, the build step stops if anything that would be
  published holds a secret key, a service key or a card field (since build
  88), and if the platform's secret key is still in Netlify (since build
  77).
- All 58 files a browser downloads were searched again for a secret key, a
  private key or a service key, and no page script reads Netlify's
  settings.
- In the database: the email password is in a private row no signed-in
  person can read, the owner included; the push keys only the owner can
  read; the door keys are kept only as fingerprints.
- Logs: the functions' log lines were searched for keys, tokens, passwords
  and card numbers: none writes one. No card number or security code is
  ever typed into the website: card details go into Lenco's or
  Flutterwave's own window.
- Changing each key: KEYS.md.

*Kept checked by:* `secure-publish.test.cjs` (since build 95, also every file
an upload carries, for a key in a real one's shape), `security-scan.test.cjs`
(section 5), `one-key.test.cjs`, `build-site.test.cjs`.

### 13. Dependencies

*Could go wrong:* a library the website uses has a known fault, or a bad
copy of it is served.

*Checked, and how:*
- **The server functions use no outside packages**: only Node's own
  modules. Nothing to update, and nothing to be poisoned.
- **The two libraries the browser loads** (supabase-js 2.120.0 since build
  96, 2.118.0 before it, and Leaflet 1.9.4) are served from the website's
  own folder, at fixed versions.
  `dependencies.test.cjs` checks each against the sha256 in
  `assets/vendor/README.txt` in every deploy, and `vendor-npm.test.cjs`
  checks they are npm's own files, byte for byte (Leaflet less its
  source-map line).
- **Dependabot** (`.github/dependabot.yml`) looks every Monday for newer
  versions of those, of the test tools, and of the GitHub actions, and
  opens a pull request for each. The Tests workflow runs on it. Nothing
  merges by itself: `dependencies.test.cjs` fails if a workflow ever turns
  automatic merging on. A new version is proposed only after it has been
  out a week.
- `npm audit` on the test tools: no known faults (2 December 2026).

- **Build 95:** a served file must reach GitHub exactly as checked. Two of
  Leaflet's files, kept as npm gives them, had Windows line endings, and Git
  on Windows converted them on the way up (row 14). They are kept with plain
  line endings now, `dependencies.test.cjs` names any file in
  `assets/vendor` that has Windows ones, and `vendor-npm.test.cjs` compares
  them with npm's allowing for nothing else. The workflows themselves are read against
  GitHub's rules (`workflows.test.cjs`, row 13).

*Not done:* the GitHub actions are pinned by version (`@v4`), not by the
exact commit; Dependabot keeps them current.

*Kept checked by:* `dependencies.test.cjs`, `vendor-npm.test.cjs`, and from
build 95 `workflows.test.cjs`.

### 14. What a phone keeps (the customer app, build 99)

*Could go wrong:* the customer app's worker (`sw.js`) keeps copies on the
phone so the shop opens without a connection. It could keep something
personal (the account, an order, a payment's return, a chat photo) where the
next person to pick up the phone sees it; keep something the admin loads;
show an old or altered file after an upload; keep the site's answer for a
missing file as if it were a picture or a script; open another site from a
notification; or go on keeping after the switch is turned off.

*Checked, and how:*
- **Off as delivered.** With Settings › Shop app off the worker keeps
  nothing and answers nothing: the browser fetches everything itself, as
  with build 98's worker. The switch is the row `app` in `site_settings`,
  which anybody can read, like every row there, and only staff with
  Settings can change: the privacy proof shows both for the table.
- **A list, not a guess.** Kept: the home, shop, product, policies,
  compare, wishlist and FAQ pages (each is the same public `index.html`),
  the offline page, the scripts and styles, `config.js` (public), the
  public product list and product pictures. Never kept, and mostly never
  even answered: the account's pages, an order's page, a gift list, a
  payment's return, the admin and everything it loads (told apart by its
  address, by the page that asked and by the window that asked), every
  server function except the public product list and the picture service,
  the product list's preview, anything sent with a sign-in (`Authorization`
  or `apikey`), part of a file, and anything marked `no-store` or `private`.
- **Checked before it is kept.** A whole answer (200), from this site or
  openly from the picture store, never an opaque one. A page must be a page
  and a picture a picture, so Netlify's answer for a missing file (the
  shop's page) is never kept as one. A file whose address carries a
  fingerprint is kept only if its SHA-256 matches.
- **Pictures** only from the shop's own Supabase project (the one
  `config.js` names), only from the product buckets, never the chat's,
  and fetched without cookies.
- **Limits:** 30 pages besides the home page, 100 pictures.
- **Uploads.** Each deploy gives the worker a version worked out from the
  shop's files. A new version empties the old stores, carrying over only
  what cannot have changed, and the page says "A new version is ready ·
  Refresh"; it never reloads by itself.
  **Build 100:** the page says nothing. A new version takes over at once
  only when every shop page open in the browser answers that it updates
  quietly (a build 100 page); a page that does not answer within three
  seconds (build 99's, the offline page) is left alone and the new version
  waits, as browsers make it wait by default. The shop's page is never
  reloaded under the customer: the new version is loaded at the next page
  they open, or on their return after ten minutes away, and then only with
  nothing open over the page and nothing being typed. The admin's windows
  are not asked. Item 15.
- **Switched off,** every store is emptied: by the worker, which first lets
  any write under way finish and starts none after (row 16), and by the
  page itself, which also works with build 98's worker put back.
- **Build 98's worker put back** (RECOVERY.md, case 11) is a Netlify
  setting, `VBP_WORKER` = `98`, not a file changed by hand. The deploy
  publishes `tests/sw-build98.js` in place of `sw.js` only if its SHA-256
  is that of build 98's worker, and stops otherwise, so the setting cannot
  publish any other file as the worker; every deploy's log says so while it
  is set. The checks before each deploy never see the setting.
- **Notifications** carry a type. The admin's open `/admin.html` only; the
  customer's open only the shop's own pages. An address on another site,
  or not on its side's list, is refused.
- **The admin opened inside the customer app** goes back to the shop with a
  note. That is a convenience, not a lock: the admin still asks for its
  sign-in and two-step code, as before.
- **Nothing new leaves the phone.** The count of visits used to decide when
  to offer the app stays in the browser.
- **No script written into a page.** The new code is in files
  (`app-window.js`, `shop-app.js`, `offline.js`), allowed by the enforced
  script policy, and builds the page with `textContent` and `setAttribute`
  only. No new secret, and no new input on the server: the manifest
  function chooses between two fixed sets of details.

*Kept checked by:* `customer-app.test.cjs` (the worker, run with an
in-memory store and network), `customer-app.browser.cjs` (in Chromium, with
a phone's and an iPhone's sizes), `pwa-icons.cjs`, `build-site.test.cjs`,
`portal.browser.cjs` (section 10), `chat-push.test.cjs`, `monitor.test.cjs`,
`csp.browser.cjs`, `live-check-apps.test.cjs`; and the build's drills.

### 15. The app's tabs, the place kept, the strip, and a new version without a word (build 100)

*Could go wrong:* the place on a page, kept so that Back and a reload
return to it, could keep something personal or be read by another page;
the new Orders tab could show a guest somebody's orders, or one customer
another's; the strip's words, now the shop's own, could carry a script; a
remembered strip could be changed on the phone; a page could tell the
worker to take over when it should not; and the new code could reach a
site it did not reach before.

*Checked, and how:*
- **The place kept** is a number of pixels: in the page's own entry in the
  browser's history, and, for a reload, in the window's session store
  (`sessionStorage`, `vbp_place`) as the page's address and that number,
  nothing else. It is never kept for an order's page, the account, the
  Orders tab or a gift list; it is read once and removed, and used only
  when the same page is loaded again (a reload, Back or Forward), never on
  a new visit. The session store belongs to that one window and goes when
  it is closed. With Settings › Shop app off nothing is kept.
- **The Orders tab** (`/orders`) asks the database for nothing more than
  the account's own Orders page did: signed in, it is that page, under the
  same rules (each customer reads only their own orders: the privacy
  proof); a guest is told where their order's private link is, and the
  database is not asked for any order. Not for search engines (`noindex`), never
  in the sitemap, never kept for reading offline.
- **The strip's words** are put into the page exactly as build 78's
  announcement bar was (`fillSafe`): read inside a `<template>`, where
  nothing runs or loads; only bold, italics, a line break, a span and a
  link survive, every attribute is dropped, and a link keeps its address
  only if it is the shop's own, a web address, an email or a phone number.
  Settings › Homepage, as before, is changed only by staff with Settings.
  When it shows a shop's older words (from the Site Content tab), it reads
  the two rows the shop itself reads, puts the words in its own fields as
  text, and saves nothing until Save is pressed.
- **The strip remembered** on the phone (`localStorage`, `vbp_announce`) is
  the shop's public words, put in the same way, cut at 2,000 characters,
  and replaced as soon as the settings answer. Changing it on one's own
  phone changes only what that phone shows, and only until the page reads
  the settings.
- **"Updates quietly"** is asked only of this site's own windows (the
  browser lists no other site's to the worker), on a port of the worker's
  own. Saying yes lets a version the site itself published take over
  sooner; it cannot bring in any other file. A window that says no, or
  says nothing, keeps the browser's own rule.
- **No new site reached.** The tabs, the filter sheet, the place, the
  timeline, the strip and the quiet update ask nothing of any server that
  the shop did not already ask, and nothing of any other site. No new
  secret, no new server function, and nothing to run in the database (the
  one SQL file changed is the report, `supabase-status.sql`, which only
  reads). The new code is in the same files,
  under the same enforced script policy, and builds the page with
  `textContent`, `setAttribute` and `fillSafe` only.

*Kept checked by:* `app-feel.test.cjs` (the markup, the styles, the
place, the strip's choice of words, Settings › Homepage's older words,
the worker's and the page's quiet update, the timeline), `app-feel.browser.cjs` (in Chromium at a phone's
sizes: each tab, the guest's Orders tab asking for no orders, one
customer's orders never another's, the place, the strip),
`customer-app.test.cjs` (`/orders` never kept), `customer-app.browser.cjs`
(the quiet update with a real worker, beside build 99's page), and the
build's drills.

### 16. A payment made in Test mode holds nothing; the size and colour named (build 101)

*Could go wrong:* the stock a paid order holds (build 77) is what stops one
piece being paid for twice before the till rings the first sale up.
Letting a Test-mode payment hold nothing could become a way round it:
someone could mark a real order as a test to take a piece another customer
has already paid for. And the size and colour now named in the shop's
messages and in the cart could carry a script.

*Checked, and how:*
- **Who says an order was a test.** `pay_mode` is written only by
  `pay-start.js`, with the service key, from the shop's own setting
  (Settings › Payments, Test or Live), never from what the page sends.
  Test mode is the shop's own: without the preview key a Test-mode payment
  is refused (build 77). The database refuses `pay_mode` from anyone but
  the payment service, on an order made and on an order changed (the
  orders guard in `supabase-hardening.sql`), so neither a customer nor a
  member of staff can mark an order as a test. Its database checks are
  unchanged and pass.
- **What still holds.** A Live-mode payment holds exactly what it held
  before: its own pieces, for seven days, until the till rings it up or the
  order is cancelled or completed. An order whose mode was never written
  down (`pay_mode` empty: an order paid before the website began writing
  it, or one whose mode could not be written) is held, as before. Nothing about the
  gateways, the risk checks (build 91), the payment record (build 91),
  reconciliation or refunds changed, and no record is removed: a test
  order stays in Admin › Orders with its *TEST* mark.
- **Agrees with the database.** The database already counts no Test-mode
  order as a sale (`supabase-hardening.sql`) and never sends one to the
  till (`supabase-test-orders.sql`, build 85). The hold now does the same.
- **The words.** The size and colour come from the product feed, which
  shows them to everyone already. On the page they go in through `esc()`
  (the product page, the quick view, the cart, the payment summary, and
  the screen reader's words for the cart's buttons) or `textContent` (a
  card's badge). The checkout's messages are JSON, shown with
  `textContent`. No new server function, no new secret, no new site
  reached, and nothing to run in the database.

*Kept checked by:* `variant-sold-out.test.cjs` (the real payment functions:
a Test-mode payment holds nothing, a Live one holds only its own size and
colour, an order with no mode is held, and the naming rules),
`payments-77.test.cjs` (the hold, now tried in Live mode, and the three
checks for Test mode), `variant-sold-out.browser.cjs` (in Chromium, with the
real functions), and the build's drills.

### 17. Every message in the shop's words, the personal data on A4, passkeys and the fresh check (build 102)

*Could go wrong:* the words of every email, and of the chat's own
messages, are now the shop's, kept in a settings row: a line break in a
subject could start a header, a value filled in (a customer's name) could
be read again as a `{word}`, and the test email could become a way to send
mail of somebody's choosing. The personal data document could be made to
carry PDF code by what a customer typed. A passkey could sign in, or act,
for the wrong account (two people on one phone), or be made for another
address. A check that is meant to be fresh could be an old sign-in. And
closing an account needed only the open page (row 17).

*Checked, and how:*
- **The words.** Kept in `site_settings` (keys `emails`, `newsletter` and
  `chat`), which only the owner and staff allowed Settings may write, and
  which anyone may read, as every setting: the page says never to put a
  password, a key or anybody's private details in them. A subject is
  always one line, whatever is typed or filled in, and `send-email`'s
  `header()` encodes anything that is not plain ASCII. Values are filled
  in once, by a function, so what a customer typed is never read again for
  `{words}`. A `{word}` an email (or notification) cannot fill in, a `[[`
  left open, or words that are not text: the original words are sent,
  never brackets. Never editable: who an email goes to, when, a TEST
  payment's mark, the stock warning and the one-press stop link.
- **The test email.** `send-email`, kind `template`: staff allowed
  Settings only; one email of the list, by its name (60 characters at
  most); filled with made-up details; `[TEST]` in front of its subject and
  a first line that says so; ten an hour for one person; to an address
  that has the shape of one. Nothing the caller sends becomes the subject
  or the words (`emails.test.cjs` sends its own and finds them unused).
- **The document.** Made on the customer's device from their own data,
  exactly what the data file holds; nothing sent. Every text in it is
  escaped (backslash and both brackets) before it goes into the PDF, so
  words that look like PDF stay words; letters the standard fonts lack are
  printed as "?" (`data-pdf.test.cjs`).
- **Passkeys.** Supabase's own ceremony (supabase-js 2.120.0, already
  carried and checked by its sha256); the website keeps nothing of a
  passkey, and shows what Supabase lists (a name and two dates) as plain
  text. A passkey's number is checked to be letters, digits, `-` and `_`
  (8 to 80) before it goes into an address; a name is one line, with no
  invisible or direction marks, 60 characters at most. Passkeys are
  offered only on the address set in Settings (`vaultiqueboutique.com`)
  and its own subdomains, never on a preview; the browser itself refuses a
  passkey made for another address. The Permissions-Policy header leaves
  passkeys to the site's own pages, as browsers do by default. Off until
  the owner switches them on, in Supabase first.
- **The fresh check.** A second Supabase client, made for each check, that
  never saves its sign-in on the device and never refreshes it. Its login
  is compared with the page's: another account's passkey stops the action,
  and that sign-in is ended at Supabase at once. When the action is done
  the check's sign-in is ended too, but for a password change: Supabase
  ends every other sign-in of a login when its password changes, so the
  page takes the check's sign-in as its own (the same login, compared
  first). The last passkey is removed only with the password, so that a
  customer cannot lock themselves out.
- **Closing on the server** (`account-delete.js`). The check's token
  (`fresh`) comes in the JSON body. It is refused when missing (401, with
  "reload"), longer than 8,192 characters (without being sent anywhere),
  not accepted by Supabase (`/auth/v1/user`), another login's (403), or
  when its newest sign-in time (`amr`) is more than ten minutes old or
  more than two minutes ahead. What the token says of itself is read only
  after Supabase has accepted it. The admin list is still checked first:
  a login on it is never closed. CALLERS.md lists the two new lines, and
  `callers.test.cjs` finds them.
- **Nothing new reached.** No new secret, no new site, no new server
  function (one new helper, `_emails.js`), nothing in the database, and no
  change to Supabase.

*Not tried:* Supabase's real passkey service, a real phone's lock, and
Apple's and Google's passkey managers. The exchange was tried with
Chromium's test authenticator against a stand-in that checks the origin,
the challenge (once, five minutes), the signature and the counter, as
WebAuthn says. START-HERE.txt, step Z7, is the owner's check on the live
site.

*Kept checked by:* `account-delete.test.cjs` (32: 11 of them fail on build
101's function), `passkeys.browser.cjs` (65), `order-progress.browser.cjs`
(closing in Chromium), `emails.test.cjs`, `emails-same.test.cjs`,
`emails-settings.browser.cjs`, `data-pdf.test.cjs`, `chat-push.test.cjs`,
`chat-settings.browser.cjs`, `chat-notify.browser.cjs`, and the build's
drills.

### 18. An order's tracking history (build 103)

*Could go wrong:* a new table keeps every step of every delivery order,
with the name of whoever in the team wrote it and the page's own id for
it. A customer could read another customer's steps, or who wrote them; a
visitor with an order's number could read its history without the
order's own key; a step could be changed or removed after it was written,
and a history that can be rewritten is worth nothing in a dispute; a
customer, or staff without Orders ticked, could add steps or mark an
order delivered; a step sent twice (a second press, a courier's message
sent again) could be kept twice; a courier's link could be a script, or a
page that is not https; a name or a note could carry markup into the
admin page or the customer's; and an order with a problem could still be
marked delivered by itself by the 15-minute check.

*Checked, and how:*
- **Who reads it.** Row-level security is on: staff with Orders ticked
  read the table; visitors cannot read it at all, and a signed-in
  customer reads none of it directly. A customer reads their own orders'
  steps only through `order_tracking_mine` (200 orders at most; another
  customer's order gives nothing), and a visitor one order's steps only
  through its private link, `order_tracking_link`, which needs the order's
  own key (a wrong key, another order's key, a number that is not one:
  "not found", and nothing more). Either gives the time, the parcel, the
  step, the shop's words, the courier, the tracking number, a link and
  whether it was corrected; never who in the team wrote it, the page's id
  or a courier's own reference. The server's portal (`account-portal.js`)
  copies only the same into the customer's data file and its A4 document.
- **Who writes it.** Only the website's server (the service key) may add
  to the table, and only add. Staff add steps through
  `order_tracking_admin`, which needs Orders ticked (and the second step
  at sign-in, as every admin action since build 76); a customer, staff without
  Orders and visitors are refused. The till's door and the older courier
  box write the order as before, and a trigger copies what they wrote into
  the history, once.
- **Kept as written.** A trigger refuses every change and every removal,
  even by a role allowed to change the table; the one removal allowed is
  the order's own (its history goes with it). A mistake is put right by a
  new entry, a correction naming the entry it corrects, shown beside it;
  a correction is never corrected (the step is recorded again). Nobody is
  granted update or delete. The database's owner, typing in Supabase's
  own SQL Editor, is not stopped: it owns the database, and a restore
  from a backup must be able to write the history back.
- **Never twice.** Each entry keeps where it came from and that place's
  own id for it, and the pair is unique in the table: a second press, or
  a message sent again, is answered "already recorded" with the entry
  kept the first time. The same id on another order is refused, whether
  it comes after or at the same moment (row 18).
- **Links.** A courier's link is kept only when it is an https page
  (letters, digits, dots and hyphens for the site; no spaces, quotes or
  angle brackets), as the order's own link has been since build 89. The
  pages link it only when it still has that shape, and the older courier
  box in Admin › Orders now asks the same before it makes a link (the
  database already refused any other kind there).
- **Text, never markup.** Every name, note, courier and tracking number
  goes into the pages as text: `tracking.browser.cjs` writes a staff name
  and a note holding a script and a picture tag, and finds neither in the
  page.
- **Delivered only when it was.** Dispatched and Delivered move an order
  exactly as the till's own buttons do, and only once it has been rung up
  at the till; Delivered marks the order delivered by the shop only when
  every parcel's newest step says delivered. A step saying the courier
  could not deliver it, or a problem, holds the order: no reminder goes,
  and it is not marked delivered by itself until a later step. That is
  kept three times over: the 15-minute check leaves held orders out, its
  write asks the database again that the order is not held, and the
  database refuses that write while it is. When the hold lifts after the
  day has passed, the customer has the order's extra days again from that
  moment (three, as the till gives them). Collection orders never take
  courier steps.
- **Nothing new reached.** No new secret, no new site, no new server
  function and no new key. One new SQL file, which only adds (a table, a
  column on orders, triggers and functions); the hardening keeps the
  private link's function open to visitors (it is on its own list), and
  nothing else of the history. `order_tracking_add`, for the website's
  server, is not called by any function yet (build 105 will, for
  couriers).

*Not tried:* Supabase itself (the same rules ran on the stand-in), and the
admin page and the customer's pages on a real phone (the build's notes
list what only a phone can show).

*Kept checked by:* `tests/tracking.sql` (95), `tests/after-the-hardening.sql`
(its section 14), the privacy proof (`order_tracking` and its three
functions), `tools/db-check.sh` (steps 3 and 14), `tracking.test.cjs`,
`tracking.browser.cjs`, `order-progress.test.cjs`, `account-portal.test.cjs`,
`data-pdf.test.cjs`, `health.test.cjs`, and the build's 42 drills, each
caught.

---

### 19. Each step of a delivery told to the customer (build 104)

*Could go wrong:* the website now sends a customer an email and a
message on their phones for each step of a delivery, and keeps what
happened to each. A message could go twice (two runs at once, a run
stopped halfway through sending, a step the older emails already told)
or to the wrong person (another customer's phone, a phone shared by two
people, a phone whose customer signed out there); a customer could read
or change another's phones or choice, or what another was told; a
phone's address could make the server send requests where the customer
chose, as row 1 once did; a phone message could open a page that is not
the shop's; the shop's words for a step, and its name on the order page
(both now in Settings), could carry markup into a page; the data file
could give away a phone's push address or keys; and with the record
unreadable, the website could send anyway, and so send twice.

*Checked, and how:*
- **Never twice.** Each message (one step, one way: by email or on the
  phones) is taken in the database before it is sent
  (`order_message_claim`, the server's alone). The record holds one row
  for each order, step and way, so of two runs at once only one takes it
  (`order-messages.test.cjs` holds two runs at the door until both have
  asked). A message sent, or being sent, is never taken again, and
  neither is one whose sending was interrupted: nobody can know whether
  it went. Only a failure is tried again: an email for two days, as the
  website's emails always were; a phone message three times in all, and
  only when the push service may take it later. The older emails (on its
  way, the delivery details, the reminder, delivered, collected) are
  steps of the same record, and a step of the history they already tell
  is not told again.
- **In doubt, not sent.** If the record, the shop's switches or a
  customer's choice cannot be read, nothing is sent to customers that
  run, and the next run asks again; the jobs that are not messages
  (marking an order delivered when its day has passed, refunds,
  requests) carry on. Before `supabase-tracking-messages.sql` is run, the
  website sends exactly build 103's emails.
- **To whom.** The email goes to the order's own address, as before. The
  phone message goes to the phones the order's customer turned on in
  their account (a guest has none). A phone belongs to the account that
  last turned it on there, so a phone shared by two people is told about
  whoever turned it on last; signing out on that browser forgets it
  first, and signing out everywhere forgets all of that customer's
  phones. Ten phones at most for one customer: the oldest goes.
- **Who reads and changes it.** Row-level security is on for the three
  new tables. The record of messages: staff with Orders ticked and the
  owner read it, only the server writes it, and nobody is granted
  removal, the server included. A customer's phones and choice: no rule
  at all, so nobody reads them through the database interface, the owner
  included; only the customer's own four functions (signed in, their own
  rows) and the server's key reach them. Stopping a phone by an address
  that is not one's own stops nothing. The privacy proof tries every
  table and every function (now 142) as a visitor, two customers, chat
  staff, an order clerk and the owner.
- **A phone's address.** As private as the order's own link: only that
  browser, its push service and the shop know it. It is kept only when
  it is an https address of the right shape (checked by the function and
  again by the table), and the server sends only to Google's, Mozilla's,
  Apple's and Microsoft's push services (row 1's check), on port 443: a
  phone with any other address is left out before any request is made.
  It is never given back, not even to its customer: their account and
  their data file show each phone's name and dates, and
  `account-portal.js` asks the database for nothing more
  (`account-portal.test.cjs` checks the very question asked).
- **What a message opens.** The order's own page with its private link,
  which the customer already has in every email, or their account's
  order page when the order has none: always the shop's own address. The
  message is encrypted for that phone alone (RFC 8291), so the push
  service carries it without reading it.
- **Text, never markup.** A step's name holding braces or brackets, or
  longer than a line of sixty characters, is refused in Settings, and
  the emails, the phone messages and the order page keep the original
  name if one reaches them anyway. The admin's "Told to the customer"
  list is written as text: `order-messages.browser.cjs` puts a picture
  tag with a script in a step's note and finds it shown, never run.
- **Nothing new reached.** No new secret, no new site, no new key and no
  new server function. The phone messages use the chat's notification
  keys (made in Live Chats by "Notify me here"), and `order-progress.js`
  runs as it did, every fifteen minutes, with at most fifty messages to
  steps of the history in one run. One new SQL file, which only adds
  (three tables, five functions, a private setting).

*Not tried:* Supabase itself (the same rules ran on the stand-in); the
push services themselves (Google's, Apple's, Mozilla's, Microsoft's),
which were stood in for; real phones, Android or iPhone (the build's
notes list what only a phone can show); and Amazon SES with the new
emails.

*Kept checked by:* `tests/tracking-messages.sql` (51),
`tests/tracking-messages-between.sql`, the privacy proof (the three
tables and the four functions), `tools/db-check.sh`,
`order-messages.test.cjs` (82), `order-messages.browser.cjs` (37),
`order-progress.test.cjs`, `emails.test.cjs`,
`emails-settings.browser.cjs`, `account-portal.test.cjs`,
`data-pdf.test.cjs`, `health.test.cjs`, and the build's 25 drills, each
caught.

---

## What this review does not cover

- **The live services.** Supabase, Netlify, Lenco, Flutterwave, Amazon SES
  and Backblaze were not tried by this review. The database checks ran on a
  stand-in with Supabase's roles and rules; the checks by hand after
  `supabase-limits.sql` are in PRIVACY-PROOF.md.
- **The platform's own code.** Only the website's side of its two doors.
- **An outside test.** Nobody outside tried to break in. A test by an
  outside firm, against the live site and with written permission, is the
  next step if one is wanted.
- **People.** A message pretending to be Lenco, the bank or Netlify is the
  likeliest way in. Nobody at the shop should ever be asked for a key, a
  code or a password by phone or message.
- **Floods.** The limits stop one connection or one door being worn out. A
  flood from many places at once is for Netlify and Supabase to absorb.
- **The accounts that hold the keys** (Netlify, GitHub, Supabase, the
  gateways, AWS, Backblaze, the domain): each needs a strong password and
  two-factor sign-in. Not checked here.
- **Real phones** (build 99). The customer app was tried in Chromium at a
  phone's and an iPhone's sizes; Safari on a real iPhone and Chrome on a
  real Android phone were not. The build's notes list what only a phone
  can show.
- **Passkeys on real phones, and Supabase's passkey service** (build 102).
  Tried with Chromium's test authenticator and a stand-in for Supabase;
  step Z7 is the check on the live site.
- **Couriers' own systems** (build 103). The tracking history holds what
  the shop's staff and the till enter. Couriers sending their own steps
  are build 105, and will be reviewed then.
- **The push services and real phones** (build 104). The phone messages
  were sent to a stand-in for Google's, Apple's, Mozilla's and
  Microsoft's push services and shown in Chromium; step Z9 is the check
  on the live site, on a real phone (an Android phone and an iPhone each
  have their own push service, so trying both is better still).
