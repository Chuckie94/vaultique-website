# Who may call each function (website build 98)

The website's server code is 39 functions: the files in `netlify/functions/`
whose names do not start with `_` (those are shared by the others). Each one
is listed below once, with who may call it and how it checks.

This list is not only for reading. On every deploy, `tools/build-site.cjs`
(step 11) reads it and stops the deploy, publishing nothing, if:

- a function is missing from it, or it lists a function that does not exist;
- a function does not contain, word for word, each check listed for it (the
  code in the last column; spaces and line breaks aside);
- the check for the kind of caller is not in the function's own file (a
  sign-in, a right, a signature, a key, a secret; for anyone, a limit);
- a function marked *schedule* has no schedule in `netlify.toml`, or reads
  the request; or one with a schedule is not marked *schedule*;
- a function marked as writing nothing contains a write.

`tests/callers.test.cjs` does the same, then calls each function that needs
a sign-in, a right, a signature, a key or a secret, without one: each must
refuse (401 or 403) without writing anything and without calling anybody
outside.

When a function's check changes, its line here changes in the same upload.

**The kinds of caller**

- **anyone**: a visitor's browser, or anybody on the internet. Limited, by
  connection or by address, unless it writes nothing.
- **customer**: a customer, signed in. Who they are is asked of Supabase
  with their sign-in, never taken from what the browser says.
- **staff**: signed in, on the admin list, with the right their role ticks
  (Settings > Users and Roles), asked of the database with their own sign-in.
- **owner**: the shop's owner, asked of the database the same way.
- **gateway**: Lenco or Flutterwave, by their signature or secret hash.
- **platform**: the business platform, by its door key, which the database
  keeps only as a fingerprint.
- **database**: this website's own database, by the secret it keeps.
- **schedule**: Netlify's clock (`netlify.toml`). Called by its address, a
  scheduled function reads nothing from the request, and runs no sooner than
  its least gap after its last run (`_limits.js`, `JOBS`).

| Function | Kind | Who may call it | How it checks |
|---|---|---|---|
| `account-delete` | customer | A signed-in customer, closing their own account. Never a login on the admin list. Since build 102, only with a fresh check: a second sign-in of the same login (password or passkey) within the last ten minutes, sent as `fresh`. | `fetch(authBase() + '/user'` · `const who = await whoIs(token);` · `if (!who) return P.json(401, { error: SAY.signIn });` · `if (await onAdminList(who)) return P.json(403` · `if (checked.id !== who.id) return P.json(403` · `if (!isFresh(fresh)) return P.json(401` |
| `account-portal` | customer | A signed-in customer, for their own records only. | `'/auth/v1/user'` · `const who = await whoIs(event);` · `if (!who) return P.json(401, { error: SAY.signIn });` · `throttled('portal_data', who.id, 10)` |
| `account-signup` | anyone | Anyone, while Settings > Customer Accounts has sign-ups open. Limited per address and per connection. | `return P.json(403, { error: 'New accounts are closed at the moment.' });` · `allowed(fp('e', email), PER_ADDRESS)` · `allowed(fp('ip', ip), PER_CONNECTION)` |
| `admin-users` | owner | The owner only: adding and removing staff logins. | `/rest/v1/rpc/is_shop_owner` · `if (!(await callerIsOwner(token, site))) {` |
| `after-restore` | owner | The owner, signed in with two-factor. | `if (!(await P.ownerFrom(event))) return P.json(403, { error: 'Only the owner, signed in with two-factor, can do this.' });` |
| `chat-push` | database | This website's database, when a chat message arrives (`supabase-chat-phase7.sql`), with the secret it keeps. | `event.headers['x-chat-hook']` · `crypto.timingSafeEqual(a, b)` · `return json(403, { error: 'no' });` |
| `csp-report` | anyone | Anyone's browser, sending the security policy's reports. Limited per connection. | `if (await LIM.over(event, 'csp_report')) return DONE;` |
| `health` | anyone, staff | Anyone, for the short answer the outside monitor reads (kept 30 seconds); signed-in administrators for the whole answer. | `if (PUBLIC && Date.now() - PUBLIC_AT < 30000) return PUBLIC;` · `if (!(await P.callerIsAdmin(token))) return P.json(403, { error: 'Administrators only.' });` |
| `lenco-webhook` | gateway | Lenco, with its signature. Anything unsigned, or signed with anything else, is refused, and limited per connection. | `const mode = L.signedBy(raw, h['x-lenco-signature']);` · `if (await LIM.over(event, 'lenco_unsigned'))` · `return { statusCode: 401, body: '' };` |
| `manifest` | anyone | Anyone: the installed apps' details, the Shop Desk's and (build 99) the customer app's: name, colour, icons. | None: it writes nothing (checked). |
| `monitor` | schedule | Netlify's clock, every fifteen minutes. | `M.recorded('monitor', async function () {` · `tooSoon('monitor')` |
| `monitor-test` | staff | The owner, or a role with Settings ticked (`may_monitor`). Limited. | `P.callerMay(token, 'may_monitor')` · `if (await LIM.over(event, 'monitor_test')) {` |
| `newsletter` | anyone | Anyone, joining the newsletter; the database limits joining per connection. The confirm link: whoever holds it. | `const client = P.clientAddr(event);` · `P.svc('POST', 'rpc/newsletter_join', { p_email: email, p_client: client })` |
| `order-progress` | schedule | Netlify's clock, every fifteen minutes. | `recorded('order-progress', async function () {` · `tooSoon('order-progress')` |
| `pay-quote` | anyone | Anyone at the checkout. Limited per connection. Test mode only for the preview key or the owner. | `if (await LIM.over(event, 'pay_quote')) return LIM.refused('pay_quote');` · `!(await P.testAllowed(event, body.preview))` |
| `pay-reconcile` | schedule | Netlify's clock, every fifteen minutes. | `recorded('pay-reconcile', async function () {` · `tooSoon('pay-reconcile')` |
| `pay-refund` | platform | The business platform, with its door key. | `if (!(await R.keyOk(h['x-door-key']))) return P.json(401, { ok: false, why: 'refused' });` |
| `pay-start` | anyone | Anyone at the checkout. Limited per phone, per connection and for the whole shop. Test mode only for the preview key or the owner. | `p_bucket: 'pay_start'` · `P.PER_PHONE_PER_HOUR` · `P.PER_SHOP_PER_HOUR` · `!(await P.testAllowed(event, body.preview))` |
| `pay-status` | anyone, staff | Anyone with a payment's reference: where it is, or cancelling it. Limited per connection. Trying the gateway's keys: signed-in administrators. | `if (await LIM.over(event, 'pay_status')) return LIM.refused('pay_status');` · `if (await LIM.over(event, 'pay_cancel')) return LIM.refused('pay_cancel');` · `if (await LIM.over(event, 'pay_check')) return LIM.refused('pay_check');` · `if (!(await P.callerIsAdmin(auth))) return P.json(403, { error: 'Administrators only.' });` |
| `pay-webhook` | gateway | Flutterwave, with the secret hash or its signature. Anything else is refused; wrong ones are limited per connection. | `if (!P.hashMatches(h['verif-hash']) && !P.signatureMatches(raw, h['flutterwave-signature'])) {` · `if (await LIM.over(event, 'flw_unsigned'))` · `return { statusCode: 401, body: '' };` |
| `place-order` | anyone | Anyone ordering on WhatsApp. The database limits orders per connection. | `q.lines, body.preview, who, P.clientAddr(event));` |
| `places` | anyone | Anyone: the town lists for "Where are you browsing from?". Limited per connection. | `if (await LIM.over(event, 'places')) return LIM.refused('places');` |
| `product-alerts` | schedule | Netlify's clock, every thirty minutes. | `recorded('product-alerts', async function () {` · `tooSoon('product-alerts')` |
| `product-pulse` | schedule | Netlify's clock, every five minutes. | `recorded('product-pulse', async function () {` · `tooSoon('product-pulse')` |
| `products` | anyone | Anyone: the product list. Netlify's cache answers nearly every request; what reaches the function is limited per connection. | `if (await LIM.over(event, 'products')) {` |
| `rewards` | customer | A signed-in customer, for their own rewards. | `'/auth/v1/user'` · `try { me = await whoIs(event); } catch (e) { me = null; }` · `if (!me) return P.json(401, { error: 'Please sign in to your account first.' });` |
| `rewards-check` | anyone | Anyone: whether the rewards door answers. Limited per connection. | `if (event && await LIM.over(event, 'rewards_check')) return LIM.refused('rewards_check');` |
| `risk-release` | staff | Someone whose role has Fraud & Risk ticked (`may_risk`). | `if (!(await P.callerMay(token, 'may_risk'))) return P.json(403` |
| `risk-watch` | schedule | Netlify's clock, every fifteen minutes. | `recorded('risk-watch', async function () {` · `tooSoon('risk-watch')` |
| `robots` | anyone | Anyone: `/robots.txt`. | None: it writes nothing (checked). |
| `send-email` | staff, owner | A test email, or a test of one of the emails in Settings > Emails (build 102; only an email on the list, with made-up details): a role with Settings ticked. A welcome email: a role with Subscribers ticked. Trying email details before saving them (the older admin page): the owner. Each limited. | `if (!(await allowed(token, 'settings'))) {` · `if (!(await allowed(token, 'subscribers'))) {` · `if (!(await isOwner(token))) {` · `throttled('mail_test', who, 10)` · `throttled('mail_welcome', who, 60)` |
| `site-prune` | schedule | Netlify's clock, every night. | `recorded('site-prune', async function () {` · `tooSoon('site-prune')` |
| `sitemap` | anyone | Anyone: `/sitemap.xml`. | None: it writes nothing (checked). |
| `social-image` | anyone | Anyone: the picture on a shared link. | None: it writes nothing (checked). |
| `staff-signin` | staff, anyone | Staff, just signed in: the check-in (their sign-in asked of Supabase, and on the admin list). A wrong password: anyone, counted per address and per connection. | `if (b.event === 'signin' && await LIM.over(event, 'staff_checkin')) return LIM.refused('staff_checkin');` · `S.checkIn(event)` · `if (!id) return { status: 401, body: { error: 'Not signed in.' } };` · `if (!staff) return { status: 403, body: { error: 'Not staff.' } };` · `countOrStop('staff_fail_ip', ip, 60, '1 hour')` |
| `staff-watch` | schedule | Netlify's clock, every fifteen minutes. | `recorded('staff-watch', async function () {` · `tooSoon('staff-watch')` |
| `supabase-keys` | staff | The owner, or a role with Settings ticked (`may_monitor`). Limited. | `P.callerMay(token, 'may_monitor')` · `if (await LIM.over(event, 'supabase_keys')) {` |
| `unsubscribe` | anyone | Anyone holding a signed link from an email (one address, or one customer's alerts); or anyone typing an address, limited per connection. | `const who = U.read(tok);` · `p_bucket: 'unsubscribe'` |
| `visit-where` | anyone | Anyone: where a visit came from, for a visit the website recorded in the last six hours. Limited per connection. | `if (await LIM.over(event, 'visit_where')) return quiet();` · `site_events?select=id&limit=1&session=eq.` |
