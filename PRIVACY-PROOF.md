# The privacy proof (website build 104)

Who can see and change whose details in the website's database, tried rather than assumed. The proof is `tests/privacy-proof.sql`. It runs as step 8 of `tools/db-check.sh`, on a scratch copy of the database built from every setup file, never on the shop's own Supabase.

Result on 18 December 2026, with build 104's three new tables (the record of each message telling a customer a step of their delivery, `order_messages`; the phones a customer turned on for order updates, `order_push`; and their choice of emails, `order_update_prefs`) and its four functions for customers: **all 29 checks passed**. Build 103 added an order's tracking history (`order_tracking`) and its three functions the same way, and build 95 the monitor's three tables. When the proof was first run, in build 94, it found six faults, fixed in `supabase-limits.sql`. Each fault is listed below with what was changed.

## How it was tried

**The people.** Six, each signed in the way the website signs them in:

| Who | What they are |
|---|---|
| Visitor | Not signed in. Uses the website's public key, as anybody on the internet can. |
| Alice | A customer, signed in. |
| Bob | Another customer, signed in. |
| Chat staff | A member of staff whose role (Agent) has Live Chats ticked and nothing else. Signed in with a code. |
| Order clerk | A member of staff whose role has Orders ticked and nothing else. Signed in with a code. |
| Owner | The shop owner, signed in with a code. |

Alice and Bob each have a row in every table that keeps anybody's details: an account, an address, an order with its item, payment, refund, payment history and fraud check, a request to cancel, a chat with a message, a staff note and a photo, an alert, a gift list, a review (Alice's published, Bob's waiting), rewards, the newsletter (Bob has left it), and the visit records. The two staff members have their own rows too (the staff list, the chat desk, phone alerts, sign-ins). Every table also holds rows of the shop's own and of earlier checks.

**The ways.** For every one of the 62 tables (the website's own, and the stored files), every person tries the four things the website's database interface allows:

| Way | What is tried |
|---|---|
| Read | Look at every row. |
| Add | Add a copy of each row. A copy of Bob's row added by Alice is Alice writing as Bob. |
| Change | Change every row at once. Where something stops that, each row by itself. |
| Remove | Remove every row at once, without a filter, so that only the rules on removing apply. Where something stops that, each row by itself. |

Every attempt is undone straight after, whatever it did. A refusal by a constraint (a duplicate, a missing value) counts as the rules letting the row through, because the database checks who may before it checks those. A fifth way, emptying a table at once (TRUNCATE), is not offered by the website's database interface; the proof checks that nobody outside the database's own roles holds the right to it.

**The functions.** Every one of the 142 functions a visitor or a signed-in customer may call (45 of them open to visitors) is called by a visitor and by Alice with everything they could know of Bob's: his account and order ids, his order's reference, his phone, his email and his name. Not his private links (chat, gift list, order progress) or his phone's push address (build 104), which only he has. Three things are watched on every call: that nothing only Bob and the shop know comes back (his address, his town, what he wrote, his private links, the ids of his other rows); that none of Bob's rows changes; and that no row in the whole database that is not Alice's own changes or disappears.

**The detectors are checked too.** Before they are trusted, the proof plants a leak and two changes and confirms each detector sees them. And it confirms that Alice does reach her own order, its items, her account, her address, her alerts and her rewards, so a blank result means "refused", not "the trying did not work".

**The reviewed table.** What each person reached in each table, each way, is compared with the table at the end of `tests/privacy-proof.sql` (390 lines, reviewed line by line, and printed below; build 95 added the 18 lines of its three tables, build 103 the 6 of its tracking history, build 104 the 18 of its three tables). A difference fails the check until somebody has looked at it and either fixed the rule or updated the table. Other rows (the shop's own and those of earlier checks) are compared as reached or not.

To see it all yourself:

```bash
bash tools/db-check.sh
```

```bash
psql -X -d vbp_db_check -v pp_show=1 -f tests/privacy-proof.sql
```

## What it found, and what changed

All six are closed by `supabase-limits.sql`. Its last line says `OK · what the privacy proof found is closed`.

| # | Found | Who could | Now |
|---|---|---|---|
| 1 | The photos customers send in the chat could be **listed** by anybody with the website's public key, and so found and opened one by one. | Anybody | Only staff with Live Chats, Delete chats or Settings ticked can list them. A customer still sees each photo in their own chat, by its own address. |
| 2 | Every **refund** and every order's **payment history** could be read by any member of staff, including one who only answers chats. | Chat staff | Only those with Orders ticked, and the owner, as for the orders themselves. The admin shows both only beside an order, which already needs Orders. `supabase-online-refund.sql` and `supabase-payment-history.sql`, run again, keep the new rule. |
| 3 | Visitors and signed-in people held the right to **empty a whole table** at once (TRUNCATE), which the rules on rows do not stop. The website's database interface cannot send one, so nobody could use it through the website. | Nobody in practice | Taken away from visitors and signed-in people on every table, with TRIGGER and REFERENCES, which nothing on the website uses either. The newest tables (builds 91 to 93) already did this. A table made later in the SQL Editor no longer gets the three either (Supabase's default for new tables, changed for these three only; `tests/limits.sql` makes one and checks). |
| 4 | A member of staff without **Delete chats** ticked could still delete chats, messages and notes by asking the database directly instead of pressing the admin's button. | Chat staff | Deleting a chat needs the tick, however it is asked. `chat_delete()`, which the admin's button uses, is unchanged. |
| 5 | A member of staff could write an **activity log** line, a **chat reply** or a **chat note** under somebody else's name, write a reply as if the customer had sent it, or change a message after it was sent. | Any staff | What staff write through the website now carries the person really signed in, a reply is always the shop's, and a message or note stays as it was written. The admin already sent exactly this, so nothing it does changes. |
| 6 | Not a privacy fault, but found the same way: the published **answers to product questions** never showed to visitors who were not signed in. A rule meant for staff failed for visitors and took the whole list with it, so the product page said "No questions yet". | — | The staff's rule is for signed-in people only. The published answers show to everybody. `supabase-shopping.sql`, run again, keeps this. The same was done for the chat staff list, where a visitor's read failed in the same way (it now returns nothing, as it should). |

Two of these (5 and 6) are not about one customer seeing another's details, but they were found by the same trying and are fixed in the same file.

## What stays as it is, on purpose

The proof also shows things anybody may do by design. Each is checked on its own so that it cannot widen unnoticed:

- **A published review is public.** Anybody reads it, as on the product page. A review waiting for the shop is seen by nobody but staff with Reviews ticked.
- **Anybody may record a page view** under any visitor number. The numbers are made up by each browser and name nobody, and only staff with Analytics ticked (and the owner) read visits back.
- **Every member of staff reads the staff list** (names, emails, roles), so chats can be handed over and colleagues mentioned.
- **The chat desk shows a customer's orders** to staff who answer chats: through `chat_find_orders()`, their reference, status, total and date only, never the address, phone or payments, and only when a customer id, phone or reference is given.
- **Staff with Orders ticked may change and delete orders** and their items, as the admin's order screen does (its Delete button). The sealed records (payment history, refunds, the fraud record, staff sign-ins, backups, and since build 103 an order's tracking history) cannot be changed or removed by anybody, the owner included.
- **Staff with Live Chats ticked may replace a chat photo**, as the chat desk needs for its own uploads.
- **The owner does not read customers' gift lists or stock alerts.** They are the customer's own; the server sends the alerts with its key.
- **The security policy's reports** (`csp_reports`) are read through `csp_week()` by the owner or a role with Settings ticked, not directly.
- **The monitor's records** (build 95: `job_runs`, `job_health`, `monitor_alerts`) are read by the owner or a role with Settings ticked, on Infrastructure Health, and written only by the server with its key. They hold the shop's own workings (a job's name, how long it took, what failed), never a customer's details. `monitor_incidents()` gives counts only.
- **An order's tracking history** (build 103: `order_tracking`) is read in Admin > Orders by the owner or a role with Orders ticked. A customer never reads the table itself: they see their own orders' steps through `order_tracking_mine()` when signed in, or one order's through its private link (`order_tracking_link()`), and the staff member's name is never in what they see. Only the website's server and the database's own functions write it (Admin > Orders goes through `order_tracking_admin()`, which checks Orders), and once a step is written nobody changes or removes it, the owner included: a mistake is put right with a correction, a new step.
- **What a customer was told, their phones and their choice** (build 104). The record of each message about a delivery (`order_messages`: which step, by email or on the phones, sent or not and why, how many phones took it) is read in Admin › Orders by the owner or a role with Orders ticked, and written only by the website's server, which takes each message in the record before sending it (`order_message_claim`, for the server alone). Nobody changes or removes it through the website. A customer never reads the table itself: their own orders' messages come to them in their account's data file, through the server. A customer's phones (`order_push`) and choice of emails (`order_update_prefs`) are read by nobody through the database interface, the owner included: only the customer's own four functions (`order_updates_mine`, `order_updates_emails`, `order_updates_device_on`, `order_updates_device_off`, signed in, their own rows only) and the server's key reach them. A phone's push address and keys are never given back, not even to its customer, who sees a name and dates. A phone belongs to the account that last turned it on there: turning on a phone whose address is already kept moves it, by design (a phone shared by two people is told about whoever turned it on last), and nobody can stop, read or list anybody else's phone, even knowing its address.
- **Tables nobody reads through the website** (the counter `rate_events`, sign-up codes, rewards codes, review ownership, a customer's "tell me when the shop replies", the visit places, the platform's door key and calls, the database's version list, `sold_out_since`, `csp_watch`): only the server, with its own key, and the database's own functions use them.

## Every table, every person

Letters: **A** Alice's rows, **B** Bob's, **S** the two staff members', **O** every other row. A capital means every row of that kind, a small letter some of them; `·` means nothing at all, every way. "Change" is change, "add" is adding a copy (see above).

| Table | Visitor | Alice | Bob | Chat staff | Order clerk | Owner |
|---|---|---|---|---|---|---|
| `activity_log` | · | · | · | add ABO | add ABO | read ABO, add ABO |
| `admins` | · | · | · | read SO | read SO | read SO |
| `audit_anchors` | · | · | · | · | · | read O |
| `audit_chain` | · | · | · | · | · | read ABSO |
| `backup_runs` | · | · | · | · | · | read O |
| `chat_agents` | · | · | · | read S, add S, change S | · | read S |
| `chat_canned` | · | · | · | read O | · | read O, add O, change O, remove O |
| `chat_conversations` | · | · | · | read ABO, add ABO, change ABO | · | read ABO, add ABO, change ABO, remove ABO |
| `chat_messages` | · | · | · | read ABO, add ABO | · | read ABO, add ABO, remove ABO |
| `chat_notes` | · | · | · | read AB, add AB | · | read AB, add AB, remove AB |
| `chat_photo_slots` | · | · | · | read AB | · | read AB |
| `chat_push` | · | · | · | read s, add s, change s, remove s | read s, add s, change s, remove s | · |
| `chat_reply_push` | · | · | · | · | · | · |
| `chat_staff` | · | · | · | read S | · | read S, add S, change S, remove S |
| `csp_reports` | · | · | · | · | · | · |
| `csp_watch` | · | · | · | · | · | · |
| `customer_addresses` | · | read A, add A, change A, remove A | read B, add B, change B, remove B | · | read AB | read AB |
| `customers` | · | read A, add A, change A, remove A | read B, add B, change B, remove B | · | read ABO | read ABO |
| `gift_lists` | · | read A | read B | · | · | · |
| `job_health` (95) | · | · | · | · | · | read O |
| `job_runs` (95) | · | · | · | · | · | read O |
| `monitor_alerts` (95) | · | · | · | · | · | read O |
| `order_items` | · | read A | read B | · | read ABO, change ABO, remove ABO | read ABO, change ABO, remove ABO |
| `order_messages` (104) | · | · | · | · | read ABO | read ABO |
| `order_push` (104) | · | · | · | · | · | · |
| `order_requests` | · | · | · | · | read ABO | read ABO |
| `order_tracking` (103) | · | · | · | · | read ABO | read ABO |
| `order_update_prefs` (104) | · | · | · | · | · | · |
| `orders` | · | read A | read B | · | read ABO, change ABO, remove ABO | read ABO, change ABO, remove ABO |
| `payment_events` | · | · | · | · | read ABO | read ABO |
| `payment_settings_audit` | · | · | · | · | · | read O |
| `payment_webhooks` | · | · | · | · | read AB | read AB |
| `payments` | · | · | · | · | read ABO | read ABO |
| `policies` | read O | read O | read O | read O | read O | read O, add O, change O, remove O |
| `pos_door_calls` | · | · | · | · | · | · |
| `pos_door_key` | · | · | · | · | · | · |
| `product_alerts` | · | read A, remove A | read B, remove B | · | · | · |
| `product_meta` | read O | read O | read O | read O | read O | read O, add O, change O, remove O |
| `product_pulse` | read O | read O | read O | read O | read O | read O |
| `product_questions` | read o | read o | read o | read o | read o | read O, add O, change O, remove O |
| `rate_events` | · | · | · | · | · | · |
| `refunds` | · | · | · | · | read ABO | read ABO |
| `restore_findings` | · | · | · | · | · | read AB |
| `review_owners` | · | · | · | · | · | · |
| `reviews` | read A, add O | read A, add O | read A, add O | read A, add O | read A, add O | read ABO, add ABO, change ABO, remove ABO |
| `rewards_codes` | · | · | · | · | · | · |
| `rewards_holds` | · | read A | read B | · | read AB | read AB |
| `rewards_links` | · | read A | read B | · | read AB | read AB |
| `rewards_requests` | · | read A | read B | · | read AB | read AB |
| `risk_cases` | · | · | · | · | · | read ABO |
| `schema_migrations` | · | · | · | · | · | · |
| `signup_sends` | · | · | · | · | · | · |
| `site_content` | read O | read O | read O | read O | read O | read O, add O, change O, remove O |
| `site_daily` | · | · | · | · | · | read O |
| `site_events` | add AB | add AB | add AB | add AB | add AB | read AB, add AB |
| `site_places` | · | · | · | · | · | · |
| `site_presence` | · | · | · | · | · | read AB |
| `site_settings` | read O | read O | read O | read O | read O | read O, add O, change O, remove O |
| `site_settings_private` | · | · | · | · | · | read o, add o, change o, remove o |
| `site_visitor_days` | · | · | · | · | · | read AB |
| `sold_out_since` | · | · | · | · | · | · |
| `staff_security` | · | · | · | read O | read O | read O |
| `staff_signins` | · | · | · | · | · | read SO |
| `storage.objects` | read O | read O | read O | read ABO, add AB, change AB | read O | read ABO, add ABO, change ABO, remove ABO |
| `subscribers` | · | · | · | · | · | read ABO, add ABO, change ABO, remove ABO |

How to read a line, with `orders` as the example: a visitor reaches nothing; Alice reads her own order and nothing else; Bob his own; the chat staff member nothing; the order clerk and the owner read, change and remove every order (Alice's, Bob's and the others) and add none directly, since orders are placed through the checkout.

## The functions

142 functions, 595 calls. Nothing of Bob's came back, nothing of Bob's changed, and no row that was not Alice's own changed or disappeared, in any call.

- **Refused outright** to Alice (they are for staff or the owner): the chat desk's (`chat_assign`, `chat_take`, `chat_mark_read`, `chat_presence`, `chat_stats`, `chat_find_orders`, `chat_delete`, `chat_job_clear`, `chat_push_save`, `chat_push_site`, `chat_push_keys_set`, `chat_staff_list`, `chat_staff_set_active`), the analytics (`site_stats`, `site_series`, `site_sources`, `site_top_pages`, `site_top_products`, `site_cart_products`, `site_places_report`, `site_here`, `site_live`, `site_prune`, `site_clear`), the rewards desk (`rewards_decide`, `rewards_join_done`, `rewards_settle`, `rewards_unlink`), `pay_sales_split`, `csp_week`, `user_set_active`, `user_set_role`, and Infrastructure Health's counts (`monitor_slow`, `monitor_incidents`, build 95).
- **Answered, with nothing of Bob's**: the rest. Given Bob's order id, the customer's own functions (`request_choices`, `request_open`, `request_withdraw`, `order_confirm_delivery`, `order_extend_delivery`, `order_set_instructions`) answer "not found"; `order_tracking_mine` (build 103) leaves Bob's order out of its answer, the same as for an order that does not exist, so they do not even confirm that Bob's order is there. The order-update functions (build 104: `order_updates_mine`, `order_updates_emails`, `order_updates_device_on`, `order_updates_device_off`) read and change Alice's own choice and phones and nothing else; stopping a phone by an address that is not one of Alice's stops nothing. The staff functions Alice may call (`users_list`, `admins_list`, `risk_decide`, `risk_summary`, `audit_verify`, `order_shipping_admin`, `request_decide_admin`, `policies_set_order`, `staff_security_set`, `staff_sign_out`, `order_tracking_admin` (build 103), and `may_monitor`, which answers no) answer with an empty list or a refusal inside the answer. The private-link functions answer a guess with "not found" (`gift_list_get`, `order_progress_link`, `order_tracking_link`) or with nothing (`chat_poll`). The platform's till door (`vbp_pos_*`) answers "refused" to anybody without its key. `subscribe_email` leaves Bob, who left the newsletter, off it.
- **Open to visitors** (45): the chat window's, the visit record's, the newsletter sign-up, the gift list, order progress and tracking links, the review rules, the "is the shop closed" and preview checks, and the platform's till door, which needs its own key. Each was called with Bob's details as above.

## What this proof does not cover

- **Supabase's own sign-in tables** (`auth.users` and the rest) are not reachable through the website's database interface; Supabase manages them. The proof checks that no function changes Bob's sign-in row.
- **The server's key** (`SUPABASE_SERVICE_ROLE_KEY`, or after the move to Supabase's newer keys `SUPABASE_SECRET_KEY`: KEYS.md, part 3) passes every rule by design. It lives only in Netlify's environment variables and GitHub's secrets, and is used only by the website's server functions and the backups. `SECURITY-REVIEW.md` covers who and what can reach those.
- **A photo's own address.** The chat-uploads bucket stays public, so a photo opens by its address, as in the customer's chat. The address carries the chat's id and 24 random characters, and listing is now closed (finding 1), so an address cannot be found, only given. This was tried on the stand-in, not on Supabase Storage itself: the first live check is below.
- **Supabase's live service** itself: the proof runs on a stand-in made to behave like it (the same roles, the same rules). Checked by hand on the live website after `supabase-limits.sql`, in this order:
  1. A customer sends a photo in the chat; it shows in their chat and in the admin's.
  2. Staff with Delete chats ticked delete a chat that has a photo; it goes, with the photo.
  3. A member of staff with Live Chats but not Delete chats cannot delete a chat (the admin hides the button; nothing else lets them).
  4. On a product with a published question and answer, a visitor who is not signed in sees the answer.
  5. Admin > Activity shows each new line under the name of whoever did it.
