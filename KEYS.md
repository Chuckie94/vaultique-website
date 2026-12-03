# Changing a key

Build 94. The steps for each key the website holds, in the order of the
brief (§3.5): Lenco's tokens, Flutterwave, the website's Supabase keys, the
platform's door keys, the email password, and the backups' storage key and
backup key. Part 3 was rewritten in build 95 (D12): the website now works
with Supabase's newer keys, which change one at a time.

**Nothing here is to be done now.** Each part is for the day its key has to
change. The values of keys are never written in this file, or in any file
in the repository.

---

## When to change a key

- **At once**, when it may have been seen by somebody it should not have
  been: sent by WhatsApp or email, pasted into a chat, typed into a
  document, shown on a shared screen, or on a laptop or phone that was lost
  or stolen while signed in to where the key is kept.
- **When somebody leaves** who knew it, or could open Netlify, GitHub,
  Supabase, Lenco, Flutterwave or the storage account.
- **Otherwise once a year**, one key at a time.

## The rules for every change

1. **One key at a time, at a quiet hour** (early morning in Lusaka), so the
   few minutes while the old key and the new one swap touch as few
   customers as possible.
2. **Open the place the new key goes before you make it.** Some services
   end the old key the moment they make a new one.
3. **A key goes from the service's own page straight into Netlify or
   GitHub.** Never through WhatsApp, email, a chat or a document.
4. **Netlify needs a deploy.** A changed environment variable reaches the
   website's functions only with a new deploy: Netlify › Deploys ›
   *Trigger deploy* › *Deploy site*, then wait for *Published* (the checks
   run first, a few minutes).
5. **Check it worked** (each part says how), **then end the old key**,
   then write the date in the table at the end.

## At a glance

| Key | Kept in | Made in | What waits while it changes | The check |
|---|---|---|---|---|
| Lenco's API token (live; sandbox) | Netlify `LENCO_SECRET_KEY_LIVE`; `LENCO_SECRET_KEY_TEST` | Lenco's dashboard, Lenco Pay | Lenco payments starting, Lenco's notices (none is lost) | Admin › Settings › Payments › *Check the keys with Lenco* |
| Lenco's public key | Netlify `LENCO_PUBLIC_KEY_LIVE`; `_TEST` | the same page | Lenco's card window | a payment window opens |
| Flutterwave's secret keys | Netlify `FLW_SECRET_KEY_LIVE`; `_TEST` | Flutterwave › Settings › API keys | Flutterwave payments starting | *Check the keys with Flutterwave* |
| Flutterwave's webhook hash | Netlify `FLW_WEBHOOK_HASH`, and Flutterwave › Settings › Webhooks | you | Flutterwave's notices (none is lost) | the next payment confirmed within a minute |
| The secret key (after the move to the newer keys) | Netlify `SUPABASE_SECRET_KEY`; GitHub secret of the same name | Supabase › Settings › API Keys | nothing | Admin › Infrastructure Health › *Check Supabase's keys* |
| The legacy service key (until the move) | Netlify `SUPABASE_SERVICE_ROLE_KEY`; GitHub secret of the same name | Supabase | see part 3: changed only with the anon key | the same |
| The public key (publishable, or the legacy anon) | `config.js` (`SUPABASE_ANON_KEY`); the platform's setting | Supabase › Settings › API Keys | nothing, if done as part 3 says | the same |
| The orders door key | the platform's Netlify `VBP_WEB_ORDERS_KEY` (the website's database keeps only its fingerprint) | the SQL in part 4 | the till's Online Orders, refunds started at the till | Online Orders lists the website's orders |
| The rewards door key | the website's Netlify `POS_REWARDS_KEY` (the platform's database keeps its fingerprint) | the platform's SQL | points in accounts and at checkout | /api/rewards-check |
| The email password | Admin › Settings › Notifications, and Supabase › Authentication › Emails › SMTP Settings | the mail service (Amazon SES) | emails | *Send a test email*, and a password-reset email |
| The storage key | GitHub secrets `BACKUP_S3_KEY_ID`, `BACKUP_S3_SECRET` | Backblaze B2 › Application Keys | the copies | Actions › Backup › *Run workflow* |
| The backup key | GitHub variable `BACKUP_PUBLIC_KEY`; the private half on your own storage | Admin › Settings › Backups | nothing | Admin › Settings › Backups: *Sealed for key* |
| The database password | GitHub secret `BACKUP_DB_URL` | Supabase › Project Settings › Database | the copies | Actions › Backup › *Run workflow* |

---

## 1. Lenco's API tokens and public keys

**What they are.** The API token lets the website start Lenco payments and
ask Lenco about them; it is as powerful as a password to the Lenco account.
The public key opens Lenco's card window in the customer's browser, and is
not secret, but it belongs to the same account and changes with it.

**Lenco's notices need nothing separate.** Lenco signs each notice with a
hash of the API token (Lenco's documentation, *Webhooks*: "The
webhook_hash_key is a SHA256 hash of your API token"), and the website
checks it against the token Netlify holds. The webhook's address stays the
same.

**While the two differ** (the minutes between making the new token and the
deploy finishing), Lenco's notices fail the signature check and are refused.
No payment is lost: the customer's own page asks Lenco when they come back,
and the payment check-up asks Lenco about every waiting payment every
fifteen minutes (`pay-reconcile`).

**The live token:**
1. A quiet hour. Netlify › Site configuration › Environment variables open
   in one tab, Lenco's dashboard in another.
2. Lenco's dashboard › **Lenco Pay**: make a new API token (Lenco's
   documentation: "You can create an API token in the Lenco Pay section of
   the Lenco Dashboard"). Copy it. If a new public key is shown with it,
   copy that too.
3. Netlify: open `LENCO_SECRET_KEY_LIVE`, replace its value with the new
   token, save. If the public key changed: `LENCO_PUBLIC_KEY_LIVE` the same
   way.
4. Deploys › *Trigger deploy* › *Deploy site*. Wait for *Published*.
5. Admin › Settings › Payments › **Check the keys with Lenco**: *Live
   token: accepted ✓*. If it says *refused*, the token was copied short or
   with a space: copy it again, save, deploy again.
6. In Lenco's dashboard, delete the old token if it is still listed. Lenco's
   documentation does not say whether making a new token ends the old one;
   if the page does not show it, ask Lenco's support.

**The sandbox token:** the same steps with `LENCO_SECRET_KEY_TEST` and
`LENCO_PUBLIC_KEY_TEST`, from Lenco's sandbox dashboard. It moves no money,
but it is still a key.

---

## 2. Flutterwave's secret keys and webhook hash

Only the keys change here; Flutterwave's part of the website stays exactly
as it is.

**A secret key (live):**
1. A quiet hour, Netlify open.
2. Flutterwave's dashboard › Settings › **API keys** (where SETUP.md found
   them): make new keys. Flutterwave may end the old ones at once.
3. Netlify: `FLW_SECRET_KEY_LIVE` = the new live secret key. Save.
4. Deploys › *Trigger deploy* › *Deploy site*. Wait for *Published*.
5. Admin › Settings › Payments › **Check the keys with Flutterwave**.

The test key: the same with `FLW_SECRET_KEY_TEST` (it starts
`FLWSECK_TEST-`).

**The webhook hash.** A phrase you make up. Flutterwave sends it with every
notice, and the website refuses a notice without it.
1. Make a new phrase: 30 or more mixed letters and figures (a password
   manager's generator is best).
2. Netlify: `FLW_WEBHOOK_HASH` = the new phrase. Save, *Trigger deploy*,
   wait for *Published*.
3. At once: Flutterwave › Settings › **Webhooks** › *Secret hash* = the same
   phrase. Save.

Between steps 2 and 3 Flutterwave's notices are refused; the payment
check-up asks Flutterwave about each waiting payment every fifteen minutes,
so none is lost. Check: the next Flutterwave payment is confirmed within a
minute or so. One that waits for the check-up means the two phrases differ:
paste the phrase into both again.

---

## 3. The website's Supabase keys

**What they are.** Two keys reach the website's database.

- **The public key**, in `config.js` (the setting named
  `SUPABASE_ANON_KEY`): every page uses it. It is meant to be seen; the
  database's row rules decide what it may do. The platform holds it too, to
  reach the website's door (its notes name the setting).
- **The secret key**, in Netlify: the website's functions use it to read
  and write past the row rules (orders, payments, refunds, email), and
  GitHub's backups use it for the pictures and the record. It is never in
  `config.js` or the browser: a deploy stops if it would be published.

**Two kinds of key.** The website started on Supabase's *legacy* pair: the
`anon` key (public) and the `service_role` key (secret, Netlify
`SUPABASE_SERVICE_ROLE_KEY`, or the older name `WEB_SUPABASE_SERVICE_KEY`).
Supabase signs both with one project secret, so they can only be changed
together, which signs everybody out and leaves the shop unreachable for
some minutes. Supabase's *newer* keys (Supabase › Settings › **API Keys**)
are a **publishable** key (`sb_publishable_…`) in place of `anon` and a
**secret** key (`sb_secret_…`) in place of `service_role`. Each is made and
deleted on its own, with nothing going down. Both kinds work at the same
time until the legacy pair is switched off in Supabase, and switching it
off can be undone there.

**From build 95 the website works with either kind.** It sends each key the
way Supabase asks (a newer key on the `apikey` header only; a legacy key
exactly as before), uses `SUPABASE_SECRET_KEY` in place of the legacy key
whenever that holds a secret key, and Admin › **Infrastructure Health** ›
*The website and its database* shows which kind is in use, with **Check
Supabase's keys**: six questions to Supabase, with the keys in use and the
way the website sends them (the server's records, staff sign-ins, the file
store; the pages' settings, signing in, the live connection). It changes
nothing and never shows a key.

### The move to the newer keys (once)

Nothing goes down at any step. Until step 8, each step is undone by putting
the setting back.

1. Supabase › Settings › **API Keys**. If there is a *Create new API keys*
   button, press it: it adds a publishable key and a secret key beside the
   legacy ones, which keep working. Leave the legacy keys as they are.
2. Netlify › Site configuration › Environment variables › *Add a variable*:
   `SUPABASE_SECRET_KEY`, the secret key (`sb_secret_…`), copied from
   Supabase's page straight into Netlify (rule 3). Leave
   `SUPABASE_SERVICE_ROLE_KEY` where it is. Deploy (rule 4).
3. Admin › Infrastructure Health › *The website and its database*:
   *Supabase's keys* says "one of each, while changing over", and the server
   has "a secret key (sb_secret_…), from SUPABASE_SECRET_KEY". Press
   **Check Supabase's keys**: 6 of 6.
4. GitHub › the repository › `config.js` › edit (the pencil): after
   `SUPABASE_ANON_KEY:`, replace the anon key with the publishable key
   (`sb_publishable_…`), inside the same quotation marks. The name of the
   setting stays. Commit; that starts a deploy. If Netlify has
   `WEB_SUPABASE_ANON_KEY` set (it usually does not), put the publishable
   key there too before the deploy.
5. Once it is *Published*: Infrastructure Health says "Supabase's newer
   keys"; **Check Supabase's keys**: 6 of 6. Then the shop itself, in a
   private window: open a product, sign in to an account, add to the cart;
   and in the admin, open Live Chats.
6. The platform: put the website's publishable key where the platform
   keeps the website's public key (its notes name the setting), and check
   the till still lists the website's orders (Online Orders).
7. GitHub › Settings › Secrets and variables › Actions › *New repository
   secret*: `SUPABASE_SECRET_KEY`, the same secret key. Actions › **Backup**
   › *Run workflow*: green.
8. A week later, with Infrastructure Health showing nothing wrong:
   Supabase › Settings › API Keys shows when each legacy key was last used.
   When nothing has used them since step 6, deactivate the legacy keys
   there (Supabase asks for exactly this check first). Press **Check
   Supabase's keys** once more: 6 of 6.
9. Netlify: delete `SUPABASE_SERVICE_ROLE_KEY` (and
   `WEB_SUPABASE_SERVICE_KEY` if it is there), and the GitHub secret
   `SUPABASE_SERVICE_ROLE_KEY`; deploy. Write the date in the table at the
   end.

**If a check is not 6 of 6**, go back (below) and send the person who
builds the website the words the check gave: they say which question
Supabase refused, never a key.

**To go back.** Before step 8: put `config.js` back to the anon key, delete
`SUPABASE_SECRET_KEY` in Netlify, deploy. After step 8: first reactivate
the legacy keys in Supabase › Settings › API Keys, then the same.

**What the change touches:**
- Customers and staff stay signed in throughout.
- Unsubscribe links in emails sent before the change keep working while
  `SUPABASE_SERVICE_ROLE_KEY` is still in Netlify: they are checked against
  both keys. After step 9, such a link opens the page that asks for the
  email address, which stops the emails just the same.
- A rewards code asked for in the minutes around step 2 may have to be
  asked for again (a code lasts ten minutes).
- The limit on new accounts from one connection starts counting afresh at
  step 2.
- The database's own calls to the website (the chat's phone
  notifications) use their own secret, not a Supabase key: unchanged.
- With the publishable key, the visit counter's goodbye as a page closes
  goes only by its second way, which carries the key in a header, because
  Supabase reads the newer keys from a header, not from a web address. If a
  browser does not finish it as the page closes, the visit leaves
  Analytics' live count within a minute, as it always has when a goodbye is
  missed. Visits and orders are counted as before.

### After the move: changing the secret key

When it may have been seen, or once a year. Ten minutes; nothing goes down.

1. Supabase › Settings › API Keys › create a new secret key (name it
   `website`).
2. Netlify `SUPABASE_SECRET_KEY`: the new key. Deploy. GitHub secret
   `SUPABASE_SECRET_KEY`: the new key.
3. Infrastructure Health › **Check Supabase's keys**: 6 of 6. Actions ›
   Backup › *Run workflow*: green.
4. Supabase › API Keys: delete the old secret key. It stops working at
   once.

The publishable key is public, so it changes only if Supabase asks: a new
one in `config.js` and the platform's setting, as in steps 4 to 6 above,
then the old one deleted.

### If the legacy service key may have been seen (before the move)

1. Supabase › Authentication › Users: sign out anyone you do not
   recognise. Admin › Fraud & Risk › the sealed record: what changed, and
   when (RECOVERY.md, case 5).
2. Do the move above in one sitting, steps 1 to 7, and step 8 as soon as
   step 7 is green, without the week's wait: deactivating the legacy keys
   ends the one that was seen. Then step 9.

**Tried here, not yet on the shop's project.** Every step above was run
against a stand-in for Supabase that follows the rules Supabase writes down
and its own command-line tool follows (`tests/supabase-keys.test.cjs`):
both kinds of key, the change-over, the legacy keys switched off, the
unsubscribe links, the deploy stopping a secret key. Steps 3, 5 and 8 are
there to show it on the real project before anything is switched off.

---

## 4. The platform's door keys

There are two, one each way.

**The orders door** (the till asks the website for its orders, and starts
refunds). The platform holds the key in its Netlify as
`VBP_WEB_ORDERS_KEY`; the website's database keeps only a fingerprint of it
(`pos_door_key`), so it cannot be read back.

1. A quiet hour. The platform's Netlify open at Environment variables.
2. Supabase (**the website's** project) › SQL Editor › New query, paste
   and run:

   ```sql
   -- A new key for the platform's door. Shows it once; the old key stops
   -- working at this moment. Keeps the date the door was first made, so
   -- the till goes on knowing which orders came before it existed.
   with k as (select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') as key),
   made as (update public.pos_door_key d
               set fingerprint = sha256(convert_to(k.key, 'UTF8'))
              from k
             where d.id = 1
         returning 1)
   select k.key as new_door_key_for_platform from k, made;
   ```

   It answers with one row: the new key. No row means the door was never
   set up on this project: nothing changed (run supabase-pos-orders.sql
   instead).
3. At once: the platform's Netlify › `VBP_WEB_ORDERS_KEY` = the new key.
   Save, then *Trigger deploy* on **the platform's** site.
4. Check: the platform › Sales › **Online Orders** lists the website's
   orders again.

Between steps 2 and 3 the till cannot reach the website's orders, and a
refund started at the till is refused; orders wait on the website, and
reach the till once the deploy is published.

The older statement at the end of supabase-pos-orders.sql also set the
door's date to the moment of the change, which would have told the till
that every order then open came before the door existed. Build 94
corrected it there to the statement above.

**The rewards door** (the website asks the platform for a customer's
points). The website holds the key in its Netlify as `POS_REWARDS_KEY`; the
platform's database keeps its fingerprint.
1. The platform's SQL, *tools/vbp-rewards-door.sql*, has a one-statement
   new key at its end, under "IF THE KEY IS EVER LOST". Run it in **the
   platform's** Supabase. It shows the new key once.
2. The website's Netlify › `POS_REWARDS_KEY` = the new key. Save, *Trigger
   deploy*, wait for *Published*.
3. Check: `https://YOUR-SITE/api/rewards-check` says the door answers.

Between steps 1 and 2 points are not shown; nothing is lost.

---

## 5. The email password

**Where it is.** The shop sends its own emails (orders, alerts, the
newsletter) through the account in Admin › Settings › **Notifications**;
the password is kept in a private row of the database that nobody signed in
can read, and the page can replace it but never show it. Supabase sends the
sign-up and password-reset emails through its own settings, Supabase ›
Authentication › Emails › **SMTP Settings**, which SETUP.md points at
Amazon SES. If both use the same SES credentials, both change.

1. Amazon SES (the region you use) › SMTP settings › **Create SMTP
   credentials**. Save the new SMTP username and password: the password is
   shown once. (They are not your normal AWS keys.)
2. Admin › Settings › Notifications: the new username, and the new
   password in *SMTP password*. Save. **Send a test email**.
3. Supabase › Authentication › Emails › SMTP Settings: the new username and
   password. Save. Ask for a password-reset email for your own customer
   account on the shop: it arrives.
4. Then, in AWS: the old SMTP credentials belong to a user whose name
   starts `ses-smtp-user` (IAM › Users): delete that user's access key, or
   the user.

No deploy is needed: neither place is in Netlify.

---

## 6. The backups: the storage key, the backup key, the database password

**The storage key** (GitHub's copies write to your storage account with it).
1. Backblaze B2 › **Application Keys** › *Add a New Application Key*: name
   `vaultique-backup-2` (any new name), **this bucket only**, **Read and
   Write**. Copy the keyID and the applicationKey: B2 shows the second
   once.
2. GitHub › the website's repository › Settings › Secrets and variables ›
   Actions › Secrets: `BACKUP_S3_KEY_ID` › update; `BACKUP_S3_SECRET` ›
   update.
3. GitHub › Actions › **Backup** › *Run workflow* (drill unticked). It
   goes green; Admin › Settings › Backups shows the new copy.
4. B2 › Application Keys: delete the old key.

**The backup key** (the pair that seals each copy; only your private half
opens one).
1. Admin › Settings › Backups › **Make my backup key** › *Make it*. The
   private half downloads to that computer
   (`vaultique-backup-private-key-<key>.pem`): put it in your two safe
   places at once, and delete it from the downloads folder.
2. *Copy the public half*. GitHub › Settings › Secrets and variables ›
   Actions › **Variables** › `BACKUP_PUBLIC_KEY` › update with it.
3. GitHub › Actions › **Backup** › *Run workflow*. Admin › Settings ›
   Backups › *Sealed for key* shows the new key's name.
4. **Keep the old private half.** Copies made before the change still open
   only with it, and copies are kept for thirty days: keep it at least 32
   days, as safely as the new one. Within the same week, a drill with the
   new key (RECOVERY.md, "The drill"): `BACKUP_PRIVATE_KEY` added for the
   drill, *Run workflow* with *drill* ticked, then that secret deleted.

**The database password** (only GitHub's copies use it; the website itself
never does).
1. Supabase › Project Settings › **Database** › *Reset database password*.
   Copy the new one.
2. GitHub › Secrets › `BACKUP_DB_URL`: the same address as before
   (Supabase › *Connect* › **Session pooler**), with the new password in
   place of the old. Update.
3. GitHub › Actions › **Backup** › *Run workflow*: green.

---

## Other keys, for completeness

- **`config.js`'s key** is the public key (the legacy `anon` key, or after
  the move the publishable key): it is meant to be in the browser, and the
  database's row rules decide what it may do. Part 3 says when and how it
  changes.
- **The notification keys** for the staff's phones are made by the
  owner's own browser the first time Live Chats opens, and kept in a
  private row (supabase-chat-phase7.sql; supabase-hardening.sql, section
  8). Replacing them silences every phone until it is switched on again
  with *Notify me here*, so they are replaced only if they leak: ask the
  person who builds the website.
- **The accounts themselves**: Netlify, GitHub, Supabase, Lenco,
  Flutterwave, AWS, Backblaze and the domain. Each with its own strong
  password and two-factor sign-in; anyone who leaves is removed from each.

## When each was last changed

Write the date (Lusaka) after each change. Never the key.

| Key | Last changed | By |
|---|---|---|
| Lenco live token | | |
| Lenco sandbox token | | |
| Flutterwave live key | | |
| Flutterwave test key | | |
| Flutterwave webhook hash | | |
| Supabase secret key (`SUPABASE_SECRET_KEY`) | | |
| Supabase publishable key (`config.js`) | | |
| Legacy keys deactivated in Supabase | | |
| Legacy service key (before the move) | | |
| Orders door key | | |
| Rewards door key | | |
| Email password | | |
| Storage key | | |
| Backup key | | |
| Database password | | |
