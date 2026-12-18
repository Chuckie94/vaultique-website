-- ===========================================================================
-- TELLING CUSTOMERS EACH STEP, THE DATABASE SIDE, CHECKED (website build 104)
--
-- Load, in this order, into an empty database (tools/sql-tests.sh, chain
-- "tracking-messages"): the files of the chain "tracking" up to
-- supabase-tracking.sql, then supabase-tracking-messages.sql,
-- tests/tracking-messages-between.sql, supabase-tracking-messages.sql again
-- (it is safe to run again), then this file.
--
-- The website's server takes each message before it sends it, so none goes
-- twice, and one interrupted is never tried again; a failed one is tried
-- again a few times, then left; the record of each is read by staff with
-- Orders ticked and by nobody else; a customer reaches their own choice and
-- phones only through their four doors, never another's, never the
-- addresses; the shop's switch and its keys decide whether phones are
-- offered at all.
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
create or replace function who(p uuid) returns void language plpgsql security definer as $$
begin delete from auth.whoami; if p is not null then insert into auth.whoami values (p); end if; end $$;
grant execute on function who(uuid) to public;
-- What the tests remember between steps.
create table msg_t (k text primary key, v jsonb);
grant select, insert, update on msg_t to public;
create or replace function keep(p_k text, p_v jsonb) returns void language sql security definer as $$
  insert into msg_t values (p_k, p_v) on conflict (k) do update set v = excluded.v $$;
grant execute on function keep(text, jsonb) to public;
create or replace function kept(p_k text) returns jsonb language sql security definer as $$
  select v from msg_t where k = p_k $$;
grant execute on function kept(text) to public;
-- The record, as the database holds it (for the checks).
create or replace function msg(p_step text, p_channel text) returns public.order_messages language sql security definer as $$
  select * from public.order_messages where step = p_step and channel = p_channel $$;
grant execute on function msg(text, text) to public;
create or replace function pushes(p uuid) returns bigint language sql security definer as $$
  select count(*) from public.order_push where customer_id = p $$;
grant execute on function pushes(uuid) to public;

-- 1) THE FILE, RUN TWICE --------------------------------------------------------------------
select chk(to_regclass('public.order_messages') is not null and to_regclass('public.order_push') is not null
       and to_regclass('public.order_update_prefs') is not null
       and (select count(*) from pg_constraint
             where conname in ('order_messages_shape', 'order_push_shape', 'order_update_prefs_shape')) = 3
       and (select count(*) from pg_constraint where conrelid = 'public.order_messages'::regclass and contype = 'u') = 1,
       'run twice: three tables, each with its rules, once');
select chk((select count(*) from public.site_settings_private where key = 'order-messages') = 1
       and (select since from msg_since_first) is not null
       and (select data ->> 'since' from public.site_settings_private where key = 'order-messages')
           = (select since from msg_since_first),
       'the moment the messages began: written by the first run, and the second keeps it');
select chk((select bool_and(c.relrowsecurity) from pg_class c
             where c.oid in ('public.order_messages'::regclass, 'public.order_push'::regclass,
                             'public.order_update_prefs'::regclass)),
       'row security on all three');
select chk((select count(*) from pg_policies where schemaname = 'public' and tablename in ('order_push', 'order_update_prefs')) = 0
       and (select count(*) from pg_policies where schemaname = 'public' and tablename = 'order_messages') = 1,
       'no way into a customer''s phones or choice but their doors; one rule for the record');

-- 2) THE SERVER TAKES A MESSAGE BEFORE IT SENDS IT ----------------------------------------------
set role service_role;
select keep('c1', public.order_message_claim('eeeeeeee-0000-0000-0000-000000000001', 'onway:1766000000000', 'email', 3));
select keep('c2', public.order_message_claim('eeeeeeee-0000-0000-0000-000000000001', 'onway:1766000000000', 'email', 3));
reset role;
select chk((kept('c1') ->> 'take')::boolean and (kept('c1') ->> 'tries')::int = 1
       and (msg('onway:1766000000000', 'email')).state = 'sending',
       'the first to ask takes it, marked as being sent');
select chk(not (kept('c2') ->> 'take')::boolean and kept('c2') ->> 'state' = 'sending',
       'asked again while it is being sent (or after its sending was interrupted): not taken, so never sent twice');

set role service_role;
update public.order_messages set state = 'failed', why = 'mail_refused', updated_at = now()
 where step = 'onway:1766000000000' and channel = 'email' and state = 'sending';
select keep('c3', public.order_message_claim('eeeeeeee-0000-0000-0000-000000000001', 'onway:1766000000000', 'email', 3));
select keep('c3why', jsonb_build_object('why', (msg('onway:1766000000000', 'email')).why));
update public.order_messages set state = 'failed', why = 'mail_refused' where step = 'onway:1766000000000' and channel = 'email';
select keep('c4', public.order_message_claim('eeeeeeee-0000-0000-0000-000000000001', 'onway:1766000000000', 'email', 3));
update public.order_messages set state = 'failed', why = 'mail_refused' where step = 'onway:1766000000000' and channel = 'email';
select keep('c5', public.order_message_claim('eeeeeeee-0000-0000-0000-000000000001', 'onway:1766000000000', 'email', 3));
reset role;
select chk((kept('c3') ->> 'take')::boolean and (kept('c3') ->> 'tries')::int = 2
       and (kept('c4') ->> 'take')::boolean and (kept('c4') ->> 'tries')::int = 3
       and kept('c3why') = '{"why": null}'::jsonb,
       'one that failed is taken again, counting its tries, its reason cleared while it goes');
select chk(not (kept('c5') ->> 'take')::boolean and kept('c5') ->> 'state' = 'failed' and (kept('c5') ->> 'tries')::int = 3
       and (msg('onway:1766000000000', 'email')).why = 'mail_refused',
       'and after the tries asked for (here three), left as failed, its reason kept');

set role service_role;
select keep('p1', public.order_message_claim('eeeeeeee-0000-0000-0000-000000000001', 'onway:1766000000000', 'push', 3));
update public.order_messages set state = 'sent', devices = 1, devices_of = 2, why = 'some_phones', updated_at = now()
 where step = 'onway:1766000000000' and channel = 'push' and state = 'sending';
select keep('p2', public.order_message_claim('eeeeeeee-0000-0000-0000-000000000001', 'onway:1766000000000', 'push', 3));
insert into public.order_messages (order_id, step, channel, state, why)
values ('eeeeeeee-0000-0000-0000-000000000001', 'ev:0b0b0b0b-0000-4000-8000-000000000001', 'email', 'skipped', 'chose_main')
on conflict (order_id, step, channel) do nothing;
select keep('s1', public.order_message_claim('eeeeeeee-0000-0000-0000-000000000001', 'ev:0b0b0b0b-0000-4000-8000-000000000001', 'email', 3));
reset role;
select chk((kept('p1') ->> 'take')::boolean and not (kept('p2') ->> 'take')::boolean and kept('p2') ->> 'state' = 'sent'
       and (msg('onway:1766000000000', 'push')).devices = 1 and (msg('onway:1766000000000', 'push')).devices_of = 2,
       'the same step on the phones is its own message; once sent, never again (and how many phones took it, kept)');
select chk(not (kept('s1') ->> 'take')::boolean and kept('s1') ->> 'state' = 'skipped',
       'one recorded as not to be sent (and why) is never sent');

set role service_role;
select chk(err($q$select public.order_message_claim('eeeeeeee-0000-0000-0000-000000000001', 'onway:soon', 'email', 3)$q$)
             like '%order_messages_shape%'
       and err($q$select public.order_message_claim('eeeeeeee-0000-0000-0000-000000000001', 'onway:1766000000000', 'sms', 3)$q$)
             like '%order_messages_shape%'
       and err($q$select public.order_message_claim('eeeeeeee-0000-0000-0000-000000000001', 'ev:not-an-id', 'email', 3)$q$)
             like '%order_messages_shape%',
       'a step or a way of telling it does not know: refused, so nothing is sent');
select chk(err($q$select public.order_message_claim('eeeeeeee-9999-0000-0000-000000000001', 'onway:1766000000000', 'email', 3)$q$)
             like '%foreign key%',
       'for an order that is not there: refused');
select chk(err($q$update public.order_messages set why = 'Two words' where channel = 'push'$q$) like '%order_messages_shape%'
       and err($q$update public.order_messages set devices = 99 where channel = 'push'$q$) like '%order_messages_shape%',
       'a reason in its own short word only, and a sensible count of phones');
select chk(err($q$delete from public.order_messages$q$) like '%permission denied%',
       'the website''s server never removes the record');
reset role;
select chk((select count(*) from public.order_messages) = 3, 'every message still recorded');

-- 3) WHO MAY READ THE RECORD -------------------------------------------------------------------
select who(null);
set role anon;
select chk(err('select count(*) from public.order_messages') like '%permission denied%'
       and err($q$select public.order_message_claim('eeeeeeee-0000-0000-0000-000000000001', 'onway:1', 'email', 3)$q$)
             like '%permission denied%',
       'a visitor: neither the record nor taking a message');
reset role;
select who('22222222-2222-2222-2222-222222222222');
set role authenticated;
select chk((select count(*) from public.order_messages) = 0
       and err($q$insert into public.order_messages (order_id, step, channel) values ('eeeeeeee-0000-0000-0000-000000000001', 'onway:5', 'email')$q$)
             like '%permission denied%'
       and err($q$select public.order_message_claim('eeeeeeee-0000-0000-0000-000000000001', 'onway:5', 'email', 3)$q$)
             like '%permission denied%',
       'a customer sees none of it, even about their own order, and cannot write it or take a message');
reset role;
select who('55555555-5555-5555-5555-555555555555');
set role authenticated;
select chk((select count(*) from public.order_messages) = 0, 'staff on the chat desk alone see none of it');
reset role;
select who('44444444-4444-4444-4444-444444444444');
set role authenticated;
select chk((select count(*) from public.order_messages) = 3, 'staff with Orders ticked read it');
select chk(err($q$update public.order_messages set state = 'sent'$q$) like '%permission denied%'
       and err($q$delete from public.order_messages$q$) like '%permission denied%'
       and err($q$select public.order_message_claim('eeeeeeee-0000-0000-0000-000000000001', 'onway:5', 'email', 3)$q$)
             like '%permission denied%',
       'but never change it, remove it, or take a message to send');
reset role;
select who('11111111-1111-1111-1111-111111111111');
set role authenticated;
select chk((select count(*) from public.order_messages) = 3, 'the owner reads it');
reset role;

-- 4) A CUSTOMER'S CHOICE OF EMAILS ---------------------------------------------------------------
select who(null);
set role anon;
select chk(err($q$select public.order_updates_emails('main')$q$) like '%permission denied%'
       and err($q$select public.order_updates_mine(null)$q$) like '%permission denied%',
       'nobody signed in cannot even ask');
reset role;
select who('22222222-2222-2222-2222-222222222222');
set role authenticated;
select keep('m0', public.order_updates_mine(null));
select keep('e1', public.order_updates_emails('main'));
select keep('m1', public.order_updates_mine(null));
select keep('e2', public.order_updates_emails('weekly'));
select keep('m2', public.order_updates_mine(null));
select keep('e3', public.order_updates_emails('  EVERY '));
select keep('m3', public.order_updates_mine(null));
select public.order_updates_emails('main');
select chk(err('select * from public.order_update_prefs') like '%permission denied%'
       and err($q$insert into public.order_update_prefs (customer_id, emails) values ('33333333-3333-3333-3333-333333333333', 'main')$q$)
             like '%permission denied%',
       'a customer never reads or writes the table itself, theirs or anybody''s');
reset role;
select chk((kept('m0') ->> 'ok')::boolean and kept('m0') ->> 'emails' = 'every' and kept('m0') -> 'devices' = '[]'::jsonb
       and not (kept('m0') ->> 'here')::boolean,
       'nothing chosen yet: every step, by email; no phones');
select chk((kept('e1') ->> 'ok')::boolean and kept('m1') ->> 'emails' = 'main',
       'only the main ones: kept');
select chk(kept('e2') ->> 'why' = 'unreadable' and kept('m2') ->> 'emails' = 'main',
       'a choice it does not know: refused, the last one stands');
select chk((kept('e3') ->> 'ok')::boolean and kept('m3') ->> 'emails' = 'every',
       'every step again (as typed, in any case and with spaces)');
select who('33333333-3333-3333-3333-333333333333');
set role authenticated;
select chk(public.order_updates_mine(null) ->> 'emails' = 'every', 'another customer''s choice is their own, untouched');
reset role;
select chk((select emails from public.order_update_prefs where customer_id = '22222222-2222-2222-2222-222222222222') = 'main'
       and not exists (select 1 from public.order_update_prefs where customer_id = '33333333-3333-3333-3333-333333333333'),
       'each kept against the customer who chose it, and only theirs');

-- 5) A CUSTOMER'S PHONES ------------------------------------------------------------------------
select who('22222222-2222-2222-2222-222222222222');
set role authenticated;
select keep('n1', public.order_updates_device_on('https://fcm.googleapis.com/fcm/send/aaa111', 'BPd104-0123456789abcdef',
                                                 'auth104-0123', 'Chrome on Android'));
select keep('n2', public.order_updates_mine(null));
reset role;
select chk(kept('n1') ->> 'why' = 'not_offered' and not (kept('n2') ->> 'offered')::boolean and kept('n2') -> 'key' = 'null'::jsonb
       and pushes('22222222-2222-2222-2222-222222222222') = 0,
       'before the shop''s notification keys are set up: phones are not offered, and none is kept');

insert into public.site_settings_private (key, data)
values ('chat_push', '{"vapidPublic": "BPub104-0123456789abcdef0123456789abcdef", "vapidPrivate": "priv104",
                       "siteUrl": "https://shop.test", "secret": "s104"}'::jsonb)
on conflict (key) do update set data = excluded.data;

select who('22222222-2222-2222-2222-222222222222');
set role authenticated;
select keep('o1', public.order_updates_device_on('https://fcm.googleapis.com/fcm/send/aaa111', 'BPd104-0123456789abcdef',
                                                 'auth104-0123', 'Chrome on Android'));
select keep('o2', public.order_updates_mine('https://fcm.googleapis.com/fcm/send/aaa111'));
select keep('o3', public.order_updates_mine('https://fcm.googleapis.com/fcm/send/zzz999'));
select keep('bad', jsonb_build_array(
  public.order_updates_device_on('http://fcm.googleapis.com/fcm/send/plain', 'BPd104-0123456789abcdef', 'auth104-0123'),
  public.order_updates_device_on('https://fcm.googleapis.com/fcm send/space', 'BPd104-0123456789abcdef', 'auth104-0123'),
  public.order_updates_device_on('https://fcm.googleapis.com/fcm/send/' || repeat('x', 1000), 'BPd104-0123456789abcdef', 'auth104-0123'),
  public.order_updates_device_on('https://fcm.googleapis.com/fcm/send/ok1', 'BPd104<script>0123', 'auth104-0123'),
  public.order_updates_device_on('https://fcm.googleapis.com/fcm/send/ok2', 'BPd104-0123456789abcdef', 'abc'),
  public.order_updates_device_on(null, null, null)));
select chk(err('select * from public.order_push') like '%permission denied%'
       and err($q$insert into public.order_push (customer_id, endpoint, p256dh, auth) values ('22222222-2222-2222-2222-222222222222', 'https://fcm.googleapis.com/x', 'BPd104-0123456789abcdef', 'auth104-0123')$q$)
             like '%permission denied%'
       and err($q$delete from public.order_push$q$) like '%permission denied%',
       'a customer never reads or writes the phones'' table itself');
reset role;
select chk((kept('o1') ->> 'ok')::boolean and (kept('o2') ->> 'offered')::boolean
       and kept('o2') ->> 'key' = 'BPub104-0123456789abcdef0123456789abcdef',
       'with the keys set up: offered, with the shop''s public key to sign up with');
select chk((kept('o2') ->> 'here')::boolean and jsonb_array_length(kept('o2') -> 'devices') = 1
       and kept('o2') -> 'devices' -> 0 ->> 'label' = 'Chrome on Android'
       and (kept('o2') -> 'devices' -> 0 ->> 'here')::boolean
       and not (kept('o3') ->> 'here')::boolean,
       'this phone is told, and the list says so; another browser is not');
select chk(not (kept('o2') -> 'devices' -> 0 ? 'endpoint') and not (kept('o2') -> 'devices' -> 0 ? 'p256dh')
       and not (kept('o2') -> 'devices' -> 0 ? 'auth') and kept('o2')::text not like '%aaa111%',
       'the list never gives a phone''s address or keys back, only its name and dates');
select chk((select bool_and(x ->> 'why' = 'unreadable') from jsonb_array_elements(kept('bad')) x)
       and pushes('22222222-2222-2222-2222-222222222222') = 1,
       'not https, a space in it, too long, keys that are not keys, nothing at all: each refused, nothing kept');

select keep('t0', to_jsonb((select created_at from public.order_push where endpoint = 'https://fcm.googleapis.com/fcm/send/aaa111')));
select who('22222222-2222-2222-2222-222222222222');
set role authenticated;
select public.order_updates_device_on('https://fcm.googleapis.com/fcm/send/aaa111', 'BPd104-NEW-0123456789abcdef',
                                      'auth104-NEW', E'Chrome on\nAndroid, the tablet in the kitchen by the window near the door');
reset role;
select chk(pushes('22222222-2222-2222-2222-222222222222') = 1
       and (select p256dh from public.order_push where endpoint = 'https://fcm.googleapis.com/fcm/send/aaa111') = 'BPd104-NEW-0123456789abcdef'
       and to_jsonb((select created_at from public.order_push where endpoint = 'https://fcm.googleapis.com/fcm/send/aaa111')) = kept('t0'),
       'the same phone again: still one, its keys renewed, when it was added kept');
select chk((select label from public.order_push where endpoint = 'https://fcm.googleapis.com/fcm/send/aaa111')
             = left('Chrome on Android, the tablet in the kitchen by the window near the door', 60)
       and (select label from public.order_push where endpoint = 'https://fcm.googleapis.com/fcm/send/aaa111') !~ '[[:cntrl:]]',
       'its name on one line, sixty characters at most');

update public.order_push set last_ok_at = now() where endpoint = 'https://fcm.googleapis.com/fcm/send/aaa111';
select who('33333333-3333-3333-3333-333333333333');
set role authenticated;
select keep('mv', public.order_updates_device_on('https://fcm.googleapis.com/fcm/send/aaa111', 'BPd104-OTHER-0123456789',
                                                 'auth104-OTHER', 'Safari on iPhone'));
reset role;
select chk((kept('mv') ->> 'ok')::boolean
       and (select customer_id from public.order_push where endpoint = 'https://fcm.googleapis.com/fcm/send/aaa111')
           = '33333333-3333-3333-3333-333333333333'
       and (select last_ok_at from public.order_push where endpoint = 'https://fcm.googleapis.com/fcm/send/aaa111') is null
       and pushes('22222222-2222-2222-2222-222222222222') = 0,
       'a phone belongs to the account that last turned it on: the first customer''s news no longer goes to it');
select who('22222222-2222-2222-2222-222222222222');
set role authenticated;
select chk(not (public.order_updates_mine('https://fcm.googleapis.com/fcm/send/aaa111') ->> 'here')::boolean
       and public.order_updates_mine('https://fcm.googleapis.com/fcm/send/aaa111') -> 'devices' = '[]'::jsonb,
       'and their list says so');
-- Eleven phones, one at a time: ten kept, the oldest goes.
select public.order_updates_device_on('https://fcm.googleapis.com/fcm/send/n01', 'BPd104-0123456789abcdef', 'auth104-0123', 'One');
select public.order_updates_device_on('https://fcm.googleapis.com/fcm/send/n02', 'BPd104-0123456789abcdef', 'auth104-0123', 'Two');
select public.order_updates_device_on('https://fcm.googleapis.com/fcm/send/n03', 'BPd104-0123456789abcdef', 'auth104-0123', 'Three');
select public.order_updates_device_on('https://fcm.googleapis.com/fcm/send/n04', 'BPd104-0123456789abcdef', 'auth104-0123', 'Four');
select public.order_updates_device_on('https://fcm.googleapis.com/fcm/send/n05', 'BPd104-0123456789abcdef', 'auth104-0123', 'Five');
select public.order_updates_device_on('https://fcm.googleapis.com/fcm/send/n06', 'BPd104-0123456789abcdef', 'auth104-0123', 'Six');
select public.order_updates_device_on('https://fcm.googleapis.com/fcm/send/n07', 'BPd104-0123456789abcdef', 'auth104-0123', 'Seven');
select public.order_updates_device_on('https://fcm.googleapis.com/fcm/send/n08', 'BPd104-0123456789abcdef', 'auth104-0123', 'Eight');
select public.order_updates_device_on('https://fcm.googleapis.com/fcm/send/n09', 'BPd104-0123456789abcdef', 'auth104-0123', 'Nine');
select public.order_updates_device_on('https://fcm.googleapis.com/fcm/send/n10', 'BPd104-0123456789abcdef', 'auth104-0123', 'Ten');
select public.order_updates_device_on('https://fcm.googleapis.com/fcm/send/n11', 'BPd104-0123456789abcdef', 'auth104-0123', 'Eleven');
reset role;
select chk(pushes('22222222-2222-2222-2222-222222222222') = 10
       and not exists (select 1 from public.order_push where endpoint = 'https://fcm.googleapis.com/fcm/send/n01')
       and exists (select 1 from public.order_push where endpoint = 'https://fcm.googleapis.com/fcm/send/n11'),
       'ten phones at most for one customer: the oldest goes');

select who('22222222-2222-2222-2222-222222222222');
set role authenticated;
select keep('f1', public.order_updates_device_off('https://fcm.googleapis.com/fcm/send/n05'));
select keep('f2', public.order_updates_device_off('https://fcm.googleapis.com/fcm/send/aaa111'));
reset role;
select chk((kept('f1') ->> 'stopped')::int = 1 and pushes('22222222-2222-2222-2222-222222222222') = 9
       and not exists (select 1 from public.order_push where endpoint = 'https://fcm.googleapis.com/fcm/send/n05'),
       'stop telling this phone: that one goes');
select chk((kept('f2') ->> 'stopped')::int = 0
       and exists (select 1 from public.order_push where endpoint = 'https://fcm.googleapis.com/fcm/send/aaa111'),
       'another customer''s phone cannot be stopped by anybody else, even knowing its address');
select who('22222222-2222-2222-2222-222222222222');
set role authenticated;
select keep('f3', public.order_updates_device_off(null, true));
reset role;
select chk((kept('f3') ->> 'stopped')::int = 9 and pushes('22222222-2222-2222-2222-222222222222') = 0
       and pushes('33333333-3333-3333-3333-333333333333') = 1,
       'stop on every phone: all of theirs go, nobody else''s');
select who(null);
set role anon;
select chk(err($q$select public.order_updates_device_on('https://fcm.googleapis.com/fcm/send/anon', 'BPd104-0123456789abcdef', 'auth104-0123')$q$)
             like '%permission denied%'
       and err($q$select public.order_updates_device_off(null, true)$q$) like '%permission denied%',
       'nobody signed in cannot add or stop a phone');
reset role;

-- The shop's switch in Settings > Emails: phones not offered.
insert into public.site_settings (key, data) values ('emails', '{}'::jsonb) on conflict (key) do nothing;
update public.site_settings set data = data || '{"orderPhones": false}'::jsonb where key = 'emails';
select who('22222222-2222-2222-2222-222222222222');
set role authenticated;
select keep('w1', public.order_updates_mine(null));
select keep('w2', public.order_updates_device_on('https://fcm.googleapis.com/fcm/send/off1', 'BPd104-0123456789abcdef', 'auth104-0123'));
reset role;
update public.site_settings set data = data - 'orderPhones' where key = 'emails';
select chk(not (kept('w1') ->> 'offered')::boolean and kept('w1') -> 'key' = 'null'::jsonb and kept('w1') ->> 'why' is null
       and kept('w2') ->> 'why' = 'not_offered' and pushes('22222222-2222-2222-2222-222222222222') = 0,
       'phone messages switched off by the shop: not offered, and none is kept');

-- 6) TAKEN AWAY WITH THEIR OWNER -----------------------------------------------------------------------
insert into auth.users values ('66666666-6666-6666-6666-666666666666', 'leaving@shop.test') on conflict do nothing;
select who('66666666-6666-6666-6666-666666666666');
set role authenticated;
select public.order_updates_emails('main');
select public.order_updates_device_on('https://fcm.googleapis.com/fcm/send/leaving', 'BPd104-0123456789abcdef', 'auth104-0123');
reset role;
select keep('l0', to_jsonb(pushes('66666666-6666-6666-6666-666666666666')));
delete from auth.users where id = '66666666-6666-6666-6666-666666666666';
select chk(kept('l0') = '1'::jsonb and pushes('66666666-6666-6666-6666-666666666666') = 0
       and not exists (select 1 from public.order_update_prefs where customer_id = '66666666-6666-6666-6666-666666666666'),
       'an account closed takes its phones and its choice with it');

set role service_role;
insert into public.orders (id, ref, customer_id, name, phone, email, address, total, currency, status, fulfilment, created_at)
values ('eeeeeeee-0000-0000-0000-000000000104', 'VB-MSG01', '22222222-2222-2222-2222-222222222222', 'Test Buyer', '0970000001',
        'buyer@shop.test', 'Plot 9, Lusaka', 400, 'ZMW', 'pending', 'delivery', now());
select public.order_message_claim('eeeeeeee-0000-0000-0000-000000000104', 'onway:1766000000001', 'email', 3);
select chk(err($q$delete from public.orders where ref = 'VB-MSG01'$q$) = '', 'an order removed (by the website''s server)');
reset role;
select chk(not exists (select 1 from public.order_messages where order_id = 'eeeeeeee-0000-0000-0000-000000000104'),
       'its messages'' record goes with it');

-- 7) NOTHING ELSE OPEN ----------------------------------------------------------------------------------------
select chk((select bool_and(has_function_privilege('authenticated', p, 'execute') and not has_function_privilege('anon', p, 'execute'))
              from unnest(array['public.order_updates_mine(text)', 'public.order_updates_emails(text)',
                                'public.order_updates_device_on(text, text, text, text)',
                                'public.order_updates_device_off(text, boolean)']) p),
       'the customer''s four doors: for somebody signed in, never a visitor');
select chk(has_function_privilege('service_role', 'public.order_message_claim(uuid, text, text, integer)', 'execute')
       and not has_function_privilege('authenticated', 'public.order_message_claim(uuid, text, text, integer)', 'execute')
       and not has_function_privilege('anon', 'public.order_message_claim(uuid, text, text, integer)', 'execute'),
       'taking a message to send: the website''s server only');
select chk(not has_table_privilege('anon', 'public.order_messages', 'select')
       and not has_table_privilege('anon', 'public.order_push', 'select')
       and not has_table_privilege('anon', 'public.order_update_prefs', 'select')
       and not has_table_privilege('authenticated', 'public.order_push', 'select')
       and not has_table_privilege('authenticated', 'public.order_update_prefs', 'select')
       and not has_table_privilege('authenticated', 'public.order_messages', 'insert'),
       'the tables: nothing for a visitor; for somebody signed in, only the record''s reading (and the rule decides whose)');

-- The result ------------------------------------------------------------------------------------
select case when ok then '   ✓ ' else '   ✗ ' end || what from checks order by n;
select case when bool_and(ok) then '   tracking messages database: all ' || count(*) || ' checks passed'
            else '   tracking messages database: ' || count(*) filter (where not ok) || ' of ' || count(*) || ' checks FAILED' end
  from checks;
