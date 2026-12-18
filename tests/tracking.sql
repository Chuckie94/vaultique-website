-- ===========================================================================
-- AN ORDER'S TRACKING HISTORY, THE DATABASE SIDE, CHECKED (website build 103)
--
-- Load, in this order, into an empty database (tools/sql-tests.sh, chain
-- "tracking"): tests/pos-orders-fixture.sql, supabase-setup.sql,
-- supabase-payments.sql, tests/pos-orders-admins.sql, supabase-rewards.sql,
-- supabase-pos-orders.sql, supabase-payment-history.sql,
-- tests/order-progress-fixture.sql, supabase-order-progress.sql,
-- supabase-delivery.sql, tests/tracking-fixture.sql, then
-- supabase-tracking.sql twice (it is safe to run again), then this file.
--
-- Each entry is kept as written; staff with Orders ticked add them, and the
-- two that move an order on do it as the till's own buttons do; the till's
-- and older pages' writes are copied in once; a problem holds the day the
-- order would be marked delivered by itself; the customer sees their own
-- order's history only, never who in the team wrote it.
-- ===========================================================================
set client_min_messages = warning;
create table checks (n serial, ok boolean, what text);
grant insert, select on checks to anon, authenticated, service_role;
grant usage on sequence checks_n_seq to anon, authenticated, service_role;
create or replace function chk(p_ok boolean, p_what text) returns void
language plpgsql security definer as $$
begin insert into checks (ok, what) values (coalesce(p_ok, false), p_what); end $$;
grant execute on function chk(boolean, text) to public;
create or replace function err(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return ''; exception when others then return sqlerrm; end $$;
grant execute on function err(text) to public;

update public.pos_door_key set fingerprint = sha256(convert_to('k508-0123456789abcdef0123456789abcdef', 'UTF8'));
create or replace function k() returns text language sql immutable as $$ select 'k508-0123456789abcdef0123456789abcdef' $$;
grant execute on function k() to public;
create or replace function who(p uuid) returns void language plpgsql security definer as $$
begin delete from auth.whoami; if p is not null then insert into auth.whoami values (p); end if; end $$;
grant execute on function who(uuid) to public;
create or replace function ord(p_ref text) returns public.orders language sql security definer as $$
  select * from public.orders where ref = p_ref $$;
grant execute on function ord(text) to public;
create or replace function oid_of(p_ref text) returns uuid language sql security definer as $$
  select id from public.orders where ref = p_ref $$;
grant execute on function oid_of(text) to public;
-- The history of an order, as the database holds it (for the checks).
create or replace function evs(p_ref text) returns setof public.order_tracking language sql security definer as $$
  select t.* from public.order_tracking t join public.orders o on o.id = t.order_id where o.ref = p_ref
   order by t.happened_at, t.recorded_at, t.id $$;
grant execute on function evs(text) to public;
create or replace function nev(p_ref text) returns bigint language sql security definer as $$
  select count(*) from evs(p_ref) $$;
grant execute on function nev(text) to public;
-- A staff entry (as whoever is signed in), its answer.
create or replace function ent(p_ref text, p_kind text, p_note text default null, p_at timestamptz default null,
                               p_ship integer default 1, p_courier text default null, p_tracking text default null,
                               p_url text default null, p_corrects uuid default null, p_key text default null)
returns jsonb language sql as $$
  select public.order_tracking_admin(oid_of(p_ref), p_kind, p_note, p_at, p_ship, p_courier, p_tracking, p_url,
                                     p_corrects, p_key) $$;
grant execute on function ent(text, text, text, timestamptz, integer, text, text, text, uuid, text) to public;

-- 1) THE FILE, RUN TWICE --------------------------------------------------------------------
select chk(to_regclass('public.order_tracking') is not null
       and (select count(*) from pg_trigger where tgname in ('order_tracking_kept_t', 'order_tracking_new_t',
              'order_tracking_after_t', 'orders_tracking_guard_t', 'orders_tracking_mirror_t') and not tgisinternal) = 5
       and exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'orders' and column_name = 'tracking_hold_at'),
       'run twice: the history, the hold on the order, and five triggers, once each');
select chk((select count(*) from evs('VB-TRK00') where source = 'earlier') = 3
       and (select count(*) from evs('VB-TRK00') where kind = 'courier' and courier = 'Zampost' and tracking = 'ZP 100/1'
              and tracking_url = 'https://track.zampost.example/?n=ZP100-1') = 1
       and (select string_agg(note, ' | ' order by happened_at) from evs('VB-TRK00') where kind = 'update')
           = 'Left the shop this morning | In Kabwe tonight',
       'an order''s courier and short updates from before: kept once, marked "kept before this history began", run twice');
select chk((select array_agg(happened_at order by happened_at) from evs('VB-TRK00') where kind = 'update')
           = (select array_agg((e ->> 'at')::timestamptz order by (e ->> 'at')::timestamptz)
                from jsonb_array_elements((select ord('VB-TRK00')).ship_updates) e),
       'each kept with the moment its update was written');
select chk(jsonb_array_length((select ord('VB-TRK00')).ship_updates) = 2 and (select ord('VB-TRK00')).ship_courier = 'Zampost'
       and (select ord('VB-TRK00')).tracking_hold_at is null and (select ord('VB-TRK00')).status = 'confirmed',
       'and the order itself left exactly as it was');
select chk((select count(*) from public.order_tracking t join public.orders o on o.id = t.order_id
             where o.ref in ('VB-PRE01', 'VB-PRE02')) = 0,
       'orders without a courier or updates: nothing made up for them');

-- 2) THE ORDERS -------------------------------------------------------------------------------
set role service_role;
insert into public.orders (id, ref, customer_id, name, phone, email, address, total, currency, status, fulfilment, created_at)
values ('eeeeeeee-0000-0000-0000-000000000011', 'VB-TRK01', '22222222-2222-2222-2222-222222222222', 'Test Buyer', '0970000001',
        'buyer@shop.test', 'Plot 9, Lusaka', 2000, 'ZMW', 'pending', 'delivery', now() - interval '1 day'),
       ('eeeeeeee-0000-0000-0000-000000000012', 'VB-TRK02', '22222222-2222-2222-2222-222222222222', 'Test Buyer', '0970000001',
        'buyer@shop.test', 'Plot 9, Lusaka', 800, 'ZMW', 'pending', 'delivery', now() - interval '1 day'),
       ('eeeeeeee-0000-0000-0000-000000000013', 'VB-TRK03', '22222222-2222-2222-2222-222222222222', 'Test Buyer', '0970000001',
        'buyer@shop.test', null, 900, 'ZMW', 'pending', 'collection', now() - interval '1 day'),
       ('eeeeeeee-0000-0000-0000-000000000014', 'VB-TRK04', '22222222-2222-2222-2222-222222222222', 'Test Buyer', '0970000001',
        'buyer@shop.test', 'Plot 9, Lusaka', 300, 'ZMW', 'pending', 'delivery', now() - interval '1 day'),
       ('eeeeeeee-0000-0000-0000-000000000015', 'VB-TRK05', '22222222-2222-2222-2222-222222222222', 'Test Buyer', '0970000001',
        'buyer@shop.test', 'Plot 9, Lusaka', 300, 'ZMW', 'cancelled', 'delivery', now() - interval '1 day'),
       ('eeeeeeee-0000-0000-0000-000000000016', 'VB-TRK06', '22222222-2222-2222-2222-222222222222', 'Test Buyer', '0970000001',
        'buyer@shop.test', 'Plot 9, Lusaka', 300, 'ZMW', 'pending', 'delivery', now() - interval '1 day'),
       ('eeeeeeee-0000-0000-0000-000000000017', 'VB-TRK07', '33333333-3333-3333-3333-333333333333', 'Other Buyer', '0970000003',
        'other@shop.test', 'Plot 3, Kitwe', 500, 'ZMW', 'pending', 'delivery', now() - interval '1 day'),
       ('eeeeeeee-0000-0000-0000-000000000018', 'VB-TRK08', '22222222-2222-2222-2222-222222222222', 'Test Buyer', '0970000001',
        'buyer@shop.test', 'Plot 9, Lusaka', 650, 'ZMW', 'pending', 'delivery', now() - interval '9 days'),
       ('eeeeeeee-0000-0000-0000-000000000019', 'VB-TRK09', '22222222-2222-2222-2222-222222222222', 'Test Buyer', '0970000001',
        'buyer@shop.test', 'Plot 9, Lusaka', 650, 'ZMW', 'pending', 'delivery', now() - interval '9 days');
-- Rung up at the till and still to go (Preparing): all but VB-TRK02 (confirmed
-- by hand, never rung up), VB-TRK04 (still pending), VB-TRK05 (cancelled).
update public.orders set pos_sale_id = 'S-' || ref, pos_receipt_no = 'R-' || ref, pos_completed_at = now() - interval '1 day',
       status = 'confirmed'
 where ref in ('VB-TRK01', 'VB-TRK03', 'VB-TRK07', 'VB-TRK08', 'VB-TRK09');
update public.orders set status = 'confirmed' where ref = 'VB-TRK02';
update public.orders set pos_sale_id = 'S-VB-TRK06', pos_completed_at = now() - interval '1 day', status = 'completed'
 where ref = 'VB-TRK06';
reset role;

-- 3) WHO MAY READ IT, AND WRITE IT --------------------------------------------------------------
select who(null);
set role anon;
select chk(err('select count(*) from public.order_tracking') like '%permission denied%',
       'a visitor cannot read the history at all');
select chk(err($q$insert into public.order_tracking (order_id, kind, note, source) values ('eeeeeeee-0000-0000-0000-000000000001', 'update', 'x', 'staff')$q$)
             like '%permission denied%',
       'nor write it');
reset role;
select who('22222222-2222-2222-2222-222222222222');
set role authenticated;
select chk((select count(*) from public.order_tracking) = 0,
       'a customer reading the table sees nothing, not even their own order''s (they read it through their account)');
select chk(err($q$insert into public.order_tracking (order_id, kind, note, source) values ('eeeeeeee-0000-0000-0000-000000000001', 'update', 'x', 'staff')$q$)
             like '%permission denied%',
       'a customer cannot write it');
reset role;
select who('55555555-5555-5555-5555-555555555555');
set role authenticated;
select chk((select count(*) from public.order_tracking) = 0, 'staff on the chat desk alone see nothing of it');
reset role;
select who('44444444-4444-4444-4444-444444444444');
set role authenticated;
select chk((select count(*) from public.order_tracking) = 3, 'staff with Orders ticked read it');
select chk(err($q$insert into public.order_tracking (order_id, kind, note, source) values ('eeeeeeee-0000-0000-0000-000000000001', 'update', 'x', 'staff')$q$)
             like '%permission denied%'
       and err($q$update public.order_tracking set note = 'changed'$q$) like '%permission denied%'
       and err($q$delete from public.order_tracking$q$) like '%permission denied%',
       'but write it only through Admin > Orders'' function: not into the table, never a change, never a removal');
reset role;
select who('11111111-1111-1111-1111-111111111111');
set role authenticated;
select chk((select count(*) from public.order_tracking) = 3, 'the owner reads it');
reset role;
select who(null);

-- 4) KEPT AS IT WAS WRITTEN ------------------------------------------------------------------------
set role service_role;
select chk(err($q$insert into public.order_tracking (order_id, kind, note, source, source_id, recorded_at)
                  values ('eeeeeeee-0000-0000-0000-000000000001', 'update', 'From the website''s server', 'website', 'srv-0001',
                          now() - interval '3 days')$q$) = '',
       'the website''s own server (the service key) adds an entry');
reset role;
select chk((select recorded_at from evs('VB-TRK00') where source_id = 'srv-0001') > now() - interval '1 minute',
       'recorded now, whatever the entry said');
set role service_role;
select chk(err($q$insert into public.order_tracking (order_id, kind, note, source, source_id)
                  values ('eeeeeeee-0000-0000-0000-000000000001', 'update', 'The same again', 'website', 'srv-0001')$q$)
             like '%order_tracking_once%',
       'the same id from the same place again: refused, kept once');
select chk(err($q$update public.order_tracking set note = 'Rewritten'$q$) like '%permission denied%'
       and err($q$delete from public.order_tracking$q$) like '%permission denied%',
       'nor may the website''s server change or remove an entry');
select chk(err($q$insert into public.order_tracking (order_id, kind, source, source_id)
                  values ('eeeeeeee-0000-0000-0000-000000000001', 'delivered', 'courier', null)$q$) like '%order_tracking_shape%'
       and err($q$insert into public.order_tracking (order_id, kind, source)
                  values ('eeeeeeee-0000-0000-0000-000000000001', 'problem', 'website')$q$) like '%order_tracking_shape%'
       and err($q$insert into public.order_tracking (order_id, kind, source, tracking_url)
                  values ('eeeeeeee-0000-0000-0000-000000000001', 'courier', 'website', 'http://not.safe/x')$q$) like '%order_tracking_shape%'
       and err($q$insert into public.order_tracking (order_id, kind, source, note)
                  values ('eeeeeeee-0000-0000-0000-000000000001', 'update', 'website', 'two
lines')$q$) like '%order_tracking_shape%',
       'a courier''s step without its own id, a problem without words, a link that is not https, two lines: each refused');
reset role;
-- Even with the right to change the table, the history refuses.
create role trk_tester nologin bypassrls;
grant select, update, delete on public.order_tracking to trk_tester;
grant select on public.orders to trk_tester;
set role trk_tester;
select chk(err($q$update public.order_tracking set note = 'Rewritten'$q$) like '%kept as it was written%'
       and err($q$delete from public.order_tracking where source_id = 'srv-0001'$q$) like '%kept as it was written%',
       'and a role that may change the table is refused too: kept as it was written');
reset role;
drop owned by trk_tester;
drop role trk_tester;
select chk((select count(*) from evs('VB-TRK00')) = 4, 'every entry still there');

-- 5) STAFF ENTRIES, AND WHO MAY ------------------------------------------------------------------------
select who(null);
set role anon;
select chk(err($q$select ent('VB-TRK01', 'update', 'Hello')$q$) like '%permission denied%',
       'nobody signed in cannot even ask');
reset role;
select who('22222222-2222-2222-2222-222222222222');
set role authenticated;
select chk((ent('VB-TRK01', 'update', 'Mine now')) ->> 'why' = 'not_allowed', 'a customer: not allowed');
reset role;
select who('55555555-5555-5555-5555-555555555555');
set role authenticated;
select chk((ent('VB-TRK01', 'update', 'Chat desk')) ->> 'why' = 'not_allowed', 'staff without Orders ticked: not allowed');
reset role;
select who('44444444-4444-4444-4444-444444444444');
set role authenticated;
select chk((ent('VB-TRK01', 'teleported')) ->> 'why' = 'unreadable'
       and (ent('VB-TRK01', 'update', 'x', p_key => 'bad key!')) ->> 'why' = 'unreadable'
       and (public.order_tracking_admin('eeeeeeee-0000-0000-0000-0000000000ff', 'update', 'x')) ->> 'why' = 'not_found',
       'a step that is not one, a page id that is not one, an order that is not there: each refused and named');
select chk((ent('VB-TRK03', 'dispatched')) ->> 'why' = 'not_delivery'
       and (ent('VB-TRK04', 'update', 'x')) ->> 'why' = 'not_confirmed'
       and (ent('VB-TRK05', 'update', 'x')) ->> 'why' = 'cancelled'
       and (ent('VB-TRK06', 'update', 'x')) ->> 'why' = 'handed_over',
       'a collection order (never courier steps), one not confirmed, one cancelled, one handed over at the counter: each refused');
select chk((ent('VB-TRK01', 'at_hub')) ->> 'why' = 'not_on_its_way'
       and (ent('VB-TRK01', 'delivered')) ->> 'why' = 'not_on_its_way'
       and (ent('VB-TRK01', 'problem', 'x')) ->> 'why' = 'not_on_its_way',
       'a courier''s step on an order not yet on its way: "record Dispatched first"');
select chk((ent('VB-TRK01', 'courier', p_ship => 2, p_courier => 'DHL', p_tracking => 'DH 1')) ->> 'why' = 'not_on_its_way'
       and (ent('VB-TRK01', 'dispatched', p_ship => 2)) ->> 'why' = 'not_on_its_way',
       'a second parcel before the order is on its way: "record Dispatched first" too');
select chk((ent('VB-TRK02', 'dispatched')) ->> 'why' = 'not_rung_up',
       'Dispatched on an order confirmed but never rung up at the till: not yet, as at the till');
select chk((ent('VB-TRK01', 'problem')) ->> 'why' = 'note_needed'
       and (ent('VB-TRK01', 'update', '   ')) ->> 'why' = 'note_needed'
       and (ent('VB-TRK01', 'update', repeat('x', 201))) ->> 'why' = 'too_long'
       and (ent('VB-TRK01', 'update', 'x', now() + interval '1 hour')) ->> 'why' = 'later_than_now'
       and (ent('VB-TRK01', 'update', 'x', now() - interval '3 days')) ->> 'why' = 'before_the_order',
       'a problem without words, empty words, too many, later than now, before the order was placed: each refused');
select chk(nev('VB-TRK01') = 0, 'and nothing kept for any of them');
reset role;

-- 6) DISPATCHED: ON ITS WAY, AS THE TILL'S BUTTON MAKES IT ---------------------------------------------
select who('44444444-4444-4444-4444-444444444444');
set role authenticated;
select chk((ent('VB-TRK01', 'dispatched', 'Sent with Yango, arrives this afternoon', p_key => 'page-key-0001')) ->> 'moved' = 'dispatched',
       'staff record Dispatched on an order that is Preparing: it moves On its way');
reset role;
select chk((select ord('VB-TRK01')).status = 'dispatched'
       and (select ord('VB-TRK01')).dispatched_at > now() - interval '1 minute'
       and (select ord('VB-TRK01')).auto_deliver_at between (select ord('VB-TRK01')).dispatched_at + interval '7 days' - interval '1 second'
                                                       and (select ord('VB-TRK01')).dispatched_at + interval '7 days' + interval '1 second'
       and (select ord('VB-TRK01')).extend_days = 3 and (select ord('VB-TRK01')).extend_max = 2
       and (select ord('VB-TRK01')).extend_used = 0 and (select ord('VB-TRK01')).remind_days = 2
       and (select ord('VB-TRK01')).dispatch_mailed_at is null
       and (select ord('VB-TRK01')).progress_token ~ '^[0-9a-f]{32,64}$'
       and (select ord('VB-TRK01')).ship_note = 'Sent with Yango, arrives this afternoon',
       'with the till''s usual days (7; two extensions of 3; a reminder 2 days before), the shop''s note, the private link, and the email still to go');
select chk((select count(*) from evs('VB-TRK01') where kind = 'dispatched' and source = 'staff' and source_id = 'page-key-0001'
              and staff_id = '44444444-4444-4444-4444-444444444444' and staff_name = 'Chanda Clerk') = 1,
       'kept as the clerk''s, with their name and the page''s id for it');
select chk(jsonb_array_length((select ord('VB-TRK01')).ship_updates) = 1
       and (select ord('VB-TRK01')).ship_updates -> 0 ->> 'text' = 'Handed to the courier: Sent with Yango, arrives this afternoon'
       and (select ord('VB-TRK01')).ship_updates -> 0 ->> 'ev' = (select id::text from evs('VB-TRK01') where kind = 'dispatched'),
       'and a line in the order''s updates for the till and older pages, naming the entry it copies');
select who('44444444-4444-4444-4444-444444444444');
set role authenticated;
select chk((ent('VB-TRK01', 'dispatched', 'Sent with Yango, arrives this afternoon', p_key => 'page-key-0001')) ->> 'again' = 'true',
       'pressed twice: the same entry, kept once');
reset role;
select chk(nev('VB-TRK01') = 1 and jsonb_array_length((select ord('VB-TRK01')).ship_updates) = 1, 'one entry, one line');

-- 7) THE COURIER ------------------------------------------------------------------------------------------
select who('44444444-4444-4444-4444-444444444444');
set role authenticated;
select chk((ent('VB-TRK01', 'courier', p_courier => repeat('c', 61))) ->> 'why' = 'too_long'
       and (ent('VB-TRK01', 'courier', p_tracking => 'YG<12>')) ->> 'why' = 'bad_tracking'
       and (ent('VB-TRK01', 'courier', p_url => 'http://yango.example/t/1')) ->> 'why' = 'bad_link'
       and (ent('VB-TRK01', 'courier', p_url => 'javascript:alert(1)')) ->> 'why' = 'bad_link',
       'a courier''s name too long, a tracking number with odd signs, a link that is not https: each refused');
select chk((ent('VB-TRK01', 'courier', null, p_courier => 'Yango', p_tracking => 'YG-5521',
            p_url => 'https://yango.example/track/YG-5521', p_key => 'page-key-0002')) ->> 'ok' = 'true',
       'the courier, tracking number and link recorded');
reset role;
select chk((select ord('VB-TRK01')).ship_courier = 'Yango' and (select ord('VB-TRK01')).ship_tracking = 'YG-5521'
       and (select ord('VB-TRK01')).ship_tracking_url = 'https://yango.example/track/YG-5521'
       and (select ord('VB-TRK01')).ship_set_at > now() - interval '1 minute',
       'on the order too, for the till and the emails (the 15-minute check tells the customer of the change)');
select chk((select count(*) from evs('VB-TRK01') where kind = 'courier') = 1,
       'kept once: what the entry wrote on the order is not copied back in');
select who('44444444-4444-4444-4444-444444444444');
set role authenticated;
select chk((ent('VB-TRK01', 'courier', p_courier => 'Yango', p_tracking => 'YG-5521',
            p_url => 'https://yango.example/track/YG-5521')) ->> 'again' = 'true',
       'the same courier details again: nothing new');
select chk((ent('VB-TRK01', 'courier', null, p_courier => 'Yango', p_tracking => 'YG-5521',
            p_url => 'https://yango.example/track/YG-5521', p_key => 'page-key-0002')) -> 'event' ->> 'id'
           = (select id::text from evs('VB-TRK01') where source_id = 'page-key-0002'),
       'pressed twice (the same page id): the answer is the entry kept the first time');
select chk((ent('VB-TRK07', 'update', 'Somebody else''s', p_key => 'page-key-0002')) ->> 'why' = 'unreadable'
       and (ent('VB-TRK07', 'update', 'Somebody else''s', p_key => 'page-key-0002')) -> 'event' is null,
       'the same page id on another order: refused, and nothing of the first order''s entry in the answer');
reset role;
select chk((select count(*) from evs('VB-TRK01') where kind = 'courier') = 1 and nev('VB-TRK07') = 0, 'and nothing kept');

-- 8) A PROBLEM HOLDS THE DAY; THE NEXT STEP LIFTS IT -----------------------------------------------------------
select who('44444444-4444-4444-4444-444444444444');
set role authenticated;
select chk((ent('VB-TRK01', 'at_hub', 'Lusaka depot')) ->> 'ok' = 'true', 'at the hub');
select chk((ent('VB-TRK01', 'problem', 'The address could not be found')) ->> 'ok' = 'true', 'a problem, in the clerk''s words');
reset role;
select chk((select ord('VB-TRK01')).tracking_hold_at is not null, 'the order is held: a parcel''s newest step is a problem');
-- The 15-minute check: the day has passed. Asked of the database exactly as
-- netlify/functions/order-progress.js asks it (the service key).
update public.orders set auto_deliver_at = now() - interval '1 minute' where ref = 'VB-TRK01';
set role service_role;
update public.orders set status = 'delivered', delivered_at = now(), delivered_by = 'auto', updated_at = now()
 where ref = 'VB-TRK01' and status = 'dispatched' and delivered_at is null and auto_deliver_at <= now();
reset role;
select chk((select ord('VB-TRK01')).status = 'dispatched' and (select ord('VB-TRK01')).delivered_at is null,
       'while held, the 15-minute check does not mark it delivered by itself');
set role service_role;
select chk(err($q$update public.orders set tracking_hold_at = null where ref = 'VB-TRK01'$q$) like '%kept by its history only%',
       'and the website''s server cannot lift the hold by hand');
reset role;
select who('44444444-4444-4444-4444-444444444444');
set role authenticated;
select chk(err($q$update public.orders set tracking_hold_at = null where ref = 'VB-TRK01'$q$) like '%kept by its history only%',
       'nor can staff writing the orders table');
select chk((ent('VB-TRK01', 'out_for_delivery', 'With the rider again')) ->> 'ok' = 'true', 'out for delivery again');
reset role;
select chk((select ord('VB-TRK01')).tracking_hold_at is null
       and (select ord('VB-TRK01')).auto_deliver_at >= now() + interval '3 days' - interval '1 minute',
       'the hold lifts; the day had passed, so the customer has the shop''s 3 extra days from now');
select who('44444444-4444-4444-4444-444444444444');
set role authenticated;
select chk((ent('VB-TRK01', 'attempt_failed')) ->> 'ok' = 'true', 'the courier could not deliver it this time');
reset role;
select chk((select ord('VB-TRK01')).tracking_hold_at is not null, 'held again');

-- 9) CORRECTIONS ---------------------------------------------------------------------------------------------------
select who('44444444-4444-4444-4444-444444444444');
set role authenticated;
select chk((ent('VB-TRK01', 'correction', null, p_corrects => (select id from evs('VB-TRK01') where kind = 'attempt_failed'))) ->> 'why' = 'note_needed'
       and (ent('VB-TRK01', 'correction', 'x', p_corrects => (select id from evs('VB-TRK00') where kind = 'courier'))) ->> 'why' = 'no_entry'
       and (ent('VB-TRK01', 'correction', 'x', p_corrects => 'eeeeeeee-0000-0000-0000-0000000000ff')) ->> 'why' = 'no_entry'
       and (ent('VB-TRK01', 'correction', 'x')) ->> 'why' = 'unreadable',
       'a correction without words, of another order''s entry, of one not there, of none: each refused');
select chk((ent('VB-TRK01', 'correction', 'Entered by mistake: the rider has not tried yet',
            p_corrects => (select id from evs('VB-TRK01') where kind = 'attempt_failed'))) ->> 'ok' = 'true',
       'a correction, naming the entry it puts right');
select chk((ent('VB-TRK01', 'correction', 'x', p_corrects => (select id from evs('VB-TRK01') where kind = 'correction'))) ->> 'why'
             = 'not_correctable',
       'a correction is put right by recording the step again, not by correcting the correction');
reset role;
select chk((select count(*) from evs('VB-TRK01') where kind = 'attempt_failed') = 1
       and (select ord('VB-TRK01')).tracking_hold_at is null,
       'the entry put right stays in the history; it no longer counts: the hold lifts');
select chk((select ord('VB-TRK01')).ship_updates -> -1 ->> 'text' = 'Correction: Entered by mistake: the rider has not tried yet',
       'and the till and older pages see the correction too');

-- 10) PARCELS, AND DELIVERED --------------------------------------------------------------------------------------
select who('44444444-4444-4444-4444-444444444444');
set role authenticated;
select chk((ent('VB-TRK01', 'dispatched', p_ship => 3)) ->> 'why' = 'bad_shipment'
       and (ent('VB-TRK01', 'dispatched', p_ship => 0)) ->> 'why' = 'bad_shipment',
       'parcel 3 before parcel 2, or parcel 0: refused');
select chk((ent('VB-TRK01', 'courier', p_ship => 2)) ->> 'why' = 'nothing',
       'a second parcel with no courier details at all: nothing to keep');
select chk((ent('VB-TRK01', 'courier', p_ship => 2, p_courier => 'DHL', p_tracking => 'DH 7781')) ->> 'ok' = 'true'
       and (ent('VB-TRK01', 'dispatched', 'The belt that was missing', now() - interval '2 hours', p_ship => 2)) ->> 'moved' is null,
       'a second parcel: its own courier, and dispatched (the order is already on its way)');
reset role;
select chk((select ord('VB-TRK01')).ship_courier = 'Yango' and (select ord('VB-TRK01')).ship_tracking = 'YG-5521',
       'the order''s own courier stays the first parcel''s');
select chk((select ord('VB-TRK01')).ship_updates @> '[{"text": "Parcel 2: DHL · DH 7781"}]'::jsonb
       and (select ord('VB-TRK01')).ship_updates @> '[{"text": "Parcel 2: Handed to the courier: The belt that was missing"}]'::jsonb,
       'the till and older pages read the second parcel in the updates');
select who('44444444-4444-4444-4444-444444444444');
set role authenticated;
select chk((ent('VB-TRK01', 'delivered')) ->> 'stays' = 'other_parcels',
       'parcel 1 delivered while parcel 2 is still on its way: the order stays On its way');
reset role;
select chk((select ord('VB-TRK01')).status = 'dispatched', 'still on its way');
select who('44444444-4444-4444-4444-444444444444');
set role authenticated;
select chk((ent('VB-TRK01', 'delivered', 'Signed for by Mary', now() - interval '20 minutes', p_ship => 2)) ->> 'moved' = 'delivered',
       'parcel 2 delivered too: the order is marked delivered by the shop, as the till''s Delivered does');
reset role;
select chk((select ord('VB-TRK01')).status = 'delivered' and (select ord('VB-TRK01')).delivered_by = 'shop'
       and (select ord('VB-TRK01')).delivered_at between now() - interval '21 minutes' and now() - interval '19 minutes'
       and (select ord('VB-TRK01')).delivered_mailed_at is null,
       'delivered when the courier delivered it, by the shop, and the email still to go');
select chk((select count(*) from evs('VB-TRK01') where kind = 'delivered') = 2,
       'the courier''s two deliveries stay their own records, beside the order''s');
select who('44444444-4444-4444-4444-444444444444');
set role authenticated;
select chk((ent('VB-TRK01', 'problem', 'The strap arrived torn')) ->> 'ok' = 'true',
       'a problem after delivery is still recorded');
reset role;
select chk((select ord('VB-TRK01')).status = 'delivered', 'and the order stays delivered');
-- 20 lines on the order at the most.
select who('44444444-4444-4444-4444-444444444444');
set role authenticated;
select count(*) from (select ent('VB-TRK01', 'update', 'Note ' || g) from generate_series(1, 25) g) x;
reset role;
select chk(jsonb_array_length((select ord('VB-TRK01')).ship_updates) = 20
       and (select ord('VB-TRK01')).ship_updates -> -1 ->> 'text' = 'Note 25',
       'the order keeps the newest 20 lines; the history keeps every entry');
select chk(nev('VB-TRK01') >= 37, 'every entry kept: ' || nev('VB-TRK01'));

-- 11) THE TILL'S DOOR AND THE OLDER ADMIN PAGE, COPIED IN ---------------------------------------------------------------
select who(null);
set role anon;
select chk((public.vbp_pos_order_shipping(k(), 'VB-TRK07', 'Zampost', 'ZP 778/19',
                                          'https://track.zampost.example/?n=ZP778-19', 'Handed to Zampost in Lusaka')) ->> 'ok' = 'true',
       'the platform records a courier and an update through its door, as before');
reset role;
select chk((select count(*) from evs('VB-TRK07') where kind = 'courier' and source = 'platform' and courier = 'Zampost'
              and tracking = 'ZP 778/19') = 1
       and (select count(*) from evs('VB-TRK07') where kind = 'update' and source = 'platform'
              and note = 'Handed to Zampost in Lusaka') = 1
       and nev('VB-TRK07') = 2,
       'both copied into the history, as the platform''s, once');
set role anon;
select chk((public.vbp_pos_order_shipping(k(), 'VB-TRK07', null, null, null, 'In Kabwe tonight')) ->> 'ok' = 'true', 'another update');
reset role;
select chk(nev('VB-TRK07') = 3 and (select count(*) from evs('VB-TRK07') where kind = 'courier') = 1,
       'only the new line is copied');
select who('44444444-4444-4444-4444-444444444444');
set role authenticated;
select chk((public.order_shipping_admin(oid_of('VB-TRK07'), 'Zampost', 'ZP 778/20')) ->> 'ok' = 'true',
       'an admin page from before build 103 changes the tracking number');
reset role;
select chk((select count(*) from evs('VB-TRK07') where kind = 'courier' and source = 'staff' and tracking = 'ZP 778/20'
              and staff_id = '44444444-4444-4444-4444-444444444444') = 1,
       'copied in as that member of staff''s');

-- 12) THE 15-MINUTE CHECK, WITHOUT A HOLD -----------------------------------------------------------------------------
select who('44444444-4444-4444-4444-444444444444');
set role authenticated;
select chk((ent('VB-TRK08', 'dispatched', null, now() - interval '3 days')) ->> 'moved' = 'dispatched'
       and (select ord('VB-TRK08')).dispatched_at between now() - interval '3 days' - interval '1 minute'
                                                    and now() - interval '3 days' + interval '1 minute'
       and (select ord('VB-TRK08')).auto_deliver_at >= now() + interval '7 days' - interval '1 minute',
       'Dispatched entered with an earlier time: it left then, and the customer''s 7 days count from now, as the till counts them');
select chk((select ord('VB-TRK08')).status = 'dispatched'
       and (ent('VB-TRK09', 'dispatched')) ->> 'moved' = 'dispatched'
       and (ent('VB-TRK09', 'out_for_delivery')) ->> 'ok' = 'true',
       'two more orders on their way, neither held');
reset role;
update public.orders set auto_deliver_at = now() - interval '1 minute' where ref in ('VB-TRK08', 'VB-TRK09');
set role service_role;
update public.orders set status = 'delivered', delivered_at = now(), delivered_by = 'auto', updated_at = now()
 where ref in ('VB-TRK08', 'VB-TRK09') and status = 'dispatched' and delivered_at is null and auto_deliver_at <= now();
reset role;
select chk((select ord('VB-TRK08')).status = 'delivered' and (select ord('VB-TRK08')).delivered_by = 'auto'
       and (select ord('VB-TRK09')).status = 'delivered',
       'without a problem, the day passes and the order is marked delivered by itself, as before');

-- 13) WHAT THE CUSTOMER SEES ----------------------------------------------------------------------------------------------
select who(null);
set role anon;
select chk(err($q$select public.order_tracking_mine(array['eeeeeeee-0000-0000-0000-000000000011']::uuid[])$q$) like '%permission denied%',
       'their account''s history needs somebody signed in');
reset role;
select who('22222222-2222-2222-2222-222222222222');
set role authenticated;
select chk((public.order_tracking_mine(array[oid_of('VB-TRK01'), oid_of('VB-TRK00')])) -> 'orders' ? 'eeeeeeee-0000-0000-0000-000000000011'
       and jsonb_array_length((public.order_tracking_mine(array[oid_of('VB-TRK01')])) -> 'orders' -> 'eeeeeeee-0000-0000-0000-000000000011')
           = (select count(*) from evs('VB-TRK01')),
       'a customer reads their own orders'' history, every entry');
select chk((public.order_tracking_mine(array[oid_of('VB-TRK07')])) -> 'orders' = '{}'::jsonb,
       'and not another customer''s, even by its id');
select chk((public.order_tracking_mine(array[oid_of('VB-TRK01')]))::text !~ 'Chanda|staff_|source_id|page-key|44444444',
       'never who in the team wrote it, nor the page''s id for it');
select chk((public.order_tracking_mine(array[oid_of('VB-TRK01')])) -> 'orders' -> 'eeeeeeee-0000-0000-0000-000000000011' -> 0 ?& array['id', 'shipment', 'kind', 'at', 'note', 'from']
       and (public.order_tracking_mine(array[oid_of('VB-TRK01')])) -> 'orders' -> 'eeeeeeee-0000-0000-0000-000000000011' -> 0 ->> 'from' = 'shop',
       'each entry: the step, the parcel, when, the words, and whether it came from the shop or the courier');
select chk((public.order_tracking_mine((select array_agg(gen_random_uuid()) from generate_series(1, 201)))) ->> 'why' = 'too_many',
       'more than 200 orders in one question: refused');
reset role;
select who(null);
set role anon;
select chk((public.order_tracking_link('VB-TRK01', (select ord('VB-TRK01')).progress_token)) ->> 'ok' = 'true'
       and jsonb_array_length((public.order_tracking_link('VB-TRK01', (select ord('VB-TRK01')).progress_token)) -> 'events')
           = (select count(*) from evs('VB-TRK01')),
       'behind the order''s private link: its history');
select chk((public.order_tracking_link('VB-TRK01', 'b2b2b2b2a1a1a1a1b2b2b2b2a1a1a1a1')) ->> 'why' = 'not_found'
       and (public.order_tracking_link('VB-TRK07', (select ord('VB-TRK01')).progress_token)) ->> 'why' = 'not_found'
       and (public.order_tracking_link('<script>', 'x')) ->> 'why' = 'not_found',
       'a wrong key, another order''s key, an unreadable number: "not found", and nothing else');
select chk((public.order_tracking_link('VB-TRK01', (select ord('VB-TRK01')).progress_token))::text !~ 'Chanda|staff_|page-key',
       'never who in the team wrote it');
reset role;

-- 14) AN ORDER REMOVED TAKES ITS HISTORY WITH IT ----------------------------------------------------------------------------
set role service_role;
select chk(err($q$delete from public.orders where ref = 'VB-TRK09'$q$) = '', 'an order removed (by the website''s server)');
reset role;
select chk((select count(*) from public.order_tracking where order_id = 'eeeeeeee-0000-0000-0000-000000000019') = 0,
       'its history goes with it');

-- 15) NOTHING ELSE OPEN ----------------------------------------------------------------------------------------------------
select chk(has_function_privilege('anon', 'public.order_tracking_link(text, text)', 'execute')
       and has_function_privilege('authenticated', 'public.order_tracking_mine(uuid[])', 'execute')
       and not has_function_privilege('anon', 'public.order_tracking_mine(uuid[])', 'execute')
       and has_function_privilege('authenticated', 'public.order_tracking_admin(uuid, text, text, timestamptz, integer, text, text, text, uuid, text)', 'execute')
       and not has_function_privilege('anon', 'public.order_tracking_admin(uuid, text, text, timestamptz, integer, text, text, text, uuid, text)', 'execute'),
       'the private link''s needs its key; the account''s and the admin''s need somebody signed in');
select chk(not has_function_privilege('authenticated', 'public.order_tracking_add(uuid, text, text, timestamptz, integer, text, text, text, uuid, text, text, uuid, text, boolean)', 'execute')
       and not has_function_privilege('anon', 'public.order_tracking_add(uuid, text, text, timestamptz, integer, text, text, text, uuid, text, text, uuid, text, boolean)', 'execute')
       and not has_function_privilege('authenticated', 'public.order_tracking_out(uuid)', 'execute')
       and not has_function_privilege('authenticated', 'public.tracking_writer()', 'execute')
       and not has_function_privilege('authenticated', 'public.order_tracking_held(uuid)', 'execute')
       and not has_function_privilege('anon', 'public.order_tracking_mirror()', 'execute'),
       'the parts inside are the database''s own: nobody calls them from outside');

-- The result ------------------------------------------------------------------------------------
select case when ok then '   ✓ ' else '   ✗ ' end || what from checks order by n;
select case when bool_and(ok) then '   tracking database: all ' || count(*) || ' checks passed'
            else '   tracking database: ' || count(*) filter (where not ok) || ' of ' || count(*) || ' checks FAILED' end
  from checks;
