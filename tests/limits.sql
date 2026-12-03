-- ===========================================================================
-- THE LIMITS, THE POLICY REPORTS AND THE PRIVACY PROOF'S FIXES, IN THE
-- DATABASE (build 94, supabase-limits.sql)
--
-- Runs on the scratch database tools/db-check.sh builds (its step 9),
-- after every setup file, the hardening, the files made after it,
-- supabase-limits.sql and the privacy proof, whose people it uses. Every
-- part runs in a transaction that is undone at its end, so nothing it does
-- stays. Never run it on the shop's own Supabase.
--
-- Each attempt is made as a person, the way the website's database
-- interface would make it (pg_temp.lt_as): a visitor, Alice (a customer),
-- the member of staff who only answers chats, the one who only handles
-- orders, an administrator, the owner, or the website's server with its own
-- key; each from an internet address of its own.
--
--   1. the visit record: 600 page events a minute from one connection
--   2. "here now": 60 new visits in ten minutes from one connection
--   3. the policy reports: written by the server only, one line per kind
--      per day, at most 20 a time and 500 kinds a day, seven days kept
--   4. the week in Admin > Settings > Security: who may see it
--   5. and its verdict: watching, reports, no card payment, clean
--   6. who wrote it is who was signed in; a sent message stays as sent
--   7. deleting a chat needs "Delete chats", however it is asked
--   8. nobody through the website can empty a table, now or in a table
--      made later
--   9. the counter: read by nobody through the website, kept two days
-- ===========================================================================
\set ON_ERROR_STOP 0
\set QUIET 1
\pset tuples_only on
\pset format unaligned
set client_min_messages = warning;
reset role;
select set_config('request.jwt.claims', '', false), set_config('request.headers', '', false);

-- Each check is printed the moment it is made, and counted in two
-- sequences: undoing a part (every part is undone) takes back what it did,
-- but never a sequence's count, nor a line already printed.
create temp sequence lt_total;
create temp sequence lt_failed;
create or replace function pg_temp.lt_check(p_ok boolean, p_what text, p_got text default null) returns text language plpgsql as $$
begin
  perform nextval('pg_temp.lt_total');
  if coalesce(p_ok, false) then return '  ✓ ' || p_what; end if;
  perform nextval('pg_temp.lt_failed');
  return '  ✗ ' || p_what || coalesce(E'\n      got: ' || left(p_got, 400), '');
end $$;

-- The people, as the privacy proof made them.
create or replace function pg_temp.lt_sub(p_who text) returns text language sql immutable as $$
  select case p_who when 'A'     then 'a1a1a1a1-0000-4000-8000-000000000001'
                    when 'chat'  then 'c3c3c3c3-0000-4000-8000-000000000001'
                    when 'clerk' then 'd4d4d4d4-0000-4000-8000-000000000001'
                    when 'owner' then '00000000-0000-0000-0000-0000000000a1' end $$;

-- Does p_sql as p_who, from p_addr, and comes back as the checks' own
-- user. 'ok <rows>' (or 'ok <value>' with p_value), or 'ERR <code> <words>'.
create or replace function pg_temp.lt_as(p_who text, p_addr text, p_sql text, p_value boolean default false)
returns text language plpgsql as $$
declare v_out text; v_n bigint; v_val text;
begin
  perform set_config('request.headers',
    case when p_addr is null then '' else json_build_object('x-forwarded-for', p_addr)::text end, false);
  if p_who = 'visitor' then
    perform set_config('request.jwt.claims', '{"role":"anon"}', false);
    execute 'set role anon';
  elsif p_who = 'server' then
    perform set_config('request.jwt.claims', '{"role":"service_role"}', false);
    execute 'set role service_role';
  else
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.lt_sub(p_who), 'role', 'authenticated',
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

-- The week, as the owner sees it.
create or replace function pg_temp.lt_week() returns jsonb language plpgsql as $$
declare v text;
begin
  v := pg_temp.lt_as('owner', '198.51.100.90', 'select public.csp_week()::text', true);
  if v !~ '^ok ' then return jsonb_build_object('error', v); end if;
  return substr(v, 4)::jsonb;
end $$;

select pg_temp.lt_check(
  (select count(*) from public.admins where id::text in (pg_temp.lt_sub('chat'), pg_temp.lt_sub('clerk'), pg_temp.lt_sub('owner'))) = 3
  and to_regprocedure('public.csp_note(jsonb)') is not null,
  'the privacy proof''s people and supabase-limits.sql are here');


-- 1) THE VISIT RECORD, PER CONNECTION --------------------------------------------
begin;
insert into public.rate_events (bucket, key) select 'site_events', '203.0.113.71' from generate_series(1, 599);
create temp table lt_r1 as select
  pg_temp.lt_as('visitor', '203.0.113.71', $q$insert into public.site_events (kind, path, visitor, session, device)
                values ('page_view', '/', 'limits-visitor-0001', 'limits-session-0001', 'mobile')$q$) as the600th,
  pg_temp.lt_as('visitor', '203.0.113.71', $q$insert into public.site_events (kind, path, visitor, session, device)
                values ('page_view', '/', 'limits-visitor-0002', 'limits-session-0002', 'mobile')$q$) as the601st,
  pg_temp.lt_as('visitor', '203.0.113.72', $q$insert into public.site_events (kind, path, visitor, session, device)
                values ('page_view', '/', 'limits-visitor-0003', 'limits-session-0003', 'mobile')$q$) as other,
  pg_temp.lt_as('A', '203.0.113.71', $q$insert into public.site_events (kind, path, visitor, session, device)
                values ('page_view', '/', 'limits-visitor-0004', 'limits-session-0004', 'mobile')$q$) as signedin;
select pg_temp.lt_check(the600th = 'ok 1', 'the visit record: the 600th page event in a minute from one connection is kept', the600th) from lt_r1;
select pg_temp.lt_check(the601st ~ '^ERR P0429 Too many', 'the 601st is refused, with the counter''s own words', the601st) from lt_r1;
select pg_temp.lt_check(signedin ~ '^ERR P0429', 'signing in makes no difference: it is the connection that is counted', signedin) from lt_r1;
select pg_temp.lt_check(other = 'ok 1', 'another connection is not held back by it', other) from lt_r1;
insert into public.site_events (kind, path, visitor, session, device)
values ('page_view', '/', 'limits-visitor-0005', 'limits-session-0005', 'mobile');
select pg_temp.lt_check(
  (select count(*) from public.site_events where visitor = 'limits-visitor-0005') = 1
  and not exists (select 1 from public.rate_events where bucket = 'site_events' and key = 'unknown'),
  'a row with no internet address (a restore, the SQL Editor) is kept and not counted');
select pg_temp.lt_check(
  (select count(*) from public.rate_events where bucket = 'site_events' and key = '203.0.113.71') = 600
  and not exists (select 1 from public.site_events e join public.rate_events r on r.key = e.visitor or r.key = e.session),
  'the counter holds the address and the time, nothing of the visit''s');
rollback;


-- 2) "HERE NOW": NEW VISITS PER CONNECTION -----------------------------------------
begin;
insert into public.rate_events (bucket, key) select 'site_beat_new', '203.0.113.73' from generate_series(1, 60);
insert into public.site_presence (session, seen_at, device) values ('limits-beat-old-0001', now() - interval '5 minutes', 'desktop');
create temp table lt_r2 as select
  pg_temp.lt_as('visitor', '203.0.113.73', $q$select public.site_beat('limits-beat-new-0001', 'mobile')$q$) as over,
  pg_temp.lt_as('visitor', '203.0.113.74', $q$select public.site_beat('limits-beat-new-0002', 'mobile')$q$) as other,
  pg_temp.lt_as('visitor', '203.0.113.73', $q$select public.site_beat('limits-beat-old-0001', null)$q$) as known;
select pg_temp.lt_check(over = 'ok 1' and not exists (select 1 from public.site_presence where session = 'limits-beat-new-0001'),
  '"here now": the 61st new visit in ten minutes from one connection is simply not counted, and nothing goes wrong for the browser', over) from lt_r2;
select pg_temp.lt_check(other = 'ok 1' and exists (select 1 from public.site_presence where session = 'limits-beat-new-0002'),
  'a new visit from another connection is counted') from lt_r2;
select pg_temp.lt_check(known = 'ok 1' and (select seen_at from public.site_presence where session = 'limits-beat-old-0001') > now() - interval '1 second',
  'a visit already here keeps beating from the same connection, over the limit or not') from lt_r2;
select pg_temp.lt_check((select count(*) from public.rate_events where bucket = 'site_beat_new' and key = '203.0.113.73') = 60,
  'and its beats are not counted as new visits');
rollback;


-- 3) THE POLICY REPORTS ------------------------------------------------------------
begin;
delete from public.csp_reports;
create temp table lt_r3 as select
  pg_temp.lt_as('visitor', '203.0.113.75', $q$select public.csp_note('[]'::jsonb)$q$) as visitor,
  pg_temp.lt_as('A',       '203.0.113.75', $q$select public.csp_note('[]'::jsonb)$q$) as customer,
  pg_temp.lt_as('owner',   '203.0.113.75', $q$select public.csp_note('[]'::jsonb)$q$) as owner,
  pg_temp.lt_as('visitor', '203.0.113.75', $q$insert into public.csp_reports (directive) values ('x')$q$) as direct;
select pg_temp.lt_check(visitor ~ '^ERR 42501' and customer ~ '^ERR 42501' and owner ~ '^ERR 42501',
  'reports are written by the website''s server only: not a visitor, not a customer, not even the owner', visitor || ' | ' || owner) from lt_r3;
select pg_temp.lt_check(direct ~ '^ERR 42501', 'and nobody writes the table directly', direct) from lt_r3;

create temp table lt_one as select '[{"directive":"script-src-elem","blocked":"https://x.example/a.js","page":"shop.test/","source":"shop.test/assets/app.js:3","sample":"","enforced":false}]'::jsonb as j;
select pg_temp.lt_as('server', null, format('select public.csp_note(%L::jsonb)', (select j from lt_one)), true) as first \gset lt_
select pg_temp.lt_as('server', null, format('select public.csp_note(%L::jsonb)', (select j from lt_one)), true) as second \gset lt_
select pg_temp.lt_check(:'lt_first' = 'ok 1' and :'lt_second' = 'ok 1'
  and (select count(*) from public.csp_reports) = 1 and (select n from public.csp_reports) = 2,
  'the same report twice: one line, counted twice', :'lt_first' || ' ' || :'lt_second');
select pg_temp.lt_as('server', null, format('select public.csp_note(%L::jsonb)',
  jsonb_set((select j from lt_one), '{0,enforced}', 'true'::jsonb)), true) as enf \gset lt_
select pg_temp.lt_check((select count(*) from public.csp_reports where enforced) = 1 and (select count(*) from public.csp_reports) = 2,
  'blocked and only reported are kept apart', :'lt_enf');
select pg_temp.lt_as('server', null, $q$select public.csp_note('{"directive":"x"}'::jsonb)$q$, true) as notarray \gset lt_
select pg_temp.lt_check(:'lt_notarray' = 'ok 0' and (select count(*) from public.csp_reports) = 2, 'anything but a list: nothing written', :'lt_notarray');
select pg_temp.lt_as('server', null, format('select public.csp_note(%L::jsonb)',
  (select jsonb_agg(jsonb_build_object('directive', 'img-src', 'blocked', 'https://i' || g || '.example', 'page', 'shop.test/'))
     from generate_series(1, 25) g)), true) as many \gset lt_
select pg_temp.lt_check(:'lt_many' = 'ok 20' and (select count(*) from public.csp_reports where directive = 'img-src') = 20,
  'twenty-five in one post: twenty kept', :'lt_many');
select pg_temp.lt_as('server', null, format('select public.csp_note(%L::jsonb)',
  jsonb_build_array(jsonb_build_object('directive', repeat('d', 100), 'blocked', repeat('b', 500), 'page', repeat('p', 500),
                                       'source', repeat('s', 500), 'sample', repeat('x', 100)))), true) as long \gset lt_
select pg_temp.lt_check((select char_length(directive) = 40 and char_length(blocked) = 200 and char_length(page) = 200
                                and char_length(source) = 220 and char_length(sample) = 40
                           from public.csp_reports where directive like 'ddd%'),
  'anything long is cut to its size, never refused', :'lt_long');

delete from public.csp_reports;
insert into public.csp_reports (directive, blocked) select 'font-src', 'https://f' || g || '.example' from generate_series(1, 500) g;
select pg_temp.lt_as('server', null, $q$select public.csp_note('[{"directive":"media-src","blocked":"https://new.example"},{"directive":"font-src","blocked":"https://f7.example"}]'::jsonb)$q$, true) as capped \gset lt_
select pg_temp.lt_check(:'lt_capped' = 'ok 1' and (select count(*) from public.csp_reports) = 500
  and not exists (select 1 from public.csp_reports where directive = 'media-src')
  and (select n from public.csp_reports where blocked = 'https://f7.example') = 2,
  'at 500 kinds in a day a new kind is not added, and a known one is still counted', :'lt_capped');

delete from public.csp_reports;
insert into public.csp_reports (day, directive) values
  (((now() at time zone 'Africa/Lusaka')::date - 8), 'eight-days'),
  (((now() at time zone 'Africa/Lusaka')::date - 7), 'seven-days');
select pg_temp.lt_as('server', null, format('select public.csp_note(%L::jsonb)', (select j from lt_one)), true) as pruned \gset lt_
select pg_temp.lt_check(not exists (select 1 from public.csp_reports where directive = 'eight-days')
  and exists (select 1 from public.csp_reports where directive = 'seven-days'),
  'kept seven days before today, then gone with the next report');
select pg_temp.lt_check(
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'csp_reports'
      and column_name ~ 'addr|ip|session|visitor|user|email|agent') = 0,
  'a report keeps no internet address, visit, account or browser');
rollback;


-- 4) THE WEEK: WHO MAY SEE IT --------------------------------------------------------
create temp table lt_r4 as select
  pg_temp.lt_as('visitor', '198.51.100.91', 'select public.csp_week()::text', true) as visitor,
  pg_temp.lt_as('A',       '198.51.100.92', 'select public.csp_week()::text', true) as customer,
  pg_temp.lt_as('chat',    '198.51.100.93', 'select public.csp_week()::text', true) as chat,
  pg_temp.lt_as('clerk',   '198.51.100.94', 'select public.csp_week()::text', true) as clerk,
  pg_temp.lt_as('owner',   '198.51.100.96', 'select public.csp_week()::text', true) as owner,
  pg_temp.lt_as('visitor', '198.51.100.91', 'select count(*) from public.csp_reports', true) as vread,
  pg_temp.lt_as('owner',   '198.51.100.96', 'select count(*) from public.csp_reports', true) as oread;
select pg_temp.lt_check(visitor ~ '^ERR 42501' and customer ~ '^ERR 42501' and chat ~ '^ERR 42501' and clerk ~ '^ERR 42501',
  'the week is not shown to a visitor, a customer, or staff without Settings ticked', customer || ' | ' || chat) from lt_r4;
select pg_temp.lt_check(owner ~ '^ok \{', 'the owner sees it', owner) from lt_r4;
select pg_temp.lt_check(vread ~ '^ERR 42501' and oread ~ '^ERR 42501', 'and the reports themselves are read only through it, by nobody directly', oread) from lt_r4;


begin;
update public.site_settings set data = jsonb_set(data, '{pp_clerk,permissions,settings}', 'true'::jsonb) where key = 'roles';
select pg_temp.lt_as('clerk', '198.51.100.94', 'select public.csp_week()::text', true) as ticked \gset lt_
select pg_temp.lt_check(:'lt_ticked' ~ '^ok \{', 'and so does a member of staff once their role has Settings ticked', :'lt_ticked');
rollback;


-- 5) THE WEEK'S VERDICT ---------------------------------------------------------------
begin;
delete from public.csp_reports;
update public.csp_watch set since = now();
select pg_temp.lt_week() ->> 'verdict' as v, pg_temp.lt_week() ->> 'daysKept' as d \gset lt_
select pg_temp.lt_check(:'lt_v' = 'watching' and :'lt_d' = '0', 'watching: fewer than seven whole days kept', :'lt_v');
update public.csp_watch set since = now() - interval '8 days';
delete from public.site_settings where key = 'payments';
select pg_temp.lt_week() as w \gset lt_
select pg_temp.lt_check((:'lt_w'::jsonb ->> 'verdict') = 'clean' and (:'lt_w'::jsonb ->> 'lencoCardOn') = 'false'
  and jsonb_array_length(:'lt_w'::jsonb -> 'days') = 7
  and (:'lt_w'::jsonb -> 'days' -> 6 ->> 'day') = ((now() at time zone 'Africa/Lusaka')::date)::text,
  'clean: a whole week kept, nothing reported, no card window on offer; seven days, ending today in Lusaka', :'lt_w');
insert into public.csp_reports (directive, blocked, n) values ('script-src-elem', 'https://other.example/x.js', 3);
select pg_temp.lt_week() as w \gset lt_
select pg_temp.lt_check((:'lt_w'::jsonb ->> 'verdict') = 'reports' and (:'lt_w'::jsonb ->> 'total') = '3'
  and (:'lt_w'::jsonb -> 'kinds' -> 0 ->> 'blocked') = 'https://other.example/x.js',
  'reports: something was reported this week, and what', :'lt_w'::jsonb ->> 'verdict');
delete from public.csp_reports;
insert into public.site_settings (key, data) values ('payments',
  '{"onlineEnabled": true, "lencoEnabled": true, "lencoCard": true, "onlineMode": "live"}'::jsonb)
  on conflict (key) do update set data = excluded.data;
select pg_temp.lt_week() as w \gset lt_
select pg_temp.lt_check((:'lt_w'::jsonb ->> 'verdict') = 'no_card_payment' and (:'lt_w'::jsonb ->> 'lencoCardOn') = 'true',
  'no card payment: Lenco''s card window is on offer and no Live card payment went through it this week', :'lt_w'::jsonb ->> 'verdict');
insert into public.payments (tx_ref, provider, method, mode, status, amount, currency)
values ('VB-LIMT1-0000000001', 'lenco', 'card', 'test', 'paid', 100, 'ZMW');
insert into public.payments (tx_ref, provider, method, mode, status, amount, currency, created_at)
values ('VB-LIMT2-0000000002', 'lenco', 'card', 'live', 'paid', 100, 'ZMW', now() - interval '8 days');
insert into public.payments (tx_ref, provider, method, mode, status, amount, currency)
values ('VB-LIMT3-0000000003', 'lenco', 'card', 'live', 'failed', 100, 'ZMW');
select pg_temp.lt_week() ->> 'verdict' as v \gset lt_
select pg_temp.lt_check(:'lt_v' = 'no_card_payment',
  'a test payment, a live one from before the week, or one that failed does not count', :'lt_v');
insert into public.payments (tx_ref, provider, method, mode, status, amount, currency)
values ('VB-LIMT4-0000000004', 'lenco', 'card', 'live', 'paid', 100, 'ZMW');
select pg_temp.lt_week() as w \gset lt_
select pg_temp.lt_check((:'lt_w'::jsonb ->> 'verdict') = 'clean' and (:'lt_w'::jsonb ->> 'cardPaymentsLivePaid') = '1',
  'clean: with one Live card payment paid through Lenco''s window this week, the whole policy can be enforced', :'lt_w'::jsonb ->> 'verdict');
insert into public.csp_reports (directive, blocked) select 'img-src', 'https://k' || g || '.example' from generate_series(1, 60) g;
select pg_temp.lt_week() as w \gset lt_
select pg_temp.lt_check(jsonb_array_length(:'lt_w'::jsonb -> 'kinds') = 50 and (:'lt_w'::jsonb ->> 'total') = '60',
  'sixty kinds: all counted, the fifty latest listed', jsonb_array_length(:'lt_w'::jsonb -> 'kinds')::text);
rollback;


-- 6) WHO WROTE IT IS WHO WAS SIGNED IN -----------------------------------------------
begin;
insert into public.chat_conversations (token, name) values ('limits-token-0000000000000000000000000000000000000001', 'Limits');
create temp table lt_conv as select id from public.chat_conversations where token = 'limits-token-0000000000000000000000000000000000000001';
create temp table lt_r6 as select
  pg_temp.lt_as('chat', '198.51.100.30', format(
    'insert into public.activity_log (actor_id, actor_email, action, module, record) values (%L, %L, %L, %L, %L)',
    pg_temp.lt_sub('owner'), 'owner@shop.test', 'changed', 'limits-test', 'limits-who-1')) as log,
  pg_temp.lt_as('chat', '198.51.100.30', format(
    'insert into public.chat_messages (conversation_id, sender, body, author_id) values (%L, %L, %L, %L)',
    (select id from lt_conv), 'customer', 'limits pretend', pg_temp.lt_sub('owner'))) as msg,
  pg_temp.lt_as('chat', '198.51.100.30', format(
    'insert into public.chat_notes (conversation_id, author_id, kind, body) values (%L, %L, %L, %L)',
    (select id from lt_conv), pg_temp.lt_sub('owner'), 'event', 'limits note')) as note;
select pg_temp.lt_check(log = 'ok 1' and (select actor_id::text = pg_temp.lt_sub('chat') and actor_email = 'chat.privacy@shop.test'
                                            from public.activity_log where record = 'limits-who-1'),
  'a line in the activity log carries the member of staff really signed in, whatever name it was given', log) from lt_r6;
select pg_temp.lt_check(msg = 'ok 1' and (select sender = 'shop' and author_id::text = pg_temp.lt_sub('chat')
                                            from public.chat_messages where body = 'limits pretend'),
  'a chat reply is the shop''s, by who sent it: never the customer''s, never another member of staff''s', msg) from lt_r6;
select pg_temp.lt_check(note = 'ok 1' and (select kind = 'note' and author_id::text = pg_temp.lt_sub('chat')
                                             from public.chat_notes where body = 'limits note'),
  'a chat note is a note, by who wrote it: the events in a chat are the database''s own', note) from lt_r6;
create temp table lt_r6b as select
  pg_temp.lt_as('chat', '198.51.100.30', $q$update public.chat_messages set body = 'limits changed' where body = 'limits pretend'$q$) as msg,
  pg_temp.lt_as('chat', '198.51.100.30', $q$update public.chat_notes set body = 'limits changed' where body = 'limits note'$q$) as note,
  pg_temp.lt_as('owner', '198.51.100.31', $q$update public.chat_messages set body = 'limits changed' where body = 'limits pretend'$q$) as owner;
select pg_temp.lt_check(not exists (select 1 from public.chat_messages where body = 'limits changed')
  and not exists (select 1 from public.chat_notes where body = 'limits changed'),
  'a sent message and a written note stay as they were, even for the owner', msg || ' | ' || note || ' | ' || owner) from lt_r6b;
select pg_temp.lt_as('visitor', '198.51.100.32', $q$select public.chat_send('limits-token-0000000000000000000000000000000000000001', 'limits from the customer')$q$, true) as sent \gset lt_
select pg_temp.lt_check((select sender from public.chat_messages where body = 'limits from the customer') = 'customer',
  'the customer''s own message, through the database''s chat_send(), is still the customer''s', :'lt_sent');
rollback;


-- 7) DELETING A CHAT NEEDS ITS TICK ---------------------------------------------------
begin;
insert into public.chat_conversations (token, name) values ('limits-token-0000000000000000000000000000000000000002', 'Limits');
create temp table lt_conv7 as select id from public.chat_conversations where token = 'limits-token-0000000000000000000000000000000000000002';
insert into public.chat_messages (conversation_id, sender, body) select id, 'customer', 'limits keep me' from lt_conv7;
create temp table lt_r7 as select
  pg_temp.lt_as('chat', '198.51.100.40', format('delete from public.chat_messages where conversation_id = %L', (select id from lt_conv7))) as msgs,
  pg_temp.lt_as('chat', '198.51.100.40', format('delete from public.chat_conversations where id = %L', (select id from lt_conv7))) as conv,
  pg_temp.lt_as('chat', '198.51.100.40', format('select public.chat_delete(%L)', (select id from lt_conv7))) as button;
select pg_temp.lt_check(msgs = 'ok 0' and conv = 'ok 0' and button ~ '^ERR'
  and exists (select 1 from public.chat_messages where body = 'limits keep me')
  and exists (select 1 from public.chat_conversations c join lt_conv7 x on x.id = c.id),
  'staff without "Delete chats" delete nothing, asked directly or through the button', msgs || ' | ' || conv || ' | ' || button) from lt_r7;
select pg_temp.lt_as('owner', '198.51.100.41', format('select public.chat_delete(%L)', (select id from lt_conv7))) as ownerdel \gset lt_
select pg_temp.lt_check(:'lt_ownerdel' ~ '^ok' and not exists (select 1 from public.chat_conversations c join lt_conv7 x on x.id = c.id),
  'the owner (every tick) still deletes a chat with the admin''s button', :'lt_ownerdel');
rollback;


-- 8) NOBODY THROUGH THE WEBSITE CAN EMPTY A TABLE -------------------------------------
select pg_temp.lt_check(count(*) = 0,
  'no table gives a visitor or a signed-in person TRUNCATE, TRIGGER or REFERENCES', string_agg(c.relname, ', '))
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind in ('r', 'p')
   and (has_table_privilege('anon', c.oid, 'TRUNCATE') or has_table_privilege('authenticated', c.oid, 'TRUNCATE')
     or has_table_privilege('anon', c.oid, 'TRIGGER') or has_table_privilege('authenticated', c.oid, 'TRIGGER')
     or has_table_privilege('anon', c.oid, 'REFERENCES') or has_table_privilege('authenticated', c.oid, 'REFERENCES'));
begin;
create temp table lt_r8 as select
  pg_temp.lt_as('visitor', '198.51.100.50', 'truncate public.site_events') as visitor,
  pg_temp.lt_as('owner', '198.51.100.51', 'truncate public.activity_log') as owner;
select pg_temp.lt_check(visitor ~ '^ERR 42501' and owner ~ '^ERR 42501', 'tried: refused for a visitor, and for the owner signed in to the admin', owner) from lt_r8;
rollback;
begin;
create table public.lt_made_later (id integer primary key);
select pg_temp.lt_check(not has_table_privilege('anon', 'public.lt_made_later', 'TRUNCATE')
  and not has_table_privilege('authenticated', 'public.lt_made_later', 'TRUNCATE')
  and not has_table_privilege('authenticated', 'public.lt_made_later', 'TRIGGER')
  and has_table_privilege('service_role', 'public.lt_made_later', 'TRUNCATE'),
  'a table made later in the SQL Editor comes without them too; the server''s key keeps every right');
rollback;


-- 9) THE COUNTER ---------------------------------------------------------------------------
begin;
insert into public.rate_events (bucket, key, at) values ('limits-test', '203.0.113.99', now() - interval '3 days'),
                                                         ('limits-test', '203.0.113.98', now() - interval '1 day');
create temp table lt_r9 as select
  pg_temp.lt_as('visitor', '198.51.100.60', 'select count(*) from public.rate_events', true) as visitor,
  pg_temp.lt_as('owner',   '198.51.100.61', 'select count(*) from public.rate_events', true) as owner,
  pg_temp.lt_as('server', null, $q$select public.site_prune(400, 'Africa/Lusaka')$q$, true) as pruned;
select pg_temp.lt_check(visitor ~ '^ERR 42501|^ok 0$' and owner ~ '^ERR 42501|^ok 0$',
  'the counter''s addresses are read by nobody through the website, the owner included', visitor || ' | ' || owner) from lt_r9;
select pg_temp.lt_check(pruned ~ '^ok' and not exists (select 1 from public.rate_events where key = '203.0.113.99')
  and exists (select 1 from public.rate_events where key = '203.0.113.98'),
  'kept two days: the daily tidy (site-prune) removes older', pruned) from lt_r9;
rollback;


-- THE ANSWER --------------------------------------------------------------------------------
reset role;
select case when f.n = 0 and t.n > 0
            then E'\n  limits in the database: all ' || t.n || ' checks passed'
            else E'\n  ✗ ' || f.n || ' of ' || t.n || ' checks FAILED' end
  from (select case when is_called then last_value else 0 end as n from pg_temp.lt_total) t,
       (select case when is_called then last_value else 0 end as n from pg_temp.lt_failed) f;
