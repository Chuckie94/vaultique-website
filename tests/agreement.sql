-- ===========================================================================
-- THE CHECKOUT AGREEMENT AND THE WELCOME EMAIL'S RECORD, IN THE DATABASE
-- (build 97, supabase-agreement.sql)
--
-- Runs on the scratch database tools/db-check.sh builds (its step 11),
-- after every setup file, the hardening, the files made after it, the
-- privacy proof (whose people and orders it uses) and supabase-agreement.sql
-- run once more over an order whose agreement was already kept. Every part
-- runs in a transaction that is undone at its end, and that order is put
-- back as it was at the very end, so nothing it does stays. Never run it on
-- the shop's own Supabase.
--
-- Each attempt is made as a person, the way the website's database
-- interface would make it (pg_temp.ag_as): a visitor, Alice (a customer),
-- the member of staff who only answers chats, the one who only handles
-- orders, the owner, or the website's server with its own key.
--
--   1. the agreement on an order: written by the server, once; never
--      changed after, by the server, the orders clerk or the owner; the
--      order's status still changes as before; the website's own write
--      (only where there is none) leaves a kept one alone
--   2. its shape: nothing of it without the time the order arrived, an IP
--      address that is one, words of a sensible length, ticked no later
--      than the order and no more than a day before
--   3. who reads it: the orders clerk and the owner (Admin > Orders), the
--      customer their own; not the chat-only member of staff, not a visitor
--   4. the welcome's record: written by the server; an administrator
--      cannot make a welcome look sent, and still unsubscribes and puts
--      back as before; joining starts it empty; only the website's reasons
--   5. thirty welcomes an hour by themselves (the throttle the website
--      asks, 'welcome_auto')
--   6. the triggers' rules, and the file run again keeping what was kept
-- ===========================================================================
\set ON_ERROR_STOP 0
\set QUIET 1
\pset tuples_only on
\pset format unaligned
set client_min_messages = warning;
reset role;
select set_config('request.jwt.claims', '', false), set_config('request.headers', '', false);

create temp sequence ag_total;
create temp sequence ag_failed;
create or replace function pg_temp.ag_check(p_ok boolean, p_what text, p_got text default null) returns text language plpgsql as $$
begin
  perform nextval('pg_temp.ag_total');
  if coalesce(p_ok, false) then return '  ✓ ' || p_what; end if;
  perform nextval('pg_temp.ag_failed');
  return '  ✗ ' || p_what || coalesce(E'\n      got: ' || left(p_got, 500), '');
end $$;

-- The people, as the privacy proof made them.
create or replace function pg_temp.ag_sub(p_who text) returns text language sql immutable as $$
  select case p_who when 'A'     then 'a1a1a1a1-0000-4000-8000-000000000001'
                    when 'chat'  then 'c3c3c3c3-0000-4000-8000-000000000001'
                    when 'clerk' then 'd4d4d4d4-0000-4000-8000-000000000001'
                    when 'owner' then '00000000-0000-0000-0000-0000000000a1' end $$;

-- Does p_sql as p_who and comes back as the checks' own user.
-- 'ok <rows>' (or 'ok <value>' with p_value), or 'ERR <code> <words>'.
create or replace function pg_temp.ag_as(p_who text, p_sql text, p_value boolean default false)
returns text language plpgsql as $$
declare v_out text; v_n bigint; v_val text;
begin
  perform set_config('request.headers', json_build_object('x-forwarded-for', '198.51.100.97')::text, false);
  if p_who = 'visitor' then
    perform set_config('request.jwt.claims', '{"role":"anon"}', false);
    execute 'set role anon';
  elsif p_who = 'server' then
    perform set_config('request.jwt.claims', '{"role":"service_role"}', false);
    execute 'set role service_role';
  else
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.ag_sub(p_who), 'role', 'authenticated',
      'aal', case when p_who = 'A' then 'aal1' else 'aal2' end)::text, false);
    execute 'set role authenticated';
  end if;
  begin
    if p_value then
      execute p_sql into v_val;
      v_out := 'ok ' || coalesce(v_val, 'null');
    else
      execute p_sql;
      get diagnostics v_n = row_count;
      v_out := 'ok ' || v_n;
    end if;
  exception when others then
    v_out := 'ERR ' || sqlstate || ' ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', false), set_config('request.headers', '', false);
  return v_out;
end $$;

-- Alice's order and Bob's, as the privacy proof made them.
create or replace function pg_temp.ag_order(p_ref text) returns jsonb language sql as $$
  select jsonb_build_object('agreed_at', agreed_at, 'agreed_click_at', agreed_click_at, 'agreed_ip', host(agreed_ip),
                            'agreed_text', agreed_text, 'status', status)
    from public.orders where ref = p_ref $$;
-- One subscriber's welcome record, read afresh (a plain sub-select would see
-- the statement's starting picture, from before the change it checks).
create or replace function pg_temp.ag_welcome(p_email text) returns text language sql volatile as $$
  select row(welcomed_at, welcome_tried_at, welcome_error, welcome_tries)::text from public.subscribers where email = p_email $$;
-- The website's own write: the four, where there are none yet (_agreement.js).
create or replace function pg_temp.ag_keep(p_ref text, p_ip text, p_words text, p_ms integer default 20000) returns text language sql as $$
  select format($w$update public.orders set agreed_at = '2026-12-04 08:15:02+02', agreed_click_at = timestamptz '2026-12-04 08:15:02+02' - make_interval(secs => %s / 1000.0),
                    agreed_ip = %L, agreed_text = %L where ref = %L and agreed_at is null$w$, p_ms, p_ip, p_words, p_ref) $$;

select pg_temp.ag_check(
  (select count(*) from public.admins where id::text in (pg_temp.ag_sub('chat'), pg_temp.ag_sub('clerk'), pg_temp.ag_sub('owner'))) = 3
  and exists (select 1 from public.orders where ref = 'VB-PPA01')
  and exists (select 1 from pg_trigger where tgname = 'orders_agreement_guard_t'),
  'the privacy proof''s people and orders, and supabase-agreement.sql, are here');


-- 1) THE AGREEMENT ON AN ORDER: THE SERVER WRITES IT, ONCE ---------------------------------
begin;
select pg_temp.ag_check(pg_temp.ag_as('server', pg_temp.ag_keep('VB-PPA01', '203.0.113.9', 'I agree to the shop''s words.')) = 'ok 1'
  and pg_temp.ag_order('VB-PPA01') ->> 'agreed_ip' = '203.0.113.9'
  and (pg_temp.ag_order('VB-PPA01') ->> 'agreed_click_at')::timestamptz = timestamptz '2026-12-04 08:14:42+02',
  'the website''s server keeps the agreement on an order: when, when ticked, the IP address and the words',
  pg_temp.ag_order('VB-PPA01')::text);
select pg_temp.ag_check(pg_temp.ag_as('server', pg_temp.ag_keep('VB-PPA01', '198.51.100.1', 'Other words.')) = 'ok 0'
  and pg_temp.ag_order('VB-PPA01') ->> 'agreed_text' = 'I agree to the shop''s words.',
  'the website''s own write a second time changes nothing: it writes only where there is none');
select pg_temp.ag_check(pg_temp.ag_as('server', $q$update public.orders set agreed_text = 'Other words.' where ref = 'VB-PPA01'$q$)
    ~ '^ERR P0001 an order''s checkout agreement is written once and never changed',
  'and even the server, writing it directly, cannot change a kept one');
select pg_temp.ag_check(pg_temp.ag_as('server', $q$update public.orders set agreed_at = null, agreed_click_at = null, agreed_ip = null, agreed_text = null where ref = 'VB-PPA01'$q$)
    ~ '^ERR P0001 an order''s checkout agreement is written once',
  'nor wipe it');
select pg_temp.ag_check(pg_temp.ag_as('clerk', $q$update public.orders set status = 'confirmed' where ref = 'VB-PPA01'$q$) = 'ok 1'
  and pg_temp.ag_order('VB-PPA01') ->> 'status' = 'confirmed'
  and pg_temp.ag_order('VB-PPA01') ->> 'agreed_ip' = '203.0.113.9',
  'the orders clerk changes the order''s status as before, and the agreement stays as it was',
  pg_temp.ag_order('VB-PPA01')::text);
select pg_temp.ag_check(pg_temp.ag_as('clerk', $q$update public.orders set agreed_ip = '10.0.0.1' where ref = 'VB-PPA01'$q$)
    ~ '^ERR P0001 an order''s checkout agreement is kept by the website only',
  'the orders clerk cannot change the IP address on it');
select pg_temp.ag_check(pg_temp.ag_as('owner', $q$update public.orders set agreed_text = 'Something else.' where ref = 'VB-PPA01'$q$)
    ~ '^ERR P0001 an order''s checkout agreement is kept by the website only'
  and pg_temp.ag_as('owner', $q$update public.orders set agreed_at = null, agreed_click_at = null, agreed_ip = null, agreed_text = null where ref = 'VB-PPA01'$q$)
    ~ '^ERR P0001',
  'nor can the owner, writing the table directly: not the words, not wiping it');
insert into public.orders (id, ref, name, total, currency, status)
  values ('e5e5e5e5-0000-4000-8000-000000000099', 'VB-AG099', 'No agreement yet', 100, 'ZMW', 'pending');
select pg_temp.ag_check(pg_temp.ag_as('owner', pg_temp.ag_keep('VB-AG099', '203.0.113.10', 'Made up later.')) ~ '^ERR P0001 an order''s checkout agreement is kept by the website only'
  and pg_temp.ag_order('VB-AG099') ->> 'agreed_at' is null,
  'nor put one on an order that has none: only the website writes it',
  pg_temp.ag_order('VB-AG099')::text);
select pg_temp.ag_check(coalesce(pg_temp.ag_as('A', $q$update public.orders set agreed_text = 'Mine.' where ref = 'VB-PPA01'$q$), '') !~ '^ok [1-9]'
  and pg_temp.ag_order('VB-PPA01') ->> 'agreed_text' = 'I agree to the shop''s words.',
  'nor the customer, on their own order');
select pg_temp.ag_check(pg_temp.ag_as('visitor', $q$update public.orders set agreed_text = 'x' where ref = 'VB-PPA01'$q$) ~ '^(ok 0|ERR 42501)',
  'nor a visitor');
rollback;

begin;
select pg_temp.ag_check(pg_temp.ag_as('server', $q$insert into public.orders (id, ref, name, total, currency, status, agreed_at, agreed_click_at, agreed_ip, agreed_text)
    values ('e5e5e5e5-0000-4000-8000-000000000097', 'VB-AG097', 'Restored', 100, 'ZMW', 'pending', now(), now() - interval '9 seconds', '2001:db8::7', 'Restored words.')$q$) = 'ok 1'
  and pg_temp.ag_order('VB-AG097') ->> 'agreed_ip' = '2001:db8::7',
  'an order put back from a backup with the server''s key keeps its agreement; an IPv6 address is kept as one');
select pg_temp.ag_check(pg_temp.ag_as('clerk', $q$insert into public.orders (id, ref, name, total, currency, status, agreed_at, agreed_text)
    values ('e5e5e5e5-0000-4000-8000-000000000098', 'VB-AG098', 'Made up', 100, 'ZMW', 'pending', now(), 'Made-up words.')$q$) ~ '^ERR (42501|P0001)',
  'nobody signed in can write an order with an agreement already on it');
update public.orders set agreed_text = 'Corrected by the owner of the database.' where ref = 'VB-AG097';
select pg_temp.ag_check(pg_temp.ag_order('VB-AG097') ->> 'agreed_text' = 'Corrected by the owner of the database.',
  'the database''s owner, in the SQL Editor, is not stopped: it owns the database (as the file says)');
rollback;


-- 2) ITS SHAPE ------------------------------------------------------------------------------
begin;
select pg_temp.ag_check(pg_temp.ag_as('server', $q$update public.orders set agreed_ip = '203.0.113.9' where ref = 'VB-PPA01'$q$) ~ '^ERR 23514',
  'an IP address without the time of agreeing is refused: nothing of it without that time');
select pg_temp.ag_check(pg_temp.ag_as('server', $q$update public.orders set agreed_at = now(), agreed_ip = 'not-an-address', agreed_text = 'x' where ref = 'VB-PPA01'$q$) ~ '^ERR 22P02',
  'an IP address that is not one is refused');
select pg_temp.ag_check(pg_temp.ag_as('server', $q$update public.orders set agreed_at = now(), agreed_text = '' where ref = 'VB-PPA01'$q$) ~ '^ERR 23514'
  and pg_temp.ag_as('server', format('update public.orders set agreed_at = now(), agreed_text = %L where ref = %L', repeat('w', 1001), 'VB-PPA01')) ~ '^ERR 23514',
  'words empty, or longer than 1,000 letters, are refused');
select pg_temp.ag_check(pg_temp.ag_as('server', $q$update public.orders set agreed_at = now(), agreed_click_at = now() + interval '1 minute', agreed_text = 'x' where ref = 'VB-PPA01'$q$) ~ '^ERR 23514'
  and pg_temp.ag_as('server', $q$update public.orders set agreed_at = now(), agreed_click_at = now() - interval '25 hours', agreed_text = 'x' where ref = 'VB-PPA01'$q$) ~ '^ERR 23514',
  'ticked after the order arrived, or more than a day before, is refused');
select pg_temp.ag_check(pg_temp.ag_as('server', $q$update public.orders set agreed_at = now(), agreed_text = 'Words only.' where ref = 'VB-PPA01'$q$) = 'ok 1',
  'the time of agreeing and the words, without the time of ticking or an address the website could not read: kept');
rollback;


-- 3) WHO READS IT ---------------------------------------------------------------------------
begin;
select pg_temp.ag_check(pg_temp.ag_as('server', pg_temp.ag_keep('VB-PPA01', '203.0.113.9', 'I agree to the shop''s words.')) = 'ok 1',
  'an agreement kept on Alice''s order, to read');
select pg_temp.ag_check(pg_temp.ag_as('clerk', $q$select host(agreed_ip) from public.orders where ref = 'VB-PPA01'$q$, true) = 'ok 203.0.113.9'
  and pg_temp.ag_as('owner', $q$select agreed_text from public.orders where ref = 'VB-PPA01'$q$, true) = 'ok I agree to the shop''s words.',
  'the orders clerk and the owner read it (Admin > Orders)');
select pg_temp.ag_check(pg_temp.ag_as('A', $q$select host(agreed_ip) from public.orders where ref = 'VB-PPA01'$q$, true) = 'ok 203.0.113.9',
  'the customer reads it on their own order (it is in Account > Your data)');
select pg_temp.ag_check(pg_temp.ag_as('A', $q$select count(*) from public.orders where ref = 'VB-PPB01'$q$, true) = 'ok 0'
  and pg_temp.ag_as('chat', $q$select count(*) from public.orders where agreed_at is not null$q$, true) ~ '^(ok 0|ERR 42501)'
  and pg_temp.ag_as('visitor', $q$select count(*) from public.orders where agreed_at is not null$q$, true) ~ '^(ok 0|ERR 42501)',
  'not another customer''s, not the member of staff who only answers chats, not a visitor');
rollback;


-- 4) THE WELCOME'S RECORD -------------------------------------------------------------------
begin;
select pg_temp.ag_check(pg_temp.ag_as('server', $q$update public.subscribers set welcomed_at = now(), welcome_tried_at = now(), welcome_error = null, welcome_tries = 1
    where email = 'alice.privacy@mail.test'$q$) = 'ok 1',
  'the website''s server records a welcome sent');
select pg_temp.ag_check(pg_temp.ag_as('owner', $q$update public.subscribers set welcomed_at = now() where email = 'bob.privacy@mail.test'$q$)
    ~ '^ERR P0001 the welcome email''s record is kept by the website only'
  and pg_temp.ag_as('owner', $q$update public.subscribers set welcome_error = null, welcome_tries = 0 where email = 'alice.privacy@mail.test'$q$)
    ~ '^ERR P0001 the welcome email''s record is kept by the website only',
  'the owner cannot make a welcome look sent, nor rub out a try');
select pg_temp.ag_check(pg_temp.ag_as('owner', $q$update public.subscribers set unsubscribed_at = now() where email = 'alice.privacy@mail.test'$q$) = 'ok 1'
  and pg_temp.ag_as('owner', $q$update public.subscribers set unsubscribed_at = null where email = 'alice.privacy@mail.test'$q$) = 'ok 1'
  and (select welcome_tries from public.subscribers where email = 'alice.privacy@mail.test') = 1,
  'and still takes somebody off the list and puts them back, as before, the record untouched');
select pg_temp.ag_check(pg_temp.ag_as('owner', $q$insert into public.subscribers (email) values ('added.by.hand@mail.test')$q$) = 'ok 1'
  and pg_temp.ag_as('owner', $q$insert into public.subscribers (email, welcomed_at) values ('made.up@mail.test', now())$q$)
    ~ '^ERR P0001 the welcome email''s record is kept by the website only',
  'an address added by an administrator starts with no record; one claiming a welcome is refused');
select pg_temp.ag_check(pg_temp.ag_as('server', $q$select public.newsletter_join('joined.now@mail.test', '198.51.100.97') ->> 'state'$q$, true) = 'ok joined'
  and pg_temp.ag_welcome('joined.now@mail.test') = '(,,,0)',
  'joining starts the record empty, for the website to fill in', pg_temp.ag_welcome('joined.now@mail.test'));
select pg_temp.ag_check(pg_temp.ag_as('server', $q$update public.subscribers set welcome_error = 'the server said: 550 relay.internal' where email = 'joined.now@mail.test'$q$) ~ '^ERR 23514'
  and pg_temp.ag_as('server', $q$update public.subscribers set welcome_tries = -1 where email = 'joined.now@mail.test'$q$) ~ '^ERR 23514',
  'only the website''s own reasons are kept, never a mail server''s words; tries never below nought');
select pg_temp.ag_check(pg_temp.ag_as('server', $q$update public.subscribers set welcome_tried_at = now(), welcome_error = 'unconfirmed', welcome_tries = 1
    where email = 'joined.now@mail.test'$q$) = 'ok 1',
  'every reason the website can give is one the database takes (here: may have arrived)');
select pg_temp.ag_check(pg_temp.ag_as('chat', $q$select count(*) from public.subscribers$q$, true) ~ '^(ok 0|ERR 42501)'
  and pg_temp.ag_as('A', $q$select count(*) from public.subscribers$q$, true) ~ '^(ok 0|ERR 42501)'
  and pg_temp.ag_as('owner', $q$select welcome_error from public.subscribers where email = 'joined.now@mail.test'$q$, true) = 'ok unconfirmed',
  'the owner reads it (Admin > Subscribers); the chat-only member of staff and a customer read no subscriber at all');
rollback;


-- 5) THIRTY AN HOUR BY THEMSELVES -----------------------------------------------------------
begin;
create temp table ag_t5 as
  select n, pg_temp.ag_as('server', $q$select public.throttle('welcome_auto', 'shop', 30, interval '1 hour')$q$) as r
    from generate_series(1, 31) n;
select pg_temp.ag_check((select count(*) from ag_t5 where r ~ '^ok') = 30
  and (select r from ag_t5 where n = 31) ~ 'Too many',
  'thirty welcomes an hour go by themselves; the thirty-first waits (the website reads "Too many")',
  (select r from ag_t5 where n = 31));
rollback;


-- 6) THE TRIGGERS' RULES, AND THE FILE RUN AGAIN ---------------------------------------------
select pg_temp.ag_check((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('orders_agreement_guard', 'subscribers_welcome_guard')
     and 'search_path=""' = any (p.proconfig) and not p.prosecdef) = 2
  and not has_function_privilege('authenticated', 'public.subscribers_welcome_guard()', 'execute')
  and not has_function_privilege('anon', 'public.orders_agreement_guard()', 'execute'),
  'both triggers fix their search path, run with the rights of whoever made the change, and are nobody''s to call');
select pg_temp.ag_check(pg_temp.ag_order('VB-PPB01') ->> 'agreed_text' = 'Kept before the file was run again.'
  and pg_temp.ag_order('VB-PPB01') ->> 'agreed_ip' = '198.51.100.97',
  'supabase-agreement.sql, run again over an order whose agreement was kept, kept it',
  pg_temp.ag_order('VB-PPB01')::text);
-- Put back as it was (tools/db-check.sh wrote it, as the database's owner).
update public.orders set agreed_at = null, agreed_click_at = null, agreed_ip = null, agreed_text = null where ref = 'VB-PPB01';


-- THE ANSWER --------------------------------------------------------------------------------
reset role;
select case when f.n = 0 and t.n > 0
            then E'\n  the checkout agreement and the welcome record in the database: all ' || t.n || ' checks passed'
            else E'\n  ✗ ' || f.n || ' of ' || t.n || ' checks FAILED' end
  from (select case when is_called then last_value else 0 end as n from pg_temp.ag_total) t,
       (select case when is_called then last_value else 0 end as n from pg_temp.ag_failed) f;
