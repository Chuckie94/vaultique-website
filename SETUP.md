# Vaultique Website Admin — Setup (one time)

This connects your website to its own small database so you can log in and
manage product photos and content. It is completely separate from the POS and
never touches it. Products keep coming from the POS automatically.

You will do five short steps. It takes about 10 minutes.

> ### The SQL files, and the order they go in (build 76)
>
> **A shop that is already running** — this one — runs **only
> `supabase-hardening.sql`** from build 76 on: it is safe to run again, as
> often as you like, and ends with a report. Once it has been run, the older
> `supabase-*.sql` files **refuse to run** and say so, changing nothing,
> because each of them would quietly put back something the hardening took
> away. Wherever this guide says an older file "is safe to run again", that
> was true before build 76; it is not needed any more.
>
> **A brand-new Supabase project** runs every file once, in this order, then
> the hardening last:
>
> ```
>  1 supabase-setup.sql            15 supabase-chat-jobs.sql
>  2 supabase-chat.sql             16 supabase-chat-realtime.sql
>  3 supabase-chat-phase2.sql      17 supabase-chat-photos.sql
>  4 supabase-chat-phase3.sql      18 supabase-payments.sql
>  5 supabase-chat-phase4.sql      19 supabase-chat-mentions.sql
>  6 supabase-chat-phase5.sql      20 supabase-chat-handover.sql
>  7 supabase-chat-phase6.sql      21 supabase-analytics-live.sql
>  8 supabase-chat-phase7.sql      22 supabase-analytics-sources.sql
>  9 supabase-chat-phase8.sql      23 supabase-rewards.sql
> 10 supabase-chat-phase9.sql      24 supabase-signup.sql
> 11 supabase-chat-phase10.sql     25 supabase-new-arrivals.sql
> 12 supabase-fixes.sql            26 supabase-sold-out.sql
> 13 supabase-product-pulse.sql    27 supabase-browsing-towns.sql
> 14 supabase-analytics.sql        28 supabase-cart-pieces.sql
>                                  then supabase-hardening.sql
>
>  then, the three made after it (build 80):
> 29 supabase-pos-orders.sql       the platform's till: shows its door key ONCE
> 30 supabase-payment-history.sql  every online payment's history
> 31 supabase-order-progress.sql   an order's progress and the customer's buttons
>  and one more (build 81):
> 32 supabase-online-refund.sql    the platform's online refunds
>  and one more (build 83):
> 33 supabase-chat-reply-push.sql  telling a customer you have replied
>  and one more (build 85):
> 34 supabase-test-orders.sql      a test payment is never rung up at the till
>  and one more (build 87):
> 35 supabase-customer-requests.sql  customers' requests: cancel, return,
>                                  exchange, a problem
>  and one more (build 88):
> 36 supabase-lenco.sql            Lenco payments, an order paid once
>  and one more (build 89):
> 37 supabase-delivery.sql         delivery instructions, the courier and
>                                  tracking number
>  and one more (build 90):
> 38 supabase-shopping.sql         alerts, gift lists, reviews from buyers,
>                                  answers, preferences, the policies' order
>  and one more (build 91):
> 39 supabase-risk.sql             the fraud check's cases and the sealed
>                                  record
>  and one more (build 92):
> 40 supabase-backup.sql           the backups' and the restore check's records
>  and one more (build 93):
> 41 supabase-accounts.sql         staff sign-ins, sign out everywhere, two
>                                  factor for everybody, leaving the list
>  and one more (build 94):
> 42 supabase-limits.sql           limits per connection, the security
>                                  policy's reports, the privacy proof's
>                                  fixes
>  and one more (build 95):
> 43 supabase-monitor.sql          the record of each job's runs, and the
>                                  alerts
>  and one more (build 97):
> 44 supabase-agreement.sql        the checkout agreement on each order, and
>                                  the welcome email's record
>  and one more (build 103):
> 45 supabase-tracking.sql         an order's tracking history: each step,
>                                  kept as written, corrections beside it
>  and one more (build 104):
> 46 supabase-tracking-messages.sql  telling customers each step, once: the
>                                  record of each message, their choice of
>                                  emails, and their phones
>                                  then supabase-hardening.sql once more
> ```
>
> **Build 104, on a shop already running:** upload, then run
> `supabase-tracking-messages.sql` once (46 in the list above), pasted from
> the chat, after `supabase-tracking.sql`. The hardening is not run again,
> and nothing is set in Netlify. Until it is run, the emails are exactly as
> in build 103. Once it is run, customers are told each step of a delivery
> from then on, by email and on the phones they turn on, once for each
> step, and Admin › Orders shows what was sent. Then try it
> (START-HERE.txt, step Z9).
>
> **Build 103, on a shop already running:** upload, then run
> `supabase-tracking.sql` once (45 in the list above), pasted from the chat.
> The hardening is not run again, and nothing is set in Netlify. Until it
> is run, Admin › Orders and the customer's pages work exactly as in build
> 102. Once it is run, each delivery order in Admin › Orders has its
> tracking history and **Add a tracking step**; the courier details and
> short updates already given are kept in it, marked as kept before the
> history began. Then try it (START-HERE.txt, step Z8).
>
> **Build 98, on a shop already running:** upload. There is no SQL file to
> run, and nothing is set in Netlify. New in this build:
> `supabase-status.sql`, a report you may run at any time in the SQL Editor
> (paste it, Run). It only reads, and changes nothing. It shows every file
> above as *present*, *MISSING* or *PART MISSING*, in this order, and for
> each that is not present, what to run (`supabase-safety-check.sql` is
> listed too, as not needed).
> Under *After a restore* it shows the live-update list, the picture-storage
> rules and pg_net, each with the one statement that puts it back if it is
> missing. Once the backups are set up, each copy asks the same, and Admin ›
> Infrastructure Health shows what the newest copy found.
>
> **Build 97, on a shop already running:** upload, then run
> `supabase-agreement.sql` once (44 in the list above), pasted from the chat.
> The hardening is not run again, and nothing is set in Netlify. The welcome
> email goes by itself from the moment the upload is live (Settings ›
> Newsletter switches it off); the record of each try, and the checkout
> agreement on each order, are kept once the file is run. Then try both
> (START-HERE.txt, step Z2).
>
> **Build 95, on a shop already running:** upload, then run
> `supabase-monitor.sql` once (43 in the list above), pasted from the chat.
> The hardening is not run again, and nothing is set in Netlify. Then, in
> the admin, **Infrastructure Health**: alerts start switched off; tick
> "Send alerts", save, and press "Send a test alert". And set up the outside
> monitor, the one that can tell you the whole site is down ("Monitoring,
> alerts and the site is down", below).
>
> **Build 94, on a shop already running:** upload, then run
> `supabase-limits.sql` once (42 in the list above), pasted from the chat.
> `supabase-shopping.sql` (38) changed by two words in this build; its
> current copy came in the chat with build 94, and if build 92's copy was
> run, `supabase-limits.sql` makes the same change. The hardening is not run
> again, and nothing is set in Netlify now. ("Limits, the security policy
> and the proof of privacy", below.)
>
> **Build 93, on a shop already running:** upload, then run
> `supabase-accounts.sql` once (41 in the list above), pasted from the chat.
> The hardening is not run again for it: this build's copy of the hardening
> has the same rules, word for word, so running it again later keeps them.
> Nothing to set in Netlify. ("Staff accounts and leaving the list", below.)
>
> **Build 92, on a shop already running:** upload, then run
> `supabase-backup.sql` once (40 in the list above), pasted from the chat.
> Then set up the copies themselves ("Backups", below): until then there is
> no copy of the shop outside Supabase.
>
> **Build 91, on a shop already running:** upload, then run
> `supabase-risk.sql` once (39 in the list above). The hardening is not run
> again for it; this build's copy has Fraud & Risk among the rights that need
> two-factor, which `supabase-risk.sql` adds by itself. ("The fraud check,
> Fraud & Risk and the sealed record", below.)
>
> **Build 90, on a shop already running:** upload, then run
> `supabase-shopping.sql` once (38 in the list above). The hardening is not
> run again for it; whenever it is, this build's copy (or a later one) keeps a
> gift list's link and the review rule open to visitors. ("Shopping: compare,
> alerts, reviews from buyers, answers, gift lists, preferences", below, and
> "Policies" under Using the admin.)
>
> **Build 89, on a shop already running:** upload, then run
> `supabase-delivery.sql` once (37 in the list above). The hardening is not
> run again for it: the file opens its own door to the platform. Whenever the
> hardening is run from now on, this build's copy (or a later one) keeps it
> open. ("Delivery: instructions, the courier and tracking number, the
> invoice", below.)
>
> **Build 88, on a shop already running:** upload, then run
> `supabase-lenco.sql` once (36 in the list above). The hardening is not run
> again for it. Until it is run, Lenco is not offered ("Online payment with
> Lenco", below).
>
> **Build 87, on a shop already running:** upload, then run
> `supabase-customer-requests.sql` once (35 in the list above). The hardening
> is not run again for it: the file opens its own two doors to the platform.
> Whenever the hardening is run from now on, this build's copy (or a later
> one) keeps them open, and its report has the line *Customer requests*,
> which should say OK. Requests stay off until Settings > Customer Accounts
> switches them on ("Customers' requests", below).
>
> **Build 85, on a shop already running:** upload, then run
> `supabase-test-orders.sql` once (34 in the list above): from then on a
> payment made in Test mode is never rung up at the platform's till. The
> hardening is not run again for it; whenever it is, its report has the line
> *A test payment is never rung up*, which should say OK.
>
> **Build 84, on a shop already running:** upload only. No SQL file and no new
> setting. From now on Netlify runs the website's own node checks before it
> publishes, and stops if one fails (section 6, "Safe releases").
>
> **Build 83, on a shop already running:** upload, then run
> `supabase-chat-reply-push.sql` once. The hardening is not run again for it:
> the file opens its own four doors to the chat window. Whenever the hardening
> is run from now on, this build's copy (or a later one) keeps them open, and
> its report has a Chat notifications line, *Telling a customer you have
> replied*, which should say OK. The file is optional: without it the chat
> window simply never offers the notification.
>
> **Build 81, on a shop already running:** upload, then run
> `supabase-online-refund.sql` once. The hardening is not run again for it:
> the file opens its own three doors to the platform. Whenever the hardening
> is run from now on, this build's copy (or a later one) keeps them open, and
> its report has a fourth Platform line, for 32.
>
> **Build 80, on a shop already running:** run `supabase-hardening.sql` once
> more, this build's copy. Its report has a line for each of 29 to 31: each
> should say OK; one that says NOT RUN YET is run then (in that order), and
> the hardening once more after it. Those three are safe to run again.
>
> Upload the website **before** running `supabase-hardening.sql`, and wait for
> Netlify to say Published: the admin pages from before build 76 would take the
> database's new two-factor questions for a refusal. (`supabase-safety-check.sql`,
> from build 74, is not in the list: the hardening's report replaces it. Nor
> is `supabase-status.sql`, from build 98: it only reads, and may be run at
> any time.)

> ### Netlify's variables, all of them (build 79)
>
> Netlify › your site › Site configuration › **Environment variables**. A
> changed variable reaches the site at the next deploy (Deploys › Trigger
> deploy). Nothing else in the website reads a variable: this is the whole list.
>
> | Variable | Set it? | What it is | Read by |
> |---|---|---|---|
> | `SUPABASE_SERVICE_ROLE_KEY` | **yes** | This website's Supabase **service_role** key (secret: Project Settings › API) | every function that writes: orders, payments, staff logins, sign-up, email, rewards, the newsletter, the product pulse, the nightly clean-up |
> | `WEB_SUPABASE_SERVICE_KEY` | no | The older name for the same key; either one is enough | the same |
> | `SUPABASE_SECRET_KEY` | only when moving to Supabase's newer keys (KEYS.md, part 3) | Supabase's newer **secret** key (`sb_secret_…`, Settings › API Keys). When it holds one, it is used in place of the two above; anything else in it is ignored, and Infrastructure Health says so (build 95) | the same |
> | `WEB_SUPABASE_URL`, `WEB_SUPABASE_ANON_KEY` | only if the build log says the functions cannot read `config.js` | This website's Supabase address and public key | every function (`_seo-data.js`); the build step |
> | `SITE_SUPABASE_URL`, `SITE_SUPABASE_ANON_KEY` | no | Older names for the two above | every function |
> | `POS_REWARDS_KEY` | for Vaultique Rewards | The platform's rewards door's own key (its `tools/vbp-rewards-door.sql`) | `rewards.js`, `rewards-check.js` |
> | `LENCO_SECRET_KEY_LIVE` | for Lenco in Live mode (build 88) | Lenco's **API token** (Lenco dashboard › Lenco Pay). Secret. Also signs Lenco's webhooks | the payment functions, `lenco-webhook.js` |
> | `LENCO_PUBLIC_KEY_LIVE` | for cards through Lenco, Live | Lenco's **public** key, for its card window (public by design) | `pay-start.js` |
> | `LENCO_SECRET_KEY_TEST` | for Lenco in Test mode | Lenco's **sandbox** API token | the payment functions, `lenco-webhook.js` |
> | `LENCO_PUBLIC_KEY_TEST` | for cards through Lenco, Test | Lenco's **sandbox** public key | `pay-start.js` |
> | `LENCO_API_BASE_TEST` | for Lenco in Test mode | The sandbox API address **as Lenco gives it** with the sandbox token. Lenco's reference names no sandbox API address, so none is guessed | `_lenco.js` |
> | `LENCO_API_BASE` | **no**, unless Lenco tells you | Only to replace the live address in Lenco's reference, `https://api.lenco.co/access/v2` | `_lenco.js` |
> | `CARD_BINS_ZM` | **no**, not until the DPO build | The BINs (first 4 to 8 digits) of Zambian banks' cards, comma-separated, from your acquirer. Never used to route a card (the customer's answer does that); only to tell, after a payment, from the BIN the gateway gives, whether the card was Zambian | `_cardroute.js` |
> | `FLW_SECRET_KEY_TEST` | only once Flutterwave is approved and switched on | Flutterwave's **test** secret key | the payment functions |
> | `FLW_SECRET_KEY_LIVE` | only once Flutterwave is approved and switched on | Flutterwave's **live** secret key | the payment functions |
> | `FLW_WEBHOOK_HASH` | with Flutterwave | The phrase set as the webhook's secret hash in Flutterwave | `pay-webhook.js`, `pay-status.js` |
> | `POS_SUPABASE_URL` | no (the platform's address is built in) | The business platform's Supabase address | `products.js`, `product-pulse.js`, the rewards |
> | `POS_PUBLIC_KEY` | no (built in) | The platform's **publishable** key, public already | the same |
> | `POS_STATE_ROW` | no (100) | The platform's row the products are in, for the old way only | `products.js`, `product-pulse.js` |
> | `LOW_STOCK_AT` | no (3) | How few left counts as "only a few left" | `products.js` |
> | `ANALYTICS_KEEP_DAYS` | no (400) | How many days of raw visit records the nightly clean-up keeps | `site-prune.js` |
> | `CSP_REPORTS` | no | `off` stops the security policy's reports; the policy stays | the build step |
> | `CSP_SCRIPTS` | **no**: only if the scripts policy ever blocks something it should not | `report` puts the scripts part of the policy back to report-only (build 88). The deploy log and the health check say so | the build step; `health.js` |
> | `VBP_DEPLOY_GATE` | **no**: only for a day when a check is wrong, then deleted | `paused` publishes without running the checks first (build 84). The deploy log says so first and last, and the health check says so to anybody | the build step; `health.js` |
> | `VBP_WORKER` | **no**: only for a day when the customer app's worker itself is at fault, then deleted | `98` publishes build 98's worker in place of `sw.js` (build 99, RECOVERY.md, case 11): it keeps nothing, so the customer app's copies are no longer used. The deploy log says so on every deploy until it is deleted | the build step |
> | `URL` | never: Netlify sets it | The site's main address | sign-up links, the page after paying |
> | `FLW_API_BASE` | **never** | Where Flutterwave's API is; only the tests point it elsewhere | the payment functions |
> | `POS_SUPABASE_KEY` | **must not be there** | The platform's **secret** key, unused since build 77. Netlify will not publish the website while it holds one. | the build step (to refuse it); `rewards-check.js` (to say so) |

---

## 1. Create a new Supabase project (separate from the POS)
1. Go to https://supabase.com and sign in.
2. Click **New project**. Give it a name like `vaultique-website`.
   IMPORTANT: this must be a NEW project, not your POS project.
3. Set a database password (save it somewhere) and create the project.

## 2. Create the tables and image storage
1. In the new project, open **SQL Editor** (left menu) > **New query**.
2. Open the file **supabase-setup.sql** from this folder, copy everything,
   paste it in, and click **Run**.
3. You should see "Success". This created the photo/content tables, a public
   image bucket, and the security rules.

> **Already set this up before?** Run **supabase-setup.sql** again. It is safe
> to run more than once, and it adds the `site_settings` table that the admin's
> Settings section needs. Without it, Settings > General cannot save.

> ### Run `supabase-fixes.sql` as well
>
> **Everybody who set this up before today needs this, once.** Same place —
> SQL Editor > New query > paste the whole of **supabase-fixes.sql** > Run. It
> is safe to run again, and it drops nothing and deletes nothing.
>
> Two things were wrong in the database and neither announced itself:
>
> - **Orders placed by anybody not signed in were never recorded.** They went
>   to WhatsApp as always and the sale was fine, but the Orders tab never saw
>   them. On a shop with customer accounts switched off — which is how it
>   comes — that was every single order.
> - **A review could arrive already wearing the "Verified" badge.** That badge
>   means the shop confirmed this person bought from them. Nothing stopped a
>   review posted straight at the database from setting it, and once approved
>   it wore the badge with the shop never having ticked it.
>
> Running this file fixes both. Nothing on the website needs changing for it
> beyond the files in this package.

## 3. Create your admin login
1. Open **Authentication** > **Users** > **Add user** > **Create new user**.
2. Enter your email and a password. (Tick "Auto Confirm User" if shown.)
3. This email and password is how you log in to the website admin.
4. Run **supabase-setup.sql** once more. That is what puts you in the
   `admins` table, which is what every rule in the database asks about.

> **Then check who is in there, before anything else:**
>
> ```sql
> select email from public.admins;
> ```
>
> It should list you and nobody else. If it is **empty**, the file was
> being careful rather than failing: it only seeds itself when the project
> has exactly one account, so that a project which already had customer
> accounts cannot turn all of them into administrators. Name yourself
> instead:
>
> ```sql
> insert into public.admins (id, email)
> select id, email from auth.users where email = 'you@example.com'
> on conflict (id) do nothing;
> ```
>
> If it lists **anybody else**, remove them — `delete from public.admins
> where email = '...';` — and check again. Anyone on that list has the run
> of the shop.

### Who is the owner, and what that means

Everyone in `admins` can do everything in the admin, with one exception:
**deleting a conversation in Live Chats**. Ending a chat can be undone and
a deleted one cannot, so that one is the owner's.

Running **supabase-chat-phase5.sql** adds a `role` to the `admins` table and
makes the account that was added first the owner — the one that ran this
setup. Everybody else is an `agent`, which is everything they could do
before.

To see where things stand:

```sql
select email, role, added_at from public.admins order by added_at;
```

To name somebody else, or a second person:

```sql
update public.admins set role = 'owner' where email = 'someone@example.com';
```

And to take it back: the same line with `'agent'`. There is no rule saying
there must be exactly one owner — name as many as should be able to delete.

An agent signed in to Live Chats simply does not see the Delete button, and
the database refuses the request even if one is conjured up by hand.

### Everybody who signs in, and what each of them may do

Run **supabase-chat-phase10.sql** once. After it there is one kind of person:
everybody signs in at `/admin.html`, and a **role** decides what they see.

**Settings > Users & Roles** is the whole of it.

**Creating somebody.** *Create user* asks for their email address, then which
role. The site makes the login and shows you a temporary password once — write
it down or copy it, because it is not stored and cannot be shown again — and
the first time they sign in they are made to choose their own before they can
do anything.

**Roles.** Underneath is a card for each role, with a tick against every tab.
Two are there to start with, and both can be renamed, changed or deleted:

| | Administrator | Agent |
|---|---|---|
| Ticked | everything except deleting a conversation | Live Chats |

Add as many as the shop needs — *Stock*, *Orders desk*, whatever fits. Tick
what it may open, press **Save roles**, and everybody with that role picks the
change up the next time they load a page. Nobody has to be touched.

A role somebody is using cannot be deleted until they are moved to another one.

**What the ticks actually do.** Most of them decide which tabs the admin
draws. Two are enforced by the database as well, and are marked *enforced*:
answering chats, and deleting a conversation. Those two cannot be got round by
a page rewritten in a browser.

**The owner is never limited.** Whatever the roles say, the owner sees
everything, so no edit here can lock the shop out of its own admin. Only the
owner sees the Users and Roles cards at all, and the database checks it again
rather than trusting the page.

**Changing somebody's role** is the dropdown on their row. **New password**
gives them a fresh temporary one and makes them choose their own again — that
is what to press when somebody cannot get in. **Switch off** stops them — at
the database, not only on the page, once `supabase-hardening.sql` has been run
(before build 76 it only hid the admin from them) — and keeps their replies
readable in the conversations they handled.
**Remove** takes away their access and leaves their login alone: it may be a
customer account as well, and deleting it would take their orders with it.

**Naming another owner** is still a line of SQL, typed on purpose. An owner can
undo everything another owner decides, so it is not a button:

```sql
update public.admins set role = 'owner' where email = 'someone@example.com';
```

To see who exists at any time:

```sql
select email, display_name, role, active, must_change_password
  from public.admins order by added_at;
```

**One thing to set up first, in Netlify.** Making a login is the one job that
needs Supabase's *service role* key — the key that bypasses every rule in the
database. That key must never reach a browser, so it lives in Netlify and only
a server-side function ever holds it.

1. Supabase > **Project Settings** > **API**. Under *Project API keys*, copy
   the **`service_role`** key. (Not the `anon` one. The `anon` key is the one
   already in `config.js` and is meant to be public; this one is not, ever.)
2. Netlify > your site > **Site configuration** > **Environment variables** >
   **Add a variable**.
   - Key: `SUPABASE_SERVICE_ROLE_KEY`
   - Value: the key you copied
3. **Deploys** > **Trigger deploy** > *Deploy site*, so the functions pick it up.

Until you do that, the page still lists people, changes their roles and
switches them on and off — it only needs the key to *create* a login or set a
new password, and it tells you exactly this if you try without it.

**Since build 76 the website needs this key for two more things.** WhatsApp
orders are recorded in the Orders tab by the website's own `place-order`
function, which prices them from the catalogue and writes them with this key;
after `supabase-hardening.sql` nothing else may write an order. Without the key
the WhatsApp message still goes, so no sale is lost, but the order never reaches
the Orders tab. The newsletter's "send me a link to rejoin" email uses it too.

**If you ran an earlier version.** There used to be a second kind of login that
signed in at `/agent.html`. That page is gone and so is the separate list. The
old rows are left alone by the migration; these two lines clear them out when
you are ready, and are printed at the bottom of phase 10 as well:

```sql
delete from auth.users where id in (select id from public.chat_staff);
delete from public.chat_staff;
```

### A conversation belongs to one person

Run **supabase-chat-phase7.sql** once. After it, a conversation somebody has
taken cannot be answered by anybody else — the reply box goes grey for a
colleague, with their name on it, rather than two people answering the same
customer over each other.

That would be a trap if there were no way out of it, so there are three, and
none of them needs you:

- Nobody has taken it. Anybody may.
- **You** are the shop owner. You can always step in.
- The person holding it is **not at the desk** — their browser has said
  nothing for five minutes, or they have marked themselves *away*.

That last one is what stops a customer waiting behind somebody who has gone
home. Five minutes, not the two the little green light uses: somebody reading a
long message has not left.

**Handing one on.** The dropdown at the top of a conversation — the one that
says who is dealing with it — is also how you pass it to somebody else. Choose
their name and confirm. They are told straight away, on their phone if they
have turned that on. If they are away, it says so before you hand it over.

### Making a phone buzz

Also in **supabase-chat-phase7.sql**. When a customer writes, the database
tells the website, and the website sends a notification to every device that
asked for one — the same kind of buzz a message from anybody else makes, with
the panel closed and the phone in a pocket.

**Each person turns on their own device.** Open **Live Chats** on the phone
that should buzz and press **Notify me here**. That is it — there is nothing to
copy, no key to paste, and no Netlify variable to add. The shop's notification
keys are made by the owner's own browser the first time the owner opens **Live
Chats** after running **supabase-hardening.sql** (build 76), so nobody else ever
holds them; until then *Notify me here* says to ask the owner to open it.
(Up to build 75 the keys came written into the file, the same in every copy of
the website; build 76 retires those, and every device has to press *Notify me
here* once more.)

Do the same on every device that should buzz. A phone, a laptop and a tablet
are three separate presses; turning one off leaves the others alone.

**On an iPhone or iPad this only works from the Home Screen.** Safari will not
send a notification to a page in a tab — it is Apple's rule, not the site's.
Open the admin in Safari, press **Share**, then **Add to Home Screen**, and
open it from the icon that appears. Then press *Notify me here*. On Android
there is nothing extra to do.

**Who gets told.** A conversation somebody has taken buzzes only them. One
nobody has taken buzzes everybody, so it is not left sitting — that is the case
where a customer actually waits. If you would rather only you were told about
those, **Settings > Live Chat > Being told a customer is waiting** has a switch
for it, along with whether the notification shows what the customer wrote.

Turn that preview off if the shop phone is ever passed around or left face up
on the counter: a notification shows on a locked screen.

**There is nothing in the file to fill in or check.** It needs one thing it
cannot know — the address your website answers at — and rather than ask you to
type it, the admin panel tells the database the address it is being used at the
first time you open **Live Chats** after running the file. It follows you if you
move to another domain later, and it ignores Netlify preview builds, whose
addresses stop answering at the next deploy.

Only the shop owner's browser can set it, and that is a real boundary rather
than tidiness: a secret travels to that address, so somebody who could point it
elsewhere would be handed it.

So the order is: run the file and **supabase-hardening.sql**, upload the folder,
**the owner opens Live Chats once**, then everybody presses *Notify me here*.

**If the phones never buzz**, in this order:

1. Was **Notify me here** actually pressed on that device? It says *Notifying
   this device* when it is on.
2. On an iPhone — was it opened from the Home Screen icon, or from a tab?
3. Has the owner opened Live Chats at least once since running the files? That
   is what fills the address in and makes the keys. Check with:
   ```sql
   select data->>'siteUrl' as address, public.chat_push_key() is not null as has_keys
     from public.site_settings_private where key = 'chat_push';
   ```
   A blank address or `has_keys = false` means the owner has not — and that
   means no notifications at all, on purpose: a wrong address would fail
   silently, and a blank one is a state that fixes itself.
4. Supabase > **Database** > **Extensions**: `pg_net` should be enabled. The
   file turns it on, but a project can refuse.

A missed notification never costs a message. The nudge is wrapped so that if it
fails for any reason at all, the customer's message is still saved and still
appears in Live Chats — being told is a convenience, and the message is not.

**If the buzz comes late** (build 70). Every notification is now sent marked
**urgent**, which is what wakes a resting Android phone at once; before, it was
"normal", and a phone saving its battery held it back and handed it over later.
If a phone still buzzes late, it is the phone holding the browser back: on
Android, **Settings > Apps > Chrome** (or the browser the admin was added from)
**> Battery** set to **Unrestricted**, and its notifications allowed. One
notification is kept per conversation, so a phone that was off shows the newest
message rather than a pile.

**At the desk.** With the admin open, a customer writing now chimes and puts the
count in the tab title at once, on any page of the admin (Orders, Products,
Settings) and with the admin behind other windows, with a note in the corner and
the way to the chat. **Settings > Live Chat** still decides whether there is a
sound and how loud. A browser only plays a sound after the admin has been
clicked in once.

### Telling a customer you have replied (build 83)

The same kind of notification, the other way: a customer who has written in
the chat can be told when you answer, with the website closed and the phone in
a pocket. Run **supabase-chat-reply-push.sql** once (the hardening is not run
again for it; when it is, use build 83's copy or later). It stands on
the shop's own phone notifications above: until the owner has opened Live
Chats and somebody has pressed *Notify me here*, the database does not know
the website's address or keys, and customers are not offered it at all.

**What the customer sees.** After their first message the chat asks *Get a
notification when we reply?* with **Notify me**; their browser then asks them
to allow notifications. If they close the chat while still waiting for an
answer and have not turned it on, it asks once more, beside the chat button.
With the website still open they also see *We have replied to your message*
beside the chat button and the count in the tab's title.

**What it says.** *We have replied to your message. Tap to read it.*, under the
shop's name from Settings > General, and nothing of what was said: it shows on
a locked screen. Tapping it opens the website with the chat open.

**When.** Only for a reply within an hour of the customer's last message, as
asked: by then they have moved on, and a notification much later is noise.
**Settings > Live Chat > Telling a customer you have replied** changes the
hours (0 means any time while the chat is open, up to three days after their
last message, which is as long as their browser keeps the chat), or switches
the offer off.

**What is kept.** Only the address the customer's own browser gives for
notifications, and its two keys, against that one conversation: no name,
phone or email. Nobody can read it but the notification function. It is
deleted the moment the chat ends (the customer presses End, or you close it),
and one more than a week old is deleted whenever another is added.

**On an iPhone** it works only from the Home Screen, as for the shop's own
phones: Safari > Share > Add to Home Screen, then open the website from that
icon. Android, and Chrome, Edge and Firefox on a computer, need nothing extra.

### A green dot while somebody is typing

Run **supabase-chat-phase8.sql** once. After it, both sides show a small green
dot that breathes while the other person is writing — in the customer's window
when the shop is, and in Live Chats when the customer is. It sits where the
message will land and says nothing, because a dot is read faster than words.

It appears within about three seconds of somebody starting and goes within about
six of them stopping — both sides ask every three seconds, the same as
everything else in chat. Sending a message clears it at once, so a dot never
lingers promising a message that has already arrived.

Nothing to switch on and nothing to set. Two things worth knowing:

- **A conversation a colleague is holding shows no dot from you.** The reply box
  is closed there, and a dot would be promising the customer an answer you
  cannot send.
- **The dot beside the shop's name in the chat header is a different thing** —
  that one says whether anybody is at the desk, and it has not changed.

## 4. Put your keys into the website
1. In Supabase, open **Project Settings** (gear icon) > **API**.
2. Copy two things:
   - **Project URL**
   - **Project API keys > anon** (the "public" key)
3. Open **config.js** in this folder and paste them in:
   ```js
   window.VBP_CONFIG = {
     SUPABASE_URL: 'https://YOUR-PROJECT.supabase.co',
     SUPABASE_ANON_KEY: 'your-anon-public-key',
     IMAGE_BUCKET: 'product-images'
   };
   ```
4. Save the file.

## 5. Redeploy the website
Push the updated folder to your repo (or run `netlify deploy --build --prod`).

## 6. Safe releases (build 84)

### The checks before every deploy
Netlify's build step (`tools/build-site.cjs`) runs the website's own node
checks before it publishes anything: the server jobs and the build step
itself, under a minute, nothing to install. They run with **none** of
Netlify's settings, so no check can ever reach the real shop with a real key.

- **They pass:** the deploy log says `Checks: node: … files passed, … checks`
  and the website is published as always.
- **One fails:** the log ends with `BUILD STOPPED: the website's own checks
  failed`, names the check and what it found, and **nothing is published**:
  the site that was live stays live. GitHub's Actions › Tests says the same.
  Send that part of the log to whoever looks after the website.
- **For a day when a check is wrong rather than the website** (an urgent fix
  must go out): Netlify › Site configuration › Environment variables › Add
  `VBP_DEPLOY_GATE` = `paused`, then Deploys › Trigger deploy. The log says
  `THE CHECKS WERE NOT RUN` first and last, and the health check says
  `"deployChecks": "paused"` to anybody, until the variable is deleted (then
  Trigger deploy again). Never leave it there.

The browser and database checks need Chromium and PostgreSQL, which Netlify's
build machine does not have: they run on GitHub with every upload. A
critical one (payments, refunds, orders, sign-in, security) gets no second
try, and a check that skips is reported as skipped, never as passed.

### What is never published, and which scripts may run (build 88)

Two more steps in the same build, each in `tools/build-site.cjs`:

- **No secret key and no card field is ever published.** Before anything goes
  out, every file is read. The value of any secret Netlify holds (the service
  key, Lenco's and Flutterwave's secret keys, the platform's keys), anything
  shaped like a Flutterwave secret key, a Supabase key whose role is
  `service_role`, or a box for a card number, expiry or security code stops
  the deploy, naming the file and the setting, never the key. The site that
  was live stays live. If it ever happens: take it out of the file, **change
  the key where it was made** (it has to be treated as seen), put the new one
  in Netlify, and deploy again.
- **Which scripts may run is enforced.** The whole security policy stays
  report-only, and beside it the part that decides which scripts may run is
  enforced: this site, its own small inline scripts (by their contents), and
  Lenco's card window (`pay.lenco.co`, `pay.sandbox.lenco.co`). A script from
  anywhere else, on the checkout or any page, is blocked by the browser. If
  something you rely on is ever blocked: Netlify › Environment variables ›
  `CSP_SCRIPTS` = `report`, then **Trigger deploy**; the deploy log and
  `/api/health` (to an administrator) say so until it is deleted.

### The health check
`https://YOUR-SITE/api/health` answers anybody with one word: `"working"`
(this server answers, its service key is set, and the database answered just
now) or `"not working"`, with the build and whether the deploy checks are on.
From build 95 it adds whether the monitor itself has run in the last 45
minutes: `"monitor":"on time"`, `"late"`, or `"not set up"` before
`supabase-monitor.sql` and its first run. Nothing else. Signed in as an administrator, the admin can be told more:
which SQL files the database has had, every Netlify setting set or not (never
its value), and whether online payment can really start. The admin shows
these from build 89; `node tools/live-check.cjs https://YOUR-SITE` reads the
one word after every deploy.

### Release tags
When GitHub's Tests run is **green** for an upload to the main branch, the
Release tag workflow tags that commit `website-84`, `website-85`, … from
`assets/version.js`. GitHub › Code › Tags lists them: each is a build that
passed every check, and the commit it went up as. Nothing else is changed.
CHANGELOG.md says what each build changed.

### Who can change the website (for you to check)
- **GitHub:** the repository › Settings › Collaborators: everyone listed can
  upload a new build.
- **Netlify:** Team settings › Members: everyone listed can change settings
  and publish.
Remove anybody who should not be there. Nothing in the website changes this.

### A staging copy, when it can be made
A second copy of the website to try a build on before the shop sees it. It
needs a Supabase project of its own, and Supabase allows two free projects
per account: the website's and the platform's most likely use both. When a
project is free (or with Supabase Pro), the steps are:
1. A new Supabase project, `vaultique-staging`; run every SQL file in it in
   the order of section 2 (never the live project's data).
2. In GitHub, a branch called `staging`, with a `config.js` holding the
   staging project's address and public key.
3. Netlify › Site configuration › Build & deploy › Branches and deploy
   contexts › Branch deploys: `staging`. It gets its own address
   (`staging--YOUR-SITE.netlify.app`).
4. Netlify › Environment variables, each set for **Branch deploys** only: the
   staging project's service key, and Flutterwave's **test** key. **Never** the
   live service key, Flutterwave's live key, the platform's door keys or the
   email password.

---

## Using the admin
- Go to **https://your-site.netlify.app/admin.html** and sign in.
- **The admin signs in on its own**, apart from the shop. Signing in to the
  shop as a customer, in the same browser, never changes who is signed in to
  the admin, and signing out of one leaves the other as it was. After the
  upload that brought this (build 80), everybody signs in to the admin once
  more.
- **Products & Photos:** every product from the POS is listed. Upload a main
  photo plus extra photos (up to 10 in total) and up to 2 short videos per
  product, mark items Featured or New, hide a product from the site, or write a
  custom description. Changes save instantly.
- **Site Content:** edit the announcement bar, hero text and photos, your
  story, core values, testimonials, contact numbers, email, Instagram and
  payment methods. Click **Save content**.
- **Settings > General:** the business name, trading name, registration number,
  tagline and description; the country, city and address; the time zone,
  currency, date and number formats; your trading hours day by day; and whether
  the website is live, showing a coming-soon page, or in maintenance mode.
  The tagline and trading hours used to sit under Site Content and now live
  here, so the same value is not kept in two places.

  **The map in Find us** pins the places listed here: the physical address,
  plus any **Other shop locations** you add (a name and an address each). With
  one place it is a Google map pinned on the shop; with several, a map with a
  red pin on every one of them. Each address is looked up when you press Save,
  which takes about a second per new address. If one cannot be found you are
  told which, and it is listed without a pin — write it the way Google Maps
  shows it, with the town.

### Settings > Branding & Appearance

Your logos, colours, fonts and the shapes the storefront uses. A live preview
sits beside the form and repaints as you change things, so you can see the shop
before saving.

- **Colours.** Six of them. Every lighter and darker shade the site needs is
  worked out from those six, so you are not asked for fourteen. Where a pairing
  would be hard to read, a note appears under the preview saying which pairing
  and by how much. Those are advice, not a refusal — you can save anyway.
- **Fonts.** A short list of pairings that suit the shop. Changing either adds
  one request to Google Fonts.
- **Shapes.** Button style, product card style and how rounded corners are.
  Round things such as badges stay round whatever you choose.
- **Custom CSS.** For small adjustments once everything else is set.

Three things worth knowing:

- Branding applies to **the storefront only**. This admin keeps its own look on
  purpose, so a colour or a line of custom CSS that makes something unreadable
  can always be undone from here.
- **The app icon is its own upload, and it is yours.** *App icon* under Logos
  is the picture a phone puts on its home screen when somebody installs the
  shop. It is asked for separately from your logo on purpose: a header wants a
  wide mark on a transparent background, and a phone puts an app icon on a
  square and then crops that square to a circle or a squircle. A wide
  transparent mark sent through that comes back small, off-centre and floating.

  So upload a **square** picture, 512 by 512, with the mark well inside the
  edges. Leave it empty and the three tiles that ship with the site are used,
  exactly as before.

  One thing that cannot be fixed from here: **a phone reads the icon once, when
  the app is installed, and keeps it.** Changing this changes it for the next
  install. To see it on a phone that already has the shop, remove it from the
  home screen and add it again.

- **The social sharing image needs nothing but saving.** It used to need two
  lines pasted into `index.html` by hand, every time the picture changed —
  Facebook and WhatsApp read your page's HTML and never run scripts, so an
  image chosen in the admin could not reach them by itself.

  It reaches them now. `index.html` names one fixed address for the picture and
  the site answers that address with whichever image is chosen here. Choose it,
  save, and that is the whole of it.

  They cache a preview hard, so to check it, share the address with something
  after it — `yourshop.com/?x=1` — which makes them look again.

- **The old icon is never shown first any more.** The site used to carry the
  logo it was built with written into the page, so a browser painted that file
  while parsing and your own logo replaced it a moment later. Now the page
  ships with no picture at all in those four places and fills them in from what
  your browser saw last time, before anything is drawn. Somebody visiting for
  the very first time gets the shipped mark — they have never seen another one
  — and their second visit is right from the first frame.

### Settings > Contact & Social

Every way a customer reaches you.

- **Contact.** Business phone (shown as a link that dials), WhatsApp number,
  business email and a separate customer support email. What customers see is
  the support address, falling back to the business one. Paste a Google Maps
  share link and a **Get directions** button appears next to your address; leave
  it empty and the address from General is searched for instead.
- **Support hours** follow the trading hours in General unless you switch the
  override on, which starts you from those hours rather than an empty week.

  The Find us block shows **both timetables** when they differ: *Trading hours*
  is when the shop is open, *Support hours* is when somebody answers WhatsApp.
  Each carries its own "open now" chip, worked out in your time zone. While
  support follows the trading hours there is only one row, because printing
  the same line twice under two headings tells a customer nothing. The footer
  always shows the trading hours, since that line is about visiting.
- **Social media.** Type the handle only — `vaultique`, not a whole address. An
  icon appears in the footer for each one you fill in, and nothing appears for
  the ones you leave empty.
- **WhatsApp.** Orders and enquiries can go to different phones. The two message
  templates are what WhatsApp pre-fills, and a preview beside them shows the
  exact message a customer would send. They take `{business}`, and the order one
  also takes `{product}`, `{sku}` and `{price}`.

The WhatsApp numbers, email and Instagram handle used to sit in the Site Content
tab. They live here now, and that tab points at this section.

### Settings > Shopping

What customers see on a product and what they can do with it.

- **Product display.** Whether sold-out pieces appear at all, the badges on a
  photo, the low stock warning, the category line, the product code, whether
  reviews are shown, and which order the shop opens in.
- **What customers agree to before ordering** (Checkout). Always asked, with no
  switch to turn it off: no order goes on WhatsApp, from the cart or paid online
  until the customer ticks the box. The box holds your wording; the words
  "Privacy Policy" in it link to your privacy policy, and if the wording is ever
  left empty the standard words are used. The WhatsApp order message ends with
  *Privacy consent: given*. From build 97 each order also keeps the agreement
  itself ("The welcome email and the checkout agreement", below): when the box
  was ticked, when the order arrived, the IP address and these words as they
  were at that moment. Admin › Orders shows it.
- **Photos swipe by themselves.** Off unless you switch it on. Pieces with more
  than one photo move through them on their own, in the shop, on the homepage
  and on the piece's own page, at the pace you set (**Seconds on each photo**,
  4 is comfortable). A photo pauses while the customer points at it, stops for
  good once they swipe or tap through it themselves, and never moves for
  somebody whose phone asks for less motion.
- **Photos at the size the shop shows them** and **Second photo only when
  pointed at** (build 96). Both off unless you switch them on: less to
  download for each visitor, and far less of Supabase's monthly allowance.
  The first needs a line in `netlify.toml` first ("Scale: the product list,
  photos, busy days and the load test", below).
- **What customers can do.** Product enquiries on a sold-out piece, the
  wishlist, a share button, and whether new reviews can be written.
- **Ask for delivery instructions** (build 89). On unless you switch it off:
  the checkout asks for instructions for the courier when the customer
  chooses delivery ("Delivery: instructions, the courier and tracking number,
  the invoice", below).

Two of these look like duplicates and are not. **Show reviews** decides whether
the reviews you already have appear; **Customer reviews** decides whether new
ones can be written. Turning submissions off leaves what you have on show.

**About the low stock warning.** Whether only a few are left is worked out on
the server, and only the answer is sent for the warning. "A few" means three or
fewer; to change it, add `LOW_STOCK_AT` to your Netlify environment variables
(Site settings → Environment variables).

**The cart stops at your stock.** A customer cannot put more of a piece in their
cart than you have: once they hold all of it, the button says *all we have* and
plus stops working. To do that the website has to be told how many of each piece
a cart may hold, so the product feed now sends the stock count **up to 99**.
Plainly: for anything with fewer than 99 left, somebody pressing plus in the
cart could work out how many you have. Above 99 it says 99 and nothing more.

Stock moves while a cart waits. If a piece sells in the shop and leaves fewer
than a customer has in their cart, the cart comes down to what is left and says
so on that line, and the WhatsApp order never asks for more than you have.
Nothing is reserved by a cart: two customers can both have the last one in
theirs, exactly as before.

- **Checkout.** Ordering happens on WhatsApp, and these decide what gets asked
  for first. Anything you mark is collected in a short form when a customer taps
  the buy button, and folded into the message, so what reaches you is a complete
  order rather than "is this available?". Mark nothing and the button behaves as
  it always has, opening WhatsApp straight away.

  Nothing is stored on the site. The details travel inside the WhatsApp message,
  and a copy is kept in the customer's own browser so a returning buyer does not
  retype them.

  **WhatsApp checkout** off turns the shop into a catalogue: pieces and prices
  stay, the buy buttons go. **Guest checkout** is shown but locked, because with
  no customer accounts there is nothing for it to be the alternative to; it
  becomes a real choice once that section exists.

### Settings > Payments

Which ways of paying you accept, what each is called, what customers are told,
and the account details behind them.

**Airtel Money and MTN Money are not separate methods here.** They are both
mobile money, so Mobile Money is one method holding as many accounts as you
have — each with its provider, number and account name. Adding Zamtel Kwacha
later is adding a row, not asking for a new method.

**Cash and Payment on Delivery are kept apart on purpose.** Cash is paying in
person at the shop. Payment on delivery is paying whoever brings the order.

#### What is public and what is not

The website reads its settings with a public key, so **anything in the ordinary
settings table can be read by anyone**, whether or not the page shows it. Which
methods you accept, what they are called and the instructions customers see are
meant to be public and live there.

Your **bank details and mobile money numbers do not**. They are kept in
`site_settings_private`, a table with no public read rule at all, so they never
reach a customer's browser. Only a signed-in admin can read them. Send them on
WhatsApp when an order is agreed.

Those groups are marked in the admin. Because the instructions field *is*
public, the section checks it for anything that looks like an account number and
stops you — putting one there would undo the point of the private table.

> **This needs the SQL run again.** `supabase-setup.sql` now creates
> `site_settings_private`. It is safe to run more than once. Without it, the
> bank and mobile money details cannot save.

### Password reset ("Forgot your password?")

Both sign-in pages have it:
- **Admin** (`/admin.html`): **Forgot your password?** under the Sign in button.
- **Customer accounts** (`/account`): **Forgotten your password?**, which you can
  switch off in Settings > Customer Accounts.

The person types their email and presses the link. **Supabase sends the email**
through your mail service (Amazon SES, set up below). They click the link in the
email, choose a new password, and are signed in. On the admin, anyone with an
authenticator app set up must also enter their code, so an email inbox alone is
never enough to get in. The page gives the same answer whether or not the email
has an account, so it can't be used to find out who has one. Links expire, and
an expired link says so.

#### Setting up the email (once): Amazon SES, then Supabase

Supabase's built-in email is for testing only: it sends very few emails an hour
and only to your own team. Pointing it at SES makes reset emails reliable and
sends them from your own address.

**In AWS (the SES console, in the region you use):**
1. **Verified identities:** make sure `vaultiqueboutique.com` is verified (the DKIM
   records are in your DNS). If only an email address is verified, verify the
   domain instead.
2. **Account dashboard:** if it says *Sandbox*, press **Request production access**.
   In the sandbox, SES only sends to addresses you have verified yourself, so your
   customers' reset emails would never arrive.
3. **SMTP settings:** note the **SMTP endpoint** (for example
   `email-smtp.eu-west-1.amazonaws.com`), then **Create SMTP credentials**. Save
   the **SMTP username and password** it shows you. These are not your normal AWS
   access keys, and the password is shown only once.

**In Supabase (your website project):**
1. **Authentication > Emails > SMTP Settings** (older dashboards: Project
   Settings > Authentication): switch on **custom SMTP**:
   - Sender email: `no-reply@vaultiqueboutique.com` (any address on the verified domain)
   - Sender name: `Vaultique Boutique Point`
   - Host: your SMTP endpoint · Port: `587`
   - Username and password: the SES SMTP credentials. Save.
2. **Authentication > URL Configuration**:
   - Site URL: `https://vaultiqueboutique.com`
   - Redirect URLs: add both
     `https://vaultiqueboutique.com/admin.html?reset=1` and
     `https://vaultiqueboutique.com/account?reset=1`.
     A reset link will not work until these are added.
3. **Authentication > Emails > Templates > Reset Password**: replace the
   default with your own. For example:
   - Subject: `Set a new password for Vaultique Boutique Point`
   - Body:
     ```html
     <p>Hello,</p>
     <p>Someone asked to reset the password for this email address at
        Vaultique Boutique Point. If it was you, choose a new password here:</p>
     <p><a href="{{ .ConfirmationURL }}">Set a new password</a></p>
     <p>This link works once and expires soon. If you did not ask, ignore this
        email and your password stays as it is.</p>
     <p>Vaultique Boutique Point</p>
     ```
4. Optional: **Authentication > Rate Limits** controls how many emails can go out
   an hour. The default is fine for a boutique.

**Order emails too.** The same SES SMTP details work in **Settings > Notifications**
in the admin (host, port 587, username, password, sender email), for payment
confirmations and order messages.

**Test it:** open `/admin.html`, type your email, press **Forgot your password?**,
and follow the link in the email.

### Online payment with Lenco (build 88)

**Lenco by BroadPay Zambia is the website's primary gateway.** It takes
**Mobile Money** (Airtel Money, MTN MoMo, Zamtel Kwacha) and **Debit / Credit
Cards**. Flutterwave is kept, exactly as it was, and switched off until its
account is approved (the section after this one). Both are **off** until you
switch them on. **WhatsApp checkout does not change.**

**What the customer sees.** Their details, then **Website checkout**, then
the quote: each piece, any VAT, the delivery fee if you charge it online, the
total, and **How would you like to pay?**

- **Mobile Money**: they choose the network (only those you ticked), check
  the number (filled in from their details; a number for another network is
  caught before anything is sent): *A payment approval request will be sent
  to this number. Please check and verify the phone number is correct before
  proceeding.* Under it: *Payments are processed securely by Lenco.* They
  press **Pay K…**, and their phone shows a request from their network.
  - **Payment Authorisation Required**: *A payment approval request has been
    sent to 09\*\*\*\*\*\*28. Please check your phone and follow the instructions
    to authorise the transaction...*, *Waiting for your approval*, and
    **Check payment status**, **Choose another payment method**, **Cancel
    payment**.
  - After 90 seconds without an approval: *Didn't receive approval request?
    Please try again or use another payment method.*, with **Try again** and
    a small **Contact us** link that opens the website chat with the order
    number ready to send (WhatsApp, in a new tab, when the chat is off).
  - **Payment Successful**: *Your payment has been successfully processed.
    Thank you for shopping with* (your business name), with **View order
    details** (the order's page in their account when signed in; the order
    on the screen otherwise) and **Continue shopping**.
  - **Payment Unsuccessful**, with the reason (insufficient funds, a wrong
    PIN, not authorised in time, declined, over the account's limit), and
    **Try again** on the same order, **Choose another payment method**, or
    **Complete your order via WhatsApp**.
  - **Payment Cancelled** after **Cancel payment**: no money taken, and *if
    the approval request is still showing on your phone, please do not
    authorise it*. Try again waits until that request can no longer be
    approved (see *Nobody pays twice*, below).
  - A dropped connection is said plainly (*We were unable to connect to the
    payment service...*), and pressing Pay again shows the payment already
    made rather than sending a second one.
- **Debit / Credit Card**: *Your card details are entered in a secure payment
  window and are never kept by this website.* (Lenco is not named yet: one
  day the card itself may decide the gateway, below.) Lenco's own secure
  window opens over the page, and the page behind it now says *Payments are
  processed securely by Lenco.* They type the card there (with their bank's
  3-D Secure step if it asks); then **Payment Successful**, or **Payment Not
  Completed** if they closed the window.
- **Instant Bank Transfer** is not shown: Lenco's API and window take cards
  and mobile money only. It appears by itself once a gateway that takes it
  is connected.

No button names a gateway.

**Nobody pays twice for one order.** Lenco's API cannot withdraw a request
once it is on a customer's phone. So no second request is sent for the same
order for 90 seconds after the first (or until Lenco says the first failed),
even after **Cancel payment**; the same for a card while the bank is still
checking it. A press of Pay arriving twice, or pressed again after a dropped
connection, is one payment. A request approved after Cancel payment is still
the order's payment (the check-up keeps asking Lenco about it). And if two
payments for one order were ever both taken, the second is never counted:
you are emailed **Paid twice, refund one**.

**Zambian or international cards (ready, for later).** No card detail is
ever typed on the website, not even a card's first six digits: every card
detail goes into the gateway's own window. When DPO is connected for
international cards (a later build), the customer answers *Where was your
card issued?* under Debit / Credit Card, with **Card issued in Zambia** or
**International card**: Zambian cards go to Lenco, international cards to
DPO. The website is ready for it (`netlify/functions/_cardroute.js`), and
nothing changes today: every card goes to Lenco and nothing is asked. After a
card payment, Lenco gives the card's BIN (first six digits) beside its last
four, never the whole number; both are kept, and once `CARD_BINS_ZM` (the
Zambian banks' BINs, from your acquirer, set in that later build) is in
Netlify, Payment activity can show how many international cards you get and
how often a customer's answer was wrong. Until then nothing is guessed.

**Why it is safe.**
- The price is worked out on the server, from your POS prices and price
  settings. Lenco is asked for exactly that.
- **Card numbers never reach the website**: they are typed into Lenco's own
  window, served by Lenco (`pay.lenco.co`). The website has no card field, and
  a deploy stops if one ever appears. Lenco's other card API, which would
  put the card number on this server, needs PCI DSS certification and is not
  used.
- **Paid only on Lenco's word.** The server asks Lenco about the payment by
  its reference, with the secret token, and only exactly the order's amount,
  in the order's currency, under the order's reference, is paid. A browser
  saying paid, or a webhook on its own, changes nothing.
- **Webhooks are signed**: Lenco signs each notice with a key made from your
  API token, and the website checks the signature before reading it; then it
  still asks Lenco.
- **An order is paid once**, and a press of Pay arriving twice is one
  payment. If two tries at one order were ever both paid, the second is not
  counted, and you are emailed **Paid twice, refund one**.
- The secret token lives only in Netlify. A deploy stops if it, or any other
  secret key, is found in what would be published.

#### Setting it up (once)

1. **Your Lenco merchant account.** With Lenco (BroadPay Zambia), ask for, or
   find in the dashboard's **Lenco Pay** section:
   - the **API token** (live) and the **public key** (live);
   - the **sandbox** API token, sandbox public key, and the **sandbox API
     address** (Lenco's documentation does not print it; ask Lenco support,
     support@lenco.co, for it with the sandbox token);
   - **which ways of paying are activated** on your account: Airtel Money,
     MTN MoMo, Zamtel Kwacha, cards. Tick only those in step 5.
   - In the dashboard, set **who bears the fee** to **merchant (you)**. The
     website asks for "merchant" on every payment; a fee added to the
     customer's amount would make Lenco's amount differ from the order's, and
     such a payment is held for you to look at, never marked paid.
2. **Run `supabase-lenco.sql`** in the website's Supabase SQL Editor (after
   the files before it; it is safe to run again). Until it is run, Lenco is
   not offered.
3. **Add these in Netlify** › your site › Site configuration › Environment
   variables, then **Deploys › Trigger deploy**:

   | Key | Value |
   |---|---|
   | `LENCO_SECRET_KEY_TEST` | the sandbox API token |
   | `LENCO_PUBLIC_KEY_TEST` | the sandbox public key |
   | `LENCO_API_BASE_TEST` | the sandbox API address Lenco gives you, such as `https://…/access/v2` |
   | `LENCO_SECRET_KEY_LIVE` | the live API token, when you go live |
   | `LENCO_PUBLIC_KEY_LIVE` | the live public key, when you go live |

   Nothing else: the webhook needs no setting of its own.
4. **The webhook, in Lenco's dashboard** (Lenco Pay › webhook URL):
   `https://vaultiqueboutique.com/.netlify/functions/lenco-webhook`
   (Settings › Payments › Lenco shows the address to copy.) Lenco then tells
   the website at once when a payment succeeds or fails. Without it payments
   still complete: the page asks Lenco while the customer waits, and the
   fifteen-minute check-up asks about the rest.
5. **Settings › Payments**:
   - **Lenco › Use Lenco**: on. Tick what Lenco has activated on your account
     (Airtel Money, MTN MoMo, Zamtel Kwacha, Cards). Nothing unticked is
     offered.
   - **Online payment › Take payments online**: on, mode **Test**, **Offer
     Mobile Money** and **Offer Debit / Credit Card** as you wish. Save.
   - The Lenco section should show ✓ against the sandbox token, public key,
     address and the database, and say **Ready for Test payments**. Press
     **Check the keys with Lenco**: it charges nothing.
6. **Try it** with your preview key (`https://YOUR-SITE/?preview=YOUR-KEY`;
   in Test mode only you see Website checkout). Lenco's sandbox numbers and
   cards (its documentation, *Test Cards and Accounts*):

   | Mobile money | Network | Result |
   |---|---|---|
   | 0971111111 | Airtel Money | successful |
   | 0961111111 | MTN MoMo | successful |
   | 0972222222 | Airtel Money | fails: incorrect PIN |
   | 0962222222 | MTN MoMo | fails: not enough funds |
   | 0966666666 | MTN MoMo | fails: timed out |

   | Card | Number | CVV | Expiry |
   |---|---|---|---|
   | Visa | 4622 9431 2701 3705 | 838 | any future date |
   | Mastercard | 5555 5555 5555 4444 | any three figures | any future date |

   Check: the order shows **Paid ✓** and **TEST · no money moved**; the
   emails begin **[TEST]**; **Settings › Payments › Payment activity** lists
   the payment, and **Notices** lists Lenco's webhook once step 4 is done.
   (Zamtel has no sandbox number in Lenco's documentation: try it in Live
   with a small amount.)
7. **Live**: add the two live keys (step 3), redeploy, set the mode to
   **Live**, save, and make one small real purchase yourself on each network
   you ticked, and by card.

**To stop taking payments through Lenco**, switch **Use Lenco** off. Its ways
of paying go at once; a payment already under way still completes.

#### Is it connected? (Settings › Payments › Lenco)

Never a key, only whether each is there: the live and sandbox tokens and
public keys, the sandbox address, and `supabase-lenco.sql`; when Lenco last
reached the webhook; anything that reached it without a valid signature
(counted, with the last time); Lenco's last error; and **Check the keys with
Lenco**.

#### Payment activity (Settings › Payments)

Recent payments (both gateways), the ones **waiting** for a customer's
approval, **failed** ones with Lenco's reason, those that **need attention**,
Lenco's **notices** and what the website did with each, the **check-up**'s
last run and the gateways' errors, and every **change** to Settings ›
Payments (who, when, from what to what; private details by name only),
written by the database itself.

#### Refunds of Lenco payments

Lenco's API has no refund. Refund a Lenco payment from your Lenco account (a
transfer back to the customer's mobile money or card, as Lenco offers). The
platform's **Online Refund** says so for a Lenco payment (`no_refund_api`)
instead of sending anything, and the website never sends a Lenco payment to
Flutterwave.

### Online payment through Flutterwave (kept; off until approved)

**Since build 88 Flutterwave takes payments only once you switch it on**:
Settings › Payments › **Flutterwave › Use Flutterwave**. Do that only once
Flutterwave has approved your merchant account. Switched on, it takes any way
of paying Lenco does not (for example cards, if Lenco has not activated them
for you), on Flutterwave's own page, exactly as before. Switched off, nothing
is sent to Flutterwave; payments already made through it are still checked by
the fifteen-minute check-up and can still be refunded. Everything below is as
it was.

#### Flutterwave, as before

Customers can pay by card or mobile money through **Flutterwave**. It is **off**
until you switch it on. **WhatsApp checkout does not change**. Every piece
says **Buy**, in gold (build 85), and the details end with **Website checkout**
(gold, first: the way described here) and **WhatsApp checkout** (green, as
always). Website checkout appears only once Flutterwave's key for the mode
chosen is in Netlify: switched on before that, customers see WhatsApp checkout
alone.

**What the customer sees.** Their details (name, phone, email, and address if
delivering), then a **quote**: each piece, any VAT, the delivery fee if you
charge it online, and the total. They press **Pay K…**, pay on Flutterwave's
secure page, and come back to **Payment received — order VB-XXXXX**. The
order appears in the **Orders** tab with a green **Paid ✓** badge. An email
confirmation goes to the customer and to you automatically.

**Why it is safe.**
- The website never says how much to charge. The server works the price out
  from your POS prices and your price settings, the same way the page shows
  them. A customer who edits the page pays the real price anyway.
- Card numbers and PINs are typed on Flutterwave's page, never on yours.
- An order is marked Paid only after the server has asked Flutterwave directly
  and the amount, currency and reference all match. A fake "paid" message does
  nothing, and nobody can mark an order paid from a browser or an admin login.
- The secret keys live only in Netlify, never in the admin or the website.

#### Setting it up (once)

1. **Flutterwave account.** Sign up at flutterwave.com as a business and
   complete their checks. You can test straight away. Live payments start
   once Flutterwave approves you.
2. **Run `supabase-payments.sql`** in the Supabase SQL Editor (it is safe to run again).
3. **Add these in Netlify** > your site > **Site configuration** >
   **Environment variables** > **Add a variable**:

   | Key | Value |
   |---|---|
   | `FLW_SECRET_KEY_TEST` | Flutterwave dashboard > Settings > API keys, **test** secret key (starts `FLWSECK_TEST-`) |
   | `FLW_SECRET_KEY_LIVE` | the **live** secret key, once Flutterwave has approved you |
   | `FLW_WEBHOOK_HASH` | a long random phrase you make up, such as 30 mixed letters and numbers |
   | `SUPABASE_SERVICE_ROLE_KEY` | already there if you set up logins (see above) |

   Then **Deploys** > **Trigger deploy**.
4. **In Flutterwave** > Settings > **Webhooks**: URL
   `https://vaultiqueboutique.com/.netlify/functions/pay-webhook`, and
   **Secret hash** exactly the same phrase as `FLW_WEBHOOK_HASH`. Save.
5. **Settings > Notifications**: make sure the email account is set up and the
   test email works, because that is what sends the confirmations.
6. **Settings > Payments > Flutterwave**: switch **Use Flutterwave** on (build
   88), then **Online payment**: switch it on, leave the mode on
   **Test**, and save. The line at the top should show ✓ against every item.
   **While the mode is Test, only you can pay online** (build 77): customers
   see no **Website checkout** at all and order on WhatsApp as usual. You see it by
   opening the shop with your preview key, `https://YOUR-SITE/?preview=YOUR-KEY`
   (**Settings > General > Preview key**). The website itself refuses a test
   payment from anybody else, whatever their browser sends.
7. **Try it** on your phone: open the shop with your preview key, add something
   to the cart, press **Website checkout**, and pay with one of Flutterwave's test cards
   or test mobile money numbers (listed in their documentation under
   "Testing"). Check the order shows **Paid ✓**, and beside it **TEST · no money
   moved** (build 76, once `supabase-hardening.sql` has been run). Test payments
   are not counted in the Dashboard's or Analytics' sales, the page after paying
   says **Test payment received**, and both confirmation emails begin
   **[TEST]** and say no money was taken (build 77). **And the platform never
   rings it up** (build 85, once `supabase-test-orders.sql` has been run): it is
   kept off the till's list of orders, and refused if rung up by hand.
8. When you are ready, set the mode to **Live**, save, and make one small real
   purchase yourself.

**To stop taking online payments**, switch **Take payments online** off. The
button goes at once. Any payment already under way still completes and is recorded.

#### Is it connected? (the top of Settings > Payments)

The line at the top checks the connection without charging anybody, and
never shows a key:
- **Each key** is looked at: a test secret key starts `FLWSECK_TEST-`, a live
  one `FLWSECK-`. One that does not look right is named, with where to find
  the right one in Flutterwave's dashboard.
- **The webhook:** when Flutterwave last reached it, and whether something
  reached it with the wrong secret hash, which is how a phrase typed
  differently in Netlify and in Flutterwave shows up.
- **Check the keys with Flutterwave** asks Flutterwave whether it accepts the
  keys. It charges nothing.

#### The fifteen-minute check-up

Every fifteen minutes the website asks Flutterwave about every payment of the
last three days it has not heard back about, and about any Flutterwave itself
reported failed (a customer can try again on the same page and pay). A payment
found paid is recorded exactly as if the customer had come back: the order
says Paid, and the emails go once. So a customer who pays by mobile money and
puts the phone away is never left with an order cancelled as walked away from.
It needs nothing from you: Netlify runs it on its own (`netlify.toml`), and it
does nothing until the keys are set. From build 81 it also follows any online
refund still on its way.

#### Refunds through the platform (build 81)

The platform's **Sales › Online Refund** (platform 510) refunds a payment made
online, through this website, so the Flutterwave keys never leave this
website's Netlify.

1. The platform finds the payment through its own door: by the order number,
   the receipt or invoice number it gave the sale, or Flutterwave's references.
2. It asks for the refund: the amount, the reason, who asked and their role.
   The website writes it down **before** anything is sent, and refuses more
   than can still be refunded, or a second refund of an order while the first
   is waiting for Flutterwave's answer.
3. `pay-refund.js` sends it to Flutterwave with the key for the payment's own
   mode (a test payment with the test key), and records the answer: **pending**
   (on its way), **completed**, **failed** or **refused** (nothing refunded,
   with Flutterwave's words). Each step has its date and time.
4. An answer lost on the line is **never sent again**. The website asks
   Flutterwave what happened, and finds it in Flutterwave's own list of
   refunds. Only when that list has shown nothing, twice, half an hour after it
   was sent, is it taken as never made.
5. **Completed** comes from Flutterwave. Switch on Flutterwave's refund
   webhook (**Settings > Webhooks**, the same address as the payment webhook),
   and it arrives at once. Without it, the website asks Flutterwave whenever
   the platform asks, and every fifteen minutes. A refund notice is never
   believed on its own: the website always asks Flutterwave.

An order the platform has not rung up yet is refunded **whole**, and cancelled
at once so it can never be rung up afterwards. If Flutterwave says no, it is put
back as it was. The order then says **Refunded** or **Part refunded** on the
customer's page and in Admin › Orders, and **Payment history** shows each step.
The customer gets the refund email (build 78's words) when the shop ticked it:
within seconds while the platform follows the refund, otherwise at the
fifteen-minute check.

Nobody can delete a refund or change what it asked for, and where it stands
only moves forward. Administrators can read the refunds; nobody else can.

**Limits** (build 77): one phone number can start 5 payments an hour, and one
connection 8 (the connection limit needs `supabase-hardening.sql`, build 76 or
later).
The whole shop's ceiling is 1,000 an hour, there only as a backstop. Nobody
paying normally meets any of them.

#### Delivery in online payments

**Settings > Delivery > Delivery in online payments** decides whether the
delivery fee is added to the total before paying.

- **Off** (the default): customers pay for the pieces only and are told
  delivery is settled separately, as it is today.
- **On**: the fee appears in the quote and is part of the payment. Customers
  who collect are never charged delivery. Choose **How the fee is worked out**:
  - **One standard fee for everywhere:** your **Standard delivery fee**, free
    above **Free delivery over** if you set it.
  - **By the customer's town and the parcel's weight:** the courier's flat
    rates, set out in the table described below.

#### Delivery fees by town and weight

Your courier charges a flat rate per parcel, set by the **zone** of the town it
goes to and the parcel's **weight tier**. With this method chosen, four more
groups appear under Settings > Delivery:

1. **Parcel weight tiers.** Enter the small parcel limit and the medium parcel
   limit in kg (they start at 5 and 15). Up to and including the small limit
   is **small**. Over that, up to and including the medium limit, is **medium**.
   Anything heavier is **large**.
2. **Zone fees.** There are three zones, each with a name for your own
   reference and a fee for a small, medium and large parcel. The boxes start
   empty: enter your courier's rates. Leave a box empty if that parcel size
   cannot go to that zone. **0** means free.
3. **Towns.** Add every town customers can choose, each with its zone. At
   checkout, a customer paying online for delivery picks their town from this
   list.
4. **Pieces with no weight, and large orders.**
   - The parcel weight is each piece's **Unit weight (kg)** from your POS,
     multiplied by how many are in the cart, all added up. If a piece has no
     weight in the POS, you choose between **Do not price delivery online**
     (the safe default) and **Count it as a set weight** (you give the kg).
     Filling in the weight in the POS avoids the question entirely.
   - **Extra charge for large orders:** optionally, add a flat amount once an
     order holds a set number of pieces.

**Free delivery over** still applies, and is checked last.

**What the customer sees:** the quote shows a line such as *Delivery to Kitwe ·
5.5 kg* with the fee, and the town is added to the delivery address on the order.

**What is never guessed:** if a town isn't listed ("My town is not listed"), a
zone has no fee for that parcel size, or a piece has no weight, delivery is
**not** priced online. The customer is told to collect in person or order on
WhatsApp so you can quote them. Nothing is charged as K0 by mistake. The admin
refuses to save a table that can't work, for example towns in a zone with no
fees, the same town listed twice, or a medium limit below the small one.

**Payments nobody finished.** If a customer opens the payment page and walks
away, the order shows **Awaiting payment**. After three hours it is marked
**Payment not completed** and cancelled, so it no longer counts as a sale. If the
money arrives late after all, the order comes back as **Paid**. Nothing was set
aside for it meanwhile, so the shop's email about it then begins **[CHECK
STOCK]** (build 78): check the piece is still there before confirming the
order, and if it is not, refund the customer from your Flutterwave dashboard.

### Vaultique Rewards on the website

The points live on the business platform, and only there. The website never
keeps a customer's name, phone, email, balance or sales from the platform: it
asks the platform about one verified customer at the moment it needs to, and
shows them only their points and what they are worth.

It asks through the platform's **rewards door** (website build 68, the
platform's build 469): one customer's points by their number, with the four
rewards figures from Settings, or the email to send a code to, and nothing
else. The door keeps its own limits (1,000 points questions and 20 emails an
hour, 3 for any one number), so its key cannot be used to copy the customer
list out.

**Setting it up, once**
1. Run **supabase-rewards.sql** in this website's Supabase SQL Editor (not the
   platform's). Every line of its last result must say **OK**.
2. Run the platform's **tools/vbp-rewards-door.sql** (its build 469) in the
   **platform's** Supabase, and put the key it shows once into Netlify as
   **POS_REWARDS_KEY**. **SUPABASE_SERVICE_ROLE_KEY** (this website's own)
   must be there too. Open `/api/rewards-check`: it should say
   `"source":"door"`. Since build 77 the door is the only way: the old one,
   reading the whole business with the platform's secret key
   (**POS_SUPABASE_KEY**), is gone, and Netlify will not publish the website
   while that key is still among its variables. Until the door is set up, the
   rewards say they cannot be reached just now.
3. **Settings > Notifications** must be able to send email: the code goes
   by email.
4. **Customer accounts** must be on (Settings > Customer Accounts).
5. On the platform, set the **milestone** and its **value** (Settings > Sales >
   Customer Loyalty). Until then points show but cannot be used.
6. Turn on **Vaultique Rewards on the website** in **Settings > Shopping**.

**For the customer**
- In their account, they type their **customer number** (on their receipts)
  and are sent a 6-digit code at the email on their platform record. The
  website never shows that email, or says whether the number exists.
- A number with no email on the platform, or on two records, goes to
  **Admin > Rewards** for you to check on the platform and approve.
- Not registered yet? They ask to join. Register them on the platform, then in
  **Admin > Rewards** type the customer number the platform gave them and press
  **Link**: their website account is linked at once, and they see their points
  (their welcome points first) next time they open their account.
- Linked, they see their points, what they are worth and the milestone, and
  can use them on a WhatsApp order. Points are not offered when paying online
  yet.

**For the team (Admin > Rewards)**
- A WhatsApp order using points says *Rewards: customer number VB0007, use
  60,000 points (−K30.00). Ref RW-ABC234.* Ring it up on the till **under that
  customer** (not Online Customer), press **Redeem points**, then mark it
  **Rung up on the till** here. Cancelled? **Release** the points.
- Until then the website shows the customer their points less what is
  promised, so the same points cannot be used twice.

### Settings > Homepage

The announcement bar, the hero, your story, the core values, and which
sections appear in what order.

- **Announcement bar.** On or off, and what it says. `<b>bold</b>`, `<i>italics</i>`,
  `<u>underline</u>`, a line break (`<br>`) and a link (`<a href="#/shop">…</a>`)
  work. Any other tag is taken out, keeping only its words (build 78): no
  picture, script or styling can be slipped in through it.
- **Hero.** On or off, the three rotating photos, the small line, both heading
  lines, the subtitle, and the button. Leave the button's link blank and it goes
  to the shop as it always has; `#/policies` or `/policies` sends it to a page on
  your site, a full `https://` address opens elsewhere in a new tab, and
  `mailto:` and `tel:` work too. Any other kind of link is ignored by the shop
  front (build 78), even one written straight into the database, and the button
  goes to the shop. The promotional banner's button works the same way.
- **Our story.** The heading and two paragraphs. Clear a paragraph and it goes
  rather than reverting to the words the site shipped with.
- **Core values.** The row of promises under the story. Leave the list empty to
  keep the four the site came with, or add your own — three or six work as well
  as four, and each gets a mark automatically.

A few things people look for here live elsewhere on purpose, each in one place:
the **footer tagline** is in General, **payment information** is in Payments, the
**customer care panels** will be in Customer Care, and the **newsletter wording**
in Newsletter.

- **Testimonials.** Quotes you write yourself, shown after the reviews customers
  actually leave. Real reviews always come first and yours fill what is left.
- **Lookbook photos.** Six squares for the lookbook band.
- **Philosophy band.** The photo beside "The Vaultique philosophy". Leave it
  empty and the navy text fills the band on its own, with no blank space.
- **Promotional banner.** A band for a sale or an announcement. It stays hidden
  until you switch it on *and* give it a headline, and you place it in the
  section list below.
- **Sections.** Everything between the hero and the footer: switch a section off,
  move it with the arrows, and give it your own heading. Leave a heading blank to
  keep the wording the site came with. The hero is not in the list — it has its
  own switch above, because it is the frame rather than the contents.

**Best sellers** are ticked in **Products & Photos**, next to Featured and New.
Your POS knows what sells but the product feed deliberately carries no sales
figures, so this is your choice rather than a number's.

> **The SQL adds a column** for that tick. `supabase-setup.sql` is safe to run
> again and does the rest of nothing.

**The Site Content tab is gone.** Everything it held now lives in Settings: the
homepage here, contact details in Contact & Social, payment methods in Payments,
the tagline and trading hours in General.

### Settings > Customer Care

The help panels on the home page, and the questions customers ask before they
buy.

> **Most of what you would expect here is already set, elsewhere — on purpose.**
> Support email, phone and WhatsApp are in **Contact & Social**, along with
> support hours, which the site already shows beside your trading hours.
> Delivery information is in **Delivery & Collection**, payment information in
> **Payments**. And all seven policies — Privacy, Terms, Return, Exchange,
> Delivery, Cancellation and Payment — were **already written** in the Policies
> tab, along with fifty-seven more. Nothing here repeats any of it.

#### The help panels

Your home page shows four. **Three of them had their wording written into the
site itself and could not be edited from anywhere** — that was the real gap this
section fills.

They are a list now: add, remove, reorder, retitle, choose an icon. Opening the
section shows the four you already have, filled in and ready to change. Remove
them all and the site falls back to exactly those four rather than showing an
empty band.

**A panel can borrow its answer** from the section that owns it. Set *Where the
answer comes from* to Delivery and the panel shows your real areas, fees and
collection address; set it to Payments and it lists your real methods and
instructions — which is how the How to pay panel already worked. Change a
delivery fee once, in Delivery, and the panel follows.

**Each panel can link to a policy**, chosen by name from the ones you actually
have. A Returns panel offers *Read the full policy* under it, so the short answer
and the long one finally point at each other. A panel naming a policy you later
delete simply stops offering the link rather than sending anyone nowhere.

#### The FAQ

Questions that open when tapped, at their own address `/faq`, and placeable in
the Homepage section list like any other band.

Each answer can link to a policy too. At the end there is a WhatsApp button,
because a question you have not answered is the one somebody needs answered.

It stays hidden until you have written at least one question, whatever the
switch says — a heading over nothing helps no one.

#### The policies themselves

They stay in the **Policies tab**. They are long documents rather than settings,
and a settings page cannot be a better editor for sixty-four of them than the tab
built for exactly that. What is new is that a panel or a question can now point
at one.

### Settings > SEO

How the shop describes itself to search engines, and to whoever sees a link
shared in WhatsApp.

#### Your pages have real addresses now

The site used to live behind a `#`: `#/shop`, `#/policies`, `#/product/WF-1`.
Everything after a `#` is the **same address** to a search engine, so Google saw
one page. A sitemap would have listed one entry and every canonical URL would
have been identical.

They are real paths now — `/shop`, `/policies`, `/product/WF-1` — so each can be
found on its own. **Old `#/` links still work**: anyone with one bookmarked, or
sitting in a WhatsApp thread from months ago, is moved to the real address on
arrival.

> **This needs the `netlify.toml` in the zip.** `/shop` is not a file, so without
> the rules in it a visitor typing that address gets a 404. The rules pass your
> admin, assets and images through untouched before the catch-all, so nothing
> else changes.

#### The block in index.html — already done

**WhatsApp and Facebook do not run JavaScript.** They fetch your page, read the
`<head>` as it arrives, and never run a line of script — so nothing the site sets
afterwards reaches a shared-link preview. Since your whole shop runs on people
sending each other links, this is probably the most valuable thing on the page.

**This is already filled in for you.** The block sits in `index.html` between two
comments marked `SEO BLOCK — START` and `END`, written with your business name,
tagline, description and logo. There is nothing to copy and nothing to paste.

The page then watches it. It **fetches your live `index.html`, reads the tags
actually deployed, and tells you when they no longer match your settings.** It
stays green while they agree. It only turns red if you change your business name,
tagline, description or sharing picture — and then it shows the new block, with a
Copy button, so it can be brought back into line.

#### What is set here

- **Website title** and **meta description** override Settings > General. Leave
  them empty and General is used exactly as it is today.
- **Website address** — with `https://` and no trailing slash. A shop reachable
  at both `www.` and the bare name looks to Google like two shops carrying the
  same pages, and neither gets the credit.
- **Sharing title and description** default to the two above. Write them only if
  a shared link should say something different.
- **Indexing** keeps the whole site out of search while it is not ready. Closing
  the shop in General does this on its own.
- **Verification** tags for Google Search Console and Bing.

> **The sharing picture is not here.** It is in **Branding & Appearance** beside
> the logos and the favicon, where it already was and already worked. This
> section uses it rather than asking for it again.

#### The chat window, and who can see a conversation

**For the customer.** The window has two buttons now. The dash puts it away and
keeps the conversation; the cross ends it, and asks first. A small light in the
header says whether anybody is at the desk — green when somebody is, red when
nobody is — and **Seen** appears under their last message once you have read it.

**A browser is not a person.** The conversation used to be remembered in that
browser indefinitely, so on a shop tablet, a counter computer or any shared
machine the next person to open the site inherited the last one's conversation,
unread badge and all, and could read every word. Now:

- it is remembered for **four hours** of not being used, and then forgotten;
- it is forgotten outright the moment the conversation is closed, by either
  side;
- the customer can end it themselves with the cross.

A customer coming back the same afternoon still finds their thread. Somebody
opening the same browser the next morning gets a clean window.

#### Your name in Live Chats

The box at the top of **Live Chats** is the name your colleagues see beside a
conversation. It starts from your sign-in address, which is rarely how anybody
writes their name — type yours properly and it stays. Beside it, your own
status, and beside each conversation a light saying whether that customer is
still on the site. **End this chat** closes one; it asks first, and either of
you can start a new one afterwards.

#### robots.txt and sitemap.xml

Both are generated from your live settings and catalogue at `/robots.txt` and
`/sitemap.xml` — nothing to write or keep up to date. The sitemap lists your home
page, the shop, every category, **every piece currently in stock** and every
policy. Hidden pieces are left out, and wishlists and accounts are kept out of
search entirely.

Only crawlers ever request them, so no visitor waits on them.

> **How they read your settings.** These two run on Netlify, not in the browser,
> so they cannot use `config.js` the way a page does — they read it off the
> disk. The `[functions]` block in `netlify.toml` is what puts `config.js` where
> they can see it. Setting `WEB_SUPABASE_URL` and `WEB_SUPABASE_ANON_KEY` in
> Site settings → Environment variables does the same job and wins over the
> file; it is the **anon** key, the public one, never the service role key.
>
> **Checking:** open `/sitemap.xml` on your live site and look for your policy
> pages. If `/policies` is there but none of the individual policies are, your
> settings are not being read. `/robots.txt` looks normal either way, so it is
> not the test — but it is quietly ignoring anything you changed, **Do not let
> search engines index my site** included, and the sitemap is listing pieces you
> marked hidden.
>
> **Send a test** under Settings > Notifications tells you the same thing in
> words: a message about the website not being able to read its own settings
> means this, and not that there is anything wrong with your account.

#### Pages, and what is not a page

**Home, Shop and Policies** get their own title, description and canonical
address. Anything left empty falls back to the settings above.

**About, Contact and Customer Care are not pages.** They are bands on the home
page rather than separate addresses, so they share whatever Home says. Giving
them their own boxes would be offering settings that could not do anything.

**Every product describes itself** from its name, category, material, colour and
price — which is where a boutique is actually found, since people search for the
piece rather than the shop. Category pages take the Shop settings and name
themselves.

### Settings > Customer Accounts

**Consent when creating an account.** Always asked: no account is made until the
customer ticks the box. **What customers agree to when creating an account**
holds the wording; "Privacy Policy" in it links to your privacy policy. When they
agreed is kept on the account itself.

Whether customers can have an account, and what one is worth having.

> **Run `supabase-setup.sql` again before switching this on.** This is not
> housekeeping. Until you run it, every rule in your database treats *anyone
> signed in* as an administrator — which was perfectly safe while you were the
> only person who could sign in. The first customer to register would otherwise
> be able to read and change your prices, your settings, your policies and your
> **bank details**. The file adds an `admins` table, carries your existing login
> into it so you cannot lock yourself out, and rewrites every rule to ask *who*
> is signed in rather than whether anyone is. Safe to run more than once.

- **Offer customer accounts.** Off by default, and off removes sign in from the
  site entirely. Everyone shops as a guest, which is how the shop runs today.
- **New accounts** can be open or closed. Closed keeps existing customers
  signed in but stops new sign-ups.
- **Guest checkout** moved here from Products & Shopping, where it sat switched
  off waiting for this section. Whether somebody may buy without an account is a
  question about accounts. You cannot turn both this and accounts off — that
  would leave no way to buy anything, and the section refuses it.

#### Verifying

**Email verification** works straight away; Supabase sends the message (once
`supabase-signup.sql` has been run, the website sends it itself, through your
email in Settings > Notifications). Someone can sign in but cannot check out
until they have clicked the link, and the site tells them so on the page rather
than letting them reach a dead conversation.

**The same answer for every address** (build 77). With email verification on,
creating an account says exactly the same thing whether or not the address
already has an account, so nobody can use the form to find out who shops with
you. The difference is in the email, which only the owner of the address
reads: a new address gets its link; one already waiting to be confirmed gets
a link that confirms it and signs in; one already in use is told so, with
where to sign in and how to choose a new password. Nothing typed into the form
is put in those emails, and no account's password is changed by it. With email
verification **off** the account is ready at once and signed straight in, so
the form has to say when an address is already in use, as Supabase's own
sign-up does: switching verification on is what closes that.

**Phone verification** has its own switch, but it needs an SMS provider
connected to Supabase (Authentication → Providers → Phone, with Twilio or
similar behind it) and costs money per message. Until that exists the switch
saves but the site does not act on it — better than leaving a customer waiting
for a code that will never arrive.

#### Passwords

Supabase enforces its own minimum on the server. What you set here can only ever
be **stricter**, and is checked in the browser as somebody types, so they are
told the rule before they submit rather than after.

#### What an account holds

- **Order history.** An order is written when a customer presses Continue, so it
  records what they *asked for*, not what you agreed. Every one arrives as
  **pending** in the new **Orders** tab, where you confirm, complete or cancel
  it — and the customer sees that status on their account page (from build 86,
  pending reads *Requested*). It is only worth showing them for as long as
  somebody keeps it honest.
- **Saved addresses.** Without an account the checkout already remembers one
  address on one device. An account makes it several, on any device, and the
  checkout fills itself in from the one marked default.
- **Wishlist follows the account.** A signed-in wishlist moves between their
  phone and their laptop, and whatever they saved before signing in is merged in
  rather than overwritten. The wishlist *itself* stays a Products & Shopping
  setting — this only decides whether one travels.

#### The customer portal (build 86)

A signed-in customer's account is a dashboard: a navy top with **Welcome
back** and three figures (their orders, their wishlist, their points), then
**My shopping** (My orders, Returns & refunds, My wishlist, Recently viewed),
**My Vault** (Personal details, Address book, Rewards & membership,
Customer support, Notifications) and **Security and privacy** (Password and
authentication, Active devices and sessions, Privacy and marketing
preferences, Download my personal data, Close my account). Each is a page of
its own (`/account/orders`, `/account/password`, …), so a phone's back button
goes back to the dashboard.

- **What is whose.** The orders and refunds are read from what the platform's
  till, Online Orders and Online Refund wrote; the points are asked of the
  platform every time. Nothing on these pages keeps a figure of its own.
- **An order's words**, the same everywhere: *Requested* (sent, not yet
  confirmed), *Awaiting payment*, *Payment not completed*, *Paid*,
  *Confirmed*, *Preparing*, *On its way*, *Ready for collection*,
  *Delivered* or *Collected*, *Completed*, *Cancelled*. Each order opens in
  full (*View order*) with five steps: Requested, Confirmed, Paid, Delivered
  (or Collected), Completed.
- **Signing out** is this device only. *Sign out of my other devices* and
  *Sign out everywhere* are on Active devices and sessions. (Before build 86
  the account's Sign out signed the customer out of every device.)
- **The password**: the one in use is asked for first.
- **The newsletter**: yes or no, for the account's own address. An address
  that left the list is sent a link and is back on it only once the link is
  followed, as with the newsletter form. A new address is sent the welcome
  email at once (build 97), as from the newsletter form.
- **Download my personal data**: one file (JSON) of everything the website
  holds about the customer, and their points as the platform has them then.
  Never card numbers: the website has none.
- The settings in this section still decide what shows: with order history off
  there is no My orders or Returns & refunds, without saved addresses no
  Address book, without closing no Close my account; Rewards & membership
  shows when Vaultique Rewards is on in Settings > Shopping.
- **Not yet:** gift cards and a wallet (switched off in the platform; decision
  D9 of the portal plan), product alerts (build 89), the courier and tracking
  number (build 88).
- The records only the shop may read (the newsletter list, refunds on their
  way, the payments) are asked of the website's own function,
  `account-portal`, for the signed-in customer only. No setting, no SQL.

#### Customers' requests (build 87)

With **Let customers ask to cancel, return or exchange, or report a problem**
switched on (it is off until you switch it on, and needs Order history), a
signed-in customer's order offers, at the bottom of its own page:

- **Cancel this order**, until you have started on it: not rung up at the
  till, and still Requested or Confirmed.
- **Return or exchange**, once it has arrived, for **Days after delivery to
  ask for a return or exchange** (7 unless you change it; 1 to 90).
- **Report a problem** (missing, damaged, not what they ordered, quality),
  once it is on its way, and up to 30 days after it arrived.

Each asks for a reason, which pieces and how many, what they would like
instead (an exchange), and their own words; photos go in the chat with the
request's number. One open request of each kind per order; the customer can
withdraw one you have not answered.

**You decide.** From platform build 512, in the platform's Online Orders;
until then, and whenever it suits, in the website's **Admin > Orders**: each
request shows under its order with **Accept**, **Decline** (a word for the
customer is needed, since they are emailed it) and, once accepted,
**Mark done**. What accepting does:

- **A cancel of an order not paid online and not rung up**: the order is
  cancelled at once, as if you had set it to Cancelled, and the request is
  done.
- **A cancel of an order paid online**: nothing is cancelled by the accept.
  Refund it in the platform, Sales > Online Refund: the refund cancels the
  order and sends the money back through Flutterwave, as every refund does.
  Then mark the request done.
- **A cancel of an order already rung up**: undo the sale at the till, then
  mark the request done.
- **A return, an exchange, a problem**: arrange it with the customer as now,
  the return at the till and any refund through the platform's Online
  Refund, then mark it done.

**Emails**, from the 15-minute check: you, for each new request, at the
address in Settings > Contact (or the reply-to address in Settings >
Notifications); the customer, for each answer, once each. With email not set
up, nothing is sent and nothing is marked as sent.

A customer's requests and your answers are in their *Download my personal
data*; who in the team answered never is. The SQL is
`supabase-customer-requests.sql` (35 in the list at the top).

#### Closing an account

The Data Protection Act No. 3 of 2021 gives people the right to have their
personal information deleted, and your privacy policy already promises it.
Switching this off removes the button, not the obligation.

The profile and saved addresses go, and orders already placed lose their owner
but keep their content, since you need them for your own records. Say that in
the wording, because it is what actually happens.

### Settings > Delivery & Collection

How an order reaches the customer. This replaced a paragraph that was typed
into the site itself and appeared on **every product page**, naming your areas,
your charging and your collection offer, changeable only by editing code.

- **Offer delivery** and **Offer collection.** Either can be off, but not both:
  with neither there is no way for an order to reach anyone. Switching delivery
  off also makes two settings elsewhere pointless, and the section says so —
  *Payment on delivery* in Payments, and *Ask for a delivery address* in
  Products & Shopping.
- **Delivery areas.** Name each place you reach, with how long it takes, the
  fee, and whether same-day is possible there. Leave the list empty and the site
  simply says you deliver without naming anywhere.
- **Show delivery fees.** Off keeps your areas and timings but takes the figures
  out, and says fees are confirmed on WhatsApp instead — which is what the site
  said before this section existed. On publishes them.
- **Standard fee** covers anywhere not named. **Free delivery over** sets the
  amount above which you carry the cost.
- **Speed.** Standard only, or standard and same-day with its own cut-off time
  and fee.

#### Collection

**Collect from the shop address** uses the address in **General** — one address,
kept in one place. Switch it off only if customers actually come somewhere else.
The same for the number: collection and delivery questions go to your **order
WhatsApp number** from Contact & Social unless you set one of your own.

> **Why there is no plain phone box here.** Contact & Social already holds four
> numbers: your business phone, your main WhatsApp, the order number and the
> enquiry number. Two more typed here would be six free to disagree with each
> other.

#### What customers are told

**Delivery terms** is a line or two, shown under the heading on the homepage
band and on every product page. **Delivery instructions** is what a buyer should
do or expect, and appears at checkout where they are deciding.

> **The long form is already written.** Your policies page carries *Delivery
> Policy, Delivery Charges, Delivery Timeframes, Delivery Delays, Failed
> Delivery, Click and Collect* and *Local Pickup*. The site links through to
> them, so these boxes only need the summary. Edit the rest in the Policies tab.

#### At checkout

Where you offer both, the details step asks **Delivered** or **Collected in
person** before anything else, and the answer goes into the WhatsApp message so
you know before you reply. The address box appears and disappears with the
choice, and an address typed before someone changed their mind is not sent —
it would have you delivering to somewhere they said they were coming to fetch
from.

Where you offer only one, nothing is asked: one option is not a choice.

**Delivery & collection** is also a section in the Homepage list, so you can
place the band wherever you like. It hides itself when you offer neither.

### Delivery: instructions, the courier and tracking number, the invoice (build 89)

Needs `supabase-delivery.sql` (37 in the list at the top). Until it is run,
the checkout still asks for instructions and puts them in the WhatsApp
message, but nothing below is kept or shown.

**Delivery instructions.** With **Settings > Shopping > Ask for delivery
instructions** on (it is, unless you switch it off), the checkout shows
*Delivery instructions (optional)* under the address when the customer
chooses delivery: a landmark, the gate, the best time to deliver. Up to 300
characters, kept on one line. They come in the WhatsApp message, are kept on
the order whichever way the customer checks out, and show under the order in
**Admin > Orders**. A signed-in customer can change or remove them on their
order until it is on its way (at most 20 changes an hour); you are emailed
each change, once, at the address in Settings > Contact (or the reply-to
address in Settings > Notifications). Once the order is on its way they are
shown to the customer and can no longer be changed.

**The courier and tracking number.** In **Admin > Orders**, an order for
delivery that is Confirmed, On its way or Delivered shows **Add courier and
tracking** (**Change courier and tracking** once there is one):

- **Courier**: Yango, Zampost, your own driver (up to 60 characters).
- **Tracking number**, as the courier gives it (letters, numbers, spaces and
  `. / # _ -`, up to 60).
- **Tracking page** (optional): the courier's own page for this parcel. Only
  an address beginning `https://` is taken.
- **An update for the customer** (optional): "Left Lusaka this morning". Each
  is kept with its time, the newest twenty.

The boxes open with what is already recorded: change what needs changing, or
clear a box to remove it, and Save. They cannot be set on an order for
collection, one cancelled or completed, or one not yet confirmed. Each save
is in the Activity log.

The customer sees them on their order (Courier, Tracking number, **Track your
delivery**, which opens the courier's page in a new tab, and *Delivery
updates*, newest first) and on the private progress link in their emails.
The *on its way* email carries them. Given or changed after that email went,
the customer gets one more, *Delivery details for your order VB-...*, once
for each change (the 15-minute check; within two days of the change). An
update on its own sends no email.

**From platform build 512**, the platform records them when it sends an order,
through the door `vbp_pos_order_shipping(p_key, p_ref, p_courier, p_tracking,
p_url, p_update)`, behind the till's own key, for an order the till has rung
up. It answers `{ok: true, delivery: {...}, order: {...}}`, or `{ok: false,
why}` with *why* one of `refused` (not the till's key), `unreadable` (not an
order number), `busy`, `not_found`, `not_rung_up`, `not_delivery`,
`cancelled`, `handed_over` (completed), `not_confirmed`, `too_long`,
`bad_tracking` or `bad_link` (not https). The instructions, the courier, the
tracking number and the updates also reach the till with every order, under
`delivery`.

**The invoice.** Once the till has rung an online order up and given it an
invoice number, the customer's order (in My orders and on its own page)
shows **Download invoice** beside **Download receipt**: an A4 PDF made on
their device from the till's own record, nothing typed by anyone. The shop,
its address and TPIN; INVOICE with its number, the date, the receipt number
and the online order; who it is for; each piece with its quantity, unit price
and amount; the subtotal before VAT, VAT, delivery, the total, points, what
was paid and any balance; how it was paid. A long order runs onto more pages,
each numbered. It is named `Invoice-<number>.pdf`.

### Shopping: compare, alerts, reviews from buyers, answers, gift lists, preferences (build 90)

Needs `supabase-shopping.sql` (38 in the list at the top) for everything but
Compare and Order again. Until it is run, those are simply not offered, and a
piece's reviews are written as before.

- **Compare** (Settings > Shopping, *Compare pieces side by side*). A Compare
  button on each piece; while some are chosen, a small bar at the bottom left
  of the page; `/compare` shows two to four side by side: the price,
  availability, category, brand, size, colour, material and every detail the
  platform sends, with Add to cart. Kept on the customer's own device; not a
  page for search engines.
- **Email alerts** (Settings > Customer Accounts > Shopping). *Email me when
  it's back* on a sold-out piece, *Email me if the price drops* on one in
  stock, for a signed-in customer, always to their account's own address.
  The product-alerts job (every thirty minutes) emails each once, from your
  email (Settings > Notifications): one email for all of a customer's pieces
  that are back, or cheaper than when they asked, at the price the shop shows
  (your own prices count; a piece hidden or priced on request never). An
  alert waiting 180 days is let go. A customer has at most sixty waiting,
  and sees and stops them in *Product alerts* in their account. With email
  not set up, nothing is sent and nothing is marked as sent.
- **Reviews from buyers** (Settings > Reviews, *Who can review a piece*). With
  *Customers who bought the piece* (the default), Write a review on a piece
  shows only for a signed-in customer with that piece on one of their orders
  that has been sent, delivered or rung up at the till, and not cancelled or
  refunded in full; once each; the review says *Verified buyer*. Everyone
  else is told reviews come from buyers, with a Sign in link. The database
  holds the same rule (a review of a piece sent any other way is refused
  while only buyers may review). *Anyone* puts it back as it was. A review
  of the whole shop is unchanged.
- **Questions & answers** (Admin > Reviews > Questions & answers). Each piece
  has *Ask a question*, which opens the live chat with the piece named. When
  an answer is worth keeping, press **Add an answer**: the piece (its code;
  its name appears), the question, the answer, and whether it shows. It
  appears on the piece's page under the reviews. Edit, hide or delete it at
  any time. Who may: the Reviews permission.
- **The gift list** (Settings > Customer Accounts > Shopping; needs the
  wishlist to follow the account). In *Gift list* in their account, a
  customer gives it a title and a note and presses **Share my wishlist**: a
  link of its own (`/gift/` and a 64-character key made by the database).
  Whoever has it sees the pieces on their wishlist, the title, the note and
  their first name; never their surname, email or phone. **Stop sharing**
  (two taps) deletes the key, and the link shows nothing.
- **Shopping preferences**. Their sizes and categories, chosen from the
  shop's own. Their categories come first in the shop; *My sizes* there
  shows only pieces in their sizes and pieces that come in one size; their
  size is marked with a gold dot on a piece's size picker.
- **Recently purchased** and **Order again** (*Order again*, needs Order
  history). Recently purchased lists every piece they bought, each once, as
  the shop's own cards. On a past order, Order again puts its pieces back in
  the cart at today's prices, never more than you have, and says what went
  in short and what is not on sale.

Their alerts, gift list (whether it is shared, never the key), preferences
and the reviews they wrote as buyers are in their *Download my personal data*.

### The fraud check, Fraud & Risk and the sealed record (build 91)

Needs `supabase-risk.sql` (39 in the list at the top). Until it is run, nothing
is scored, Admin > Fraud & Risk says to run it, and orders and payments go on
exactly as before.

- **What is scored, and when.** On the server, never in the browser: before a
  payment starts (Lenco's way and Flutterwave's, a first try and a try
  again), when a gateway says a payment is made (before it is marked paid),
  when a WhatsApp order is recorded, and when the platform asks for a
  refund (before anything is sent). Every fifteen minutes the team's own
  activity is scored too, person by person, from the sealed record.
- **From what.** Records the website already keeps; nothing new is kept
  about anybody to make the score. Orders in a day from one phone number,
  one email address, one connection or one account; failed payments from
  one phone; payment attempts on one order; a delivery address added in
  the half hour before; an email address that is not real or is a throwaway
  one; a phone number that does not look real; an order far above the
  shop's usual (once there are 20 orders in 90 days to tell what usual is);
  a piece or quantity no checkout page sends, refused from the same
  connection that day (a piece selling out, or a price changing, is
  ordinary and never counted); refunds for one customer in 90 days, a refund
  soon after its payment, many refunds asked for by one person in a day, a
  refund far above the usual order; and, for the team, many deletions,
  changes to logins or roles, or settings changes in an hour.
- **No single signal decides.** Each signal adds points, and a count at
  twice its limit counts twice; the total gives Low, Medium (from 30 points),
  High (from 60) or Critical (from 90). With the starting points no single
  signal reaches High on its own, even at twice its limit. Every figure is
  yours to change in **Settings > Fraud & Risk**, which is kept private: not
  in the public settings, and the activity log records only that it changed.
- **Watching first (decision D5).** The check starts in **Watch**: everything
  is scored and kept, nothing is held or refused, and each case says what
  acting would have done. Watch for 14 days, then look at those cases in
  Admin > Fraud & Risk before you choose **Act**. **Off** asks nothing at all.
- **Acting.** Low: nothing. Medium: kept and shown. **High**: a payment is
  held when it comes in (marked "needs attention", which the platform's till
  already leaves alone; the customer is told it is being checked, and is not
  asked to pay again); a refund is not sent (the platform is told why, and
  asks again once it is approved); a WhatsApp order is marked for you before
  you confirm it. **Critical**: a payment is refused before it starts, with
  words that say nothing about why and that nothing has been charged, and
  you are emailed; a payment that gets through is held. A WhatsApp order is
  never refused: you confirm it by hand before anything is paid.
- **It never stops a sale by accident.** Off, before its SQL, or anything going
  wrong inside the check itself: the payment goes on exactly as before. The
  one deliberate exception: a payment already held stays held if its case
  cannot be read for a moment.
- **Admin > Fraud & Risk.** What the check is doing, the totals for 7, 30 or
  90 days (scored, by level, held, refused, what acting would have held and
  refused, waiting, failed payments, orders tried more than once, paid
  twice, refunds), the spread of scores, the cases per day by level (and
  every figure in a table), the cases waiting, and the latest cases. Each
  case has its level, its points, every reason, and what was done.
  **Approve**, **Reject** (say why) or **Escalate** (the owner is emailed
  within fifteen minutes). Suspicious sign-ins are counted from build 92.
- **A held payment.** Approving it never marks it paid by itself: the website
  asks Lenco (or Flutterwave) about it once more and marks it paid on that
  word, with the customer's confirmation email, at once, or within fifteen
  minutes if the gateway could not be asked. Rejecting leaves it held:
  refund the customer from the gateway's own account (Lenco has no refund
  the website can send). Admin > Orders shows it as held by the fraud check.
- **The emails.** One for each Critical case, and one for each payment held,
  to the address in Settings > Fraud & Risk, or Contact & Social's when
  that is empty. Escalations go to the owner.
- **Who may open it.** The owner, and any role with **Fraud & Risk** ticked in
  Settings > Users & Roles. That role must use two-factor (it can let a held
  payment through). Without the right, the tab is not there and the database
  answers nothing.
- **The sealed record.** Every decision of the check, and every change to
  orders, payments, refunds, the team's logins and roles, and settings, is
  written by the database itself, each entry sealed with the one before it
  (SHA-256), and the newest seal is copied aside every fifteen minutes.
  Nobody signed in, nor the website's server, can change, remove or empty it.
  A customer's details are named as changed, never written down; settings by
  name, never their values. **Check the record now** goes through every
  entry: an entry changed afterwards, one taken out, the newest cut off (once
  the fifteen-minute copy has been made of them), or one added by hand, each
  shows, with the entry's number. What it cannot
  stop: whoever holds the database's own password (the Supabase owner) could
  rewrite the record and its copies together. Build 95's copies kept off
  Supabase close that.

### Backups (build 92)

With no Supabase Pro (decision D1), these copies are the shop's only backup.
GitHub makes them (`.github/workflows/backup.yml`); they are kept in a free
storage account of your own; only your backup key opens them. RECOVERY.md
says how they are used. About twenty minutes, once, on a laptop.

**1. Your backup key.** Admin › Settings › Backups › *Make my backup key*.
The private half is saved to this computer's Downloads as
`vaultique-backup-private-key-<key>.pem`: copy it at once to two safe
places (a USB stick kept in a drawer, and a password manager). It is never
needed on GitHub except during a drill. Without it, no copy can be opened.
Press *Copy the public half*: you need it in step 3.

**2. A free storage account: Backblaze B2** (10 GB free; any S3-compatible
service works the same way).
1. backblaze.com › Sign up for **B2 Cloud Storage**, and verify your email.
   (Backblaze's sign-up page says no card is needed; if it asks for one, the
   first 10 GB stay free.)
2. B2 Cloud Storage › Buckets › *Create a Bucket*: a name of your own (for
   example `vaultique-backups-7f3k`), **Files in Bucket: Private**, Default
   Encryption: Enable, Object Lock: Disable. Create.
3. On the bucket: *Lifecycle Settings* › **Keep only the last version of the
   file**. (Otherwise B2 keeps every copy the backup lets go, and they count
   against the 10 GB.)
4. Note the bucket's **Endpoint**, shown with it, such as
   `s3.eu-central-003.backblazeb2.com`; the **region** is its middle part
   (`eu-central-003`).
5. Application Keys › *Add a New Application Key*: name `vaultique-backup`,
   **Allow access to Bucket(s): this bucket only**, Type of Access: **Read and
   Write**. Create. Copy the **keyID** and the **applicationKey** now: B2
   shows the second only once.

**3. GitHub** (your website's repository › Settings › Secrets and variables
› Actions).
On the **Secrets** tab, *New repository secret*, one by one:

| Name | Its value |
|---|---|
| `BACKUP_DB_URL` | Supabase › the website's project › *Connect* › **Session pooler**: the address beginning `postgresql://postgres.`, with `[YOUR-PASSWORD]` replaced by the database password (Project Settings › Database; if nobody has it, *Reset database password* there: the website itself never uses it) |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase › Project Settings › API › `service_role` (the same as in Netlify) |
| `SUPABASE_SECRET_KEY` | only after the move to Supabase's newer keys (KEYS.md, part 3): the same `sb_secret_…` key as in Netlify. When set, the backup uses it in place of the one above |
| `BACKUP_S3_ENDPOINT` | `https://` and the bucket's Endpoint: `https://s3.eu-central-003.backblazeb2.com` |
| `BACKUP_S3_REGION` | the region: `eu-central-003` |
| `BACKUP_S3_BUCKET` | the bucket's name |
| `BACKUP_S3_KEY_ID` | the keyID |
| `BACKUP_S3_SECRET` | the applicationKey |

On the **Variables** tab, *New repository variable*:

| Name | Its value |
|---|---|
| `BACKUP_PUBLIC_KEY` | the public half from step 1 (from `-----BEGIN PUBLIC KEY-----` to the end) |
| `WEB_SUPABASE_URL` | the website's Supabase address, `https://….supabase.co` |
| `BACKUP_EVERY_HOURS` | `2`. If the repository is **public**, `1` (GitHub does not count a public repository's minutes). A private one on GitHub Free has 2,000 minutes a month for the copies and the tests together: every two hours uses about 720 |
| `BACKUP_ON` | `yes`, last |

**4. The first copy.** GitHub › Actions › **Backup** › *Run workflow* (leave
*drill* unticked) › Run. In a few minutes it is green; open it to see its
summary (tables, rows, logins, pictures). Admin › Settings › Backups then
says *The last copy … checked out by restoring it*, with your key's name.
From then on a copy is made every two hours (or every hour) by itself, and
GitHub emails you if one fails. If Actions has no **Backup** in its list,
the `.github` folder did not come along with the upload (a Mac hides it):
make `.github/workflows/backup.yml` by hand, as HOW-TO-UPLOAD.txt (B, last
step) does for `tests.yml`, with this folder's copy pasted in.

**5. The drill, within three months** (RECOVERY.md, "The drill"): your
private key added for the drill as the secret `BACKUP_PRIVATE_KEY`, *Run
workflow* with *drill* ticked, then the secret deleted.

Good to know:
- **Nothing in the shop depends on the copies.** Switching them off
  (`BACKUP_ON` to anything but `yes`) changes nothing for customers.
- **A copy holds** the shop's tables with all their rules, the customers'
  and the team's logins (passwords stay as Supabase keeps them, encrypted;
  sign-in sessions are not copied), the pictures' records, and the pictures.
  Analytics and chats are tables like any other, and are in it. From build
  98 it also records the live-update list, the picture-storage rules and
  pg_net, which a copy of the tables does not carry; the check puts them
  back and compares them (RECOVERY.md).
- **A public repository** has its scheduled jobs paused by GitHub after 60
  days without a change to it; GitHub emails first, and Actions › Backup ›
  *Enable workflow* starts them again.

### Staff accounts and leaving the list (build 93)

`supabase-accounts.sql` (41 in the list at the top). Nothing to set in
Netlify or GitHub.

#### Who signed in, and from where

Every sign-in to a member of staff's account is written down: when, the
**kind** of device ("Chrome on Windows": a browser updating itself is not a
new device), the network (the first three parts of the internet address,
never the whole of it) and, when the admin page was opened, the country and
town Netlify reads from the connection. Two ways, so nothing is missed:

- **the admin page**, the moment somebody enters it (`staff-signin.js`);
- **every fifteen minutes**, Supabase's own record of sign-ins
  (`staff-watch.js`): a sign-in that never opened the admin page, somebody
  using a password through Supabase directly, is found this way and says so.

**A new kind of device, or a new country,** for an account that has signed
in before is emailed to the owner, and to the person when they are not the
owner. The record is kept 180 days. Settings > Users & Roles shows each
person's last sign-in under their name. Only the owner can read the record.

#### Wrong passwords

Five wrong passwords for one account on the admin's sign-in page in fifteen
minutes, from any devices: everybody trying that account is asked to wait
fifteen minutes, and the owner is emailed (once an hour). The answer is the
same for an address that is not on the staff, so the page tells nobody who
works here. This slows somebody guessing through the page. Somebody skipping
the page and asking Supabase directly meets **Supabase's own limit**:
Supabase > Authentication > Rate Limits, "sign-ups and sign-ins" per five
minutes for each connection. Its starting figure is a fair one; lower it
only if you see guessing, remembering that customers on one mobile network
can share a connection.

#### Sign out everywhere

- **For a member of staff** (Settings > Users & Roles > Sign out everywhere,
  the owner only): every sign-in they have now loses the admin **at once**,
  in the database itself, not when its hour runs out. They can sign in again
  with their password and code; if the password may be known to somebody
  else, press **New password** as well. Never for an owner.
- **For your own other devices** (Settings > Security > Sign out every other
  device): the same, keeping the device you pressed it on; then Supabase
  ends those sign-ins for good.
- **Log out** at the top of the admin signs out that device only.

#### Two factor for everybody (decision D9)

Settings > Security > **Two factor for everybody on the staff**, the owner's
switch, **off** until you turn it on. Today two factor is required of the
owner and of every role that can open Settings, Orders, Subscribers or
Fraud & Risk. On, everybody needs it, chat-only roles included: at their
next sign-in they are asked to set it up, and until they have, the database
lets them do nothing. Turning your own two factor off now asks your password
first.

#### Leaving the newsletter, and the like

- **https://vaultiqueboutique.com/unsubscribe**, no sign-in: an address
  typed there is off the list at once. The page answers the same for any
  address, so it tells nobody who subscribes; twenty an hour from one
  connection. Emails about a customer's own orders keep coming: they are not
  the newsletter.
- **A one-press link** in every email the website sends that is not about an
  order: the welcome to the newsletter, and back-in-stock and price-drop
  alerts. Each is signed for that address (or that customer's alerts), so it
  cannot be made for anybody else. Opening the link shows one button; it is
  the button that does it, because some email services open every link in a
  message to check it.
- **The mail clients' own Unsubscribe button**: those emails carry the
  standard header (List-Unsubscribe, with one-click). Gmail and others show
  their button only when your email provider signs the message (DKIM), which
  most do; the link in the email works either way.
- **Your newsletter** goes out from your own mail app (Admin > Subscribers >
  Email all (BCC)), one message for everybody, so it cannot carry a link for
  each address: it carries the footer from Settings > Newsletter, which now
  starts "To stop these emails: vaultiqueboutique.com/unsubscribe". If your
  footer does not say how to leave, Email all adds that line itself.
- **Admin > Subscribers** shows how each person left: the link in an email,
  the unsubscribe page, their account, or you.
- **Coming back** is unchanged: a link to their own inbox confirms it is them.

### Limits, the security policy and the proof of privacy (build 94)

`supabase-limits.sql` (42 in the list at the top). Nothing to set in Netlify
until the security policy has had a clean week (below).

#### Every door

Every door a visitor can knock on now has a limit, counted in the database's
one counter (`rate_events`, made by the hardening), per connection: the
internet address Netlify saw, kept two days and readable by nobody through
the website. One request over a limit is answered "429" with how long to wait,
never more than ten minutes. Every limit is far above what a person does; the
point is to stop a script. When nothing can be counted (the database not
answering, no address on the request), the door stays open. The scheduled jobs
each do nothing if they ran less than their gap ago, so calling a job's
address from outside does not multiply its work or its emails. The limits the
functions keep are in `netlify/functions/_limits.js`, in one place.

*Per connection* is per internet address; *for the shop* is a backstop for
all connections together. **New** marks the limits this build adds.

| Door (your brief, §3.2) | Limit | |
|---|---|---|
| **Sign-in**: customers | Supabase's own limit on sign-ins, per connection (Supabase › Authentication › Rate Limits): the browser signs in with Supabase directly | already |
| **Sign-in**: the admin's sign-in page | 5 wrong passwords for one account in 15 minutes, then everybody trying that account waits 15 minutes; 60 wrong passwords an hour per connection; and Supabase's own limit | already (93) |
| **Sign-in**: the record of a staff sign-in (`staff-signin`) | 30 in 10 minutes per connection | **new** |
| **Registration** (`account-signup`) | 3 links an hour to one address; 10 sign-ups an hour per connection | already |
| **Password reset** ("Forgot your password?") | Supabase's own limit on the emails it sends an hour (Supabase › Authentication › Rate Limits) | already |
| **Codes**: the rewards code (linking Vaultique Rewards) | 3 codes an hour per account, and 3 per customer number | already |
| **Codes**: two-factor codes | Supabase's own limit on code checks, per connection | already |
| **Codes**: sign-up links | as Registration | already |
| **Checkout**: placing an order | 10 an hour per connection; 1,000 an hour for the shop | already |
| **Checkout**: the price before paying (`pay-quote`) | 60 in 10 minutes per connection | **new** |
| **Checkout**: the ways of paying on offer | 60 a minute per connection | **new** |
| **Starting a payment** (`pay-start`) | 8 an hour per connection; 5 an hour per phone; 1,000 an hour for the shop | already |
| **Checking a payment**: the page that waits for it (`pay-status`) | 120 a minute per connection | **new** |
| **Checking a payment**: Cancel payment | 20 in 10 minutes per connection | **new** |
| **Checking a payment**: Lenco's notices (`lenco-webhook`) | unsigned calls: 30 in 10 minutes per connection, and past that not even counted; Lenco's own signed calls: never limited | **new** (counted since 88) |
| **Checking a payment**: Flutterwave's notices (`pay-webhook`) | the wrong secret hash: 30 in 10 minutes per connection, and past that not even counted (build 95, D13; until then each cost one write, with no limit); Flutterwave's own notices, with the right hash: never limited. Nothing else of Flutterwave changed | **new** (95) |
| **Checking a payment**: Test the keys (administrators) | 20 an hour per connection | **new** |
| **Refunds** (`pay-refund`) | only with the platform's door key; without it, refused before anything is read | already |
| **Refunds**: the platform's doors into the website | 2,000 reads and 600 writes an hour, and only with the door's key | already |
| **Search** | runs in the visitor's browser over the product list, which Netlify keeps for two minutes (browsers for one). Not limited per connection: see section 12 | unchanged |
| **The product list** (`/api/products`), the requests Netlify's cache cannot answer | 300 in 10 minutes per connection; what the cache answers is never counted. Netlify finds a kept copy by `preview` and `since` alone, so a made-up parameter is given the kept copy instead of reaching the platform (WEBSITE-96-SCALE.md) | **new** (96) |
| **Contact** | WhatsApp, and the chat (below). There is no contact form | — |
| **Chat**: starting a chat | 6 in 10 minutes per connection; 500 an hour for the shop | already |
| **Chat**: each message | 20 a minute per conversation; 60 a minute per connection | already |
| **Chat**: photos | 10 an hour per conversation; 300 an hour for the shop | already |
| **Reviews** | 3 an hour per connection; 30 an hour for the shop; only buyers (90) | already |
| **The newsletter** | joining: 5 an hour per connection, 100 an hour for the shop; leaving on /unsubscribe: 20 an hour per connection (93) | already |
| **The newsletter**: the welcome email sent by itself on joining | 30 an hour for the shop (`welcome_auto`); past that it waits for the product-alerts job; Send welcome in Subscribers is counted apart (60 an hour) | **new** (97) |
| **A customer's account** | the newsletter switch 20 an hour, a copy of their data 10 an hour, per customer; requests (cancel, return) 10 an hour; delivery instructions 20 an hour; stock alerts 30 an hour | already |
| **The visit record** (Admin › Analytics) | 600 page events a minute per connection; 60 a minute per browser | **new** per connection (E-15) |
| **"Here now"** | 60 new visits in 10 minutes per connection; the 61st is simply not counted | **new** (E-15) |
| **Where a visit came from** (`visit-where`) | 30 in 10 minutes per connection | **new** |
| **The places lists** ("Where are you browsing from?") | 60 in 10 minutes per connection | **new** |
| **The security policy's reports** (`csp-report`) | 30 in 10 minutes per connection; 1,000 an hour for the shop; at most 20 reports in one call, and 500 kinds a day | **new** |
| **Can the rewards reach the platform** (`rewards-check`) | 20 in 10 minutes per connection | **new** |
| **The admin's server jobs**: the product pulse | at most once in 2 minutes (it runs every 5) | **new** |
| the payment check-up, order progress, the fraud watch, the staff sign-in watch | at most once in 5 minutes (each runs every 15) | **new** |
| product alerts | at most once in 10 minutes (every 30) | **new** |
| the clear-out of old records (`site-prune`) | at most once an hour (once a day) | **new** |
| the monitor (`monitor`) | at most once in 5 minutes (every 15) | **new** (95) |
| **Infrastructure Health**: Send a test alert (`monitor-test`) | the owner, or a role with Settings ticked; 5 an hour per connection | **new** (95) |
| **Infrastructure Health**: Check Supabase's keys (`supabase-keys`) | the owner, or a role with Settings ticked; 6 an hour per connection | **new** (95, D12) |
| **The admin's own doors** (sending email, users, releasing a held order, after a restore, the health check's details) | an administrator's sign-in, and for some the owner's with two factor; test emails 10 an hour, welcome emails 60 an hour | already |
| The phone buzz (`chat-push`) | only with the database's own secret | already |
| The sitemap, robots.txt, the app manifest, the sharing picture | kept by Netlify's cache, nothing written | — |
| Closing an account | the customer's own sign-in; once closed there is nothing left to close | already |

#### The security policy's week

Since build 88 the part of the security policy that decides which scripts may
run is enforced; the rest (frames, styles, pictures, connections) is watched:
a browser that meets something the policy would refuse reports it instead.

- **Kept seven days**: each report is written to the database (`csp_reports`),
  one line per kind per day with a count: what was refused, where from, on
  which page. Never an address's `?query`, which can carry a preview key or a
  payment reference, and nothing about the visitor. Reports about a visitor's
  own browser extensions are dropped. 30 in ten minutes from one connection,
  1,000 an hour for the whole shop; past that a report is neither logged nor
  kept.
- **Admin > Settings > Security > "The security policy: the last 7 days"**,
  for the owner and roles with Settings ticked: a count for each day, what was
  reported, whether a Live card payment went through Lenco's card window that
  week, what Netlify holds now, and one of four verdicts: **Watching** (fewer
  than seven days kept), **Not clean yet** (something was reported, listed),
  **Waiting for a card payment** (nothing reported, but Lenco's cards are on
  offer and none went through its window, so the window and its 3-D Secure
  step have not been seen working), **A clean week**.
- **Enforcing the whole policy**, after a clean week: Netlify > Site
  configuration > Environment variables, add `CSP_ENFORCE` with the value
  `on`, then Deploys > Trigger deploy. The deploy log says "Security policy:
  ENFORCED, the whole of it (CSP_ENFORCE)". `node tools/live-check.cjs` then
  says the policy is enforced (section 2), and the health check says "whole
  policy enforced".
- **Back**, if a customer cannot pay or a page looks wrong: delete
  `CSP_ENFORCE` and deploy again. If that is not enough, `CSP_SCRIPTS` =
  `report` puts everything back to report-only, scripts included, at the next deploy;
  it outranks `CSP_ENFORCE`. A value the build does not understand changes
  nothing, and the log says so.
- **Lenco's cards switched on after enforcing**: Lenco's card window runs its
  script inside the shop's page, under the shop's policy. Before switching its
  cards on, delete `CSP_ENFORCE` and deploy; enforce again after a clean week
  with a card payment. The admin's card says so when the week was clean
  without Lenco's cards on offer.

#### HSTS

Strict-Transport-Security tells a browser that has visited the shop to use only
HTTPS for it, for as long as the header says. **Netlify normally sends its
own** on a site with HTTPS, for a year. That is enough, and nothing needs
setting; the live check below shows what actually arrives.

**To measure it**, on a laptop with Node 18 or later, in this folder:

```bash
node tools/live-check.cjs https://vaultiqueboutique.com
```

Section 10 says how long (a year or more is right; shorter means something set
a shorter one), whether exactly one header arrives, and whether the domain is
ready for the browsers' preload list.

**The preload list** (hstspreload.org) is built into the browsers: a domain on
it is HTTPS-only even on a visitor's very first visit. It is optional, it
binds every subdomain of the shop's domain to HTTPS for good, and leaving it
takes months. Its requirements, each checked by the live check: http
redirects to https on the same address first; https answers; exactly one
header, of at least a year, with includeSubDomains and preload; www, if it
exists, answers over HTTPS. To ask for it:

1. Make sure every subdomain you use, or will use, works over HTTPS.
2. Netlify > Site configuration > Environment variables: `HSTS_PRELOAD` =
   `on`, then Trigger deploy. The website then sends
   `max-age=63072000; includeSubDomains; preload` (two years).
3. Run the live check. Others have reported that Netlify can send its own
   header beside this one, and that its redirect between the bare domain and
   www keeps its own; section 10 sees both and says what it found. Submit the
   domain at hstspreload.org only when section 10 says it is ready.

**Back**: delete `HSTS_PRELOAD` and deploy again. Browsers that saw the header
keep to HTTPS until its time runs out; a domain already on the list stays on it
until the list's removal is done, which takes months.

#### Dependency watch

`.github/dependabot.yml`: every Monday at 07:00 (Lusaka), Dependabot,
GitHub's own service, looks for newer versions of the two libraries the
website serves from `assets/vendor/` (supabase-js and Leaflet, named in
`tests/package.json`), of the test tools, and of the GitHub actions, and opens
a pull request for each.

- **A proposal, nothing more.** The Tests workflow runs on it. Merge it only
  once its checks have a green tick, or close it. Nothing merges by itself:
  `tests/dependencies.test.cjs` fails if a workflow, or `dependabot.yml`,
  ever turns automatic merging on, or runs proposals from outside with the
  repository's secrets (`pull_request_target`).
- **A week's wait**: a version is proposed only once it has been out for
  seven days, so one withdrawn soon after release is never proposed.
- **supabase-js and Leaflet** stay red until the new file is copied into
  `assets/vendor/` with its sha256 (`assets/vendor/README.txt`, "To upgrade
  one"): the website serves its own copies, and the checks make sure they are
  npm's files at the version `tests/package.json` names.
- **Security fixes** come through Dependabot alerts and security updates,
  switched on once in GitHub: your repository > Settings > Advanced Security
  (called Code security on some accounts): Dependabot alerts, Enable;
  Dependabot security updates, Enable.
- **Keep auto-merge off**: Settings > General > Pull Requests, "Allow
  auto-merge" unticked.

#### Changing a key, the privacy proof, the security review

- **`KEYS.md`**: when to change a key, and the steps for each one: Lenco,
  Flutterwave, the service key, the platform's door keys, the email password,
  the backups' keys. Nothing in it is to be done now.
- **`PRIVACY-PROOF.md`**: who can read and change whose details, tried as a
  visitor, two customers, two kinds of staff and the owner on every table and
  every function; what it found (six faults, closed by `supabase-limits.sql`)
  and the checks to make by hand once it is run.
- **`SECURITY-REVIEW.md`**: your brief's §3.3, item by item, with the four
  faults found in the code and fixed, and what keeps each checked.

### Monitoring, alerts and the site is down (build 95)

`supabase-monitor.sql` (43 in the list at the top). Nothing to set in
Netlify. Alerts start switched off: until you switch them on, the monitor
only watches and writes down what it finds.

#### Infrastructure Health

Admin › **Infrastructure Health** (the owner, or a role with Settings
ticked) shows on one page whether the shop's machinery works:

- **What is wrong now**: each problem the last check found, critical or a
  warning, since when, and whether it was sent; below it, what was put right
  in the last seven days.
- **The website and its database**: answering or not, how fast the database
  answered, which SQL files have been run, the checks before each deploy, the
  security policy; and **Supabase's keys**: which kind the pages and the
  server use (the legacy pair, or Supabase's newer keys), and **Check
  Supabase's keys**, six questions to Supabase with the keys in use (D12;
  KEYS.md, part 3).
- **Payment gateways**: Lenco and Flutterwave, each shown twice, kept apart:
  *as the gateway reports it* (its answer when the monitor asks, about once an
  hour: the same question as "Check the keys with Lenco" in Settings ›
  Payments, about a payment that does not exist, with the shop's own key, so
  nobody is charged), and *what the website measured* (the last notice from
  the gateway, calls refused for a missing or wrong signature, the last error).
  The payment check-up's last run is under them.
- **The platform link**: when the product pulse last read the platform, and
  whether it is failing.
- **Email**: set up or not, when an email last went, the last failure and why.
- **Scheduled jobs**: all eight, each with its schedule, its last run, how
  long it took, and on time, late, failing or not run yet; then the last
  failed runs and their reasons.
- **Backups and the drill**: the last copy and whether it checked out, the
  last drill, and whether one is due.
- **Security, the last seven days**: counts only (staff sign-ins and those
  from a new device or place, the fraud check's high scores and holds, refused
  webhook calls, payment notices not processed, security policy reports). The
  details stay where they were.
- **The slowest database requests**: from Supabase's own statistics
  (`pg_stat_statements`), the kinds of request that take longest on average.
  The values in them are placeholders (`$1`), never a customer's details. If
  the statistics are switched off on the project, the page says so.
- **Alerts**: the settings below, and **Send a test alert**.

#### The monitor

`netlify/functions/monitor.js` runs every fifteen minutes (about 2,900 runs
a month). Each run:

1. reads what every scheduled job recorded (from this build, each records
   every run: when, how long, worked or failed, and why);
2. reads what the website measured: the payment webhooks' record, the email
   record, the backups' record, the errors;
3. asks each payment gateway that is switched on, in the mode the shop is in,
   about once an hour (above);
4. writes down each problem, marks as put right those that have cleared, and
   sends what is due (below).

It reads, and writes only its own record. **Nothing updates or changes the
live shop by itself**: no setting, price, product, order or payment is
changed by the monitor or by anything in this build. It tells; a person
decides.

#### What raises an alert

| Problem | Critical | Warning |
|---|---|---|
| A scheduled job has not run | 20 minutes late for the product pulse (every 5); 45 for the jobs that run every 15; 90 for product alerts (every 30); 26 hours for the nightly tidy-up | |
| A scheduled job failed | 3 runs in a row | 1 or 2 |
| The payment check-up failing | 3 times in a row | 1 or 2 |
| The platform link broken | the product pulse could not read the platform 3 times in a row | 1 or 2 |
| Lenco's webhook refusing calls (unsigned or wrongly signed) | 3 or more in an hour, and none signed by Lenco since | fewer, or Lenco's own still arriving |
| Flutterwave's webhook: the wrong secret hash | in 2 or more quarter-hours of the last hour, and none with the right one since | once |
| Lenco's notices not processed | 3 or more in an hour | 1 or 2 |
| A gateway's error | | Lenco answered with an error in the last hour |
| A gateway, asked | refused the shop's key; not answering two hours running | not answering once; switched on without its key in Netlify |
| Email failing | 2 in a row (within a day) | 1 in the last hour; alerts by email while email is not set up |
| Errors climbing | 5 or more in an hour, and three times the usual hour | |
| A backup failed | the last copy did not check out | |
| A backup late | no copy for more than five hours | |
| A drill due | | none in three months |
| Slow requests | | a kind of request taking a second or more on average |

A **critical** problem is sent at once, by email and to the owner's phone,
and again after the quiet time (six hours unless you change it) while it
lasts; a warning that becomes critical is sent at once. **Warnings** are not
sent one by one: they go in the **daily summary**, an email sent once a day
from seven in the morning (Lusaka), and only when there is something in it.
The monitor cannot report its own silence, so the outside monitor (below)
watches for that.

#### Switching the alerts on

1. Admin › Settings › **Notifications** set up, and "Send a test email"
   working: the alerts' emails go the same way as the shop's.
2. For the phone: on the owner's phone, open the admin, **Live Chats**, press
   **Notify me here** and allow notifications (the same as for new chats).
3. Admin › **Infrastructure Health** › Alerts: tick **Send alerts**. Emails
   go to the owner's address unless you enter others (up to five). Press
   **Save**.
4. Press **Send a test alert**. It says whether the email and the phone each
   took it; check both arrived.

To stop them: untick **Send alerts** and save. The monitor goes on watching
and the page goes on showing what it finds; nothing is sent. To stop the
monitor itself, publish the previous deploy (Netlify › Deploys, "Publish
deploy").

#### The site is down: an outside monitor

Nothing inside the website can tell you the whole website is down, so one
check has to come from outside. A free outside monitor does it. These steps
are for **UptimeRobot**; any monitor that can look for a word on a page works
the same way (Better Stack's free plan is another). When you sign up, read
the free plan's terms: the shop is a business.

1. Sign up at uptimerobot.com with the owner's email.
2. **New monitor**, type **Keyword**. URL: `https://YOUR-SITE/api/health`.
   Keyword: `"status":"working"` (with the quotation marks). Alert when the
   keyword **does not exist**. Interval: 5 minutes. Name: Vaultique website.
3. **New monitor**, type **HTTP(s)**. URL: `https://YOUR-SITE/` (the shop
   itself). Interval: 5 minutes. Name: Vaultique shop.
4. Once the monitor has run (fifteen minutes after `supabase-monitor.sql` and
   the deploy), one more: type **Keyword**, URL `https://YOUR-SITE/api/health`,
   keyword `"monitor":"on time"`, alert when it **does not exist**, interval
   5 minutes. Name: Vaultique monitor. It tells you if the monitor itself
   stops, which nothing inside can.
5. Alert contacts: the owner's email. For the phone as well, install
   UptimeRobot's phone app and sign in with the same account (check what your
   plan includes).

The first fails when the database does not answer or the service key is
missing; the second when the shop does not load; the third when the monitor
has not run for 45 minutes. The health check answers anybody with those few
words only, and keeps its answer for 30 seconds, so a monitor asking every
five minutes costs the database almost nothing.

#### What is kept, and for how long

| Record | Kept | Removed by |
|---|---|---|
| Each job's runs (`job_runs`, new) | 14 days | the monitor |
| Problems put right (`monitor_alerts`, new) | 90 days | the monitor |
| Problems not yet put right | until put right | |
| Each job's last run (`job_health`, new) | one row for each job | |
| Visits (`site_events`) | 400 days | the nightly tidy-up |
| Staff sign-ins | 180 days | the staff sign-in watch |
| Security policy reports | 7 days | the reports' own count |
| The counters behind the limits | 2 days | the nightly tidy-up |
| Orders, payments, refunds, the payment notices' record, the sealed record, the backups' record | always | never removed |

#### What looks after itself, and what does not

- **By itself**: the checks every fifteen minutes; each job's record; the
  records above removed when their time is up; the backups every two hours
  once set up; the gateways asked about once an hour; the nightly tidy-up.
- **Never by itself**: changes to the website's code or its packages
  (Dependabot proposes, you decide: "Limits, the security policy and the proof
  of privacy"), settings, prices, payments, refunds, restoring a backup. The
  drill every three months is yours (RECOVERY.md, "The drill").

### Scale: the product list, photos, busy days and the load test (build 96)

What build 96 measured, and the settings it added. WEBSITE-96-SCALE.md has
the measurements, and the arithmetic behind each number here.

**The product list** (`/api/products`) is answered by Netlify's cache for
nearly every visitor. Netlify finds a kept copy by `preview` and `since`
alone (`Netlify-Vary`), keeps one copy for all its locations for two
minutes (`Netlify-CDN-Cache-Control: public, s-maxage=120, durable`), and
never keeps "the shop is shut", the limit or an error. The requests the
cache cannot answer are limited to 300 in 10 minutes per connection
("Every door"). Nothing to set.

**Photos at the size the shop shows them** (Settings > Shopping, off as
delivered). The shop's cards ask Netlify's image service for each photo
600 pixels wide, as WebP or AVIF where the browser takes either. Netlify
fetches the original from this website's Supabase Storage once and keeps
what it made. It needs one line in `netlify.toml`:

    remote_images = ['https://YOUR-PROJECT-REF\.supabase\.co/storage/v1/object/public/product-images/.*']

with your project's reference in place of `YOUR-PROJECT-REF`
(HOW-TO-UPLOAD.txt, "The [images] line"). Until the line is right, every
photo falls back to its original, as before. Every upload brings the
placeholder back, and the deploy log says whether the line names the
project in `config.js`. Name only your own project: a pattern that let any
Supabase project through would let anybody resize their pictures with this
site's Netlify allowance, and Netlify's Free plan pauses the site when that
runs out. `tests/build-site.test.cjs` stops the deploy if the line holds a
pattern in place of the name, dots not escaped or a second address; the
website stays as it was until the line is put right.

**Second photo only when pointed at** (Settings > Shopping, off as
delivered). A card's second photo, shown while a mouse is over it, is
fetched the first time a mouse comes over the card instead of as the shop
opens. A phone never fetches it, and so downloads half as many photos.
Photos that swipe by themselves are fetched when their turn comes, as
before.

**Busy days** (Settings > General; 0 as delivered, which is never). Past
the number of people here now that you set, Admin > Analytics stops
listening to Realtime and counts every 15 seconds instead, and goes back to
live once fewer than four fifths of that number are here. Each visitor's
heartbeat reaches that page as one Realtime message, about one a second for
every ten people; Supabase's Free plan allows 100 a second for the whole
project and disconnects past that. 300 suits the Free plan.

**The load test** (`tests/load`, its README.txt). Node 20 or newer, nothing
to install: `node tests/load/run.cjs`. It runs the website's real functions
against stand-ins for both Supabase projects, Lenco, email and Netlify's
cache, and refuses to start against the live shop, Supabase, Lenco or
Flutterwave. On GitHub: Actions > Load test > Run workflow, started by hand
only.

**The plans' limits.** On the free plans, photos run out first: about 550
to 1,150 first visits a month from phones as delivered, about 4,000 to
9,800 with both photo settings on and the `[images]` line in.
WEBSITE-96-SCALE.md, section 7, has the arithmetic and the paid plans.

### The welcome email and the checkout agreement (build 97)

`supabase-agreement.sql` (44 in the list at the top) keeps both records.
Nothing to set in Netlify. Before it is run the website works as after, but
keeps neither record.

**The welcome email** goes by itself to each new subscriber within 5.5
seconds of joining ("The welcome email", under Settings > Newsletter, has the
rules). Each subscriber's row keeps when it was accepted by the mail server
(`welcomed_at`), when it was last tried (`welcome_tried_at`), why the last try
did not go, in the website's own words (`welcome_error`), and how many tries
reached a mail server (`welcome_tries`). Only the website's server writes
them. The product-alerts job, every 30 minutes, tries again up to ten a run.

**The checkout agreement.** No order goes on WhatsApp, from the cart or paid
online until the customer ticks the box (Settings > Shopping). Each order then
keeps:

- `agreed_at`: when the order reached the website, on the website's clock;
- `agreed_click_at`: when the box was last ticked. The page sends only how
  long before sending that was, measured on the device's steady clock, and
  the website takes it from its own time, so a phone set to the wrong time
  changes nothing. Left empty when the page could not say, or said more than
  a day;
- `agreed_ip`: the IP address Netlify saw for the connection, which the
  browser cannot set. A mobile network often puts many customers behind one
  address, and a VPN shows its own: an address identifies a connection, not a
  person;
- `agreed_text`: the words agreed to, read by the website from Settings >
  Shopping at that moment (or the standard words); never words sent by the
  page.

The website writes it once, the moment the order is recorded and before any
payment request goes out; a failure to write it never stops an order. The
database then refuses any change to it, an administrator's included; only the
database's owner, in the SQL Editor, could still change it. Deleting an order
deletes its agreement. Admin > Orders shows it on each order, in Lusaka time;
the customer's Download my personal data includes it. None of it is sent to
Lenco or Flutterwave.

Your privacy policy should say this is kept: WEBSITE-97-WELCOME-AND-AGREEMENT.md,
section 4.7, has a suggested sentence.

### Settings > Pricing & Tax

How a price is written and what it says about tax. **Prices themselves are not
here.** They come from the POS, and nothing on this page invents one.

- **Currency.** The currency itself is in **General**, with the time zone and
  the date format, so you only choose it once. What is here is everything
  General does not decide: the symbol (leave it empty for the usual one — K for
  kwacha, $ for dollars), which side of the amount it sits on, and how many
  decimals show. Thousands and decimal *separators* are General's too.
- **Tax.** One line under the price. Choose whether tax is included in the
  price, added at checkout, or not mentioned at all, then the rate and what you
  call it. This used to be `Price includes 16% VAT`, typed into the site in two
  places and changeable only by editing code.

#### Sale prices come from the POS

There is no box here for typing a sale price, and that is deliberate. **Reduce a
piece in the POS and the website shows it as reduced.**

The POS sends one number per piece and no history, so on its own the site could
show a lower price but never know it had been higher. The admin therefore
remembers: against each piece it keeps the price it last saw. When the POS comes
in lower, the older price is struck through and the percentage is worked out
from the two. Put a price back up and the piece stops being on sale on its own.

The memory is refreshed **whenever you open the Products tab**. If you reduce
something in the POS and never open the admin, the shop still shows the correct
lower price — it simply does not advertise it as a reduction. That is the safe
way round.

Two settings stop this becoming noise:

- **Smallest drop that counts.** A price corrected by a hair is not a sale.
- **A sale stays news for.** After this the piece keeps its lower price but
  stops being advertised as reduced.

Each piece in **Products & Photos** shows what the website is charging, the
older price where there is one, and a **Not a sale** button for when the price
was corrected rather than reduced.

Sale badges are governed by **Show badges** in Products & Shopping, along with
New In and Sold Out — one switch for badges, not two.

- **Price on request.** Tick a piece in Products & Photos to hide its figure.
  Its WhatsApp button asks about the piece instead of buying it, because nobody
  can agree to a price they have not been shown. The message asks what it costs
  and carries no figure.
- **Promotional pricing.** One reduction across the shop or across chosen
  categories, with optional start and end dates. **A piece the POS has already
  reduced keeps its own price** — the two never stack, so nothing is ever cut
  twice.
- **Manual price overrides.** Off by default, which is how the shop runs today.
  Switch them on and each piece gets a website price that replaces the POS
  price outright, including any reduction made there. Overridden pieces are
  marked in Products & Photos with the POS price beside yours, so one cannot sit
  forgotten against a till that has moved on.

Sorting by price follows what a piece **actually costs today**, not what the
till holds, so a reduced piece sorts where its reduced price puts it. A piece
with no price shown has no figure to place and goes last.

> **This needs the SQL run again.** `supabase-setup.sql` adds four columns to
> `product_meta` for the remembered price, its date, an override and the
> price-on-request tick. It is safe to run more than once.

### Settings > Live Chat — the words in the window

Every line a customer reads in the chat window comes from this page. Four of
them are worth knowing about.

#### The Enquire buttons' messages (build 83)

Every Enquire button on the website opens the chat with a message already in
the box, for the customer to send as it is or change first. **Enquire buttons:
the message each one starts** has a box for each: Shopping made personal (the
homepage band), Delivery, the end of the FAQ, the policies page, a sold-out
piece and a piece whose price is on request. In the last two, `{product}`,
`{sku}` and `{price}` are filled in with the piece. An empty box uses the words
shown in it, the ones the button has always used. The Size, delivery & returns
panels have their own, in each panel in **Settings > Customer Care**. With the
live chat off, the same words start the WhatsApp message instead.

Each button puts in its own words every time (build 82 kept the first button's
words in the box after the chat was closed). Anything the customer has typed
themselves is never replaced.

#### The line under the title

It says one of three things, and the shop writes all three:

| When | Setting |
| --- | --- |
| Before anybody has written | **Before anybody has written** |
| Somebody has Live Chats open and is not marked away | **When somebody is at the desk** |
| Nobody is there | **When nobody is** |

The first of those used to be written into the website itself and could not be
reached from Settings at all, which is why looking for it here found nothing.
It is a normal setting now. Leave it empty-handed and it says what it has
always said, so a shop that never opens this page sees no change.

If **Only offer chat at set times** is on, a fourth line — **What it says
outside them** — replaces all three outside those hours.

#### When somebody asks about a job

People ask a boutique for work, often, and those are not questions the desk
should answer one at a time. A message that clearly asks about a job is
answered straight away with whatever you write in **What to say**, and the
conversation is moved out of the queue.

Leave the box empty and it says:

> Thank you for your interest in working with Vaultique Boutique Point. Job
> applications and vacancy enquiries are not handled through Live Chat. Please
> use our official recruitment channels for any available opportunities.

**Where those conversations go.** Live Chats > the view picker > **Job
enquiries**. They are never deleted and every word is kept — they are simply
not in the list an operator works through, because they have been answered.

**If it gets one wrong**, open it and press **Not a job enquiry**. It goes
straight back into the normal list.

**What the customer sees** is the answer and nothing else. No label, no
category, no mention that anything was decided about them.

**What it will not do** is mistake a customer for a job seeker. "What is the
position of my order", "can you post it to me", "what are your opening hours"
and "where can I send my payment" all read as ordinary questions — those four
are checked by name, along with twenty-one others, every time the filter is
changed.

This needs **supabase-chat-jobs.sql** run once in the SQL Editor. Without it
nothing is detected and the chat behaves exactly as it does today.

#### The words on the chat button

The chat button in the corner of the website says **Live chat** beside the icon.
In **Settings > Live Chat** you can change the words, or switch **Show words beside
the chat button** off to have just the round icon.

#### Taking chats, and mentioning colleagues

Needs **supabase-chat-mentions.sql** run once in the SQL Editor (it is safe to run again).

- **Opening a chat nobody has taken makes it yours.** There is nothing to choose.
  If two people open the same new chat at the same moment, only one gets it, and
  the other sees who did. Opening a chat a colleague already has does not take it.
- **Everybody can see who has what.** The chat list shows **Taken by Chanda** (or
  **You have this**). An open chat says who has taken it, and the notes record
  **Taken by …**, **Handed to … by …** and **Released by …** as they happen.
- **@mentions in notes.** In a chat's internal notes, type **@** and pick a
  colleague. They get a notification on their phone (if they turned on
  notifications on that device) and a pop-up in the admin with **Open the chat**,
  if they have it open.
- **Handing over in one step.** When a note names one colleague, tick **Also hand
  this chat to …** before pressing Note. The chat is theirs as the note is saved,
  and they are told. The **Who is dealing with this** list still works for
  handing over without a note.
- **Handed to, then taken.** A chat handed to a colleague reads **Handed to Chanda**
  until Chanda replies to the customer, then **Taken by Chanda**. The notes say
  **Handed to Chanda by Mwila**, then **Taken by Chanda**. This needs
  **supabase-chat-handover.sql** run once.
- **Mentions are shown in green**, and the person mentioned is told wherever they
  are in the admin, not only on the Live Chats page.

#### Customers sending photos

A camera button beside the message box lets a customer send a photo, for
example of a piece they saw or an item they want to return. The photo is
shrunk on their phone before it is sent: a photo of several MB goes up as a
JPEG of about 200–400 KB. Your own photos sent from the admin chat are shrunk
the same way.

**Run supabase-chat-photos.sql once** in the SQL Editor. Until you do, the
button does not appear and nothing changes.

**Strangers cannot fill your storage with it.** A customer can upload only
while they have an open conversation, only images of 5 MB or less, only to a
one-time address the database gives them, and at most 10 photos an hour per
conversation. They cannot replace or delete anything.

The old "Need to send a photo? Continue on WhatsApp" link at the foot of the
chat has been removed, along with its switch in Settings > Live Chat.

**Storage.** Chat photos are files in Supabase **file storage** (1 GB on the
free plan), not in the database. Each is about 200–400 KB, so 1 GB holds
roughly 3,000–5,000 of them. Deleting a conversation now deletes its photos.
To clear older ones, go to **Settings > System & Maintenance > Chat photos**,
which shows how many are stored and how much space they take. Pick an age
("older than 3 months", say) and press **Clear chat photos**. The messages
stay and read "Photo removed". Photos left behind by conversations deleted
before build 44 are cleared at the same time.

#### Replies that arrive without waiting

Both sides of the chat used to ask the database every few seconds whether
anything had changed. Running **supabase-chat-realtime.sql** once opens a
socket instead: a message appears on the other side as it is sent, and the
asking drops to a slow background check.

**Nothing depends on it.** If the file is not run, if Realtime is switched off,
or if a socket cannot be held open, both sides go on asking exactly as they
always have. The timer is never turned off — it is slowed once the socket
proves itself, and it comes straight back the moment the socket drops.

**The customer is not subscribed to your chat tables**, and that is deliberate:
a guest has no permission to read them, which is what keeps one customer out of
another's conversation. What their browser receives is an empty nudge on a
channel named after their own conversation; the words still come back through
the same checked function as before.

### The Dashboard tab

The first screen, and the one to read in the morning. Everything on it comes
from the website's own records — nothing here is a second copy of anything in
the Business Platform, and nothing on it changes anything.

**Nothing to set up.** It uses what is already there. Some of it needs
`supabase-analytics.sql` to have been run (see the Analytics tab below); the
rest works whether or not it has, and any card that cannot be filled says why
rather than showing a nought.

#### The eight numbers along the top

The big figure is **today**; the small line under it is **the last seven days**,
so a quiet Tuesday reads as a quiet Tuesday rather than as something broken.

| Card | What it counts |
| --- | --- |
| Website visits | Trips through the shop today |
| Product views | Pieces opened to read about |
| Added to cart | Pieces gathered to buy |
| Checkouts begun | People setting off to WhatsApp to order |
| Orders | Orders confirmed today, or paid online (build 78), with any still waiting to be confirmed said beneath |
| Order value | What those orders came to, likewise |
| Registered customers | Everybody with an account, and how many joined this month |
| Newsletter subscribers | Everybody still subscribed, and how many joined this month |

The first four need the analytics file. The rest do not.

#### Orders taken

Orders and what they came to, for **today**, **this week** (from Monday) and
**this month**, with the last seven days drawn underneath. The chart shows one
measure at a time — press **Orders** or **Order value** to change which.

> **What is counted (build 78, decision Q4).** An order counts once you have
> confirmed it (Confirmed, Ready, On its way, Delivered, or the older
> Completed), or once it has been paid online for real. An order still
> **Received** is not counted yet, since nobody has checked the piece is there
> and anybody could have placed it: the number still waiting to be confirmed is
> shown beside the figures instead. A cancelled order, a test payment and an
> order still on the payment page are not counted at all. Most orders are
> settled off the site, so this is still not money in the bank: your books are
> the Business Platform's.

#### Needs attention

Only things somebody has to go and do, and only things **your role can open** —
an agent without Live Chat is not told somebody is waiting in it. Press any line
to go straight to the tab that clears it. A nought is never listed; when there
is nothing at all it says so.

If the website is closed, in maintenance mode or not yet open, that is shown
first and in red, because nothing else on the page matters while it is true.

#### On the storefront

What a visitor would find: how many pieces are showing, how many are in stock,
running low, or out of stock. Anything hidden from the website is counted
separately rather than quietly left out.

> **This card does not show how many of a piece are left.** It reads *available*
> and *low stock*, which are yes-or-no answers. The feed does also carry how many
> of each piece a cart may hold (see *The cart stops at your stock* under
> Settings > Shopping), but that figure is there for the cart, not for counting.
> Stock is still counted and restocked in the Business Platform.

If this card says the feed could not be read, chase that before anything else on
the page — it usually means the shop front is showing nothing.

#### How pieces are doing

Four lists over the **last seven days**, one at a time:

- **Most viewed** — pieces opened to read about
- **Added to cart** — pieces gathered to buy
- **Best selling** — what actually left, counted in items rather than orders,
  and never counting a cancelled one
- **Out of stock** — what a visitor cannot buy right now, with no number beside
  it, for the reason above

The first two need the analytics file; the last two do not.

#### Customer activity and Recent activity

The newest reviews with their ratings, with **Waiting** on any still held back
for approval, and a line saying how many people registered and subscribed this
month. Beside it, the last six changes anybody made in the admin — what, where,
who and how long ago — with a link through to the full Activity Log.

#### Quick actions

The tabs you use most, and **only the ones your role can open**. An action that
led to a tab that is not there would be a dead end on the first screen.

### The Analytics tab

How many people came to the website, what they looked at, and on what.

**Orders** and **Sales** come from the Orders tab. To remove a test order from
these figures, open **Orders**, find it, and press **Delete** (or set its status
to **Cancelled**; cancelled orders are not counted). An order paid online in
Test mode is left out by itself (build 76).

**Added to cart** (build 70). Press **See which pieces** under the number, or
open the **Added to cart** card: every piece added to a cart in the dates shown,
how many times, by how many people, how often it was viewed and when it was last
added. Run **supabase-cart-pieces.sql** once for the full list; until then it
shows the most viewed pieces that went to a cart. The Dashboard's **Added to
cart** list reads the same.

**Page views, product views and Most viewed pieces.** Every page a visitor
opens is counted, and every piece opened to read about counts as a product
view. Before build 52 a visit that mixed ordinary pages with pieces could be
turned away by the database as a whole, which is why product views and **Most
viewed** stayed empty and page views were short. Each visit is now always
accepted, and if the connection drops for a moment it is sent again. Visits
lost before build 52 cannot be recovered; the counts are complete from then on.

**Live figures.** Run **supabase-analytics-live.sql** once (again, if you ran an
earlier copy; it is safe to repeat). It ends with a short report: every line
must say **OK**. The Analytics page then updates by itself within a second or
two of somebody opening a page or a piece, whenever the dates shown include
today, and somebody leaving drops out of "here now" at once.

**Browsing location.** The map on the Analytics page shows the towns
visits came from, with countries and towns listed underneath. The place comes
from Netlify, which knows roughly where each connection comes from; nothing is
asked of the visitor and no internet address is kept. The country is very
reliable. The town is right for most visitors, but a phone on a mobile network
is sometimes placed at its network's hub (Lusaka, for somebody nearby). It never
shows anything finer than a town. It uses the service key already in Netlify,
**SUPABASE_SERVICE_ROLE_KEY** (there if you set up staff logins), and counts
visits from the day it is switched on. (Since build 77 every function reads the
service key the same way and understands either name, SUPABASE_SERVICE_ROLE_KEY
or the older WEB_SUPABASE_SERVICE_KEY, so one of the two is enough.)

**Where visitors say they are (build 69).** A town cannot be read from a
connection in Zambia: Airtel, MTN and Zamtel send every phone on mobile data
through Lusaka, so somebody browsing in Livingstone is "Lusaka" to every website,
Google and Netlify alike. So the website asks, once, after somebody has looked
around for a little while: **"Where are you browsing from?"** at the bottom of
the screen, with the largest towns of their country one tap away and
**Somewhere else** for Country, then Province, then Town, for anywhere in the
world. Nobody has to answer; × puts it away for sixty days. An answer is
remembered on that phone, so every later visit from it counts in that town and
nobody is asked twice. The shop's own devices, browsers that ask not to be
tracked, and robots are never asked, and a visitor who does not answer is
counted exactly as before. Switch it off, or change the wording, in **Settings >
Shopping > Where visitors browse from**.

Run **supabase-browsing-towns.sql** once (safe to repeat). The map then draws
**gold pins** for towns visitors named and **grey pins** for the connection's
guesses, and **Where visitors say they are** lists the named towns by the
number of people: the truest picture of where the website is popular. The list
of towns is GeoNames' (geonames.org, CC BY 4.0), held on the website itself;
`tools/build-places.cjs` rebuilds it if it ever needs refreshing.

**Where visitors came from.** Run **supabase-analytics-sources.sql** once. The
card lists visits by source (Facebook, Instagram, WhatsApp, Google, other sites,
and typed in or unknown) and adds Facebook and Instagram together, so you can hold
the number against the landing page views Meta reports for the same days. Visitors
from inside the Facebook and Instagram apps are recognised even when the app does
not say where they came from. Nothing is sent to Meta: this only reads your own
records.

**Keeping it tidy.** Press a card's heading (Browsing location, Most viewed
pages, Most viewed pieces, Browsing device, New and returning) to close or open
it; this device remembers. Each list shows the top five, with **Show more** for
the rest. Only the busiest twenty are ever fetched, however many pieces were
viewed.

**Testing it yourself.** A phone or computer that has ever signed in to the admin
is a shop device and is never counted, so browsing the website on it shows
nothing on this page. Test from a private window on a device that has never
signed in to the admin.

**Why an advert shows more than this page.** Meta counts a "landing page view"
as soon as its own in-app browser starts loading the page. Somebody who closes
it before the page has finished loading never reached the shop and cannot be
counted here. Expect this page to be somewhat lower than Meta, but no longer
stuck.

**How orders were paid.** Once online payment is switched on (and
`supabase-payments.sql` has been run), a card under the figures splits sales for
the chosen dates into:
- **Paid online**, and within it **card** and **mobile money**.
- **Ordered on WhatsApp**.
- The **online share** of sales.
- Online payments **not completed**: sent to the payment page and never paid.

It also says how much of the online money was delivery fees.

**What counts as a sale (build 78, decision Q4)**, in Orders and Sales here and
on the Dashboard: an online order once it is paid, and a WhatsApp order once you
have confirmed it. WhatsApp orders still **Received** are said beside the
figures as waiting to be confirmed, and are not counted until you confirm them.
An online order still on the payment page, a cancelled order and a test payment
are not counted at all. (Until `supabase-hardening.sql` from build 78 has been
run, Analytics counts the way it did before, Received orders included, and says
so.)

**Nothing here works until you run one file.** Open the **SQL Editor** for this
website's Supabase project > **New query**, paste in the whole of
**supabase-analytics.sql**, and click **Run**. Visits are counted from that
moment on. There is no key to add, nothing to put in Netlify, and nothing to
schedule — and until you run it, the Analytics tab says so plainly and the
website behaves exactly as it does today.

#### Starting the count again

Your first days with Analytics are spent testing it — walking through your own
shop front to watch the numbers move — and those trips sit in the history
afterwards. **Settings > System & Maintenance > Start the traffic count again**
throws them away and starts from nothing.

Three things stand between you and an accident: only the **shop owner** is
offered it, the database refuses anybody else even if the button were reached
some other way, and you have to type your password.

> **It clears traffic and nothing else.** Your orders, customers, subscribers,
> reviews and conversations are not analytics and are not touched. Only the
> visit counts go. It cannot be undone.

Counting starts again with the next visitor — there is nothing to run or set up
afterwards.

#### Your own visits are not counted

The moment anybody signs in to the admin on a device, that device stops being
counted as a customer. The shop is the one browsing its own shop front most
days, and counting those would make every number here a polite fiction.

It is per device and per browser, and it stays — a phone that has been used to
run the shop is a shop phone. If you ever need a device counted again (a laptop
passed on to somebody else), clear that browser's site data for the website and
the mark goes with it.

Robots, crawlers and anybody whose browser asks not to be tracked are left out
too.

#### The six numbers

| Card | What it counts |
| --- | --- |
| Total visits | Separate trips through the shop. A trip ends after half an hour of nothing happening |
| Unique visitors | People, counted once each however many times they came |
| Page views | Every page opened, including the same page twice |
| Product views | A piece opened to read about |
| Added to cart | A piece gathered to buy |
| Checkouts begun | Somebody setting off to WhatsApp to order |

Ten visits by the same person in a week is **ten visits and one visitor**. That
is the difference between the first two cards and the reason both are there.

#### Choosing what you are looking at

Six buttons — Today, Yesterday, Last 7 days, This week, This month, This year —
or the two date boxes on the right for any range you like. **Days are your
shop's days**, out of Settings > General, not the days of whoever is reading the
page. The chart underneath can be shown Daily, Weekly, Monthly or Yearly, and
picks a sensible one for the range until you choose otherwise.

**Here now** at the top is how many people have a page of the shop open and in
front of them at this moment. A tab left open in a pocket is not counted, and
neither is one in the background: it means people looking, not tabs existing.

#### What is recorded about a visitor — and what is not

**Nothing that identifies anybody.** No name, no email address, no account, no
internet address, and not the browser string that would identify a phone almost
as well as a name would. What is kept is a random token that means nothing
anywhere but this shop, which page was opened, and when.

The word **Mobile**, **Desktop** or **Tablet** is worked out in the visitor's
own browser and only that word is sent; whatever it was worked out from is
thrown away and never leaves the page.

**A browser that asks not to be counted is not counted.** Some browsers send a
"do not track me" signal, and this honours it — those visits are missing from
every number on the page, deliberately. A crawler is not counted either, so
Google looking at your shop is not a customer.

**Somebody who clears their site data comes back as new.** That is not a
shortcoming to be worked around; it is the honest answer, because after that
there is genuinely no way to tell, and the only way to make it otherwise would
be to keep something about them.

#### Who can see it

Nobody, until you say so. **Settings > Users & Roles** has a new tick,
**Website Analytics**, on every role. When you run supabase-analytics.sql it is
switched on for any role that already had Dashboard and left off for the rest —
so an Administrator gets it and an Agent who only answers chats does not. Change
it whenever you like; the change takes effect the next time that person loads a
page.

Unlike most of the ticks, **this one is enforced by the database and not merely
by the page**. Somebody whose role does not have it is refused the numbers by
Supabase itself, not just shown a page without the tab. You, as the owner, keep
it whatever the roles say.

#### It does not slow the shop down

The tracker is one small file with no library behind it. It loads last, after
the shop has finished drawing, so nothing a customer waits for is behind it, and
several things that happen at once are sent as one request rather than one each.
If the tables are not there, it asks once, is told no, and stays quiet for the
rest of the visit.

#### Keeping the table small

Every visit is kept in full for 400 days, and the daily totals behind the
charts are kept for ever. Nothing throws the old rows away on its own. If you
ever want to, run this in the SQL Editor:

```sql
select public.site_prune(400, 'Africa/Lusaka');
```

It returns how many rows it removed, and it will not remove a day that has not
been totalled up yet — so the history behind your charts cannot be lost by
running it.

### The Activity / Audit Log

A record of every change made in this admin: what changed, when, who changed
it, and what it changed from and to.

| Column | What it holds |
| --- | --- |
| Date & time | When the change was saved |
| Administrator | The email address of whoever was signed in |
| Action | Added, Changed or Deleted |
| Module | Where in the admin it happened |
| Record affected | Which product, policy, order or section |
| Previous & new value | What the field said before and after |
| Session information | The browser and device used |

Filter by section, by action, or search by person, section or record. **Show
older** loads further back.

#### Two things worth knowing

**Nothing private is ever recorded.** A change to your bank account number
appears as *"bankAccountNumber changed · value not recorded"* — never the number
itself. Writing it here would put it straight back into a table your admin can
read, in plain text, for years, which is the whole thing the private settings
table exists to prevent. The value is held back when the line is **written**, so
it is not in the database at all — not merely hidden on screen.

**Nobody can edit or delete a line — including you.** The database has a rule to
write a line and a rule to read the lines, and none at all to change or remove
one. A record the recorded person can tidy up afterwards is not a record of
anything. This is tested against a real database, not assumed.

**Session information** is the browser and device, because that is what a web
page can honestly know. It is not a location and not an internet address — a
browser cannot see either, and a column filled with a guess would be worse than
one filled with the little that is true.

#### What gets recorded

Every settings change in any section; products edited; policies added, edited
and deleted; order status changes and deletions; reviews shown, verified or
deleted; and subscribers unsubscribed or deleted.

Recording can never break what it records. If the log is unreachable, your change
still saves — a missing line is a far smaller problem than a shop that cannot
change its prices.

### Settings > Reviews

Whether reviews appear, who may write them, and what happens to a new one.

**Two of these used to be in Settings > Shopping** — *Show reviews* and *Customer
reviews*. They have moved here with the rest of the subject. If you had switched
either off, your answer is carried across the first time you open this page; press
Save to keep it.

- **Show reviews** — whether the reviews you have appear on the site.
- **Show the star rating** — the score and the count. Turn it off to show what
  people wrote without a mark out of five on everything.
- **Let customers write reviews** — whether new ones can be left.
- **Allow a review without a name** — some people say what they think more
  honestly when they do not have to sign it. You choose the word shown in place
  of a name.

#### What happens to a new review

**Publish new reviews straight away** is off to begin with, which means nothing
appears until you approve it in the Reviews tab. Turn it on and reviews appear at
once — you can still remove any of them afterwards.

With it on, **Except below** holds anything under the rating you pick. A one-star
review still waits for you while five-star ones go up on their own. Nothing is
hidden or thrown away: an unhappy customer simply gets read before they are
published, which is worth doing anyway.

> **This is enforced by the database, not just by the website.** A rule the site
> merely honours is a request — anyone can talk to the database directly, and a
> review arriving already marked as approved would appear on your shop without you
> ever seeing it. The database checks your setting before it accepts a published
> review. Tested against a real database, including the obvious way round it.

Reading and approving happens in the **Reviews** tab, where every review — live
or waiting — can be marked as from a genuine buyer, shown, hidden or deleted.
There is a button on this page that takes you straight there.

### Settings > Newsletter

Every word on the sign-up band used to be written into the website's files, where
you could not reach it. This section hands them back.

- **Run a newsletter** is the master switch. Off means the band appears nowhere,
  the tick box on the sign-up form is not offered, and nothing new is accepted.
  Everyone already on your list stays on it.
- **The invitation** — the small line above, the heading, the sentence explaining
  what joining actually gets someone, the grey text in the box, and the button.
- **When somebody joins** — what they see the moment they sign up, and the small
  print underneath the box. Leave the small print empty and the line disappears
  rather than sitting there blank.
- **The welcome email** — whether it goes by itself when somebody joins (build
  97; on as delivered), the subject, the message, and the footer under it.
- **Leaving the list** — the words you send somebody you have taken off.
- **The footer** says how to leave. It starts with the website's unsubscribe
  page (build 93: "Staff accounts and leaving the list", above); Email all
  (BCC) adds that line if your own footer does not mention it.

The wording it starts with is exactly what your site says today, so uploading
this build changes nothing until you decide to change it.

#### Where the band appears

Two different questions, two different places:

- **Whether you run a list at all** is the switch at the top of this page, and
  it wins over everything else.
- **Where the band sits on the homepage**, and in what order among the other
  bands, is **Settings > Homepage**.

#### The email account

**Not here.** The sender name, sender address and signature are in
**Settings > Notifications**, and everything the shop sends uses them — one
account, set once.

#### The welcome email

From build 97 it is **sent by itself** to each new address, a few seconds after
it joins: from the band on the homepage, the tick box on the sign-up form, or
the customer's account page. Only an address that has just joined is written
to, once; there is still no way to empty your whole list into a spam folder
with one click. Switch **Send it by itself when somebody joins** off and it
goes only from the **Subscribers** tab, one person at a time, as before build
97. Either way it uses the wording on this page.

One that could not go is tried again by itself about every half hour, three
tries in all, within two days of joining: when the mail server could not be
reached or was too slow, when email was not set up yet, or when the hour's 30
were used up. One that needs a setting changed (the password refused, the
sender or the address refused) waits for you, and Subscribers says which. One
the mail server took but did not confirm *may have arrived*, and is never sent
again by itself, so nobody gets it twice.

The message goes out as: your welcome text, then your signature from
Notifications, then the footer. Any part you leave empty is simply left out.

### The Subscribers tab

- **The welcome email** (build 97), under each address: *welcome sent* and
  when; *welcome not sent* and why, with *it is tried again by itself* when it
  will be; or *welcome may have arrived*. Nothing is shown for people who
  joined before `supabase-agreement.sql` was run. **Send welcome** sends it to
  that one person, and answers within eight seconds; for somebody who has it
  already the button says **Send welcome again** and asks first.
- **Search** narrows the list as you type.
- **Export as CSV** saves a file of everyone still subscribed, which opens in
  Excel or Google Sheets.
- **Copy all emails** and **Email all (BCC)** cover only people still
  subscribed — never anyone who has left.

#### Unsubscribe, or delete?

These are not the same thing and the difference matters.

- **Unsubscribe** records that they left. The address stays in the list, greyed
  out, and you are handed your unsubscribe wording, ready to send back to them.
  **Nothing on your site puts them back by accident** — the tick-box beside a
  new account will not, however many times they open one. Since build 76, nor
  does typing the address into the newsletter box: anybody could type anybody's
  address. Instead the website emails that address a link (through Settings >
  Notifications, the same email as "Send a test email"), and only the person
  who opens it and presses the button is put back. If the shop's email is not
  set up, the form tells them to contact you instead.
- **Delete** erases them completely. Use it when somebody asks to be forgotten
  entirely. Afterwards nothing stops the address being added again.

If somebody asks to stop hearing from you, **unsubscribe** them. If they ask to
be erased, delete them. Anyone unsubscribed can be put back on with one button.

#### Offering it at sign up

Somebody creating an account has already typed their email. Switch
**Offer the list when someone registers** on, and a tick box appears on the
sign-up form in whatever words you choose.

It starts **unticked**, on purpose. A list somebody joined without noticing is a
list they report as spam, and that damage lands on your email address, not
theirs.

Joining happens after the account is made and never blocks it — if the list
write fails for any reason, they still get their account. From build 97 the
tick joins through the website, as the homepage band does: a new address is
sent the welcome email, and an address that left the list is sent a link
instead of being put back. Without the service key in Netlify, both join the
old way, as before, and no email goes.

### Settings > Notifications

What you say to a customer as their order moves along, and the email account
behind it.

#### The six messages

An order moves through six states: **Received, Confirmed, Ready, On its way,
Delivered, Cancelled.** Each one has a message, already written for you, which
you can rewrite in your own words.

You can use these anywhere in a message, and they are filled in when you send it:

| You type | You get |
| --- | --- |
| `{name}` | the customer's first name |
| `{ref}` | the order reference, e.g. VB-3F9K |
| `{items}` | the items, one per line |
| `{total}` | the order total, in your currency |
| `{business}` | your shop name |
| `{fulfilment}` | delivery or collection |

Leave a message empty and the wording shown underneath it is used, so you can
never end up sending a blank message by accident.

The preview at the bottom shows exactly how each one will read, against an
example order. It follows what you type as you type it.

#### How a message reaches the customer

In the **Orders** tab, set an order to its new status. The WhatsApp button beside
it then says **Message about this order** — tap it, and WhatsApp opens on that
customer's own conversation with the right message already written. You press
send.

Nothing goes out behind your back. Every order on this site is a conversation,
and this keeps it that way — it just saves you typing the same thing forty times
a week.

> The message a **customer** sends **you** when they tap a product is a different
> thing, and lives in Settings > Contact & Social. These are the ones you send
> back.

#### Sending email

Your email provider gives you five details: **host, port, encryption, username
and password.** Put them in and press **Send test email**.

That button sends a real email using exactly the details you saved, so you find
out whether they work rather than hoping. If it fails, it tells you *which* part
failed — a wrong password and an unreachable host need completely different
fixes.

- Most providers use **port 587 with STARTTLS**, or **465 with SSL/TLS**.
- Your **SMTP password**, once saved, is kept where only the website's own
  functions can read it (build 77, once `supabase-hardening.sql` has been run
  again): not a customer's browser, not the admin, not even yours. The box
  stays empty and says **Saved and hidden**; type in it only to change the
  password. Backups made from then on leave it out by themselves, so after
  restoring one on a new project, type it in once more.
- Save your changes before testing — the test uses what is stored, not what is
  on screen, and is sent by the website itself to the address you type.
- **Who can send:** the test, anybody whose role is ticked for **Settings**;
  **Send welcome** in Subscribers, anybody ticked for **Subscribers**, and only
  to an address on the subscriber list (build 77). If one fails, the message
  says which part failed (the server's address, its security setting, the
  sign-in, the sender, the recipient...). The mail server's own words go to the
  function's log only: Netlify > Logs > Functions > send-email.

> The test only works on your live website address. Opening `admin.html` from a
> folder on your computer means the sender is not there to answer.

Password reset and account verification emails are **not** set here — Supabase
sends those using its own settings, and one place for them is enough.

### Settings > Security

The account you sign in with can change every price, read your bank details and
empty the shop. This page is where a password stops being the only thing in the
way.

#### Your login

- **Signed in as** is the email you use here. Changing it asks for your current
  password, then sends a confirmation link. **Your login does not change until
  you open that link**, so a typo cannot lock you out.
- **Change password** asks for the current one first, then the new one twice.
  An admin password must be at least **10 characters and contain a number** —
  a higher bar than the one you set for customers, and if you set a stricter
  rule for customers, that one applies here instead.
- After changing it, you are offered the chance to sign out every other device.
  Take it: anyone still signed in elsewhere stays signed in otherwise.

#### Two factor authentication — turn this on

A six digit code from an app on your phone, on top of your password. Someone who
learns your password still cannot get in.

Press **Set up two factor**, scan the square with Google Authenticator, Microsoft
Authenticator, Authy or any app of that kind, then type the code it shows. From
then on, signing in asks for a code as well.

> **Keep the app, and keep the setup code.** When you set it up, the admin shows
> a code under the square (a line of capital letters and figures). Write it down
> and keep it somewhere safe away from the phone: typed into a new phone's
> authenticator app, it gives the same six-digit codes. Most authenticator apps
> can also back themselves up — turn that on.

This is checked **every time you sign in**, including when you come back to a tab
that was already open — and since build 76 (`supabase-hardening.sql`) it is
checked by the **database** too, so somebody who has your password but not your
phone gets nothing, however they ask.

**Required, not optional, for some people (build 76).** Two-factor is required
for the owner, and for anybody whose role is ticked for **Settings**, **Orders**
or **Subscribers** (Settings > Users & Roles says so under each role). The first
time they sign in after the hardening, the admin shows them how to set it up
before anything else, and the button to turn it off is not offered to them. For
anybody else, an Agent who only answers chats for instance, it stays optional.

**Lost the phone and the setup code?** In the website's Supabase, SQL Editor:

```sql
delete from auth.mfa_factors
 where user_id = (select id from auth.users where email = 'THE-PERSON@EXAMPLE.COM');
```

They then sign in with their password, and the admin asks them to set
two-factor up again, on the new phone. The owner can do this for anybody on the
staff. Only somebody who can sign in to Supabase itself can run it, which is the
point.

#### Signing in

- **Sign me out automatically** ends your session after a stretch with no
  activity. Worth setting on any computer on the shop floor. Moving the mouse or
  typing counts as activity.
- **Keep me signed in** appears on the sign-in screen. Switch the option off here
  and closing the browser always signs you out.
- **Slow down repeated failed sign-ins** makes this device wait after several
  wrong passwords.

Be clear about that last one: it stops somebody **guessing at your own counter**.
It does not stop a real attacker, who would just open a different browser.
Supabase limits sign-in attempts on its own side, and that is the part that
actually protects you. It is on by default because the counter is the realistic
risk in a shop.

#### The security policy's week (build 94)

Under the switches: what browsers reported against the website's security
policy in the last seven days, and whether the whole policy can be enforced
yet ("Limits, the security policy and the proof of privacy", above).

#### Other devices

**Sign out every other device** ends every session except the one you are using —
a phone left at home, a laptop sold, a computer in a shop you no longer use.

There is no list of those devices, and that is deliberate. Only a key that can
read and write your entire database while ignoring every security rule could ask
for such a list, and that key has no business being on a website. So you get the
button the list would have been for, and none of the risk.

#### Administrators

Everyone who can sign in. Adding and removing is done in Supabase rather than
here, on purpose — a page that can promote an account is a page worth attacking.

**Roles and permissions are not built.** Hiding a tab is not a permission: every
rule in the database asks only "is this an administrator", so a limited admin
whose tabs were hidden could still change anything by other means. Real roles
mean a change to the database and a decision about staff. If you have people who
need their own logins, tell me and I will build it properly.

### Settings > System & Maintenance

This section has nothing to fill in. Everything on it is either a fact read live
from your site, or a button that does something.

#### Make photos load faster

Photos are now shrunk to screen size (at most 1800 pixels on the long side)
when you upload them, so visitors download a few hundred KB instead of the
several MB a phone photo starts at. Photos uploaded **before build 42** are
still full size. Press **Shrink uploaded photos** once to shrink them all.
Each one keeps its address, so products and settings need no changes. Keep
the page open until it says **Done**. Logos with see-through parts, and
photos that are already small, are left as they are.

#### System information

- **Website version** and **build number** identify exactly which upload is
  running. They come from a stamp written into the build itself, so they cannot
  drift or be guessed.
- **This build was packaged** is when the zip was made. **Went live** is when
  that build first reached your site — the admin notices a new build number and
  records the date itself. The two differ whenever a zip waits before upload.
- **Database** and **Photo storage** are tested when you open the page: a real
  request, timed, reporting whatever actually came back.
- **Settings last changed** is the last time anything in this admin was saved.

#### Maintenance

The **maintenance switch is not here** — it is in Settings > General with the
rest of the website status, so there is only ever one switch to find. This page
shows its live state and links straight to it.

- **Refresh website data** throws away the copy of your settings the admin keeps
  while you work, and reads everything fresh. Use it if something you saved is
  not showing up. It affects the admin only: customers read your settings on
  every visit anyway, so a change reaches them next time they open the site.
- **Run health check** tests everything at once — database, photo storage, the
  till feed, whether your settings are filled in, whether the shop is open, and
  **whether your bank details are still sealed off from the public.**

That last one is worth understanding. It opens a second, deliberately
**signed-out** connection — the same view of your database a stranger on the
internet gets — and asks it for your payment details. Nothing coming back is the
pass. If it ever goes red, your bank and mobile money details are readable by
anyone visiting the site: stop and re-run `supabase-setup.sql`. **Run it after
every upload.**

#### Backup

- **Download a backup** saves every setting on every page of this admin into one
  file: business details, prices, delivery, payment details, the lot. Take one
  before big changes.
- The file holds your **bank account and mobile money details, and your preview
  key, in plain readable text**. Anyone who opens it can read them. Keep it
  somewhere only you can get to and do not email it to anyone. You are warned
  before it downloads.
- It **never** holds the **email password** or the **phone-notification keys**
  (build 78), and restoring a backup never writes them back, even an older
  backup that has them: the ones in use stay as they are. After restoring onto
  a new project, type the email password again in Settings > Notifications, and
  open Live Chats as the owner to make new notification keys.
- It does **not** include product photos, orders, customers or reviews. Those
  stay in the database, which Supabase backs up itself.
- **Restore from a backup** reads a file back. It shows you which sections will
  be replaced and asks first. Anything not in the file is left exactly as it is,
  so restoring an old backup cannot blank a section it never knew about.

#### Deployment history

Every build that has gone live, newest first, with the date and a line on what
changed. Written automatically the first time the admin sees a new build, so
there is nothing to keep up to date.

### Closing the website

Two settings in **Settings > General** decide whether customers can shop:

- **Website status** is the normal state. *Live* is the shop as usual.
  *Coming soon* and *Closed* replace it with a notice that still carries your
  WhatsApp number, your email and your usual trading hours.
- **Maintenance mode** is for short interruptions and overrides the status
  while it is on, showing the message you write underneath it.

Either way the storefront is replaced, not merely hidden. **The admin is not
affected** — you can always sign in at `/admin.html` and switch the site back
on.

#### It is a real closure, not just a notice

Until now the notice was only a notice: the page hid itself, but the product
feed carried on handing out the whole catalogue, an order sent straight at the
database was accepted, a chat could still be started, and a search engine that
does not run JavaScript saw the shop rather than the notice. All four are shut
now (the order one completely since build 76's `supabase-hardening.sql`: before
it, an order written straight into the orders table, rather than through the
checkout, still got in):

- `/api/products` returns nothing while the shop is shut.
- The database refuses an order and refuses to start a chat.
- `/robots.txt` says `Disallow: /` for as long as the notice is up.
- The chat panel stops asking for messages instead of quietly polling on.

#### Testing while the shop is shut — the preview key

The awkward part of maintenance mode is that you have to open the site to see
your own changes, and the moment you do, a customer can be on it too.

**Settings > General > Preview key** solves that. Put any word in it, then open
your site as:

```
https://yourshop.com/?preview=THATWORD
```

You get the real shop — products, checkout, chat, all of it working — while
everybody else still gets the notice. The key is remembered for that tab, so
you can click around without repeating it, and closing the tab forgets it.

**Be clear about what it is.** It is a door key, not a password: anybody you
send the link to can use it. Until build 76 it sat in the same settings every
visitor's browser downloads, so anybody who looked could find it; since
`supabase-hardening.sql` it is kept with the private settings (like the bank
details), only people who may open Settings see it, and the database checks it
when somebody uses it. If you leave it empty, nobody gets past the notice —
including you.

Change it whenever you like; the old one stops working the moment you save.
- **Reviews:** every review left on the site appears here. Mark a review as
  Verified, hide it, or delete it. Beside it, **Questions & answers** (build
  90): the answers you publish on pieces' pages ("Shopping", below).
- **Subscribers:** see everyone who signed up to the newsletter, copy all
  emails, or use "Email all (BCC)" to send them an update from your own mail app.
- **Policies:** your policies live here, numbered 1, 2, 3 ... in the order
  customers see them on the Policies page, under the same section headings
  (build 90). **Add policy** opens a window over the list: the title, the
  section, the number and the text. Choose the number you want (or leave it,
  and it goes at the end of its section); the line under it says which numbers
  move, and the others renumber themselves when you press Add policy. **Edit**
  opens the same window. The arrows move a policy one place within its
  section, and those on a section's heading move the whole section. Delete
  asks first, and the numbers after it move up. A section's policies always
  stay together, as on the Policies page: a number among another section's
  policies goes to the nearest place in its own section, and the window says
  so. The page stays where it was after saving; the policy just saved is
  marked, with *Show it* if it is out of sight. **Load starter policies**
  imports the full set from your manual, after any you already have.

## Good to know
- Products, prices and stock still come from the POS and cannot be edited here
  (that is on purpose, so the POS stays the single source of truth).
- The website database only holds photos and text. Anyone can view them, but
  only you (logged in) can change them. Its key is separate from the POS, so it
  can never read POS data.
- Photos are matched to products by SKU, so each product needs a SKU in the POS.
- If the admin says "Almost there", config.js is not filled in yet.
- If the product list is empty in the admin, open it on your live Netlify site
  (the product feed must be reachable, which it is not when opening the file
  directly on a phone).
