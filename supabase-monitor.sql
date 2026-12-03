-- =====================================================================
-- Vaultique Boutique Point: MONITORING AND ALERTS (website build 95)
-- Run once in this WEBSITE's Supabase SQL Editor. Not the platform's.
--
--   Supabase -> SQL Editor -> New query -> paste all of this -> Run
--
-- Safe to run again. It changes no order, payment, refund, setting or
-- key: it only adds three tables and the functions that write and read
-- them. Run in the wrong project, or before supabase-hardening.sql, it
-- stops at step 1 and changes nothing.
--
-- WHAT IT IS FOR
--
--   job_runs         one line for each run of each scheduled job (the
--                    product pulse, the payment check-up, an order's
--                    progress, the product alerts, the fraud watch, the
--                    staff sign-in watch, the nightly tidy-up and the
--                    monitor itself): when, how long, worked or failed,
--                    and why. Kept 14 days.
--   job_health       one line per job: when it last ran, last worked, last
--                    failed, and how many runs in a row have failed. What
--                    the monitor reads to see a job that has stopped.
--   monitor_alerts   each problem the monitor found (netlify/functions/
--                    monitor.js, every fifteen minutes): what, since when,
--                    how many runs found it, when it was sent, and when it
--                    cleared. A cleared one is kept 90 days.
--   monitor_slow()   the five slowest kinds of request the website makes
--                    to this database, from Supabase's own statistics
--                    (pg_stat_statements), for Admin > Infrastructure
--                    Health. The figures only: never a customer's details.
--   monitor_incidents()  how many security events there were in the last
--                    days: sign-ins to staff accounts from a new device
--                    or place, payments the fraud check held or scored
--                    high, payment notices that failed, reports against
--                    the security policy. Counts only.
--
-- Read by the owner and by any role with Settings ticked (Settings > Users
-- & Roles). Nobody signed in can write any of it: only the server, with
-- the service key.
--
-- WHAT IT CHANGES
--
--   * New tables: job_runs, job_health, monitor_alerts.
--   * New functions: job_note() and monitor_sync() and monitor_sent() for
--     the server alone; monitor_slow(), monitor_incidents() and
--     may_monitor() for Infrastructure Health.
--   Nothing else. No existing table, rule or function is touched.
-- =====================================================================


-- 1) THE RIGHT DATABASE, WITH WHAT THIS STANDS ON? ----------------------------
do $guard$
begin
  if to_regclass('public.app_state') is not null then
    raise exception 'This is the platform''s database (it has app_state). Run this in the WEBSITE''s Supabase. Nothing was changed.';
  end if;
  if to_regclass('public.orders') is null or to_regclass('public.site_settings') is null then
    raise exception 'This is not the website''s database (no orders or site_settings). Nothing was changed.';
  end if;
  if to_regprocedure('public.may(text)') is null then
    raise exception 'Run supabase-hardening.sql first (website 76 to 78): the roles'' ticks are not here yet. Nothing was changed.';
  end if;
end
$guard$;


-- 2) WHO MAY SEE IT -----------------------------------------------------------------
-- The owner, and any role with Settings ticked: asked by "Send a test
-- alert" (netlify/functions/monitor-test.js) before it sends anything.
create or replace function public.may_monitor()
returns boolean
language sql
stable
set search_path = ''
as $mm$
  select coalesce(public.may('settings'), false);
$mm$;


-- 3) EACH RUN OF EACH JOB -------------------------------------------------------------
create table if not exists public.job_runs (
  id      bigserial primary key,
  job     text not null,                  -- pay-reconcile, product-pulse, ... (the file's name)
  at      timestamptz not null default now(),
  ms      integer not null default 0,     -- how long the run took
  result  text not null,                  -- ok | failed
  detail  text                            -- what it did, or why it failed (never a key)
);
do $c$ begin
  alter table public.job_runs add constraint job_runs_shape check (
    job ~ '^[a-z][a-z0-9-]{1,39}$' and result in ('ok', 'failed') and ms >= 0
    and (detail is null or char_length(detail) <= 200));
exception when duplicate_object then null; end $c$;
create index if not exists job_runs_job_at on public.job_runs (job, at desc);
create index if not exists job_runs_at on public.job_runs (at);
alter table public.job_runs enable row level security;
drop policy if exists jr_read on public.job_runs;
create policy jr_read on public.job_runs for select to authenticated using (public.may('settings'));
revoke all on public.job_runs from anon;
revoke insert, update, delete, truncate, references, trigger on public.job_runs from authenticated;
grant select on public.job_runs to authenticated;


-- 4) EACH JOB, AS IT STANDS -----------------------------------------------------------
create table if not exists public.job_health (
  job          text primary key,
  first_at     timestamptz not null default now(),  -- its first recorded run
  last_at      timestamptz not null default now(),
  last_ok_at   timestamptz,
  last_fail_at timestamptz,
  last_result  text not null default 'ok',
  last_detail  text,
  last_ms      integer not null default 0,
  fails_in_row integer not null default 0,
  runs         bigint not null default 0,
  fails        bigint not null default 0
);
do $c$ begin
  alter table public.job_health add constraint job_health_shape check (
    job ~ '^[a-z][a-z0-9-]{1,39}$' and last_result in ('ok', 'failed')
    and fails_in_row >= 0 and runs >= 0 and fails >= 0
    and (last_detail is null or char_length(last_detail) <= 200));
exception when duplicate_object then null; end $c$;
alter table public.job_health enable row level security;
drop policy if exists jh_read on public.job_health;
create policy jh_read on public.job_health for select to authenticated using (public.may('settings'));
revoke all on public.job_health from anon;
revoke insert, update, delete, truncate, references, trigger on public.job_health from authenticated;
grant select on public.job_health to authenticated;

-- A run, as the job's own wrapper reports it (netlify/functions/_monitor.js).
create or replace function public.job_note(p_job text, p_result text, p_detail text default null, p_ms integer default 0)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $jn$
declare
  v_job    text := lower(btrim(coalesce(p_job, '')));
  v_result text := lower(btrim(coalesce(p_result, '')));
  v_detail text := nullif(left(btrim(coalesce(p_detail, '')), 200), '');
  v_ms     integer := greatest(0, least(coalesce(p_ms, 0), 3600000));
  v_ok     boolean;
begin
  if v_job !~ '^[a-z][a-z0-9-]{1,39}$' then
    raise exception 'job_note: not a job''s name';
  end if;
  if v_result not in ('ok', 'failed') then
    raise exception 'job_note: a run is ok or failed';
  end if;
  v_ok := v_result = 'ok';

  insert into public.job_runs (job, ms, result, detail) values (v_job, v_ms, v_result, v_detail);

  insert into public.job_health as h (job, first_at, last_at, last_ok_at, last_fail_at, last_result, last_detail,
                                      last_ms, fails_in_row, runs, fails)
  values (v_job, now(), now(), case when v_ok then now() end, case when not v_ok then now() end, v_result, v_detail,
          v_ms, case when v_ok then 0 else 1 end, 1, case when v_ok then 0 else 1 end)
  on conflict (job) do update set
    last_at      = now(),
    last_ok_at   = case when v_ok then now() else h.last_ok_at end,
    last_fail_at = case when v_ok then h.last_fail_at else now() end,
    last_result  = v_result,
    last_detail  = v_detail,
    last_ms      = v_ms,
    fails_in_row = case when v_ok then 0 else h.fails_in_row + 1 end,
    runs         = h.runs + 1,
    fails        = h.fails + case when v_ok then 0 else 1 end;
end
$jn$;


-- 5) WHAT THE MONITOR FOUND -----------------------------------------------------------
create table if not exists public.monitor_alerts (
  id          bigserial primary key,
  key         text not null,              -- what it is about: job-late:pay-reconcile, lenco-refused, backup-failed ...
  level       text not null,              -- critical: sent at once | warning: in the daily summary
  title       text not null,
  detail      text,
  first_at    timestamptz not null default now(),
  last_at     timestamptz not null default now(),
  times       integer not null default 1,  -- how many of the monitor's runs found it
  sent_at     timestamptz,                 -- when it was last sent
  sent_how    text,                        -- email, phone, email and phone
  resolved_at timestamptz                  -- when a run no longer found it
);
do $c$ begin
  alter table public.monitor_alerts add constraint monitor_alerts_shape check (
    key ~ '^[a-z0-9][a-z0-9:._-]{0,79}$' and level in ('critical', 'warning')
    and char_length(title) between 1 and 200 and (detail is null or char_length(detail) <= 500)
    and times >= 1 and (sent_how is null or char_length(sent_how) <= 60));
exception when duplicate_object then null; end $c$;
-- One open alert per problem: a problem found again is the same alert.
create unique index if not exists monitor_alerts_open on public.monitor_alerts (key) where resolved_at is null;
create index if not exists monitor_alerts_last on public.monitor_alerts (last_at desc);
alter table public.monitor_alerts enable row level security;
drop policy if exists ma_read on public.monitor_alerts;
create policy ma_read on public.monitor_alerts for select to authenticated using (public.may('settings'));
revoke all on public.monitor_alerts from anon;
revoke insert, update, delete, truncate, references, trigger on public.monitor_alerts from authenticated;
grant select on public.monitor_alerts to authenticated;

-- One run of the monitor: what it found now. A problem found again is the
-- same alert (seen once more); a new one is opened; an open one not found
-- now is closed. Returns the critical ones due to be sent: never sent, or
-- not sent for the quiet time (six hours unless the setting says
-- otherwise). And the records kept for their time and no longer: runs 14
-- days, cleared alerts 90.
create or replace function public.monitor_sync(p_problems jsonb, p_quiet_minutes integer default 360)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $ms$
declare
  v_quiet    integer := greatest(15, least(coalesce(p_quiet_minutes, 360), 10080));
  v_keys     text[] := '{}';
  v_p        jsonb;
  v_key      text;
  v_level    text;
  v_title    text;
  v_detail   text;
  v_resolved jsonb;
  v_due      jsonb;
  v_open     integer;
  v_runs     integer;
  v_old      integer;
begin
  if p_problems is null or jsonb_typeof(p_problems) <> 'array' then
    raise exception 'monitor_sync: a list of problems, even an empty one';
  end if;
  if jsonb_array_length(p_problems) > 60 then
    raise exception 'monitor_sync: at most 60 problems at once';
  end if;

  for v_p in select value from jsonb_array_elements(p_problems) loop
    v_key    := lower(btrim(coalesce(v_p ->> 'key', '')));
    v_level  := lower(btrim(coalesce(v_p ->> 'level', '')));
    v_title  := left(btrim(coalesce(v_p ->> 'title', '')), 200);
    v_detail := nullif(left(btrim(coalesce(v_p ->> 'detail', '')), 500), '');
    if v_key !~ '^[a-z0-9][a-z0-9:._-]{0,79}$' or v_level not in ('critical', 'warning') or v_title = '' then
      raise exception 'monitor_sync: a problem needs a key, a level (critical or warning) and a title';
    end if;
    if v_key = any (v_keys) then continue; end if;   -- the same problem twice in one run is one
    v_keys := v_keys || v_key;

    update public.monitor_alerts
       set last_at = now(), times = times + 1, title = v_title, detail = v_detail,
           -- raised to critical: sent as a new one
           sent_at = case when level = 'warning' and v_level = 'critical' then null else sent_at end,
           level = v_level
     where key = v_key and resolved_at is null;
    if not found then
      insert into public.monitor_alerts (key, level, title, detail) values (v_key, v_level, v_title, v_detail);
    end if;
  end loop;

  with gone as (
    update public.monitor_alerts set resolved_at = now()
     where resolved_at is null and not (key = any (v_keys))
    returning id, key, level, title, first_at, sent_at
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'key', key, 'level', level, 'title', title,
                                               'first_at', first_at, 'sent_at', sent_at) order by id), '[]'::jsonb)
    into v_resolved from gone;

  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'key', a.key, 'level', a.level, 'title', a.title,
                                               'detail', a.detail, 'first_at', a.first_at, 'times', a.times,
                                               'sent_at', a.sent_at) order by a.first_at, a.id), '[]'::jsonb)
    into v_due
    from public.monitor_alerts a
   where a.resolved_at is null and a.level = 'critical'
     and (a.sent_at is null or a.sent_at < now() - make_interval(mins => v_quiet));

  select count(*) into v_open from public.monitor_alerts where resolved_at is null;

  -- Kept for their time, and no longer.
  delete from public.job_runs where at < now() - interval '14 days';
  get diagnostics v_runs = row_count;
  delete from public.monitor_alerts where resolved_at is not null and resolved_at < now() - interval '90 days';
  get diagnostics v_old = row_count;

  return jsonb_build_object('due', v_due, 'resolved', v_resolved, 'open', v_open,
                            'removed', jsonb_build_object('runs', v_runs, 'alerts', v_old));
end
$ms$;

-- The alerts just sent, and how.
create or replace function public.monitor_sent(p_ids bigint[], p_how text)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $mt$
declare v_n integer;
begin
  update public.monitor_alerts set sent_at = now(), sent_how = nullif(left(btrim(coalesce(p_how, '')), 60), '')
   where id = any (coalesce(p_ids, '{}')) and resolved_at is null;
  get diagnostics v_n = row_count;
  return v_n;
end
$mt$;


-- 6) THE SLOWEST REQUESTS ---------------------------------------------------------------
-- From Supabase's own statistics, when they are there: the five kinds of
-- request made through the website (visitors, signed-in people, the
-- server) that take longest on average. The request's shape only: every
-- value in it is already a $1 placeholder in these statistics.
create or replace function public.monitor_slow()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $sl$
declare
  v_view text;
  v_out  jsonb;
begin
  if not (public.may('settings')
          or coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'service_role') then
    raise exception 'Only the owner, or a role with Settings ticked, can see this.' using errcode = '42501';
  end if;
  v_view := coalesce(to_regclass('extensions.pg_stat_statements')::text, to_regclass('public.pg_stat_statements')::text);
  if v_view is null then
    return jsonb_build_object('available', false, 'why', 'Supabase''s query statistics (pg_stat_statements) are not switched on in this project.');
  end if;
  begin
    execute format($q$
      select coalesce(jsonb_agg(to_jsonb(x) order by x.mean_ms desc), '[]'::jsonb)
        from (select left(regexp_replace(s.query, '\s+', ' ', 'g'), 160) as query,
                     s.calls::bigint as calls,
                     round(s.mean_exec_time::numeric, 1) as mean_ms,
                     round(s.total_exec_time::numeric) as total_ms
                from %s s
               where s.calls >= 5
                 and s.userid in (select r.oid from pg_catalog.pg_roles r
                                   where r.rolname in ('anon', 'authenticated', 'service_role', 'authenticator'))
                 and s.query !~* 'pg_stat_statements'
               order by s.mean_exec_time desc
               limit 5) x
    $q$, v_view) into v_out;
  exception when others then
    return jsonb_build_object('available', false, 'why', 'The query statistics could not be read: ' || left(sqlerrm, 120));
  end;
  return jsonb_build_object('available', true, 'slowest', v_out, 'at', now());
end
$sl$;


-- 7) RECENT SECURITY EVENTS, COUNTED -------------------------------------------------------
-- Counts only, whoever reads them: the details stay where they were (the
-- owner's sign-in record, Fraud & Risk, Settings > Security).
create or replace function public.monitor_incidents(p_days integer default 7)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $mi$
declare
  v_days  integer := greatest(1, least(coalesce(p_days, 7), 90));
  v_since timestamptz := now() - make_interval(days => v_days);
  v_out   jsonb := jsonb_build_object('days', v_days);
  v_n     bigint;
  v_m     bigint;
  v_last  timestamptz;
begin
  if not (public.may('settings')
          or coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'service_role') then
    raise exception 'Only the owner, or a role with Settings ticked, can see this.' using errcode = '42501';
  end if;

  if to_regclass('public.staff_signins') is not null then
    execute 'select count(*), count(*) filter (where new_device or new_place), max(at) filter (where new_device or new_place)
               from public.staff_signins where at >= $1'
      into v_n, v_m, v_last using v_since;
    v_out := v_out || jsonb_build_object('signins', v_n, 'signinsNew', v_m, 'signinsNewLast', v_last);
  end if;
  if to_regclass('public.risk_cases') is not null then
    execute 'select count(*) filter (where level in (''high'', ''critical'')), count(*) filter (where action = ''held'')
               from public.risk_cases where at >= $1'
      into v_n, v_m using v_since;
    v_out := v_out || jsonb_build_object('riskHigh', v_n, 'riskHeld', v_m);
    execute 'select count(*) from public.risk_cases where review_state in (''open'', ''escalated'')' into v_n;
    v_out := v_out || jsonb_build_object('riskWaiting', v_n);
  end if;
  if to_regclass('public.payment_webhooks') is not null then
    execute 'select count(*) filter (where outcome = ''error''), count(*) filter (where outcome = ''not ours''),
                    max(at) filter (where outcome = ''error'')
               from public.payment_webhooks where at >= $1'
      into v_n, v_m, v_last using v_since;
    v_out := v_out || jsonb_build_object('noticeErrors', v_n, 'noticesNotOurs', v_m, 'noticeErrorLast', v_last);
  end if;
  if to_regclass('public.csp_reports') is not null then
    execute 'select coalesce(sum(n), 0), max(last_at) from public.csp_reports where last_at >= $1' into v_n, v_last using v_since;
    v_out := v_out || jsonb_build_object('policyReports', v_n, 'policyReportLast', v_last);
  end if;
  return v_out;
end
$mi$;


-- 8) WHO MAY CALL WHAT ----------------------------------------------------------------
revoke all on function public.job_note(text, text, text, integer) from public, anon, authenticated;
revoke all on function public.monitor_sync(jsonb, integer) from public, anon, authenticated;
revoke all on function public.monitor_sent(bigint[], text) from public, anon, authenticated;
grant execute on function public.job_note(text, text, text, integer) to service_role;
grant execute on function public.monitor_sync(jsonb, integer) to service_role;
grant execute on function public.monitor_sent(bigint[], text) to service_role;
revoke all on function public.may_monitor() from public, anon;
grant execute on function public.may_monitor() to authenticated, service_role;
revoke all on function public.monitor_slow() from public, anon;
revoke all on function public.monitor_incidents(integer) from public, anon;
grant execute on function public.monitor_slow() to authenticated, service_role;
grant execute on function public.monitor_incidents(integer) to authenticated, service_role;
grant select, insert, update, delete on public.job_runs, public.job_health, public.monitor_alerts to service_role;

notify pgrst, 'reload schema';


-- 9) CHECK ------------------------------------------------------------------------------
-- One row:  OK · the jobs and the alerts can be recorded
select case when to_regclass('public.job_runs') is not null and to_regclass('public.job_health') is not null
             and to_regclass('public.monitor_alerts') is not null
             and (select bool_and(relrowsecurity) from pg_class
                   where oid in ('public.job_runs'::regclass, 'public.job_health'::regclass, 'public.monitor_alerts'::regclass))
             and to_regprocedure('public.job_note(text,text,text,integer)') is not null
             and to_regprocedure('public.monitor_sync(jsonb,integer)') is not null
             and to_regprocedure('public.monitor_sent(bigint[],text)') is not null
             and to_regprocedure('public.monitor_slow()') is not null
             and to_regprocedure('public.monitor_incidents(integer)') is not null
             and to_regprocedure('public.may_monitor()') is not null
             and not has_function_privilege('anon', 'public.job_note(text,text,text,integer)', 'execute')
             and not has_function_privilege('authenticated', 'public.monitor_sync(jsonb,integer)', 'execute')
             and not has_table_privilege('anon', 'public.monitor_alerts', 'select')
            then 'OK · the jobs and the alerts can be recorded' else 'NOT DONE' end as monitor;


-- =================================================================================
-- THE UNDO (only if asked; the jobs then stop recording, quietly, and the
-- monitor says it is not set up)
--
--   drop function if exists public.monitor_incidents(integer);
--   drop function if exists public.may_monitor();
--   drop function if exists public.monitor_slow();
--   drop function if exists public.monitor_sent(bigint[], text);
--   drop function if exists public.monitor_sync(jsonb, integer);
--   drop function if exists public.job_note(text, text, text, integer);
--   drop table if exists public.monitor_alerts;
--   drop table if exists public.job_health;
--   drop table if exists public.job_runs;
-- =================================================================================
