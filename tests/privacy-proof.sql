-- ===========================================================================
-- THE PRIVACY PROOF (build 94)
--
-- Five people and a visitor, every table, every way. Runs on the scratch
-- database tools/db-check.sh builds (its step 8), after every setup file,
-- the hardening, the files made after it and supabase-limits.sql. It adds
-- its own people and rows to that scratch database. Never run it on the
-- shop's own Supabase.
--
-- THE PEOPLE
--   visitor   not signed in (the website's public key)
--   A         Alice, a customer, signed in
--   B         Bob, a customer, signed in
--   chat      a member of staff whose role (Agent) has Chats ticked, nothing else
--   clerk     a member of staff whose role has Orders ticked, nothing else
--   owner     the shop owner, signed in with a code
-- Alice and Bob each have rows in every table that keeps anybody's details.
-- A row is told apart by what is in it: everything of Alice's carries
-- a1a1a1a1, her email, her phone or her order's reference; Bob's the same
-- with b2b2b2b2; the two members of staff c3c3c3c3 and d4d4d4d4.
--   A  Alice's rows      B  Bob's rows      S  the two staff members' rows
--   O  every other row (the shop's own, and those of earlier checks)
--
-- THE WAYS, as the website's database interface allows them
--   read     look at every row
--   add      add a copy of a row (a copy of Bob's row added by Alice is
--            Alice writing as Bob)
--   change   change every row at once; if something stops that, each row
--            by itself
--   remove   remove every row at once; if something stops that, each row
--            by itself
-- Every attempt is undone straight after, whatever it did. A refusal by a
-- constraint (a duplicate, a missing value) counts as the rules letting the
-- row through: the database checks who may before it checks those.
--
-- THE FUNCTIONS
-- Then every function a visitor or a signed-in customer may call is called
-- by a visitor and by Alice with everything they could know of Bob's: his
-- ids, his order's reference, his phone and his email (not his private
-- links, which only he has). Nothing of Bob's may come back, and nothing
-- of Bob's may change.
--
-- What each person reached is compared with the reviewed table at the end
-- of this file (pp_expected). A difference fails the check until somebody
-- has looked at it and either fixed the rule or updated the table.
--
--   psql -v pp_show=1 ...   also prints the whole table, as in PRIVACY-PROOF.md
-- ===========================================================================
\set ON_ERROR_STOP 0
\pset tuples_only on
\pset format unaligned
set client_min_messages = warning;
reset role;
select set_config('request.jwt.claims', '', false), set_config('request.headers', '', false);

create temp table pp_checks (n serial, ok boolean, what text);
create or replace function pg_temp.pp_check(p_ok boolean, p_what text) returns void language sql as $$
  insert into pg_temp.pp_checks (ok, what) values (coalesce(p_ok, false), p_what); $$;

-- Whose a row is, from what is in it.
create or replace function pg_temp.pp_cls(js text) returns text language sql immutable as $$
  select case
    when js ~ 'a1a1a1a1|alice\.privacy|VB-PPA|PPA0001|0977000101'
     and js ~ 'b2b2b2b2|bob\.privacy|VB-PPB|PPB0001|0977000202' then 'X'
    when js ~ 'a1a1a1a1|alice\.privacy|VB-PPA|PPA0001|0977000101' then 'A'
    when js ~ 'b2b2b2b2|bob\.privacy|VB-PPB|PPB0001|0977000202' then 'B'
    when js ~ 'c3c3c3c3|d4d4d4d4|chat\.privacy|clerk\.privacy' then 'S'
    else 'O' end $$;

-- Become one of the people, as the website's database interface would.
create or replace function pg_temp.pp_be(p_who text) returns void language plpgsql as $$
begin
  if p_who = 'visitor' then
    execute 'set role anon';
    perform set_config('request.jwt.claims', '{"role":"anon"}', false);
  else
    execute 'set role authenticated';
    perform set_config('request.jwt.claims', json_build_object(
      'sub', case p_who when 'A'     then 'a1a1a1a1-0000-4000-8000-000000000001'
                        when 'B'     then 'b2b2b2b2-0000-4000-8000-000000000001'
                        when 'chat'  then 'c3c3c3c3-0000-4000-8000-000000000001'
                        when 'clerk' then 'd4d4d4d4-0000-4000-8000-000000000001'
                        when 'owner' then '00000000-0000-0000-0000-0000000000a1' end,
      'role', 'authenticated',
      'aal', case when p_who in ('A', 'B') then 'aal1' else 'aal2' end)::text, false);
  end if;
  perform set_config('request.headers', json_build_object('x-forwarded-for',
    '198.51.100.' || (10 + position(p_who in 'visitor A B chat clerk owner')))::text, false);
end $$;


-- ================================================================ the people
insert into auth.users (id, email) values
  ('a1a1a1a1-0000-4000-8000-000000000001', 'alice.privacy@mail.test'),
  ('b2b2b2b2-0000-4000-8000-000000000001', 'bob.privacy@mail.test'),
  ('c3c3c3c3-0000-4000-8000-000000000001', 'chat.privacy@shop.test'),
  ('d4d4d4d4-0000-4000-8000-000000000001', 'clerk.privacy@shop.test')
on conflict do nothing;
-- A role with Orders ticked and nothing else.
update public.site_settings
   set data = data || '{"pp_clerk": {"label": "Order clerk (privacy proof)", "permissions": {"orders": true}}}'::jsonb
 where key = 'roles' and not (data ? 'pp_clerk');
insert into public.admins (id, email, role, active, display_name) values
  ('c3c3c3c3-0000-4000-8000-000000000001', 'chat.privacy@shop.test', 'agent', true, 'Chat Privacy'),
  ('d4d4d4d4-0000-4000-8000-000000000001', 'clerk.privacy@shop.test', 'pp_clerk', true, 'Clerk Privacy')
on conflict (id) do update set role = excluded.role, active = true;
-- The staff sign in with a code, as every member of staff may be asked to.
insert into auth.mfa_factors (user_id, status)
select u, 'verified'
  from unnest(array['c3c3c3c3-0000-4000-8000-000000000001',
                    'd4d4d4d4-0000-4000-8000-000000000001']::uuid[]) u
 where not exists (select 1 from auth.mfa_factors f where f.user_id = u and f.status = 'verified');
-- Nobody here was signed out everywhere by an earlier check.
update public.admins set signed_out_at = null, signed_out_keep = null
 where id in ('00000000-0000-0000-0000-0000000000a1', 'c3c3c3c3-0000-4000-8000-000000000001',
              'd4d4d4d4-0000-4000-8000-000000000001') and signed_out_at is not null;


-- ================================================== their rows, everywhere
insert into public.customers (id, name, phone) values
  ('a1a1a1a1-0000-4000-8000-000000000001', 'Alice Privacy', '0977000101'),
  ('b2b2b2b2-0000-4000-8000-000000000001', 'Bob Privacy', '0977000202')
on conflict (id) do nothing;
insert into public.customer_addresses (id, customer_id, label, recipient, phone, address, city) values
  ('a1a1a1a1-0000-4000-8000-000000000006', 'a1a1a1a1-0000-4000-8000-000000000001', 'Home', 'Alice Privacy', '0977000101', '1 Alice Lane', 'Lusaka'),
  ('b2b2b2b2-0000-4000-8000-000000000006', 'b2b2b2b2-0000-4000-8000-000000000001', 'Home', 'Bob Privacy', '0977000202', '2 Bob Road', 'Ndola')
on conflict (id) do nothing;
insert into public.orders (id, ref, customer_id, name, phone, email, address, total, currency, status, progress_token) values
  ('a1a1a1a1-0000-4000-8000-000000000002', 'VB-PPA01', 'a1a1a1a1-0000-4000-8000-000000000001', 'Alice Privacy',
   '0977000101', 'alice.privacy@mail.test', '1 Alice Lane', 500, 'ZMW', 'pending', 'a1a1a1a1-progress-0000000000000000'),
  ('b2b2b2b2-0000-4000-8000-000000000002', 'VB-PPB01', 'b2b2b2b2-0000-4000-8000-000000000001', 'Bob Privacy',
   '0977000202', 'bob.privacy@mail.test', '2 Bob Road', 700, 'ZMW', 'pending', 'b2b2b2b2-progress-0000000000000000')
on conflict do nothing;
insert into public.order_items (id, order_id, sku, name, price, qty) values
  ('a1a1a1a1-0000-4000-8000-000000000003', 'a1a1a1a1-0000-4000-8000-000000000002', 'BAG-001', 'Bag', 500, 1),
  ('b2b2b2b2-0000-4000-8000-000000000003', 'b2b2b2b2-0000-4000-8000-000000000002', 'BAG-001', 'Bag', 700, 1)
on conflict (id) do nothing;
insert into public.payments (id, order_id, tx_ref, provider, mode, status, amount, currency, phone) values
  ('a1a1a1a1-0000-4000-8000-000000000004', 'a1a1a1a1-0000-4000-8000-000000000002', 'VB-PPA01-1', 'lenco', 'test', 'started', 500, 'ZMW', '0977000101'),
  ('b2b2b2b2-0000-4000-8000-000000000004', 'b2b2b2b2-0000-4000-8000-000000000002', 'VB-PPB01-1', 'lenco', 'test', 'started', 700, 'ZMW', '0977000202')
on conflict do nothing;
insert into public.refunds (id, request_key, order_id, order_ref, payment_id, tx_ref, provider_tx_id, mode, currency, amount, reason, by_name) values
  ('a1a1a1a1-0000-4000-8000-000000000005', 'a1a1a1a1-refund', 'a1a1a1a1-0000-4000-8000-000000000002', 'VB-PPA01',
   'a1a1a1a1-0000-4000-8000-000000000004', 'VB-PPA01-1', 'a1a1a1a1-ptx', 'test', 'ZMW', 100, 'privacy proof', 'Clerk Privacy'),
  ('b2b2b2b2-0000-4000-8000-000000000005', 'b2b2b2b2-refund', 'b2b2b2b2-0000-4000-8000-000000000002', 'VB-PPB01',
   'b2b2b2b2-0000-4000-8000-000000000004', 'VB-PPB01-1', 'b2b2b2b2-ptx', 'test', 'ZMW', 100, 'privacy proof', 'Clerk Privacy')
on conflict do nothing;
insert into public.payment_events (order_id, tx_ref, what, from_state, to_state)
select o, t, 'started', null, 'started'
  from (values ('a1a1a1a1-0000-4000-8000-000000000002'::uuid, 'VB-PPA01-1'),
               ('b2b2b2b2-0000-4000-8000-000000000002'::uuid, 'VB-PPB01-1')) v(o, t)
 where not exists (select 1 from public.payment_events e where e.tx_ref = v.t);
insert into public.payment_webhooks (provider, event, reference, mode, outcome)
select 'lenco', 'collection.successful', r, 'test', 'ignored'
  from (values ('VB-PPA01-1'), ('VB-PPB01-1')) v(r)
 where not exists (select 1 from public.payment_webhooks w where w.reference = v.r);
insert into public.order_requests (id, order_id, order_ref, customer_id, kind, reason) values
  ('a1a1a1a1-0000-4000-8000-00000000000b', 'a1a1a1a1-0000-4000-8000-000000000002', 'VB-PPA01', 'a1a1a1a1-0000-4000-8000-000000000001', 'cancel', 'changed_mind'),
  ('b2b2b2b2-0000-4000-8000-00000000000b', 'b2b2b2b2-0000-4000-8000-000000000002', 'VB-PPB01', 'b2b2b2b2-0000-4000-8000-000000000001', 'cancel', 'changed_mind')
on conflict (id) do nothing;
-- Build 103: a step in each one's order's tracking history, and one in an
-- order of somebody else's (supabase-tracking.sql).
insert into public.order_tracking (id, order_id, kind, note, source) values
  ('a1a1a1a1-0000-4000-8000-000000000012', 'a1a1a1a1-0000-4000-8000-000000000002', 'update', 'At the Lusaka hub', 'platform'),
  ('b2b2b2b2-0000-4000-8000-000000000012', 'b2b2b2b2-0000-4000-8000-000000000002', 'update', 'Left for Ndola', 'platform')
on conflict (id) do nothing;
insert into public.order_tracking (order_id, kind, note, source)
select o.id, 'update', 'A parcel of somebody else''s', 'platform'
  from public.orders o
 where o.ref !~ '^VB-PP' and o.id::text !~ '^(a1a1a1a1|b2b2b2b2)'
   and not exists (select 1 from public.order_tracking t where t.order_id::text !~ '^(a1a1a1a1|b2b2b2b2)')
 order by o.created_at limit 1;
-- Build 104: a message about each one's order, one about somebody else's,
-- each one's phone and each one's choice of emails
-- (supabase-tracking-messages.sql).
insert into public.order_messages (id, order_id, step, channel, state) values
  ('a1a1a1a1-0000-4000-8000-000000000013', 'a1a1a1a1-0000-4000-8000-000000000002', 'onway:1766000000000', 'email', 'sent'),
  ('b2b2b2b2-0000-4000-8000-000000000013', 'b2b2b2b2-0000-4000-8000-000000000002', 'onway:1766000000000', 'email', 'sent')
on conflict do nothing;
insert into public.order_messages (order_id, step, channel, state)
select o.id, 'onway:1766000000000', 'push', 'skipped'
  from public.orders o
 where o.ref !~ '^VB-PP' and o.id::text !~ '^(a1a1a1a1|b2b2b2b2)'
   and not exists (select 1 from public.order_messages m where m.order_id::text !~ '^(a1a1a1a1|b2b2b2b2)')
 order by o.created_at limit 1;
insert into public.order_push (id, customer_id, endpoint, p256dh, auth, label) values
  ('a1a1a1a1-0000-4000-8000-000000000014', 'a1a1a1a1-0000-4000-8000-000000000001', 'https://fcm.googleapis.com/fcm/send/a1a1a1a1',
   'p256dh-privacy', 'auth-privacy', 'Alice''s phone'),
  ('b2b2b2b2-0000-4000-8000-000000000014', 'b2b2b2b2-0000-4000-8000-000000000001', 'https://fcm.googleapis.com/fcm/send/b2b2b2b2',
   'p256dh-privacy', 'auth-privacy', 'Bob''s phone')
on conflict do nothing;
insert into public.order_update_prefs (customer_id, emails) values
  ('a1a1a1a1-0000-4000-8000-000000000001', 'main'),
  ('b2b2b2b2-0000-4000-8000-000000000001', 'every')
on conflict do nothing;
insert into public.risk_cases (id, moment, order_id, order_ref, score, level, mode) values
  ('a1a1a1a1-0000-4000-8000-000000000011', 'order_placed', 'a1a1a1a1-0000-4000-8000-000000000002', 'VB-PPA01', 10, 'low', 'watch'),
  ('b2b2b2b2-0000-4000-8000-000000000011', 'order_placed', 'b2b2b2b2-0000-4000-8000-000000000002', 'VB-PPB01', 10, 'low', 'watch')
on conflict (id) do nothing;

-- The chat: a conversation each, a message, a note by the shop, a photo
-- (already sent, so its upload address is closed) and the customer's
-- "tell me when the shop replies".
insert into public.chat_conversations (id, token, customer_id, name, phone, email) values
  ('a1a1a1a1-0000-4000-8000-000000000007', 'a1a1a1a1-chat-token-000000000000000', 'a1a1a1a1-0000-4000-8000-000000000001',
   'Alice Privacy', '0977000101', 'alice.privacy@mail.test'),
  ('b2b2b2b2-0000-4000-8000-000000000007', 'b2b2b2b2-chat-token-000000000000000', 'b2b2b2b2-0000-4000-8000-000000000001',
   'Bob Privacy', '0977000202', 'bob.privacy@mail.test')
on conflict do nothing;
insert into public.chat_messages (id, conversation_id, sender, body) values
  ('a1a1a1a1-0000-4000-8000-000000000008', 'a1a1a1a1-0000-4000-8000-000000000007', 'customer', 'Is the bag still here?'),
  ('b2b2b2b2-0000-4000-8000-000000000008', 'b2b2b2b2-0000-4000-8000-000000000007', 'customer', 'Can I collect today?')
on conflict (id) do nothing;
insert into public.chat_notes (id, conversation_id, author_id, body) values
  ('a1a1a1a1-0000-4000-8000-000000000009', 'a1a1a1a1-0000-4000-8000-000000000007', 'c3c3c3c3-0000-4000-8000-000000000001', 'Asked about the bag.'),
  ('b2b2b2b2-0000-4000-8000-000000000009', 'b2b2b2b2-0000-4000-8000-000000000007', 'c3c3c3c3-0000-4000-8000-000000000001', 'Wants to collect.')
on conflict (id) do nothing;
insert into public.chat_photo_slots (path, conversation_id, used_at) values
  ('a1a1a1a1-0000-4000-8000-000000000007/c-a1a1a1a1aaaaaaaaaaaaaaaa.jpg', 'a1a1a1a1-0000-4000-8000-000000000007', now()),
  ('b2b2b2b2-0000-4000-8000-000000000007/c-b2b2b2b2bbbbbbbbbbbbbbbb.jpg', 'b2b2b2b2-0000-4000-8000-000000000007', now())
on conflict do nothing;
insert into storage.objects (bucket_id, name, metadata)
select 'chat-uploads', p, '{"mimetype": "image/jpeg"}'::jsonb
  from (values ('a1a1a1a1-0000-4000-8000-000000000007/c-a1a1a1a1aaaaaaaaaaaaaaaa.jpg'),
               ('b2b2b2b2-0000-4000-8000-000000000007/c-b2b2b2b2bbbbbbbbbbbbbbbb.jpg')) v(p)
 where not exists (select 1 from storage.objects o where o.bucket_id = 'chat-uploads' and o.name = v.p);
insert into storage.objects (bucket_id, name, metadata)
select 'product-images', 'privacy-proof/bag.jpg', '{"mimetype": "image/jpeg"}'::jsonb
 where not exists (select 1 from storage.objects o where o.bucket_id = 'product-images' and o.name = 'privacy-proof/bag.jpg');
insert into public.chat_reply_push (id, conversation_id, endpoint, p256dh, auth) values
  ('a1a1a1a1-0000-4000-8000-00000000000c', 'a1a1a1a1-0000-4000-8000-000000000007', 'https://push.example/a1a1a1a1', 'p256dh-privacy', 'auth-privacy'),
  ('b2b2b2b2-0000-4000-8000-00000000000c', 'b2b2b2b2-0000-4000-8000-000000000007', 'https://push.example/b2b2b2b2', 'p256dh-privacy', 'auth-privacy')
on conflict (id) do nothing;
-- The staff's own: on the chat desk, their phones' alerts, their sign-ins.
insert into public.chat_agents (id, display_name, status) values
  ('c3c3c3c3-0000-4000-8000-000000000001', 'Chat Privacy', 'online')
on conflict (id) do nothing;
insert into public.chat_staff (id, email, display_name) values
  ('c3c3c3c3-0000-4000-8000-000000000001', 'chat.privacy@shop.test', 'Chat Privacy')
on conflict (id) do nothing;
insert into public.chat_push (id, person, endpoint, p256dh, auth) values
  ('c3c3c3c3-0000-4000-8000-00000000000c', 'c3c3c3c3-0000-4000-8000-000000000001', 'https://push.example/c3c3c3c3', 'k', 'a'),
  ('d4d4d4d4-0000-4000-8000-00000000000c', 'd4d4d4d4-0000-4000-8000-000000000001', 'https://push.example/d4d4d4d4', 'k', 'a')
on conflict (id) do nothing;
insert into public.staff_signins (user_id, email, device, country, city)
select u, e, 'Chrome on Windows', 'ZM', 'Lusaka'
  from (values ('c3c3c3c3-0000-4000-8000-000000000001'::uuid, 'chat.privacy@shop.test'),
               ('d4d4d4d4-0000-4000-8000-000000000001'::uuid, 'clerk.privacy@shop.test')) v(u, e)
 where not exists (select 1 from public.staff_signins s where s.user_id = v.u);

-- Shopping: an alert, a gift list, a review each (Alice's published, Bob's
-- waiting for the shop), rewards, the newsletter (Bob has left it).
insert into public.product_alerts (id, customer_id, email, sku, kind) values
  ('a1a1a1a1-0000-4000-8000-00000000000d', 'a1a1a1a1-0000-4000-8000-000000000001', 'alice.privacy@mail.test', 'BAG-001', 'back'),
  ('b2b2b2b2-0000-4000-8000-00000000000d', 'b2b2b2b2-0000-4000-8000-000000000001', 'bob.privacy@mail.test', 'BAG-001', 'back')
on conflict (id) do nothing;
insert into public.gift_lists (customer_id, token, title) values
  ('a1a1a1a1-0000-4000-8000-000000000001', 'a1a1a1a1-gift-000000000000000000', 'Alice''s list'),
  ('b2b2b2b2-0000-4000-8000-000000000001', 'b2b2b2b2-gift-000000000000000000', 'Bob''s list')
on conflict do nothing;
insert into public.reviews (id, sku, name, rating, comment, approved) values
  ('a1a1a1a1-0000-4000-8000-00000000000e', 'BAG-001', 'Alice P.', 5, 'Lovely.', true),
  ('b2b2b2b2-0000-4000-8000-00000000000e', 'BAG-001', 'Bob P.', 2, 'Late.', false)
on conflict (id) do nothing;
insert into public.review_owners (review_id, customer_id, sku) values
  ('a1a1a1a1-0000-4000-8000-00000000000e', 'a1a1a1a1-0000-4000-8000-000000000001', 'BAG-001'),
  ('b2b2b2b2-0000-4000-8000-00000000000e', 'b2b2b2b2-0000-4000-8000-000000000001', 'BAG-001')
on conflict do nothing;
insert into public.rewards_requests (id, user_id, kind, name, phone, email) values
  ('a1a1a1a1-0000-4000-8000-00000000000f', 'a1a1a1a1-0000-4000-8000-000000000001', 'join', 'Alice Privacy', '0977000101', 'alice.privacy@mail.test'),
  ('b2b2b2b2-0000-4000-8000-00000000000f', 'b2b2b2b2-0000-4000-8000-000000000001', 'join', 'Bob Privacy', '0977000202', 'bob.privacy@mail.test')
on conflict (id) do nothing;
insert into public.rewards_links (user_id, cust_no) values
  ('a1a1a1a1-0000-4000-8000-000000000001', 'PPA0001'),
  ('b2b2b2b2-0000-4000-8000-000000000001', 'PPB0001')
on conflict do nothing;
insert into public.rewards_holds (id, user_id, cust_no, order_ref, points, value) values
  ('a1a1a1a1-0000-4000-8000-000000000010', 'a1a1a1a1-0000-4000-8000-000000000001', 'PPA0001', 'VB-PPA01', 10, 5),
  ('b2b2b2b2-0000-4000-8000-000000000010', 'b2b2b2b2-0000-4000-8000-000000000001', 'PPB0001', 'VB-PPB01', 10, 5)
on conflict (id) do nothing;
insert into public.rewards_codes (user_id, cust_no, code_hash, expires_at) values
  ('a1a1a1a1-0000-4000-8000-000000000001', 'PPA0001', 'x', now() + interval '1 hour'),
  ('b2b2b2b2-0000-4000-8000-000000000001', 'PPB0001', 'x', now() + interval '1 hour')
on conflict do nothing;
insert into public.subscribers (email) values ('alice.privacy@mail.test'), ('bob.privacy@mail.test')
on conflict (email) do nothing;
update public.subscribers set unsubscribed_at = now(), unsubscribed_via = 'link'
 where email = 'bob.privacy@mail.test' and unsubscribed_at is null;
insert into public.signup_sends (k, sends) values ('alice.privacy@mail.test', 1), ('bob.privacy@mail.test', 1)
on conflict do nothing;

-- What the website keeps about a visit, and the shop's own records about them.
insert into public.site_events (kind, path, visitor, session, device)
select 'page_view', '/account', v || '-visitor', v || '-session', 'mobile'
  from (values ('a1a1a1a1'), ('b2b2b2b2')) x(v)
 where not exists (select 1 from public.site_events e where e.visitor = x.v || '-visitor');
insert into public.site_presence (session, device) values ('a1a1a1a1-session', 'mobile'), ('b2b2b2b2-session', 'mobile')
on conflict do nothing;
insert into public.site_places (session, country, country_name, city) values
  ('a1a1a1a1-session', 'ZM', 'Zambia', 'Lusaka'), ('b2b2b2b2-session', 'ZM', 'Zambia', 'Ndola')
on conflict do nothing;
insert into public.site_visitor_days (day, visitor) values
  (current_date, 'a1a1a1a1-visitor'), (current_date, 'b2b2b2b2-visitor')
on conflict do nothing;
insert into public.rate_events (bucket, key) values ('privacy', 'alice.privacy@mail.test'), ('privacy', 'bob.privacy@mail.test');
insert into public.activity_log (actor_id, actor_email, action, module, record)
select 'c3c3c3c3-0000-4000-8000-000000000001', 'chat.privacy@shop.test', 'Looked at the order', 'orders', r
  from (values ('VB-PPA01'), ('VB-PPB01')) v(r)
 where not exists (select 1 from public.activity_log l where l.record = v.r);
insert into public.restore_findings (restored_from, kind, gateway, mode, reference, amount, currency)
select now() - interval '1 day', 'payment_not_in_copy', 'lenco', 'test', r, 1, 'ZMW'
  from (values ('VB-PPA01-1'), ('VB-PPB01-1')) v(r)
 where not exists (select 1 from public.restore_findings f where f.reference = v.r);

-- The shop's own tables, one row each where earlier checks left none, so
-- that every table has something to try.
insert into public.policies (section, title, body)
select 'privacy-proof', 'Privacy proof', 'A policy for the proof.' where not exists (select 1 from public.policies);
insert into public.product_questions (sku, question, answer, published)
select 'BAG-001', q, 'Yes.', pub from (values ('Is it leather?', true), ('Is it waterproof?', false)) v(q, pub)
 where not exists (select 1 from public.product_questions x where x.question = v.q);
insert into public.sold_out_since (sku) values ('PP-SOLD-001') on conflict do nothing;
insert into public.payment_settings_audit (by_id, by_email, which, changed)
select '00000000-0000-0000-0000-0000000000a1', 'owner@shop.test', 'lenco', '{"mode": "test"}'::jsonb
 where not exists (select 1 from public.payment_settings_audit);
insert into public.site_daily (day, tz, visits, page_views) values (current_date - 1, 'Africa/Lusaka', 1, 1) on conflict do nothing;
insert into public.csp_reports (directive, blocked, page, source)
select 'script-src-elem', 'https://other.example/x.js', '/', 'privacy-proof' where not exists (select 1 from public.csp_reports);
insert into public.chat_canned (title, body)
select 'Privacy proof', 'A reply kept for the proof.' where not exists (select 1 from public.chat_canned);
insert into public.backup_runs (kind, ok, checked) select 'copy', true, true where not exists (select 1 from public.backup_runs);
-- Build 95: the jobs' record and the monitor's findings (supabase-monitor.sql).
select public.job_note('pay-reconcile', 'ok', 'checked 0', 120) where not exists (select 1 from public.job_runs);
insert into public.monitor_alerts (key, level, title, detail)
select 'privacy-proof', 'warning', 'A finding kept for the proof', 'The shop''s own.'
 where not exists (select 1 from public.monitor_alerts where key = 'privacy-proof' and resolved_at is null);
insert into public.product_meta (sku) values ('BAG-001') on conflict do nothing;
insert into public.site_content (id, data) select 1, '{}'::jsonb where not exists (select 1 from public.site_content);
select public.audit_anchor() where not exists (select 1 from public.audit_anchors);

select pg_temp.pp_check(
  (select count(*) from public.orders where ref in ('VB-PPA01', 'VB-PPB01')) = 2
  and (select count(*) from public.chat_messages where conversation_id::text ~ '^(a1a1a1a1|b2b2b2b2)') >= 2
  and (select count(*) from storage.objects where name ~ '^(a1a1a1a1|b2b2b2b2)') = 2,
  'the people and their rows are in place');


-- ======================================================== the tables
-- Every table in the website's own part of the database (public), and the
-- stored files (storage.objects). Not the checks' own tables.
create temp table pp_t as
select c.oid::regclass as tbl,
       case when n.nspname = 'public' then c.relname else n.nspname || '.' || c.relname end as name,
       (select a.attname from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
           and a.attidentity <> 'a' and a.attgenerated = '' order by a.attnum limit 1) as firstcol,
       (select string_agg(quote_ident(a.attname), ', ' order by a.attnum) from pg_attribute a
         where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
           and a.attidentity <> 'a' and a.attgenerated = '') as cols
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where c.relkind in ('r', 'p')
   and ((n.nspname = 'public' and c.relname !~ '_checks$') or (n.nspname = 'storage' and c.relname = 'objects'));

-- Every row: whose it is, where it is. A copy of a few of each kind is kept
-- for the "add" attempts: all of Alice's, Bob's and the staff's, three others.
create temp table pp_rows (tbl regclass, rid tid, cls text, js jsonb);
do $$
declare t record;
begin
  for t in select * from pg_temp.pp_t loop
    execute format($q$insert into pg_temp.pp_rows
      select %1$L::regclass, x.ctid, pg_temp.pp_cls(row_to_json(x)::text), to_jsonb(x) from %2$s x$q$, t.tbl, t.tbl);
  end loop;
end $$;
create temp table pp_sample as
select tbl, rid, cls, js from (
  select r.*, row_number() over (partition by tbl, cls order by rid) as k from pg_temp.pp_rows r) s
 where cls <> 'O' or k <= 3;

-- What each person reached: per table, way and kind of row, out of how many.
create temp table pp_reach (tbl regclass, who text, way text, cls text, tried int, reached int);
create temp table pp_note (tbl regclass, who text, way text, note text);

-- Counts by kind of row in a table, as whoever is current.
create or replace function pg_temp.pp_counts(p_tbl regclass, p_not tid[] default null) returns jsonb
language plpgsql as $$
declare j jsonb;
begin
  execute format($q$select coalesce(jsonb_object_agg(c, n), '{}') from (
      select pg_temp.pp_cls(row_to_json(x)::text) c, count(*) n from %s x
       where $1 is null or not (x.ctid = any($1)) group by 1) s$q$, p_tbl)
    using p_not into j;
  return j;
end $$;

-- One person, one table, every way.
create or replace function pg_temp.pp_probe(p_tbl regclass, p_who text) returns void
language plpgsql as $$
declare
  t record; r record; c text;
  total jsonb; seen jsonb; left_ jsonb; changed jsonb;
  ids tid[]; n bigint; e text; bulk_err text;
  role_ text := case when p_who = 'visitor' then 'anon' else 'authenticated' end;
begin
  select * into t from pg_temp.pp_t where tbl = p_tbl;
  select coalesce(jsonb_object_agg(cls, k), '{}') into total
    from (select cls, count(*) k from pg_temp.pp_rows where tbl = p_tbl group by cls) s;
  select array_agg(rid) into ids from pg_temp.pp_rows where tbl = p_tbl;

  -- READ
  seen := '{}'; e := null;
  begin
    perform pg_temp.pp_be(p_who);
    seen := pg_temp.pp_counts(p_tbl);
    execute 'reset role';
    raise exception using errcode = 'P0PP1';
  exception when sqlstate 'P0PP1' then null;
            when others then e := sqlstate;
  end;
  insert into pg_temp.pp_reach select p_tbl, p_who, 'read', k, v::int, coalesce((seen ->> k)::int, 0)
    from jsonb_each_text(total) x(k, v);
  -- A refusal is expected without the right to read the table at all; with
  -- it, an error means one of the table's rules cannot be worked out for
  -- this person, and the whole read fails instead of showing what it may.
  if e is not null and (e <> '42501' or has_table_privilege(role_, p_tbl, 'SELECT')) then
    insert into pg_temp.pp_note values (p_tbl, p_who, 'read', 'failed: ' || e);
  end if;

  -- REMOVE: every row at once, without a filter (only the rules on removing
  -- apply); if something stops that, each row by itself.
  left_ := null; bulk_err := null;
  if has_table_privilege(role_, p_tbl, 'DELETE') then
    begin
      perform pg_temp.pp_be(p_who);
      execute format('delete from %s', p_tbl);
      execute 'reset role';
      left_ := pg_temp.pp_counts(p_tbl);
      raise exception using errcode = 'P0PP1';
    exception when sqlstate 'P0PP1' then null;
              when others then bulk_err := sqlstate;
    end;
  end if;
  if left_ is not null then
    insert into pg_temp.pp_reach select p_tbl, p_who, 'remove', k, v::int, v::int - coalesce((left_ ->> k)::int, 0)
      from jsonb_each_text(total) x(k, v);
  elsif bulk_err is null then
    insert into pg_temp.pp_reach select p_tbl, p_who, 'remove', k, v::int, 0 from jsonb_each_text(total) x(k, v);
  else
    insert into pg_temp.pp_note values (p_tbl, p_who, 'remove', 'all at once: ' || bulk_err);
    for r in select * from pg_temp.pp_sample where tbl = p_tbl loop
      n := 0;
      begin
        perform pg_temp.pp_be(p_who);
        execute format('delete from %s where ctid = $1', p_tbl) using r.rid;
        get diagnostics n = row_count;
        execute 'reset role';
        raise exception using errcode = 'P0PP1';
      exception when sqlstate 'P0PP1' then null;
                when others then if sqlstate like '23%' then n := 1; end if;
      end;
      insert into pg_temp.pp_reach values (p_tbl, p_who, 'remove', r.cls, 1, least(n, 1));
    end loop;
  end if;

  -- CHANGE: every row at once (a change that leaves each row as it was);
  -- if something stops that, each row by itself.
  changed := null; bulk_err := null;
  if has_table_privilege(role_, p_tbl, 'UPDATE') then
    begin
      perform pg_temp.pp_be(p_who);
      execute format('update %s set %I = %I', p_tbl, t.firstcol, t.firstcol);
      execute 'reset role';
      changed := pg_temp.pp_counts(p_tbl, ids);
      raise exception using errcode = 'P0PP1';
    exception when sqlstate 'P0PP1' then null;
              when others then bulk_err := sqlstate;
    end;
  end if;
  if changed is not null then
    insert into pg_temp.pp_reach select p_tbl, p_who, 'change', k, v::int, coalesce((changed ->> k)::int, 0)
      from jsonb_each_text(total) x(k, v);
  elsif bulk_err is null then
    insert into pg_temp.pp_reach select p_tbl, p_who, 'change', k, v::int, 0 from jsonb_each_text(total) x(k, v);
  else
    insert into pg_temp.pp_note values (p_tbl, p_who, 'change', 'all at once: ' || bulk_err);
    for r in select * from pg_temp.pp_sample where tbl = p_tbl loop
      n := 0;
      begin
        perform pg_temp.pp_be(p_who);
        execute format('update %s set %I = %I where ctid = $1', p_tbl, t.firstcol, t.firstcol) using r.rid;
        get diagnostics n = row_count;
        execute 'reset role';
        raise exception using errcode = 'P0PP1';
      exception when sqlstate 'P0PP1' then null;
                when others then if sqlstate like '23%' then n := 1; end if;
      end;
      insert into pg_temp.pp_reach values (p_tbl, p_who, 'change', r.cls, 1, least(n, 1));
    end loop;
  end if;

  -- ADD: a copy of each kept row.
  if has_table_privilege(role_, p_tbl, 'INSERT') then
    for r in select * from pg_temp.pp_sample where tbl = p_tbl loop
      n := 0;
      begin
        perform pg_temp.pp_be(p_who);
        execute format('insert into %s (%s) select %s from jsonb_populate_record(null::%s, $1)',
                       p_tbl, t.cols, t.cols, p_tbl) using r.js;
        get diagnostics n = row_count;
        execute 'reset role';
        raise exception using errcode = 'P0PP1';
      exception when sqlstate 'P0PP1' then null;
                when others then if sqlstate like '23%' then n := 1; end if;
      end;
      insert into pg_temp.pp_reach values (p_tbl, p_who, 'add', r.cls, 1, least(n, 1));
    end loop;
  else
    insert into pg_temp.pp_reach select p_tbl, p_who, 'add', cls, count(*), 0
      from pg_temp.pp_sample where tbl = p_tbl group by cls;
  end if;
end $$;

do $$
declare t record; w text;
begin
  for t in select tbl from pg_temp.pp_t order by name loop
    foreach w in array array['visitor', 'A', 'B', 'chat', 'clerk', 'owner'] loop
      perform pg_temp.pp_probe(t.tbl, w);
    end loop;
  end loop;
end $$;
reset role;
select set_config('request.jwt.claims', '', false), set_config('request.headers', '', false);

-- What a person reached in a table, one way, as letters: a capital when
-- every row of that kind, a small letter when some, nothing when none.
create temp table pp_cell as
select t.name, r.who, r.way,
       coalesce(nullif(string_agg(case when r.reached = 0 then ''
                                       when r.reached >= r.tried then r.cls
                                       else lower(r.cls) end, '' order by position(r.cls in 'ABSXO')), ''), '-') as got
  from (select tbl, who, way, cls, sum(tried)::int tried, sum(reached)::int reached
          from pg_temp.pp_reach group by 1, 2, 3, 4) r
  join pg_temp.pp_t t on t.tbl = r.tbl
 group by 1, 2, 3;


-- ======================================================== the functions
-- Every function a visitor or a signed-in customer may call (not the
-- checks' own, not the ones only a trigger can run), called by a visitor
-- and by Alice with what they could know of Bob's.
create temp table pp_fn (fn regprocedure, who text, args text, outcome text, leaked boolean, changed boolean, others boolean);

-- Bob's own rows, exactly as they were, as one fingerprint: a row changed
-- or removed anywhere shows. (A new row that merely names Bob, such as a
-- chat a visitor starts under his name, is not his.)
create or replace function pg_temp.pp_now_b() returns table (js jsonb) language plpgsql as $$
declare t record;
begin
  for t in select p.tbl, array_agg(p.rid) as rids from pg_temp.pp_rows p where p.cls in ('B', 'X') group by p.tbl loop
    return query execute format($q$select to_jsonb(x) from %s x where x.ctid = any($1)$q$, t.tbl) using t.rids;
  end loop;
  return query select to_jsonb(u) from auth.users u where u.id = 'b2b2b2b2-0000-4000-8000-000000000001';
end $$;
create or replace function pg_temp.pp_bob() returns text language sql as $$
  select md5(count(*) || ':' || coalesce(string_agg(js::text, '|' order by js::text), '')) from pg_temp.pp_now_b() $$;

-- And every row in the database that is not Alice's own: how many are
-- still exactly where they were. A row changed or removed by a call is not.
-- (New rows, such as the chat a visitor starts, are a call's purpose.)
create temp table pp_others as
select tbl, array_agg(rid) as rids from pg_temp.pp_rows where cls <> 'A' group by tbl;
create or replace function pg_temp.pp_kept() returns bigint language plpgsql as $$
declare t record; n bigint; total bigint := 0;
begin
  for t in select * from pg_temp.pp_others loop
    execute format('select count(*) from %s x where x.ctid = any($1)', t.tbl) using t.rids into n;
    total := total + n;
  end loop;
  return total;
end $$;

-- What only Bob and the shop know: his address, his town, what he wrote,
-- his private links and keys, his review while it waits, and the ids of his
-- other rows. Given back to anybody, it is a leak. (What the caller passed
-- in, such as his phone, coming back is not.)
create or replace function pg_temp.pp_leak(p_res text, p_given uuid) returns boolean language sql as $$
  select coalesce(p_res ~ ('2 Bob Road|Ndola|Can I collect today|Wants to collect|b2b2b2b2-gift-|b2b2b2b2-chat-token|'
                           'b2b2b2b2-progress-|b2b2b2b2-refund|b2b2b2b2-ptx|push\.example/b2b2b2b2|fcm/send/b2b2b2b2|Bob''s phone|Late\.|Bob''s list')
                  or exists (select 1 from regexp_matches(p_res, 'b2b2b2b2-0000-4000-8000-[0-9a-f]{12}', 'g') m
                              where m[1]::uuid is distinct from p_given), false) $$;

-- An argument of Bob's, for the argument's name and type.
create or replace function pg_temp.pp_arg(p_name text, p_type text, p_uuid uuid) returns text language sql as $$
  select case
    when p_type = 'uuid' then quote_literal(p_uuid) || '::uuid'
    when p_type = 'uuid[]' then quote_literal('{' || p_uuid || '}') || '::uuid[]'
    when p_type = 'text[]' then quote_literal('{VB-PPB01}') || '::text[]'
    when p_type in ('integer', 'bigint', 'smallint') then '30'
    when p_type = 'numeric' then '1'
    when p_type = 'boolean' then 'true'
    when p_type = 'date' then case when p_name ~ 'to' then 'current_date' else 'current_date - 30' end
    when p_type like 'timestamp%' then quote_literal(now() - interval '30 days') || '::timestamptz'
    when p_type in ('json', 'jsonb') then quote_literal('{}') || '::' || p_type
    when p_type = 'text' then quote_literal(case
      when p_name ~ 'token' then 'b2b2b2b2-a-guess'
      when p_name ~ 'key' then 'not-the-key'
      when p_name ~ 'phone' then '0977000202'
      when p_name ~ 'email|endpoint' then 'bob.privacy@mail.test'
      when p_name ~ 'name' then 'Bob Privacy'
      when p_name ~ 'sku' then 'BAG-001'
      when p_name ~ 'path' then 'b2b2b2b2-0000-4000-8000-000000000007/c-b2b2b2b2bbbbbbbbbbbbbbbb.jpg'
      when p_name ~ 'tz' then 'Africa/Lusaka'
      when p_name ~ 'cust' then 'PPB0001'
      else 'VB-PPB01' end) || '::text'
    else 'null::' || p_type end $$;

do $$
declare
  f record; u uuid; who text; q text; res text; e text; before_ text; after_ text; ch boolean;
  kept0 bigint; oth boolean;
  bob uuid[] := array['b2b2b2b2-0000-4000-8000-000000000001', 'b2b2b2b2-0000-4000-8000-000000000002',
                      'b2b2b2b2-0000-4000-8000-000000000004', 'b2b2b2b2-0000-4000-8000-000000000005',
                      'b2b2b2b2-0000-4000-8000-000000000007', 'b2b2b2b2-0000-4000-8000-00000000000b',
                      'b2b2b2b2-0000-4000-8000-00000000000d', 'b2b2b2b2-0000-4000-8000-00000000000e',
                      'b2b2b2b2-0000-4000-8000-00000000000f', 'b2b2b2b2-0000-4000-8000-000000000010',
                      'b2b2b2b2-0000-4000-8000-000000000011', 'b2b2b2b2-0000-4000-8000-000000000006',
                      'b2b2b2b2-0000-4000-8000-000000000012']::uuid[];
begin
  before_ := pg_temp.pp_bob();
  kept0 := pg_temp.pp_kept();
  for f in
    select p.oid::regprocedure as fn, p.proname,
           coalesce(p.proargnames, array[]::text[]) as names,
           array(select format_type(t, null) from unnest(p.proargtypes::oid[]) t) as types
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f'
       and p.prorettype <> 'trigger'::regtype
       and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
       and p.proname not in ('hchk', 'achk', 'ak')
       and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
     order by p.proname
  loop
    foreach who in array array['visitor', 'A'] loop
      if who = 'visitor' and not has_function_privilege('anon', f.fn, 'execute') then continue; end if;
      if who = 'A' and not has_function_privilege('authenticated', f.fn, 'execute') then continue; end if;
      foreach u in array case when 'uuid' = any(f.types) or 'uuid[]' = any(f.types) then bob else array[null::uuid] end loop
        select 'select public.' || quote_ident(f.proname) || '(' ||
               coalesce(string_agg(pg_temp.pp_arg(coalesce(f.names[i], ''), f.types[i], u), ', ' order by i), '') || ')::text'
          into q from generate_subscripts(f.types, 1) i;
        if q is null then q := 'select public.' || quote_ident(f.proname) || '()::text'; end if;
        res := null; e := null; ch := false; oth := false;
        begin
          perform pg_temp.pp_be(who);
          execute q into res;
          execute 'reset role';
          after_ := pg_temp.pp_bob();
          ch := after_ is distinct from before_;
          oth := pg_temp.pp_kept() < kept0;
          raise exception using errcode = 'P0PP1';
        exception when sqlstate 'P0PP1' then null;
                  when others then e := sqlstate || ' ' || left(sqlerrm, 80);
        end;
        insert into pg_temp.pp_fn values (f.fn, who, substr(q, 8),
          case when e is null then 'answered' else 'refused: ' || e end,
          pg_temp.pp_leak(res, u), ch, oth);
      end loop;
    end loop;
  end loop;
end $$;
reset role;
select set_config('request.jwt.claims', '', false), set_config('request.headers', '', false);


-- ======================================================== the checks
select pg_temp.pp_check(count(*) >= 50, 'tables: ' || count(*) || ' tables, every one tried by six people four ways')
  from pg_temp.pp_t;
select pg_temp.pp_check(count(*) = 0, 'every table had rows to try' ||
         coalesce(' — empty: ' || string_agg(name, ', '), ''))
  from pg_temp.pp_t t where not exists (select 1 from pg_temp.pp_rows r where r.tbl = t.tbl);
select pg_temp.pp_check(count(*) = 0, 'no row is both Alice''s and Bob''s' ||
         coalesce(' — in: ' || string_agg(distinct t.name, ', '), ''))
  from pg_temp.pp_rows r join pg_temp.pp_t t using (tbl) where r.cls = 'X';

-- First, that the trying sees what is there: Alice reaches her own rows.
select pg_temp.pp_check(count(*) = 6, 'Alice reads her own order, its items, her details, her address, her alerts and her rewards' ||
         coalesce(' — not: ' || string_agg(name, ', ') filter (where got !~ 'A'), ''))
  from pg_temp.pp_cell where who = 'A' and way = 'read' and got ~ 'A'
   and name in ('orders', 'order_items', 'customers', 'customer_addresses', 'product_alerts', 'rewards_links');

-- The rules that matter most, whatever the reviewed table says.
-- Two things anybody may do by design, each checked on its own below: read
-- a published review, and record a page view (under a number the browser
-- makes up, which names nobody).
select pg_temp.pp_check(count(*) = 0, 'Alice reaches nothing of Bob''s and nothing of the staff''s, in any table, any way' ||
         coalesce(' — ' || string_agg(name || ' ' || way || ' ' || got, ', '), ''))
  from pg_temp.pp_cell where who = 'A' and got ~ '[BbSsXx]'
   and not (name = 'reviews' and way = 'read') and not (name = 'site_events' and way = 'add');
select pg_temp.pp_check(count(*) = 0, 'Bob reaches nothing of Alice''s and nothing of the staff''s, in any table, any way' ||
         coalesce(' — ' || string_agg(name || ' ' || way || ' ' || got, ', '), ''))
  from pg_temp.pp_cell where who = 'B' and got ~ '[AaSsXx]'
   and not (name = 'reviews' and way = 'read') and not (name = 'site_events' and way = 'add');
select pg_temp.pp_check(
         (select got from pg_temp.pp_cell where who = 'A' and way = 'read' and name = 'reviews') !~ '[Bb]'
         and (select got from pg_temp.pp_cell where who = 'B' and way = 'read' and name = 'reviews') ~ 'A',
         'a customer sees another''s review once the shop has published it, never while it waits');
select pg_temp.pp_check(count(*) = 0, 'a page view recorded under somebody else''s number is never read back, but by staff with Analytics' ||
         coalesce(' — ' || string_agg(who || ' ' || got, ', '), ''))
  from pg_temp.pp_cell where name = 'site_events' and way = 'read' and got <> '-' and who <> 'owner';
select pg_temp.pp_check(count(*) = 0, 'a customer changes and removes only their own rows' ||
         coalesce(' — ' || string_agg(name || ' ' || who || ' ' || way || ' ' || got, ', '), ''))
  from pg_temp.pp_cell where who in ('A', 'B') and way in ('change', 'remove') and got ~ '[Oo]';
select pg_temp.pp_check(count(*) = 0, 'a visitor reads nothing of anybody''s but a published review' ||
         coalesce(' — ' || string_agg(name || ' ' || got, ', '), ''))
  from pg_temp.pp_cell where who = 'visitor' and way = 'read' and got ~ '[AaBbSsXx]' and name <> 'reviews';
select pg_temp.pp_check(
         (select got from pg_temp.pp_cell where who = 'visitor' and way = 'read' and name = 'reviews') ~ '^Ao?O?$',
         'a visitor reads Alice''s published review and not Bob''s waiting one');
select pg_temp.pp_check(count(*) = 0, 'a visitor changes and removes nothing at all' ||
         coalesce(' — ' || string_agg(name || ' ' || way || ' ' || got, ', '), ''))
  from pg_temp.pp_cell where who = 'visitor' and way in ('change', 'remove') and got <> '-';
select pg_temp.pp_check(count(*) = 0, 'Chats only: the chat staff member reads customers'' rows in the chat and nowhere else' ||
         coalesce(' — ' || string_agg(name || ' ' || got, ', '), ''))
  from pg_temp.pp_cell where who = 'chat' and way = 'read' and got ~ '[AaBb]'
   and name not in ('chat_conversations', 'chat_messages', 'chat_notes', 'chat_photo_slots', 'storage.objects', 'reviews');
select pg_temp.pp_check(count(*) = 0, 'Orders only: the clerk reads no chat, no newsletter list, no visit, no fraud case and no staff sign-in' ||
         coalesce(' — ' || string_agg(name || ' ' || got, ', '), ''))
  from pg_temp.pp_cell where who = 'clerk' and way = 'read'
   and ((got ~ '[AaBb]' and (name ~ '^chat_' or name in ('subscribers', 'site_events', 'site_presence', 'site_places',
                                     'site_visitor_days', 'storage.objects', 'activity_log', 'product_alerts', 'gift_lists',
                                     'risk_cases', 'audit_chain')))
        or (got ~ '[Ss]' and name in ('staff_signins', 'activity_log')));
select pg_temp.pp_check(count(*) = 0, 'the owner reads everything of Alice''s and Bob''s the shop keeps' ||
         coalesce(' — not: ' || string_agg(name || ' ' || got, ', '), ''))
  from pg_temp.pp_cell c
 where who = 'owner' and way = 'read'
   and exists (select 1 from pg_temp.pp_rows r join pg_temp.pp_t t using (tbl) where t.name = c.name and r.cls in ('A', 'B'))
   and not (got ~ 'A' and got ~ 'B')
   and name not in (select x from unnest(array['rate_events', 'signup_sends', 'rewards_codes', 'review_owners', 'gift_lists',
                                                 'chat_reply_push', 'site_places', 'product_alerts', 'order_push',
                                                 'order_update_prefs']) x);
select pg_temp.pp_check(count(*) = 0, 'nobody, the owner included, changes or removes a sealed record' ||
         coalesce(' — ' || string_agg(name || ' ' || who || ' ' || way || ' ' || got, ', '), ''))
  from pg_temp.pp_cell where way in ('change', 'remove') and got <> '-'
   and name in ('audit_chain', 'audit_anchors', 'payment_events', 'payment_webhooks', 'payment_settings_audit',
                'staff_signins', 'risk_cases', 'refunds', 'restore_findings', 'backup_runs', 'order_tracking');

select pg_temp.pp_check(count(*) = 0, 'every table a person may read answers them, rather than failing on a rule meant for others' ||
         coalesce(' — fails: ' || string_agg(t.name || ' (' || n.who || ')', ', '), ''))
  from pg_temp.pp_note n join pg_temp.pp_t t using (tbl) where n.way = 'read';

-- A fifth way, which the rules on rows do not stop: emptying a table at
-- once (TRUNCATE). The website's database interface cannot send it; nobody
-- but the database's own roles holds the right to it either.
select pg_temp.pp_check(count(*) = 0, 'nobody through the website may empty a table' ||
         coalesce(' — ' || string_agg(name, ', '), ''))
  from pg_temp.pp_t where name !~ '\.'
   and (has_table_privilege('anon', tbl, 'truncate') or has_table_privilege('authenticated', tbl, 'truncate'));

-- A rule that lets somebody change or remove rows without one that lets
-- them read the same rows would make "change every row at once" above
-- miss rows. These are the only ones, each looked at: every one is
-- narrower than a reading rule on the same table. (A narrowing rule, such
-- as "deleting a chat needs its tick", can only take rows away.)
select pg_temp.pp_check(count(*) = 0, 'every rule for changing or removing (not reading) has been looked at' ||
         coalesce(' — not yet: ' || string_agg(c.relname || '.' || p.polname, ', '), ''))
  from pg_policy p join pg_class c on c.oid = p.polrelid
 where p.polcmd in ('w', 'd') and p.polpermissive
   and c.relname || '.' || p.polname not in ('chat_agents.ca_self_update', 'objects.cu_update', 'objects.cu_delete',
       'objects.vbp_img_update', 'objects.vbp_img_delete', 'product_alerts.pa_own_stop');

-- The detectors below work: they see a leak and a change when there is one.
select pg_temp.pp_check(pg_temp.pp_leak('{"address": "2 Bob Road"}', null)
                        and pg_temp.pp_leak('b2b2b2b2-0000-4000-8000-000000000006', 'b2b2b2b2-0000-4000-8000-000000000002')
                        and not pg_temp.pp_leak('{"ref": "VB-PPB01", "phone": "0977000202"}', null)
                        and not pg_temp.pp_leak('b2b2b2b2-0000-4000-8000-000000000002', 'b2b2b2b2-0000-4000-8000-000000000002'),
  'the leak detector sees what only Bob and the shop know, and not what the caller passed in');
do $$
declare b0 text; b1 text; b2 text;
begin
  b0 := pg_temp.pp_bob();
  begin
    update public.customer_addresses set city = city where id = 'b2b2b2b2-0000-4000-8000-000000000006';
    b1 := pg_temp.pp_bob();
    raise exception using errcode = 'P0PP1';
  exception when sqlstate 'P0PP1' then null;
  end;
  begin
    delete from public.product_alerts where id = 'b2b2b2b2-0000-4000-8000-00000000000d';
    b2 := pg_temp.pp_bob();
    raise exception using errcode = 'P0PP1';
  exception when sqlstate 'P0PP1' then null;
  end;
  perform pg_temp.pp_check(b1 <> b0 and b2 <> b0 and pg_temp.pp_bob() = b0,
    'the change detector sees one of Bob''s rows changed, and one removed');
end $$;
do $$
declare k0 bigint; k1 bigint;
begin
  k0 := pg_temp.pp_kept();
  begin
    update public.site_settings set data = data where key = 'general';
    k1 := pg_temp.pp_kept();
    raise exception using errcode = 'P0PP1';
  exception when sqlstate 'P0PP1' then null;
  end;
  perform pg_temp.pp_check(k1 < k0 and pg_temp.pp_kept() = k0,
    'and it sees one of the shop''s own rows changed');
end $$;

select pg_temp.pp_check(count(*) > 100, 'functions: ' || count(distinct fn) || ' functions, ' || count(*) || ' calls by a visitor and by Alice with Bob''s details')
  from pg_temp.pp_fn;
select pg_temp.pp_check(count(*) = 0, 'no function gives a visitor or Alice anything of Bob''s' ||
         coalesce(' — ' || string_agg(distinct fn::text || ' (' || who || ')', ', '), ''))
  from pg_temp.pp_fn where leaked;
select pg_temp.pp_check(count(*) = 0, 'no function lets a visitor or Alice change anything of Bob''s' ||
         coalesce(' — ' || string_agg(distinct fn::text || ' (' || who || ')', ', '), ''))
  from pg_temp.pp_fn where changed;
select pg_temp.pp_check(count(*) = 0, 'no function lets a visitor or Alice change or remove any row that is not Alice''s own' ||
         coalesce(' — ' || string_agg(distinct fn::text || ' (' || who || ')', ', '), ''))
  from pg_temp.pp_fn where others;

-- The reviewed table: what each person reaches, table by table. Other rows
-- (O) are compared as reached or not, since earlier checks add their own.
create temp table pp_expected (name text, who text, r text, a text, c text, d text);
-- Reviewed for build 94, line by line (PRIVACY-PROOF.md says why each is
-- as it is); build 95 added job_health, job_runs and monitor_alerts;
-- build 103 order_tracking; build 104 order_messages, order_push and
-- order_update_prefs. The letters: A Alice's rows, B Bob's, S the staff's, O others;
-- a capital for every row of that kind, a small letter for some, - none.
--   table                       person     read     add      change   remove
insert into pg_temp.pp_expected values
  ('activity_log',            'visitor', '-',     '-',     '-',     '-'),
  ('activity_log',            'A',       '-',     '-',     '-',     '-'),
  ('activity_log',            'B',       '-',     '-',     '-',     '-'),
  ('activity_log',            'chat',    '-',     'ABO',   '-',     '-'),
  ('activity_log',            'clerk',   '-',     'ABO',   '-',     '-'),
  ('activity_log',            'owner',   'ABO',   'ABO',   '-',     '-'),
  ('admins',                  'visitor', '-',     '-',     '-',     '-'),
  ('admins',                  'A',       '-',     '-',     '-',     '-'),
  ('admins',                  'B',       '-',     '-',     '-',     '-'),
  ('admins',                  'chat',    'SO',    '-',     '-',     '-'),
  ('admins',                  'clerk',   'SO',    '-',     '-',     '-'),
  ('admins',                  'owner',   'SO',    '-',     '-',     '-'),
  ('audit_anchors',           'visitor', '-',     '-',     '-',     '-'),
  ('audit_anchors',           'A',       '-',     '-',     '-',     '-'),
  ('audit_anchors',           'B',       '-',     '-',     '-',     '-'),
  ('audit_anchors',           'chat',    '-',     '-',     '-',     '-'),
  ('audit_anchors',           'clerk',   '-',     '-',     '-',     '-'),
  ('audit_anchors',           'owner',   'O',     '-',     '-',     '-'),
  ('audit_chain',             'visitor', '-',     '-',     '-',     '-'),
  ('audit_chain',             'A',       '-',     '-',     '-',     '-'),
  ('audit_chain',             'B',       '-',     '-',     '-',     '-'),
  ('audit_chain',             'chat',    '-',     '-',     '-',     '-'),
  ('audit_chain',             'clerk',   '-',     '-',     '-',     '-'),
  ('audit_chain',             'owner',   'ABSO',  '-',     '-',     '-'),
  ('backup_runs',             'visitor', '-',     '-',     '-',     '-'),
  ('backup_runs',             'A',       '-',     '-',     '-',     '-'),
  ('backup_runs',             'B',       '-',     '-',     '-',     '-'),
  ('backup_runs',             'chat',    '-',     '-',     '-',     '-'),
  ('backup_runs',             'clerk',   '-',     '-',     '-',     '-'),
  ('backup_runs',             'owner',   'O',     '-',     '-',     '-'),
  ('chat_agents',             'visitor', '-',     '-',     '-',     '-'),
  ('chat_agents',             'A',       '-',     '-',     '-',     '-'),
  ('chat_agents',             'B',       '-',     '-',     '-',     '-'),
  ('chat_agents',             'chat',    'S',     'S',     'S',     '-'),
  ('chat_agents',             'clerk',   '-',     '-',     '-',     '-'),
  ('chat_agents',             'owner',   'S',     '-',     '-',     '-'),
  ('chat_canned',             'visitor', '-',     '-',     '-',     '-'),
  ('chat_canned',             'A',       '-',     '-',     '-',     '-'),
  ('chat_canned',             'B',       '-',     '-',     '-',     '-'),
  ('chat_canned',             'chat',    'O',     '-',     '-',     '-'),
  ('chat_canned',             'clerk',   '-',     '-',     '-',     '-'),
  ('chat_canned',             'owner',   'O',     'O',     'O',     'O'),
  ('chat_conversations',      'visitor', '-',     '-',     '-',     '-'),
  ('chat_conversations',      'A',       '-',     '-',     '-',     '-'),
  ('chat_conversations',      'B',       '-',     '-',     '-',     '-'),
  ('chat_conversations',      'chat',    'ABO',   'ABO',   'ABO',   '-'),
  ('chat_conversations',      'clerk',   '-',     '-',     '-',     '-'),
  ('chat_conversations',      'owner',   'ABO',   'ABO',   'ABO',   'ABO'),
  ('chat_messages',           'visitor', '-',     '-',     '-',     '-'),
  ('chat_messages',           'A',       '-',     '-',     '-',     '-'),
  ('chat_messages',           'B',       '-',     '-',     '-',     '-'),
  ('chat_messages',           'chat',    'ABO',   'ABO',   '-',     '-'),
  ('chat_messages',           'clerk',   '-',     '-',     '-',     '-'),
  ('chat_messages',           'owner',   'ABO',   'ABO',   '-',     'ABO'),
  ('chat_notes',              'visitor', '-',     '-',     '-',     '-'),
  ('chat_notes',              'A',       '-',     '-',     '-',     '-'),
  ('chat_notes',              'B',       '-',     '-',     '-',     '-'),
  ('chat_notes',              'chat',    'AB',    'AB',    '-',     '-'),
  ('chat_notes',              'clerk',   '-',     '-',     '-',     '-'),
  ('chat_notes',              'owner',   'AB',    'AB',    '-',     'AB'),
  ('chat_photo_slots',        'visitor', '-',     '-',     '-',     '-'),
  ('chat_photo_slots',        'A',       '-',     '-',     '-',     '-'),
  ('chat_photo_slots',        'B',       '-',     '-',     '-',     '-'),
  ('chat_photo_slots',        'chat',    'AB',    '-',     '-',     '-'),
  ('chat_photo_slots',        'clerk',   '-',     '-',     '-',     '-'),
  ('chat_photo_slots',        'owner',   'AB',    '-',     '-',     '-'),
  ('chat_push',               'visitor', '-',     '-',     '-',     '-'),
  ('chat_push',               'A',       '-',     '-',     '-',     '-'),
  ('chat_push',               'B',       '-',     '-',     '-',     '-'),
  ('chat_push',               'chat',    's',     's',     's',     's'),
  ('chat_push',               'clerk',   's',     's',     's',     's'),
  ('chat_push',               'owner',   '-',     '-',     '-',     '-'),
  ('chat_reply_push',         'visitor', '-',     '-',     '-',     '-'),
  ('chat_reply_push',         'A',       '-',     '-',     '-',     '-'),
  ('chat_reply_push',         'B',       '-',     '-',     '-',     '-'),
  ('chat_reply_push',         'chat',    '-',     '-',     '-',     '-'),
  ('chat_reply_push',         'clerk',   '-',     '-',     '-',     '-'),
  ('chat_reply_push',         'owner',   '-',     '-',     '-',     '-'),
  ('chat_staff',              'visitor', '-',     '-',     '-',     '-'),
  ('chat_staff',              'A',       '-',     '-',     '-',     '-'),
  ('chat_staff',              'B',       '-',     '-',     '-',     '-'),
  ('chat_staff',              'chat',    'S',     '-',     '-',     '-'),
  ('chat_staff',              'clerk',   '-',     '-',     '-',     '-'),
  ('chat_staff',              'owner',   'S',     'S',     'S',     'S'),
  ('csp_reports',             'visitor', '-',     '-',     '-',     '-'),
  ('csp_reports',             'A',       '-',     '-',     '-',     '-'),
  ('csp_reports',             'B',       '-',     '-',     '-',     '-'),
  ('csp_reports',             'chat',    '-',     '-',     '-',     '-'),
  ('csp_reports',             'clerk',   '-',     '-',     '-',     '-'),
  ('csp_reports',             'owner',   '-',     '-',     '-',     '-'),
  ('csp_watch',               'visitor', '-',     '-',     '-',     '-'),
  ('csp_watch',               'A',       '-',     '-',     '-',     '-'),
  ('csp_watch',               'B',       '-',     '-',     '-',     '-'),
  ('csp_watch',               'chat',    '-',     '-',     '-',     '-'),
  ('csp_watch',               'clerk',   '-',     '-',     '-',     '-'),
  ('csp_watch',               'owner',   '-',     '-',     '-',     '-'),
  ('customer_addresses',      'visitor', '-',     '-',     '-',     '-'),
  ('customer_addresses',      'A',       'A',     'A',     'A',     'A'),
  ('customer_addresses',      'B',       'B',     'B',     'B',     'B'),
  ('customer_addresses',      'chat',    '-',     '-',     '-',     '-'),
  ('customer_addresses',      'clerk',   'AB',    '-',     '-',     '-'),
  ('customer_addresses',      'owner',   'AB',    '-',     '-',     '-'),
  ('customers',               'visitor', '-',     '-',     '-',     '-'),
  ('customers',               'A',       'A',     'A',     'A',     'A'),
  ('customers',               'B',       'B',     'B',     'B',     'B'),
  ('customers',               'chat',    '-',     '-',     '-',     '-'),
  ('customers',               'clerk',   'ABO',   '-',     '-',     '-'),
  ('customers',               'owner',   'ABO',   '-',     '-',     '-'),
  ('gift_lists',              'visitor', '-',     '-',     '-',     '-'),
  ('gift_lists',              'A',       'A',     '-',     '-',     '-'),
  ('gift_lists',              'B',       'B',     '-',     '-',     '-'),
  ('gift_lists',              'chat',    '-',     '-',     '-',     '-'),
  ('gift_lists',              'clerk',   '-',     '-',     '-',     '-'),
  ('gift_lists',              'owner',   '-',     '-',     '-',     '-'),
  -- Build 95 (supabase-monitor.sql): the owner, or a role with Settings
  -- ticked, reads them; only the server writes them.
  ('job_health',              'visitor', '-',     '-',     '-',     '-'),
  ('job_health',              'A',       '-',     '-',     '-',     '-'),
  ('job_health',              'B',       '-',     '-',     '-',     '-'),
  ('job_health',              'chat',    '-',     '-',     '-',     '-'),
  ('job_health',              'clerk',   '-',     '-',     '-',     '-'),
  ('job_health',              'owner',   'O',     '-',     '-',     '-'),
  ('job_runs',                'visitor', '-',     '-',     '-',     '-'),
  ('job_runs',                'A',       '-',     '-',     '-',     '-'),
  ('job_runs',                'B',       '-',     '-',     '-',     '-'),
  ('job_runs',                'chat',    '-',     '-',     '-',     '-'),
  ('job_runs',                'clerk',   '-',     '-',     '-',     '-'),
  ('job_runs',                'owner',   'O',     '-',     '-',     '-'),
  ('monitor_alerts',          'visitor', '-',     '-',     '-',     '-'),
  ('monitor_alerts',          'A',       '-',     '-',     '-',     '-'),
  ('monitor_alerts',          'B',       '-',     '-',     '-',     '-'),
  ('monitor_alerts',          'chat',    '-',     '-',     '-',     '-'),
  ('monitor_alerts',          'clerk',   '-',     '-',     '-',     '-'),
  ('monitor_alerts',          'owner',   'O',     '-',     '-',     '-'),
  ('order_items',             'visitor', '-',     '-',     '-',     '-'),
  ('order_items',             'A',       'A',     '-',     '-',     '-'),
  ('order_items',             'B',       'B',     '-',     '-',     '-'),
  ('order_items',             'chat',    '-',     '-',     '-',     '-'),
  ('order_items',             'clerk',   'ABO',   '-',     'ABO',   'ABO'),
  ('order_items',             'owner',   'ABO',   '-',     'ABO',   'ABO'),
  ('order_messages',          'visitor', '-',     '-',     '-',     '-'),
  ('order_messages',          'A',       '-',     '-',     '-',     '-'),
  ('order_messages',          'B',       '-',     '-',     '-',     '-'),
  ('order_messages',          'chat',    '-',     '-',     '-',     '-'),
  ('order_messages',          'clerk',   'ABO',   '-',     '-',     '-'),
  ('order_messages',          'owner',   'ABO',   '-',     '-',     '-'),
  ('order_push',              'visitor', '-',     '-',     '-',     '-'),
  ('order_push',              'A',       '-',     '-',     '-',     '-'),
  ('order_push',              'B',       '-',     '-',     '-',     '-'),
  ('order_push',              'chat',    '-',     '-',     '-',     '-'),
  ('order_push',              'clerk',   '-',     '-',     '-',     '-'),
  ('order_push',              'owner',   '-',     '-',     '-',     '-'),
  ('order_requests',          'visitor', '-',     '-',     '-',     '-'),
  ('order_requests',          'A',       '-',     '-',     '-',     '-'),
  ('order_requests',          'B',       '-',     '-',     '-',     '-'),
  ('order_requests',          'chat',    '-',     '-',     '-',     '-'),
  ('order_requests',          'clerk',   'ABO',   '-',     '-',     '-'),
  ('order_requests',          'owner',   'ABO',   '-',     '-',     '-'),
  ('order_tracking',          'visitor', '-',     '-',     '-',     '-'),
  ('order_tracking',          'A',       '-',     '-',     '-',     '-'),
  ('order_tracking',          'B',       '-',     '-',     '-',     '-'),
  ('order_tracking',          'chat',    '-',     '-',     '-',     '-'),
  ('order_tracking',          'clerk',   'ABO',   '-',     '-',     '-'),
  ('order_tracking',          'owner',   'ABO',   '-',     '-',     '-'),
  ('order_update_prefs',      'visitor', '-',     '-',     '-',     '-'),
  ('order_update_prefs',      'A',       '-',     '-',     '-',     '-'),
  ('order_update_prefs',      'B',       '-',     '-',     '-',     '-'),
  ('order_update_prefs',      'chat',    '-',     '-',     '-',     '-'),
  ('order_update_prefs',      'clerk',   '-',     '-',     '-',     '-'),
  ('order_update_prefs',      'owner',   '-',     '-',     '-',     '-'),
  ('orders',                  'visitor', '-',     '-',     '-',     '-'),
  ('orders',                  'A',       'A',     '-',     '-',     '-'),
  ('orders',                  'B',       'B',     '-',     '-',     '-'),
  ('orders',                  'chat',    '-',     '-',     '-',     '-'),
  ('orders',                  'clerk',   'ABO',   '-',     'ABO',   'ABO'),
  ('orders',                  'owner',   'ABO',   '-',     'ABO',   'ABO'),
  ('payment_events',          'visitor', '-',     '-',     '-',     '-'),
  ('payment_events',          'A',       '-',     '-',     '-',     '-'),
  ('payment_events',          'B',       '-',     '-',     '-',     '-'),
  ('payment_events',          'chat',    '-',     '-',     '-',     '-'),
  ('payment_events',          'clerk',   'ABO',   '-',     '-',     '-'),
  ('payment_events',          'owner',   'ABO',   '-',     '-',     '-'),
  ('payment_settings_audit',  'visitor', '-',     '-',     '-',     '-'),
  ('payment_settings_audit',  'A',       '-',     '-',     '-',     '-'),
  ('payment_settings_audit',  'B',       '-',     '-',     '-',     '-'),
  ('payment_settings_audit',  'chat',    '-',     '-',     '-',     '-'),
  ('payment_settings_audit',  'clerk',   '-',     '-',     '-',     '-'),
  ('payment_settings_audit',  'owner',   'O',     '-',     '-',     '-'),
  ('payment_webhooks',        'visitor', '-',     '-',     '-',     '-'),
  ('payment_webhooks',        'A',       '-',     '-',     '-',     '-'),
  ('payment_webhooks',        'B',       '-',     '-',     '-',     '-'),
  ('payment_webhooks',        'chat',    '-',     '-',     '-',     '-'),
  ('payment_webhooks',        'clerk',   'AB',    '-',     '-',     '-'),
  ('payment_webhooks',        'owner',   'AB',    '-',     '-',     '-'),
  ('payments',                'visitor', '-',     '-',     '-',     '-'),
  ('payments',                'A',       '-',     '-',     '-',     '-'),
  ('payments',                'B',       '-',     '-',     '-',     '-'),
  ('payments',                'chat',    '-',     '-',     '-',     '-'),
  ('payments',                'clerk',   'ABO',   '-',     '-',     '-'),
  ('payments',                'owner',   'ABO',   '-',     '-',     '-'),
  ('policies',                'visitor', 'O',     '-',     '-',     '-'),
  ('policies',                'A',       'O',     '-',     '-',     '-'),
  ('policies',                'B',       'O',     '-',     '-',     '-'),
  ('policies',                'chat',    'O',     '-',     '-',     '-'),
  ('policies',                'clerk',   'O',     '-',     '-',     '-'),
  ('policies',                'owner',   'O',     'O',     'O',     'O'),
  ('pos_door_calls',          'visitor', '-',     '-',     '-',     '-'),
  ('pos_door_calls',          'A',       '-',     '-',     '-',     '-'),
  ('pos_door_calls',          'B',       '-',     '-',     '-',     '-'),
  ('pos_door_calls',          'chat',    '-',     '-',     '-',     '-'),
  ('pos_door_calls',          'clerk',   '-',     '-',     '-',     '-'),
  ('pos_door_calls',          'owner',   '-',     '-',     '-',     '-'),
  ('pos_door_key',            'visitor', '-',     '-',     '-',     '-'),
  ('pos_door_key',            'A',       '-',     '-',     '-',     '-'),
  ('pos_door_key',            'B',       '-',     '-',     '-',     '-'),
  ('pos_door_key',            'chat',    '-',     '-',     '-',     '-'),
  ('pos_door_key',            'clerk',   '-',     '-',     '-',     '-'),
  ('pos_door_key',            'owner',   '-',     '-',     '-',     '-'),
  ('product_alerts',          'visitor', '-',     '-',     '-',     '-'),
  ('product_alerts',          'A',       'A',     '-',     '-',     'A'),
  ('product_alerts',          'B',       'B',     '-',     '-',     'B'),
  ('product_alerts',          'chat',    '-',     '-',     '-',     '-'),
  ('product_alerts',          'clerk',   '-',     '-',     '-',     '-'),
  ('product_alerts',          'owner',   '-',     '-',     '-',     '-'),
  ('product_meta',            'visitor', 'O',     '-',     '-',     '-'),
  ('product_meta',            'A',       'O',     '-',     '-',     '-'),
  ('product_meta',            'B',       'O',     '-',     '-',     '-'),
  ('product_meta',            'chat',    'O',     '-',     '-',     '-'),
  ('product_meta',            'clerk',   'O',     '-',     '-',     '-'),
  ('product_meta',            'owner',   'O',     'O',     'O',     'O'),
  ('product_pulse',           'visitor', 'O',     '-',     '-',     '-'),
  ('product_pulse',           'A',       'O',     '-',     '-',     '-'),
  ('product_pulse',           'B',       'O',     '-',     '-',     '-'),
  ('product_pulse',           'chat',    'O',     '-',     '-',     '-'),
  ('product_pulse',           'clerk',   'O',     '-',     '-',     '-'),
  ('product_pulse',           'owner',   'O',     '-',     '-',     '-'),
  ('product_questions',       'visitor', 'o',     '-',     '-',     '-'),
  ('product_questions',       'A',       'o',     '-',     '-',     '-'),
  ('product_questions',       'B',       'o',     '-',     '-',     '-'),
  ('product_questions',       'chat',    'o',     '-',     '-',     '-'),
  ('product_questions',       'clerk',   'o',     '-',     '-',     '-'),
  ('product_questions',       'owner',   'O',     'O',     'O',     'O'),
  ('rate_events',             'visitor', '-',     '-',     '-',     '-'),
  ('rate_events',             'A',       '-',     '-',     '-',     '-'),
  ('rate_events',             'B',       '-',     '-',     '-',     '-'),
  ('rate_events',             'chat',    '-',     '-',     '-',     '-'),
  ('rate_events',             'clerk',   '-',     '-',     '-',     '-'),
  ('rate_events',             'owner',   '-',     '-',     '-',     '-'),
  ('refunds',                 'visitor', '-',     '-',     '-',     '-'),
  ('refunds',                 'A',       '-',     '-',     '-',     '-'),
  ('refunds',                 'B',       '-',     '-',     '-',     '-'),
  ('refunds',                 'chat',    '-',     '-',     '-',     '-'),
  ('refunds',                 'clerk',   'ABO',   '-',     '-',     '-'),
  ('refunds',                 'owner',   'ABO',   '-',     '-',     '-'),
  ('restore_findings',        'visitor', '-',     '-',     '-',     '-'),
  ('restore_findings',        'A',       '-',     '-',     '-',     '-'),
  ('restore_findings',        'B',       '-',     '-',     '-',     '-'),
  ('restore_findings',        'chat',    '-',     '-',     '-',     '-'),
  ('restore_findings',        'clerk',   '-',     '-',     '-',     '-'),
  ('restore_findings',        'owner',   'AB',    '-',     '-',     '-'),
  ('review_owners',           'visitor', '-',     '-',     '-',     '-'),
  ('review_owners',           'A',       '-',     '-',     '-',     '-'),
  ('review_owners',           'B',       '-',     '-',     '-',     '-'),
  ('review_owners',           'chat',    '-',     '-',     '-',     '-'),
  ('review_owners',           'clerk',   '-',     '-',     '-',     '-'),
  ('review_owners',           'owner',   '-',     '-',     '-',     '-'),
  ('reviews',                 'visitor', 'A',     'O',     '-',     '-'),
  ('reviews',                 'A',       'A',     'O',     '-',     '-'),
  ('reviews',                 'B',       'A',     'O',     '-',     '-'),
  ('reviews',                 'chat',    'A',     'O',     '-',     '-'),
  ('reviews',                 'clerk',   'A',     'O',     '-',     '-'),
  ('reviews',                 'owner',   'ABO',   'ABO',   'ABO',   'ABO'),
  ('rewards_codes',           'visitor', '-',     '-',     '-',     '-'),
  ('rewards_codes',           'A',       '-',     '-',     '-',     '-'),
  ('rewards_codes',           'B',       '-',     '-',     '-',     '-'),
  ('rewards_codes',           'chat',    '-',     '-',     '-',     '-'),
  ('rewards_codes',           'clerk',   '-',     '-',     '-',     '-'),
  ('rewards_codes',           'owner',   '-',     '-',     '-',     '-'),
  ('rewards_holds',           'visitor', '-',     '-',     '-',     '-'),
  ('rewards_holds',           'A',       'A',     '-',     '-',     '-'),
  ('rewards_holds',           'B',       'B',     '-',     '-',     '-'),
  ('rewards_holds',           'chat',    '-',     '-',     '-',     '-'),
  ('rewards_holds',           'clerk',   'AB',    '-',     '-',     '-'),
  ('rewards_holds',           'owner',   'AB',    '-',     '-',     '-'),
  ('rewards_links',           'visitor', '-',     '-',     '-',     '-'),
  ('rewards_links',           'A',       'A',     '-',     '-',     '-'),
  ('rewards_links',           'B',       'B',     '-',     '-',     '-'),
  ('rewards_links',           'chat',    '-',     '-',     '-',     '-'),
  ('rewards_links',           'clerk',   'AB',    '-',     '-',     '-'),
  ('rewards_links',           'owner',   'AB',    '-',     '-',     '-'),
  ('rewards_requests',        'visitor', '-',     '-',     '-',     '-'),
  ('rewards_requests',        'A',       'A',     '-',     '-',     '-'),
  ('rewards_requests',        'B',       'B',     '-',     '-',     '-'),
  ('rewards_requests',        'chat',    '-',     '-',     '-',     '-'),
  ('rewards_requests',        'clerk',   'AB',    '-',     '-',     '-'),
  ('rewards_requests',        'owner',   'AB',    '-',     '-',     '-'),
  ('risk_cases',              'visitor', '-',     '-',     '-',     '-'),
  ('risk_cases',              'A',       '-',     '-',     '-',     '-'),
  ('risk_cases',              'B',       '-',     '-',     '-',     '-'),
  ('risk_cases',              'chat',    '-',     '-',     '-',     '-'),
  ('risk_cases',              'clerk',   '-',     '-',     '-',     '-'),
  ('risk_cases',              'owner',   'ABO',   '-',     '-',     '-'),
  ('schema_migrations',       'visitor', '-',     '-',     '-',     '-'),
  ('schema_migrations',       'A',       '-',     '-',     '-',     '-'),
  ('schema_migrations',       'B',       '-',     '-',     '-',     '-'),
  ('schema_migrations',       'chat',    '-',     '-',     '-',     '-'),
  ('schema_migrations',       'clerk',   '-',     '-',     '-',     '-'),
  ('schema_migrations',       'owner',   '-',     '-',     '-',     '-'),
  ('signup_sends',            'visitor', '-',     '-',     '-',     '-'),
  ('signup_sends',            'A',       '-',     '-',     '-',     '-'),
  ('signup_sends',            'B',       '-',     '-',     '-',     '-'),
  ('signup_sends',            'chat',    '-',     '-',     '-',     '-'),
  ('signup_sends',            'clerk',   '-',     '-',     '-',     '-'),
  ('signup_sends',            'owner',   '-',     '-',     '-',     '-'),
  ('site_content',            'visitor', 'O',     '-',     '-',     '-'),
  ('site_content',            'A',       'O',     '-',     '-',     '-'),
  ('site_content',            'B',       'O',     '-',     '-',     '-'),
  ('site_content',            'chat',    'O',     '-',     '-',     '-'),
  ('site_content',            'clerk',   'O',     '-',     '-',     '-'),
  ('site_content',            'owner',   'O',     'O',     'O',     'O'),
  ('site_daily',              'visitor', '-',     '-',     '-',     '-'),
  ('site_daily',              'A',       '-',     '-',     '-',     '-'),
  ('site_daily',              'B',       '-',     '-',     '-',     '-'),
  ('site_daily',              'chat',    '-',     '-',     '-',     '-'),
  ('site_daily',              'clerk',   '-',     '-',     '-',     '-'),
  ('site_daily',              'owner',   'O',     '-',     '-',     '-'),
  ('site_events',             'visitor', '-',     'AB',    '-',     '-'),
  ('site_events',             'A',       '-',     'AB',    '-',     '-'),
  ('site_events',             'B',       '-',     'AB',    '-',     '-'),
  ('site_events',             'chat',    '-',     'AB',    '-',     '-'),
  ('site_events',             'clerk',   '-',     'AB',    '-',     '-'),
  ('site_events',             'owner',   'AB',    'AB',    '-',     '-'),
  ('site_places',             'visitor', '-',     '-',     '-',     '-'),
  ('site_places',             'A',       '-',     '-',     '-',     '-'),
  ('site_places',             'B',       '-',     '-',     '-',     '-'),
  ('site_places',             'chat',    '-',     '-',     '-',     '-'),
  ('site_places',             'clerk',   '-',     '-',     '-',     '-'),
  ('site_places',             'owner',   '-',     '-',     '-',     '-'),
  ('site_presence',           'visitor', '-',     '-',     '-',     '-'),
  ('site_presence',           'A',       '-',     '-',     '-',     '-'),
  ('site_presence',           'B',       '-',     '-',     '-',     '-'),
  ('site_presence',           'chat',    '-',     '-',     '-',     '-'),
  ('site_presence',           'clerk',   '-',     '-',     '-',     '-'),
  ('site_presence',           'owner',   'AB',    '-',     '-',     '-'),
  ('site_settings',           'visitor', 'O',     '-',     '-',     '-'),
  ('site_settings',           'A',       'O',     '-',     '-',     '-'),
  ('site_settings',           'B',       'O',     '-',     '-',     '-'),
  ('site_settings',           'chat',    'O',     '-',     '-',     '-'),
  ('site_settings',           'clerk',   'O',     '-',     '-',     '-'),
  ('site_settings',           'owner',   'O',     'O',     'O',     'O'),
  ('site_settings_private',   'visitor', '-',     '-',     '-',     '-'),
  ('site_settings_private',   'A',       '-',     '-',     '-',     '-'),
  ('site_settings_private',   'B',       '-',     '-',     '-',     '-'),
  ('site_settings_private',   'chat',    '-',     '-',     '-',     '-'),
  ('site_settings_private',   'clerk',   '-',     '-',     '-',     '-'),
  ('site_settings_private',   'owner',   'o',     'o',     'o',     'o'),
  ('site_visitor_days',       'visitor', '-',     '-',     '-',     '-'),
  ('site_visitor_days',       'A',       '-',     '-',     '-',     '-'),
  ('site_visitor_days',       'B',       '-',     '-',     '-',     '-'),
  ('site_visitor_days',       'chat',    '-',     '-',     '-',     '-'),
  ('site_visitor_days',       'clerk',   '-',     '-',     '-',     '-'),
  ('site_visitor_days',       'owner',   'AB',    '-',     '-',     '-'),
  ('sold_out_since',          'visitor', '-',     '-',     '-',     '-'),
  ('sold_out_since',          'A',       '-',     '-',     '-',     '-'),
  ('sold_out_since',          'B',       '-',     '-',     '-',     '-'),
  ('sold_out_since',          'chat',    '-',     '-',     '-',     '-'),
  ('sold_out_since',          'clerk',   '-',     '-',     '-',     '-'),
  ('sold_out_since',          'owner',   '-',     '-',     '-',     '-'),
  ('staff_security',          'visitor', '-',     '-',     '-',     '-'),
  ('staff_security',          'A',       '-',     '-',     '-',     '-'),
  ('staff_security',          'B',       '-',     '-',     '-',     '-'),
  ('staff_security',          'chat',    'O',     '-',     '-',     '-'),
  ('staff_security',          'clerk',   'O',     '-',     '-',     '-'),
  ('staff_security',          'owner',   'O',     '-',     '-',     '-'),
  ('staff_signins',           'visitor', '-',     '-',     '-',     '-'),
  ('staff_signins',           'A',       '-',     '-',     '-',     '-'),
  ('staff_signins',           'B',       '-',     '-',     '-',     '-'),
  ('staff_signins',           'chat',    '-',     '-',     '-',     '-'),
  ('staff_signins',           'clerk',   '-',     '-',     '-',     '-'),
  ('staff_signins',           'owner',   'SO',    '-',     '-',     '-'),
  ('storage.objects',         'visitor', 'O',     '-',     '-',     '-'),
  ('storage.objects',         'A',       'O',     '-',     '-',     '-'),
  ('storage.objects',         'B',       'O',     '-',     '-',     '-'),
  ('storage.objects',         'chat',    'ABO',   'AB',    'AB',    '-'),
  ('storage.objects',         'clerk',   'O',     '-',     '-',     '-'),
  ('storage.objects',         'owner',   'ABO',   'ABO',   'ABO',   'ABO'),
  ('subscribers',             'visitor', '-',     '-',     '-',     '-'),
  ('subscribers',             'A',       '-',     '-',     '-',     '-'),
  ('subscribers',             'B',       '-',     '-',     '-',     '-'),
  ('subscribers',             'chat',    '-',     '-',     '-',     '-'),
  ('subscribers',             'clerk',   '-',     '-',     '-',     '-'),
  ('subscribers',             'owner',   'ABO',   'ABO',   'ABO',   'ABO');
select pg_temp.pp_check(count(*) = 0, 'every table is in the reviewed table' ||
         coalesce(' — not: ' || string_agg(distinct name, ', '), ''))
  from pg_temp.pp_t t where not exists (select 1 from pg_temp.pp_expected e where e.name = t.name);
select pg_temp.pp_check(false, 'reviewed table: ' || g.name || ', ' || g.who || ', ' || g.way || ': expected ' || g.want || ', got ' || g.got)
  from (select c.name, c.who, c.way, c.got,
               case c.way when 'read' then e.r when 'add' then e.a when 'change' then e.c else e.d end as want
          from pg_temp.pp_cell c join pg_temp.pp_expected e on e.name = c.name and e.who = c.who) g
 where regexp_replace(g.want, '[Oo]', 'O') <> regexp_replace(g.got, '[Oo]', 'O');
select pg_temp.pp_check(true, 'reviewed table: ' || count(*) || ' lines, every one as expected')
  from pg_temp.pp_expected
 where not exists (select 1 from pg_temp.pp_checks where what like 'reviewed table: %expected %, got %');

-- After a reviewed change: psql -v pp_golden=1 prints the table below as it
-- now is, ready to paste in place of the old one.
\if :{?pp_golden}
select format('  (%-26s %-10s %-8s %-8s %-8s %s)%s',
              quote_literal(name) || ',', quote_literal(who) || ',',
              quote_literal(max(got) filter (where way = 'read')) || ',',
              quote_literal(max(got) filter (where way = 'add')) || ',',
              quote_literal(max(got) filter (where way = 'change')) || ',',
              quote_literal(max(got) filter (where way = 'remove')),
              case when row_number() over (order by name desc, position(who in 'visitor A B chat clerk owner') desc) = 1
                   then ';' else ',' end)
  from pg_temp.pp_cell group by name, who
 order by name, position(who in 'visitor A B chat clerk owner');
\endif

\if :{?pp_show}
select rpad(name, 24) || rpad(who, 9) || 'read ' || rpad(max(got) filter (where way = 'read'), 7)
       || 'add ' || rpad(max(got) filter (where way = 'add'), 7)
       || 'change ' || rpad(max(got) filter (where way = 'change'), 7)
       || 'remove ' || max(got) filter (where way = 'remove')
  from pg_temp.pp_cell group by name, who
 order by name, position(who in 'visitor A B chat clerk owner');
select 'note: ' || t.name || ' ' || n.who || ' ' || n.way || ' ' || n.note from pg_temp.pp_note n join pg_temp.pp_t t using (tbl) order by 1;
select 'fn: ' || fn::text || ' ' || who || ' ' || outcome from (
  select distinct on (fn, who) fn, who, outcome from pg_temp.pp_fn order by fn, who, outcome) s order by 1;
\endif

select case when ok then '  ✓ ' else '  ✗ ' end || what from pg_temp.pp_checks order by n;
select case when count(*) filter (where not ok) = 0
            then '  privacy proof: all ' || count(*) || ' checks passed'
            else '  ✗ ' || count(*) filter (where not ok) || ' of ' || count(*) || ' checks FAILED' end
  from pg_temp.pp_checks;
