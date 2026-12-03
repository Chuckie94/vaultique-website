-- ===========================================================================
-- THE JOBS' RECORD AND THE MONITOR'S ALERTS, IN THE DATABASE
-- (build 95, supabase-monitor.sql)
--
-- Runs on the scratch database tools/db-check.sh builds (its step 10),
-- after every setup file, the hardening, the files made after it, the
-- privacy proof (whose people it uses) and supabase-monitor.sql run once
-- more after the proof wrote its rows. Every part runs in a transaction
-- that is undone at its end, so nothing it does stays. Never run it on the
-- shop's own Supabase.
--
-- Each attempt is made as a person, the way the website's database
-- interface would make it (pg_temp.mt_as): a visitor, Alice (a customer),
-- the member of staff who only answers chats, the one who only handles
-- orders, the owner, or the website's server with its own key.
--
--   1. who may call what: only the server writes; nobody signed in writes
--      a table directly, the owner included
--   2. a job's run, noted: its line and its standing; a failure, failures
--      in a row, working again; a name or a result that is not one is
--      refused; long words cut, a run's time kept within an hour
--   3. what the monitor found: opened, found again, sent, quiet, sent again
--      after the quiet time, lowered and raised again, put right, found
--      again later as a new one; refused whole when one problem is wrong;
--      at most 60 at once
--   4. kept for their time: runs 14 days, alerts put right 90, open ones
--      until put right
--   5. who reads the record: the owner and a role with Settings ticked;
--      not the chat-only, the orders-only, a customer or a visitor
--   6. the slowest requests: statistics off, statistics that cannot be
--      read, and from them the five slowest of the website's own
--   7. the security counts: counts only, for the owner and the server
--   8. the tables' rules, and supabase-monitor.sql run again keeping what
--      was recorded
-- ===========================================================================
\set ON_ERROR_STOP 0
\set QUIET 1
\pset tuples_only on
\pset format unaligned
set client_min_messages = warning;
reset role;
select set_config('request.jwt.claims', '', false), set_config('request.headers', '', false);

-- Each check is printed the moment it is made, and counted in two
-- sequences: undoing a part takes back what it did, but never a sequence's
-- count, nor a line already printed.
create temp sequence mt_total;
create temp sequence mt_failed;
create or replace function pg_temp.mt_check(p_ok boolean, p_what text, p_got text default null) returns text language plpgsql as $$
begin
  perform nextval('pg_temp.mt_total');
  if coalesce(p_ok, false) then return '  ✓ ' || p_what; end if;
  perform nextval('pg_temp.mt_failed');
  return '  ✗ ' || p_what || coalesce(E'\n      got: ' || left(p_got, 500), '');
end $$;

-- The people, as the privacy proof made them.
create or replace function pg_temp.mt_sub(p_who text) returns text language sql immutable as $$
  select case p_who when 'A'     then 'a1a1a1a1-0000-4000-8000-000000000001'
                    when 'chat'  then 'c3c3c3c3-0000-4000-8000-000000000001'
                    when 'clerk' then 'd4d4d4d4-0000-4000-8000-000000000001'
                    when 'owner' then '00000000-0000-0000-0000-0000000000a1' end $$;

-- Does p_sql as p_who and comes back as the checks' own user.
-- 'ok <rows>' (or 'ok <value>' with p_value), or 'ERR <code> <words>'.
create or replace function pg_temp.mt_as(p_who text, p_sql text, p_value boolean default false)
returns text language plpgsql as $$
declare v_out text; v_n bigint; v_val text;
begin
  perform set_config('request.headers', json_build_object('x-forwarded-for', '198.51.100.95')::text, false);
  if p_who = 'visitor' then
    perform set_config('request.jwt.claims', '{"role":"anon"}', false);
    execute 'set role anon';
  elsif p_who = 'server' then
    perform set_config('request.jwt.claims', '{"role":"service_role"}', false);
    execute 'set role service_role';
  else
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.mt_sub(p_who), 'role', 'authenticated',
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

-- The monitor's run, as the server makes it: monitor_sync's answer, or
-- {"error": ...}.
create or replace function pg_temp.mt_sync(p_problems text, p_quiet integer default 360) returns jsonb language plpgsql as $$
declare v text;
begin
  v := pg_temp.mt_as('server', format('select public.monitor_sync(%L::jsonb, %s)::text', p_problems, p_quiet), true);
  if v !~ '^ok ' then return jsonb_build_object('error', v); end if;
  return substr(v, 4)::jsonb;
end $$;

-- Any call that answers with JSON, as p_who.
create or replace function pg_temp.mt_json(p_who text, p_sql text) returns jsonb language plpgsql as $$
declare v text;
begin
  v := pg_temp.mt_as(p_who, 'select (' || p_sql || ')::text', true);
  if v !~ '^ok ' then return jsonb_build_object('error', v); end if;
  return substr(v, 4)::jsonb;
end $$;

-- One job's standing, and one open alert, as they are now.
create or replace function pg_temp.mt_job(p_job text) returns jsonb language sql as $$
  select to_jsonb(h) from public.job_health h where h.job = p_job $$;
create or replace function pg_temp.mt_open(p_key text) returns jsonb language sql as $$
  select to_jsonb(a) from public.monitor_alerts a where a.key = p_key and a.resolved_at is null $$;
-- The keys in a list of alerts (due, resolved), in order.
create or replace function pg_temp.mt_keys(p jsonb) returns text language sql immutable as $$
  select coalesce(string_agg(e ->> 'key', ',' order by n), '') from jsonb_array_elements(coalesce(p, '[]'::jsonb)) with ordinality x(e, n) $$;

select pg_temp.mt_check(
  (select count(*) from public.admins where id::text in (pg_temp.mt_sub('chat'), pg_temp.mt_sub('clerk'), pg_temp.mt_sub('owner'))) = 3
  and to_regprocedure('public.monitor_sync(jsonb,integer)') is not null,
  'the privacy proof''s people and supabase-monitor.sql are here');


-- 1) WHO MAY CALL WHAT -------------------------------------------------------------
begin;
create temp table mt_r1 as select
  pg_temp.mt_as('visitor', $q$select public.job_note('pay-reconcile', 'ok')$q$) as v_note,
  pg_temp.mt_as('visitor', $q$select public.monitor_sync('[]'::jsonb)$q$) as v_sync,
  pg_temp.mt_as('visitor', $q$select public.monitor_sent('{1}'::bigint[], 'email')$q$) as v_sent,
  pg_temp.mt_as('visitor', $q$select public.may_monitor()$q$, true) as v_may,
  pg_temp.mt_as('visitor', $q$select public.monitor_slow()$q$) as v_slow,
  pg_temp.mt_as('visitor', $q$select public.monitor_incidents(7)$q$) as v_inc,
  pg_temp.mt_as('A', $q$select public.job_note('pay-reconcile', 'ok')$q$) as a_note,
  pg_temp.mt_as('A', $q$select public.monitor_sync('[]'::jsonb)$q$) as a_sync,
  pg_temp.mt_as('A', $q$select public.monitor_sent('{1}'::bigint[], 'email')$q$) as a_sent,
  pg_temp.mt_as('owner', $q$select public.job_note('pay-reconcile', 'ok')$q$) as o_note,
  pg_temp.mt_as('owner', $q$select public.monitor_sync('[]'::jsonb)$q$) as o_sync,
  pg_temp.mt_as('owner', $q$select public.monitor_sent('{1}'::bigint[], 'email')$q$) as o_sent,
  pg_temp.mt_as('owner', $q$insert into public.job_runs (job, result) values ('mt-direct', 'ok')$q$) as o_ins,
  pg_temp.mt_as('owner', $q$update public.monitor_alerts set resolved_at = now()$q$) as o_upd,
  pg_temp.mt_as('owner', $q$delete from public.job_health$q$) as o_del,
  pg_temp.mt_as('A', $q$insert into public.monitor_alerts (key, level, title) values ('mt-a', 'critical', 'Made up')$q$) as a_ins,
  pg_temp.mt_as('visitor', $q$insert into public.job_runs (job, result) values ('mt-direct', 'failed')$q$) as v_ins;
select pg_temp.mt_check(v_note ~ '^ERR 42501' and v_sync ~ '^ERR 42501' and v_sent ~ '^ERR 42501'
  and v_may ~ '^ERR 42501' and v_slow ~ '^ERR 42501' and v_inc ~ '^ERR 42501',
  'a visitor may call none of the six', concat_ws(' | ', v_note, v_sync, v_sent, v_may, v_slow, v_inc)) from mt_r1;
select pg_temp.mt_check(a_note ~ '^ERR 42501' and a_sync ~ '^ERR 42501' and a_sent ~ '^ERR 42501',
  'a customer may not note a run, report problems or mark them sent', concat_ws(' | ', a_note, a_sync, a_sent)) from mt_r1;
select pg_temp.mt_check(o_note ~ '^ERR 42501' and o_sync ~ '^ERR 42501' and o_sent ~ '^ERR 42501',
  'nor may the owner signed in to the admin: only the server, with its own key', concat_ws(' | ', o_note, o_sync, o_sent)) from mt_r1;
select pg_temp.mt_check(o_ins ~ '^ERR 42501' and o_upd ~ '^ERR 42501' and o_del ~ '^ERR 42501' and a_ins ~ '^ERR 42501' and v_ins ~ '^ERR 42501',
  'nobody through the website writes, changes or removes a line directly, the owner included',
  concat_ws(' | ', o_ins, o_upd, o_del, a_ins, v_ins)) from mt_r1;
select pg_temp.mt_as('server', $q$select public.job_note('mt-grants', 'ok', 'from the server', 5)$q$) as srv \gset mt_
select pg_temp.mt_check(:'mt_srv' = 'ok 1' and pg_temp.mt_job('mt-grants') ->> 'runs' = '1',
  'the server notes a run with its own key', :'mt_srv');
rollback;


-- 2) A JOB'S RUN, NOTED ---------------------------------------------------------------
begin;
select pg_temp.mt_as('server', $q$select public.job_note('mt-job', 'ok', 'checked 3', 250)$q$) as n1 \gset mt_
select pg_temp.mt_check(:'mt_n1' = 'ok 1'
  and (select count(*) from public.job_runs where job = 'mt-job' and result = 'ok' and ms = 250 and detail = 'checked 3') = 1
  and (pg_temp.mt_job('mt-job') @> '{"runs": 1, "fails": 0, "fails_in_row": 0, "last_result": "ok", "last_ms": 250, "last_detail": "checked 3"}')
  and pg_temp.mt_job('mt-job') ->> 'last_ok_at' is not null and pg_temp.mt_job('mt-job') ->> 'last_fail_at' is null,
  'a job''s first run: one line in the runs, and its standing (worked, how long, what it did)', :'mt_n1' || ' ' || pg_temp.mt_job('mt-job')::text);
select pg_temp.mt_as('server', $q$select public.job_note('mt-job', 'failed', 'Lenco did not answer', 8000)$q$) as n2 \gset mt_
select pg_temp.mt_check(pg_temp.mt_job('mt-job') @> '{"runs": 2, "fails": 1, "fails_in_row": 1, "last_result": "failed", "last_detail": "Lenco did not answer", "last_ms": 8000}'
  and pg_temp.mt_job('mt-job') ->> 'last_ok_at' is not null and pg_temp.mt_job('mt-job') ->> 'last_fail_at' is not null,
  'a failed run: counted, with its reason; when it last worked is kept', pg_temp.mt_job('mt-job')::text);
select pg_temp.mt_as('server', $q$select public.job_note('  MT-Job ', ' FAILED', 'Lenco did not answer again', 8100)$q$) as n3 \gset mt_
select pg_temp.mt_check(:'mt_n3' = 'ok 1' and pg_temp.mt_job('mt-job') @> '{"runs": 3, "fails": 2, "fails_in_row": 2}'
  and (select count(*) from public.job_health where lower(job) = 'mt-job') = 1,
  'failures in a row are counted, the name and result read the same whatever their letters and spaces',
  :'mt_n3' || ' ' || pg_temp.mt_job('mt-job')::text);
select pg_temp.mt_as('server', $q$select public.job_note('mt-job', 'ok')$q$) as n4 \gset mt_
select pg_temp.mt_check(pg_temp.mt_job('mt-job') @> '{"runs": 4, "fails": 2, "fails_in_row": 0, "last_result": "ok", "last_ms": 0}'
  and pg_temp.mt_job('mt-job') -> 'last_detail' = 'null'::jsonb,
  'working again: the run of failures ends, the total stays, and the last failure''s words are not carried over',
  pg_temp.mt_job('mt-job')::text);
select pg_temp.mt_check((select count(*) from public.job_runs where job = 'mt-job') = 4
  and (select count(*) from public.job_runs where job = 'mt-job' and result = 'failed') = 2,
  'every run is a line of its own: four, two of them failed');
create temp table mt_r2 as select
  pg_temp.mt_as('server', $q$select public.job_note('pay reconcile', 'ok')$q$) as spaced,
  pg_temp.mt_as('server', $q$select public.job_note('', 'ok')$q$) as empty,
  pg_temp.mt_as('server', $q$select public.job_note('x', 'ok')$q$) as short,
  pg_temp.mt_as('server', $q$select public.job_note('1job', 'ok')$q$) as digit,
  pg_temp.mt_as('server', $q$select public.job_note(repeat('a', 41), 'ok')$q$) as long,
  pg_temp.mt_as('server', $q$select public.job_note('mt-job', 'maybe')$q$) as maybe,
  pg_temp.mt_as('server', $q$select public.job_note('mt-job', null)$q$) as noresult;
select pg_temp.mt_check(spaced ~ 'not a job''s name' and empty ~ 'not a job''s name' and short ~ 'not a job''s name'
  and digit ~ 'not a job''s name' and long ~ 'not a job''s name',
  'a name that is not a job''s is refused: spaces, empty, one letter, a digit first, too long',
  concat_ws(' | ', spaced, empty, short, digit, long)) from mt_r2;
select pg_temp.mt_check(maybe ~ 'a run is ok or failed' and noresult ~ 'a run is ok or failed',
  'a run is ok or failed, nothing else', concat_ws(' | ', maybe, noresult)) from mt_r2;
select pg_temp.mt_check((select count(*) from public.job_runs where job = 'mt-job') = 4
  and pg_temp.mt_job('mt-job') ->> 'runs' = '4',
  'and nothing of a refused one is written');
select pg_temp.mt_as('server', format('select public.job_note(%L, %L, %L, %s)', 'mt-long', 'failed', repeat('w', 300), 99999999)) as n5 \gset mt_
select pg_temp.mt_as('server', $q$select public.job_note('mt-neg', 'ok', '   ', -5)$q$) as n6 \gset mt_
select pg_temp.mt_check(:'mt_n5' = 'ok 1' and :'mt_n6' = 'ok 1'
  and (select char_length(detail) = 200 and ms = 3600000 from public.job_runs where job = 'mt-long')
  and (select detail is null and ms = 0 from public.job_runs where job = 'mt-neg'),
  'long words are cut to 200, a run''s time is kept between nothing and an hour, empty words are no words',
  :'mt_n5' || ' ' || :'mt_n6');
rollback;


-- 3) WHAT THE MONITOR FOUND -----------------------------------------------------------
begin;
-- Whatever is open now (the privacy proof's) is not in this first run.
select count(*) as before_open from public.monitor_alerts where resolved_at is null \gset mt_
create temp table mt_s1 as select pg_temp.mt_sync($j$[
  {"key": "job-late:pay-reconcile", "level": "critical", "title": "The payment check-up has not run", "detail": "Last ran 50 minutes ago."},
  {"key": "drill-due", "level": "warning", "title": "A restore drill is due"}]$j$) as s;
select pg_temp.mt_check(pg_temp.mt_keys(s -> 'due') = 'job-late:pay-reconcile' and s -> 'due' -> 0 -> 'sent_at' = 'null'::jsonb
  and (s ->> 'open')::int = 2,
  'a new critical problem is due to be sent at once; a warning is not (it waits for the daily summary)', s::text) from mt_s1;
select pg_temp.mt_check(jsonb_array_length(s -> 'resolved') = :mt_before_open
  and pg_temp.mt_open('privacy-proof') is null and pg_temp.mt_open('drill-due') @> '{"level": "warning", "times": 1}',
  'an open problem not found in this run is put right; each found is open, seen once', s::text) from mt_s1;
select pg_temp.mt_as('server', format('select public.monitor_sent(array[%s]::bigint[], %L)',
  (select s -> 'due' -> 0 ->> 'id' from mt_s1), 'email and phone'), true) as sent1 \gset mt_
select pg_temp.mt_check(:'mt_sent1' = 'ok 1' and pg_temp.mt_open('job-late:pay-reconcile') ->> 'sent_how' = 'email and phone'
  and pg_temp.mt_open('job-late:pay-reconcile') ->> 'sent_at' is not null,
  'once sent, it is marked: when, and how', :'mt_sent1');

create temp table mt_s2 as select pg_temp.mt_sync($j$[
  {"key": "job-late:pay-reconcile", "level": "critical", "title": "The payment check-up has not run", "detail": "Last ran 65 minutes ago."},
  {"key": "drill-due", "level": "warning", "title": "A restore drill is due"}]$j$) as s;
select pg_temp.mt_check(s -> 'due' = '[]'::jsonb and s -> 'resolved' = '[]'::jsonb and (s ->> 'open')::int = 2
  and pg_temp.mt_open('job-late:pay-reconcile') @> '{"times": 2, "detail": "Last ran 65 minutes ago."}'
  and (select count(*) from public.monitor_alerts where key = 'job-late:pay-reconcile') = 1,
  'found again: the same alert, seen twice, its words brought up to date, and not sent again within the quiet time', s::text) from mt_s2;

-- Six hours and a minute later, still there.
update public.monitor_alerts set sent_at = now() - interval '361 minutes' where key = 'job-late:pay-reconcile' and resolved_at is null;
create temp table mt_s3 as select
  pg_temp.mt_sync('[{"key": "job-late:pay-reconcile", "level": "critical", "title": "The payment check-up has not run"}, {"key": "drill-due", "level": "warning", "title": "A restore drill is due"}]', 720) as longer,
  pg_temp.mt_sync('[{"key": "job-late:pay-reconcile", "level": "critical", "title": "The payment check-up has not run"}, {"key": "drill-due", "level": "warning", "title": "A restore drill is due"}]') as six;
select pg_temp.mt_check(longer -> 'due' = '[]'::jsonb and pg_temp.mt_keys(six -> 'due') = 'job-late:pay-reconcile',
  'still there after the quiet time (six hours): due again; with a quiet time of twelve hours, not yet', longer::text || ' | ' || six::text) from mt_s3;
update public.monitor_alerts set sent_at = now() - interval '10 minutes' where key = 'job-late:pay-reconcile' and resolved_at is null;
create temp table mt_s4 as select
  pg_temp.mt_sync('[{"key": "job-late:pay-reconcile", "level": "critical", "title": "The payment check-up has not run"}, {"key": "drill-due", "level": "warning", "title": "A restore drill is due"}]', 1) as ten;
update public.monitor_alerts set sent_at = now() - interval '16 minutes' where key = 'job-late:pay-reconcile' and resolved_at is null;
alter table mt_s4 add column sixteen jsonb;
update mt_s4 set sixteen = pg_temp.mt_sync('[{"key": "job-late:pay-reconcile", "level": "critical", "title": "The payment check-up has not run"}, {"key": "drill-due", "level": "warning", "title": "A restore drill is due"}]', 1);
update public.monitor_alerts set sent_at = now() - interval '7 days 1 minute' where key = 'job-late:pay-reconcile' and resolved_at is null;
alter table mt_s4 add column week jsonb;
update mt_s4 set week = pg_temp.mt_sync('[{"key": "job-late:pay-reconcile", "level": "critical", "title": "The payment check-up has not run"}, {"key": "drill-due", "level": "warning", "title": "A restore drill is due"}]', 999999);
select pg_temp.mt_check(ten -> 'due' = '[]'::jsonb and pg_temp.mt_keys(sixteen -> 'due') = 'job-late:pay-reconcile'
  and pg_temp.mt_keys(week -> 'due') = 'job-late:pay-reconcile',
  'the quiet time is never less than 15 minutes, nor more than a week, whatever is asked',
  concat_ws(' | ', ten::text, sixteen::text, week::text)) from mt_s4;

-- Sent, then lowered to a warning, then critical again.
update public.monitor_alerts set sent_at = now(), sent_how = 'email' where key = 'job-late:pay-reconcile' and resolved_at is null;
create temp table mt_s5 as select
  pg_temp.mt_sync('[{"key": "job-late:pay-reconcile", "level": "warning", "title": "The payment check-up ran late"}, {"key": "drill-due", "level": "warning", "title": "A restore drill is due"}]') as lowered;
alter table mt_s5 add column raised jsonb;
update mt_s5 set raised = pg_temp.mt_sync('[{"key": "job-late:pay-reconcile", "level": "critical", "title": "The payment check-up has not run"}, {"key": "drill-due", "level": "critical", "title": "A restore drill is overdue"}]');
select pg_temp.mt_check(lowered -> 'due' = '[]'::jsonb
  and pg_temp.mt_keys(raised -> 'due') = 'job-late:pay-reconcile,drill-due'
  and (select bool_and(e -> 'sent_at' = 'null'::jsonb) from jsonb_array_elements(raised -> 'due') e)
  and pg_temp.mt_open('drill-due') ->> 'level' = 'critical',
  'lowered to a warning it is not sent; critical again (or a warning that becomes critical), it is sent at once, even inside the quiet time',
  lowered::text || ' | ' || raised::text) from mt_s5;

-- Put right.
select pg_temp.mt_open('job-late:pay-reconcile') ->> 'id' as late_id \gset mt_
create temp table mt_s6 as select pg_temp.mt_sync('[]') as s;
select pg_temp.mt_check(pg_temp.mt_keys(s -> 'resolved') ~ 'job-late:pay-reconcile' and pg_temp.mt_keys(s -> 'resolved') ~ 'drill-due'
  and (s ->> 'open')::int = 0 and s -> 'due' = '[]'::jsonb
  and (select resolved_at is not null from public.monitor_alerts where id = :mt_late_id),
  'nothing found: every open problem is put right, and the run says which', s::text) from mt_s6;
select pg_temp.mt_as('server', format('select public.monitor_sent(array[%s]::bigint[], %L)', :mt_late_id, 'email'), true) as sent2 \gset mt_
select pg_temp.mt_check(:'mt_sent2' = 'ok 0', 'a problem put right is never marked sent again', :'mt_sent2');
create temp table mt_s7 as select pg_temp.mt_sync('[{"key": "job-late:pay-reconcile", "level": "critical", "title": "The payment check-up has not run"}]') as s;
select pg_temp.mt_check((s -> 'due' -> 0 ->> 'id')::bigint <> :mt_late_id and pg_temp.mt_keys(s -> 'due') = 'job-late:pay-reconcile'
  and (select resolved_at is not null from public.monitor_alerts where id = :mt_late_id)
  and (select count(*) from public.monitor_alerts where key = 'job-late:pay-reconcile') = 2,
  'found again later: a new alert, sent at once; the one put right stays as it was', s::text) from mt_s7;

-- The same problem twice in one run; letters; the words cut.
create temp table mt_s8 as select pg_temp.mt_sync(jsonb_build_array(
  jsonb_build_object('key', 'Backup-Late ', 'level', 'Critical', 'title', 'No backup for six hours'),
  jsonb_build_object('key', 'backup-late', 'level', 'critical', 'title', 'Again'),
  jsonb_build_object('key', 'mt-words', 'level', 'warning', 'title', repeat('t', 300), 'detail', repeat('d', 700)))::text) as s;
select pg_temp.mt_check(s ? 'open' and pg_temp.mt_open('backup-late') @> '{"times": 1, "level": "critical", "title": "No backup for six hours"}'
  and (select count(*) from public.monitor_alerts where key = 'backup-late') = 1,
  'the same problem twice in one run is one, seen once; its key and level read the same whatever their letters', s::text) from mt_s8;
select pg_temp.mt_check(char_length(pg_temp.mt_open('mt-words') ->> 'title') = 200 and char_length(pg_temp.mt_open('mt-words') ->> 'detail') = 500,
  'a title is cut to 200 letters, the details to 500');

-- Refused, and refused whole.
create temp table mt_s9 as select
  pg_temp.mt_sync('{"key": "x"}') as notlist,
  pg_temp.mt_sync('[{"key": "mt-new-one", "level": "critical", "title": "Fine"}, {"key": "mt-bad", "level": "info", "title": "Not a level"}]') as badlevel,
  pg_temp.mt_sync('[{"key": "mt-no-title", "level": "warning"}]') as notitle,
  pg_temp.mt_sync('[{"key": "has space", "level": "warning", "title": "A key with a space"}]') as badkey,
  pg_temp.mt_sync((select jsonb_agg(jsonb_build_object('key', 'mt-many-' || i, 'level', 'warning', 'title', 'Many ' || i)) from generate_series(1, 61) i)::text) as many;
select pg_temp.mt_check(notlist ->> 'error' ~ 'a list of problems' and badlevel ->> 'error' ~ 'needs a key, a level'
  and notitle ->> 'error' ~ 'needs a key, a level' and badkey ->> 'error' ~ 'needs a key, a level'
  and many ->> 'error' ~ 'at most 60',
  'refused: not a list, a level that is not one, no title, a key with a space, 61 problems at once',
  concat_ws(' | ', notlist::text, badlevel::text, notitle::text, badkey::text, many::text)) from mt_s9;
select pg_temp.mt_check(pg_temp.mt_open('mt-new-one') is null and pg_temp.mt_open('backup-late') ->> 'times' = '1',
  'a run with one wrong problem changes nothing at all: the good one before it is not opened, nothing open is put right');
create temp table mt_s10 as select
  pg_temp.mt_sync((select jsonb_agg(jsonb_build_object('key', 'mt-many-' || i, 'level', 'warning', 'title', 'Many ' || i)) from generate_series(1, 60) i)::text) as s;
select pg_temp.mt_check((s ->> 'open')::int = 60, 'sixty at once is taken', left(s::text, 200)) from mt_s10;
rollback;


-- 4) KEPT FOR THEIR TIME ------------------------------------------------------------------
begin;
insert into public.job_runs (job, at, result, detail) values
  ('mt-old', now() - interval '15 days', 'ok', 'fifteen days ago'),
  ('mt-old', now() - interval '13 days', 'ok', 'thirteen days ago');
insert into public.monitor_alerts (key, level, title, first_at, last_at, resolved_at) values
  ('mt-old-a', 'warning', 'Put right 91 days ago', now() - interval '100 days', now() - interval '91 days', now() - interval '91 days'),
  ('mt-old-b', 'warning', 'Put right 89 days ago', now() - interval '95 days', now() - interval '89 days', now() - interval '89 days'),
  ('mt-old-open', 'critical', 'Open for 200 days', now() - interval '200 days', now() - interval '15 minutes', null);
select count(*) as old_runs from public.job_runs where at < now() - interval '14 days' \gset mt_
select count(*) as old_alerts from public.monitor_alerts where resolved_at < now() - interval '90 days' \gset mt_
create temp table mt_r4 as select pg_temp.mt_sync('[{"key": "mt-old-open", "level": "critical", "title": "Open for 200 days"}]') as s;
select pg_temp.mt_check((s -> 'removed' ->> 'runs')::int = :mt_old_runs and (s -> 'removed' ->> 'alerts')::int = :mt_old_alerts
  and :mt_old_runs >= 1 and :mt_old_alerts >= 1, 'each run of the monitor says what it removed', s::text) from mt_r4;
select pg_temp.mt_check(not exists (select 1 from public.job_runs where detail = 'fifteen days ago')
  and exists (select 1 from public.job_runs where detail = 'thirteen days ago'),
  'a job''s runs are kept 14 days, and no longer');
select pg_temp.mt_check(not exists (select 1 from public.monitor_alerts where key = 'mt-old-a')
  and exists (select 1 from public.monitor_alerts where key = 'mt-old-b'),
  'a problem put right is kept 90 days, and no longer');
select pg_temp.mt_check(pg_temp.mt_open('mt-old-open') @> '{"times": 2}' and (pg_temp.mt_open('mt-old-open') ->> 'first_at')::timestamptz < now() - interval '199 days',
  'a problem not yet put right is kept however old, with when it began');
select pg_temp.mt_check(exists (select 1 from public.job_health),
  'each job''s standing (one line a job) is never removed by it');
rollback;


-- 5) WHO READS THE RECORD -------------------------------------------------------------------
begin;
select public.job_note('mt-read', 'failed', 'for the readers', 10);
insert into public.monitor_alerts (key, level, title) values ('mt-read', 'critical', 'For the readers');
create temp table mt_r5 as select
  pg_temp.mt_as('owner', 'select count(*) from public.job_runs', true) as o_runs,
  pg_temp.mt_as('owner', 'select count(*) from public.job_health', true) as o_health,
  pg_temp.mt_as('owner', 'select count(*) from public.monitor_alerts', true) as o_alerts,
  pg_temp.mt_as('owner', 'select public.may_monitor()', true) as o_may,
  pg_temp.mt_as('chat', 'select (select count(*) from public.job_runs) + (select count(*) from public.job_health) + (select count(*) from public.monitor_alerts)', true) as chat,
  pg_temp.mt_as('clerk', 'select (select count(*) from public.job_runs) + (select count(*) from public.job_health) + (select count(*) from public.monitor_alerts)', true) as clerk,
  pg_temp.mt_as('A', 'select (select count(*) from public.job_runs) + (select count(*) from public.job_health) + (select count(*) from public.monitor_alerts)', true) as cust,
  pg_temp.mt_as('chat', 'select public.may_monitor()', true) as chat_may,
  pg_temp.mt_as('clerk', 'select public.may_monitor()', true) as clerk_may,
  pg_temp.mt_as('A', 'select public.may_monitor()', true) as cust_may,
  pg_temp.mt_as('visitor', 'select count(*) from public.job_runs', true) as v_runs,
  pg_temp.mt_as('visitor', 'select count(*) from public.job_health', true) as v_health,
  pg_temp.mt_as('visitor', 'select count(*) from public.monitor_alerts', true) as v_alerts;
select pg_temp.mt_check(o_runs ~ '^ok [1-9]' and o_health ~ '^ok [1-9]' and o_alerts ~ '^ok [1-9]' and o_may = 'ok true',
  'the owner reads the jobs'' runs, their standing and the alerts', concat_ws(' | ', o_runs, o_health, o_alerts, o_may)) from mt_r5;
select pg_temp.mt_check(chat = 'ok 0' and clerk = 'ok 0' and cust = 'ok 0'
  and chat_may = 'ok false' and clerk_may = 'ok false' and cust_may = 'ok false',
  'staff who only answer chats, staff who only handle orders, and a customer read none of it',
  concat_ws(' | ', chat, clerk, cust, chat_may, clerk_may, cust_may)) from mt_r5;
select pg_temp.mt_check(v_runs ~ '^ERR 42501' and v_health ~ '^ERR 42501' and v_alerts ~ '^ERR 42501',
  'a visitor is refused outright', concat_ws(' | ', v_runs, v_health, v_alerts)) from mt_r5;
-- The order clerk given the Administrator role (Settings ticked), then switched off.
update public.admins set role = 'full' where id::text = pg_temp.mt_sub('clerk');
create temp table mt_r5b as select
  pg_temp.mt_as('clerk', 'select count(*) from public.monitor_alerts', true) as reads,
  pg_temp.mt_as('clerk', 'select public.may_monitor()', true) as may,
  pg_temp.mt_as('clerk', 'select public.monitor_incidents(7)::text', true) as counts;
update public.admins set active = false where id::text = pg_temp.mt_sub('clerk');
alter table mt_r5b add column off_reads text, add column off_may text;
update mt_r5b set off_reads = pg_temp.mt_as('clerk', 'select count(*) from public.monitor_alerts', true),
                  off_may = pg_temp.mt_as('clerk', 'select public.may_monitor()', true);
select pg_temp.mt_check(reads ~ '^ok [1-9]' and may = 'ok true' and counts ~ '^ok \{',
  'a role with Settings ticked reads it as the owner does', concat_ws(' | ', reads, may, left(counts, 80))) from mt_r5b;
select pg_temp.mt_check(off_reads = 'ok 0' and off_may = 'ok false',
  'and once that member of staff is switched off, reads nothing', concat_ws(' | ', off_reads, off_may)) from mt_r5b;
rollback;


-- 6) THE SLOWEST REQUESTS -------------------------------------------------------------------
select pg_temp.mt_check(to_regclass('extensions.pg_stat_statements') is null and to_regclass('public.pg_stat_statements') is null,
  'this scratch database has no query statistics (as a project with them switched off)');
begin;
create temp table mt_r6 as select
  pg_temp.mt_json('owner', 'public.monitor_slow()') as off,
  pg_temp.mt_as('A', 'select public.monitor_slow()') as cust,
  pg_temp.mt_as('chat', 'select public.monitor_slow()') as chat;
select pg_temp.mt_check(off @> '{"available": false}' and off ->> 'why' ~ 'not switched on',
  'statistics switched off: the page is told so, in words', off::text) from mt_r6;
select pg_temp.mt_check(cust ~ '^ERR 42501 Only the owner' and chat ~ '^ERR 42501 Only the owner',
  'a customer and the chat-only staff are refused', concat_ws(' | ', cust, chat)) from mt_r6;
rollback;
-- Switched on in the project, but not loaded (what a project would show
-- with the extension made and the server not yet restarted).
begin;
create extension if not exists pg_stat_statements schema extensions;
select pg_temp.mt_check(pg_temp.mt_json('owner', 'public.monitor_slow()') @> '{"available": false}'
  and pg_temp.mt_json('owner', 'public.monitor_slow()') ->> 'why' ~ '^The query statistics could not be read',
  'statistics there but not readable: said in words, never an error on the page', pg_temp.mt_json('owner', 'public.monitor_slow()')::text);
rollback;
-- A stand-in for the statistics, as Supabase keeps them.
begin;
create view public.pg_stat_statements as
select * from (values
  ((select oid from pg_roles where rolname = 'authenticated'), E'select *\n   from public.orders   where id = $1', 120::bigint, 950.5::float8, 114060::float8),
  ((select oid from pg_roles where rolname = 'anon'), 'select * from public.products where sku = $1', 900, 12.25, 11025),
  ((select oid from pg_roles where rolname = 'service_role'), 'update public.payments set status = $1 where id = $2', 40, 300, 12000),
  ((select oid from pg_roles where rolname = 'authenticator'), 'select public.site_beat($1, $2)', 5000, 2, 10000),
  ((select oid from pg_roles where rolname = 'anon'), 'insert into public.site_events (kind) values ($1)', 7000, 4, 28000),
  ((select oid from pg_roles where rolname = 'authenticated'), 'select ' || repeat('x, ', 120) || 'y from public.orders', 6, 1200, 7200),
  ((select oid from pg_roles where rolname = 'authenticated'), 'select * from public.chat_messages where conversation = $1', 300, 1.5, 450),
  ((select oid from pg_roles where rolname = 'authenticated'), 'select * from public.customers', 3, 9000, 27000),
  ((select oid from pg_roles where rolname = 'postgres'), 'vacuum analyze public.orders', 50, 50000, 2500000),
  ((select oid from pg_roles where rolname = 'service_role'), 'select * from extensions.pg_stat_statements', 50, 20000, 1000000)
) v(userid, query, calls, mean_exec_time, total_exec_time);
create temp table mt_r6c as select pg_temp.mt_json('owner', 'public.monitor_slow()') as o, pg_temp.mt_json('server', 'public.monitor_slow()') as s;
select pg_temp.mt_check(o @> '{"available": true}' and jsonb_array_length(o -> 'slowest') = 5
  and (select bool_and(m >= coalesce(nx, 0))
         from (select (e ->> 'mean_ms')::numeric as m, lead((e ->> 'mean_ms')::numeric) over (order by k) as nx
                 from jsonb_array_elements(o -> 'slowest') with ordinality x(e, k)) z),
  'the five slowest kinds of request, slowest first', o::text) from mt_r6c;
select pg_temp.mt_check(o -> 'slowest' -> 0 ->> 'mean_ms' = '1200.0' and o -> 'slowest' -> 1 ->> 'query' = 'select * from public.orders where id = $1'
  and o -> 'slowest' -> 1 ->> 'calls' = '120' and o -> 'slowest' -> 1 ->> 'total_ms' = '114060',
  'each with how often, how long on average and in all; its spaces closed up', (o -> 'slowest')::text) from mt_r6c;
select pg_temp.mt_check(char_length(o -> 'slowest' -> 0 ->> 'query') = 160,
  'a long request is cut to 160 letters', o -> 'slowest' -> 0 ->> 'query') from mt_r6c;
select pg_temp.mt_check(not (o::text ~ 'vacuum|customers|extensions\.pg_stat_statements'),
  'only the website''s own (visitors, signed-in people, the server), seen at least five times; never the statistics'' own reading',
  o::text) from mt_r6c;
select pg_temp.mt_check(s @> '{"available": true}' and s -> 'slowest' = o -> 'slowest',
  'the server reads the same, for the monitor', s::text) from mt_r6c;
rollback;


-- 7) THE SECURITY COUNTS -------------------------------------------------------------------------
begin;
create temp table mt_r7 as select pg_temp.mt_json('owner', 'public.monitor_incidents(7)') as before;
select pg_temp.mt_check(before ?& array['days', 'signins', 'signinsNew', 'riskHigh', 'riskHeld', 'riskWaiting', 'noticeErrors',
                                        'noticesNotOurs', 'policyReports'] and before ->> 'days' = '7',
  'the owner reads the week''s counts: staff sign-ins, the fraud check, payment notices, the security policy', before::text) from mt_r7;
insert into public.staff_signins (user_id, email, device, country, city, new_device)
values ('00000000-0000-0000-0000-0000000000a1', 'owner@shop.test', 'Chrome on Windows', 'ZA', 'Johannesburg', true);
insert into public.risk_cases (moment, order_ref, score, level, mode, action, review_state)
values ('order_placed', 'VB-MT01', 85, 'high', 'act', 'held', 'open');
insert into public.payment_webhooks (provider, event, reference, mode, outcome) values
  ('lenco', 'collection.failed', 'VB-MT01-1', 'test', 'error'),
  ('lenco', 'collection.failed', 'VB-MT02-1', 'test', 'not ours');
insert into public.payment_webhooks (at, provider, event, reference, mode, outcome)
values (now() - interval '10 days', 'lenco', 'collection.failed', 'VB-MT03-1', 'test', 'error');
insert into public.csp_reports (directive, blocked, page, source, n) values ('img-src', 'https://other.example/p.png', '/shop', 'mt', 3);
alter table mt_r7 add column after jsonb, add column month jsonb, add column one jsonb, add column most jsonb,
                  add column srv jsonb, add column cust text, add column chat text, add column clerk text;
update mt_r7 set after = pg_temp.mt_json('owner', 'public.monitor_incidents(7)'),
                 month = pg_temp.mt_json('owner', 'public.monitor_incidents(30)'),
                 one = pg_temp.mt_json('owner', 'public.monitor_incidents(0)'),
                 most = pg_temp.mt_json('owner', 'public.monitor_incidents(1000)'),
                 srv = pg_temp.mt_json('server', 'public.monitor_incidents(7)'),
                 cust = pg_temp.mt_as('A', 'select public.monitor_incidents(7)'),
                 chat = pg_temp.mt_as('chat', 'select public.monitor_incidents(7)'),
                 clerk = pg_temp.mt_as('clerk', 'select public.monitor_incidents(7)');
select pg_temp.mt_check((after ->> 'signins')::int = (before ->> 'signins')::int + 1
  and (after ->> 'signinsNew')::int = (before ->> 'signinsNew')::int + 1
  and (after ->> 'riskHigh')::int = (before ->> 'riskHigh')::int + 1 and (after ->> 'riskHeld')::int = (before ->> 'riskHeld')::int + 1
  and (after ->> 'riskWaiting')::int = (before ->> 'riskWaiting')::int + 1
  and (after ->> 'noticeErrors')::int = (before ->> 'noticeErrors')::int + 1
  and (after ->> 'noticesNotOurs')::int = (before ->> 'noticesNotOurs')::int + 1
  and (after ->> 'policyReports')::int = (before ->> 'policyReports')::int + 3,
  'each new event is counted once, where it belongs (a policy report by how many times it came)', before::text || ' | ' || after::text) from mt_r7;
select pg_temp.mt_check((month ->> 'noticeErrors')::int = (after ->> 'noticeErrors')::int + 1,
  'ten days ago is outside the week, inside thirty', month::text) from mt_r7;
select pg_temp.mt_check(one ->> 'days' = '1' and most ->> 'days' = '90',
  'asked for no days it counts one; asked for a thousand, ninety', one::text || ' | ' || most::text) from mt_r7;
select pg_temp.mt_check(after::text !~* '@|johannesburg|VB-MT|other\.example|chrome',
  'counts and times only: no email address, place, device, order or address of any kind', after::text) from mt_r7;
select pg_temp.mt_check(srv ->> 'signins' = after ->> 'signins' and cust ~ '^ERR 42501' and chat ~ '^ERR 42501' and clerk ~ '^ERR 42501',
  'the server reads them for the daily summary; a customer, the chat-only and the orders-only staff are refused',
  concat_ws(' | ', srv::text, cust, chat, clerk)) from mt_r7;
rollback;


-- 8) THE TABLES' RULES, AND RUN AGAIN --------------------------------------------------------
select pg_temp.mt_check(
  (select count(*) from pg_policy where polrelid in ('public.job_runs'::regclass, 'public.job_health'::regclass, 'public.monitor_alerts'::regclass)) = 3
  and (select bool_and(polcmd = 'r' and polroles = array['authenticated'::regrole::oid]
                       and pg_get_expr(polqual, polrelid) ~ 'may\(''settings''')
         from pg_policy where polrelid in ('public.job_runs'::regclass, 'public.job_health'::regclass, 'public.monitor_alerts'::regclass))
  and (select bool_and(relrowsecurity) from pg_class
        where oid in ('public.job_runs'::regclass, 'public.job_health'::regclass, 'public.monitor_alerts'::regclass)),
  'each table: its row rules on, and one rule, to read, for Settings');
select pg_temp.mt_check(not exists (
  select 1 from unnest(array['job_runs', 'job_health', 'monitor_alerts']) t,
                unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
   where has_table_privilege('anon', 'public.' || t, p)
      or (p <> 'SELECT' and has_table_privilege('authenticated', 'public.' || t, p))),
  'a visitor has no right of any kind on them; a signed-in person only to read, under the rule');
select pg_temp.mt_check((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('job_note', 'monitor_sync', 'monitor_sent', 'monitor_slow', 'monitor_incidents', 'may_monitor')
     and 'search_path=""' = any (p.proconfig)) = 6
  and (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname in ('job_note', 'monitor_sync', 'monitor_sent', 'monitor_slow', 'monitor_incidents')
          and p.prosecdef) = 5,
  'its six functions each fix their search path; the five that need it run with the file''s own rights');
select pg_temp.mt_check(exists (select 1 from public.monitor_alerts where key = 'privacy-proof' and resolved_at is null)
  and exists (select 1 from public.job_runs where job = 'pay-reconcile' and detail = 'checked 0')
  and exists (select 1 from public.job_health where job = 'pay-reconcile'),
  'supabase-monitor.sql, run again after rows were recorded, kept every one');


-- THE ANSWER --------------------------------------------------------------------------------
reset role;
select case when f.n = 0 and t.n > 0
            then E'\n  the monitor in the database: all ' || t.n || ' checks passed'
            else E'\n  ✗ ' || f.n || ' of ' || t.n || ' checks FAILED' end
  from (select case when is_called then last_value else 0 end as n from pg_temp.mt_total) t,
       (select case when is_called then last_value else 0 end as n from pg_temp.mt_failed) f;
