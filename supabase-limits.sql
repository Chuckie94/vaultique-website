-- =====================================================================
-- Vaultique Boutique Point: LIMITS, THE SECURITY POLICY'S REPORTS AND
-- THE PRIVACY PROOF'S FINDINGS (website build 94)
-- Run once in this WEBSITE's Supabase SQL Editor. Not the platform's.
--
--   Supabase -> SQL Editor -> New query -> paste all of this -> Run
--
-- Safe to run again. It changes no order, payment, refund, setting or
-- key. Run in the wrong project, or before supabase-hardening.sql, it
-- stops at step 1 and changes nothing.
--
-- WHAT IT IS FOR
--
--   The visit record    the visits the shop counts (Admin > Analytics) and
--                       "here now" now have a limit per connection, as the
--                       chat, the reviews and the checkout already have:
--                       600 page events a minute, and 60 new visits in ten
--                       minutes, from one internet address. Far above any
--                       person; a script inventing visits is stopped.
--   The policy reports  what browsers report against the website's security
--                       policy is kept for seven days (csp_reports) and
--                       shown in Admin > Settings > Security, with whether a
--                       card payment through Lenco was made in the week, so
--                       its card window was watched too. After a clean week
--                       the whole policy can be switched on (CSP_ENFORCE in
--                       Netlify; START-HERE.txt says how).
--   The privacy proof   this build tried every table as six people (a
--                       visitor, two customers, a member of staff who only
--                       answers chats, one who only handles orders, the
--                       owner). What it found is closed here:
--                       * anybody could LIST the photos customers send in
--                         the chat, and so find and open every one. Now only
--                         the shop can list them. A customer still sees each
--                         photo in their own chat, by its own address.
--                       * any member of staff, even one who only answers
--                         chats, could read every refund and every order's
--                         payment history. Now only those with Orders ticked
--                         (and the owner), as for the orders themselves.
--                       * visitors and signed-in people held the right to
--                         empty a table at once (TRUNCATE), which the rules
--                         on rows do not stop. The website's database
--                         interface cannot send one, and the newest tables
--                         already refused it; now every table does, and so
--                         does every table made later in the SQL Editor.
--                       * a member of staff without "Delete chats" ticked
--                         could still delete chats, by asking the database
--                         directly instead of pressing the admin's button.
--                         Now deleting a chat needs the tick, however asked.
--                       * a member of staff could write a line in the
--                         activity log, a chat reply or a chat note under
--                         somebody else's name, or change a message after
--                         it was sent. Now each carries the person really
--                         signed in, and a sent message stays as sent.
--                       * and a fault: the answers to product questions
--                         the shop publishes did not show to visitors who
--                         were not signed in (a rule meant for staff failed
--                         for them, and the whole list with it). They show
--                         to everybody now.
--
-- WHAT IT CHANGES
--
--   * site_events: one trigger more (the limit per connection).
--   * site_beat(): as supabase-analytics.sql made it, with the limit on
--     new visits.
--   * New tables: csp_reports (seven days, then gone) and csp_watch (one
--     row: since when the reports are kept).
--   * storage: the rule that lets the chat photos be listed is now for the
--     shop's staff only (Live Chats, Delete chats or Settings ticked).
--   * refunds, payment_events: read by those with Orders ticked.
--   * every table: visitors and signed-in people lose TRUNCATE, TRIGGER and
--     REFERENCES, three rights nothing on the website uses; and a table
--     made later in the SQL Editor no longer gets them (Supabase's
--     default for new tables, changed for these three only).
--   * chat_conversations, chat_messages, chat_notes: deleting needs the
--     "Delete chats" tick (one rule more each, narrowing, nothing loosened).
--   * activity_log, chat_messages, chat_notes: one trigger each, for what
--     staff write through the website (the database's own functions, the
--     payment service and the SQL Editor are not affected).
--   * product_questions, chat_staff: the staff's rule is now for signed-in
--     people only, so a visitor's question is answered, not refused.
--
-- The internet address is counted, as for the chat and the reviews, in
-- rate_events, kept two days and readable by nobody through the website.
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
  if to_regprocedure('public.throttle(text,text,integer,interval)') is null or to_regprocedure('public.client_addr()') is null
     or to_regprocedure('public.may(text)') is null then
    raise exception 'Run supabase-hardening.sql first (website 76 to 78): the counter and the roles'' ticks are not here yet. Nothing was changed.';
  end if;
end
$guard$;


-- 2) THE VISIT RECORD, PER CONNECTION ---------------------------------------------
-- Page events: 600 a minute from one connection. One browser is already
-- held to 60 a minute (supabase-analytics.sql); a script making up new
-- browsers is held here. Rows put back by a restore, or written in the
-- SQL Editor, come with no internet address and are not counted.
do $se$
begin
  if to_regclass('public.site_events') is null then return; end if;
  create or replace function public.site_events_per_connection()
  returns trigger
  language plpgsql
  security definer
  set search_path = public, pg_temp
  as $f$
  begin
    perform public.throttle('site_events', public.client_addr(), 600, interval '1 minute');
    return new;
  end
  $f$;
  drop trigger if exists site_events_conn_t on public.site_events;
  create trigger site_events_conn_t before insert on public.site_events
    for each row execute function public.site_events_per_connection();
  revoke all on function public.site_events_per_connection() from public, anon, authenticated;
end
$se$;

-- "Here now": as supabase-analytics.sql made it, with one rule more. A beat
-- from a visit already here only moves its time. A NEW visit counts against
-- its connection: 60 in ten minutes, and the 61st is simply not counted.
do $sb$
begin
  if to_regclass('public.site_presence') is null then return; end if;
  create or replace function public.site_beat(p_session text, p_device text default null)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = public, pg_temp
  as $f$
  begin
    if p_session is null or length(p_session) not between 8 and 64 then return; end if;
    if p_device is not null and p_device not in ('mobile', 'tablet', 'desktop') then
      p_device := null;
    end if;

    if exists (select 1 from public.site_presence where session = p_session) then
      update public.site_presence
         set seen_at = now(),
             device  = coalesce(p_device, device)
       where session = p_session;
      return;
    end if;

    if (select count(*) from public.site_presence) >= 5000 then return; end if;

    -- BUILD 94 · a new visit, counted against its connection.
    begin
      perform public.throttle('site_beat_new', public.client_addr(), 60, interval '10 minutes');
    exception when sqlstate 'P0429' then
      return;
    end;

    insert into public.site_presence (session, seen_at, device)
    values (p_session, now(), p_device)
    on conflict (session) do update
      set seen_at = now(),
          device  = coalesce(excluded.device, public.site_presence.device);
  end
  $f$;
  revoke all on function public.site_beat(text, text) from public;
  grant execute on function public.site_beat(text, text) to anon, authenticated;
end
$sb$;


-- 3) THE SECURITY POLICY'S REPORTS, SEVEN DAYS ---------------------------------
-- One line per kind of report per day (Lusaka's day), with a count: what
-- was refused, on which page, from which script, and whether the browser
-- blocked it or only reported it. Written only by the website's server
-- (netlify/functions/csp-report.js, with the service key); read only
-- through csp_week() below.
create table if not exists public.csp_reports (
  id         bigserial primary key,
  day        date not null default ((now() at time zone 'Africa/Lusaka')::date),
  directive  text not null,
  blocked    text not null default '',
  page       text not null default '',
  source     text not null default '',
  sample     text,
  enforced   boolean not null default false,
  n          integer not null default 1,
  first_at   timestamptz not null default now(),
  last_at    timestamptz not null default now()
);
do $c$ begin
  alter table public.csp_reports add constraint csp_reports_shape check (
    char_length(directive) <= 40 and char_length(blocked) <= 200 and char_length(page) <= 200
    and char_length(source) <= 220 and (sample is null or char_length(sample) <= 40) and n >= 1);
exception when duplicate_object then null; end $c$;
create unique index if not exists csp_reports_kind on public.csp_reports (day, directive, blocked, page, source, enforced);

-- Since when the reports are kept: a week is clean only once it has been
-- watched for a whole week.
create table if not exists public.csp_watch (
  id     integer primary key default 1 check (id = 1),
  since  timestamptz not null default now()
);
insert into public.csp_watch (id) values (1) on conflict (id) do nothing;

alter table public.csp_reports enable row level security;
alter table public.csp_watch enable row level security;
revoke all on public.csp_reports from anon, authenticated;
revoke all on public.csp_watch from anon, authenticated;

-- Up to 20 reports at a time, from the server. At most 500 kinds a day:
-- past that, kinds already seen are still counted and new ones are not.
create or replace function public.csp_note(p_reports jsonb)
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $cn$
declare
  r       jsonb;
  v_day   date := (now() at time zone 'Africa/Lusaka')::date;
  v_kinds integer;
  v_n     integer := 0;
  v_dir   text; v_blk text; v_page text; v_src text; v_sample text; v_enf boolean;
begin
  if p_reports is null or jsonb_typeof(p_reports) <> 'array' then return 0; end if;
  select count(*) into v_kinds from public.csp_reports where day = v_day;
  for r in select value from jsonb_array_elements(p_reports) limit 20 loop
    continue when jsonb_typeof(r) <> 'object';
    v_dir    := left(coalesce(nullif(btrim(r ->> 'directive'), ''), '?'), 40);
    v_blk    := left(coalesce(r ->> 'blocked', ''), 200);
    v_page   := left(coalesce(r ->> 'page', ''), 200);
    v_src    := left(coalesce(r ->> 'source', ''), 220);
    v_sample := nullif(left(coalesce(r ->> 'sample', ''), 40), '');
    v_enf    := coalesce(r ->> 'enforced', 'false') = 'true';
    update public.csp_reports c
       set n = c.n + 1, last_at = now(), sample = coalesce(v_sample, c.sample)
     where c.day = v_day and c.directive = v_dir and c.blocked = v_blk
       and c.page = v_page and c.source = v_src and c.enforced = v_enf;
    if not found then
      continue when v_kinds >= 500;
      insert into public.csp_reports as c (day, directive, blocked, page, source, sample, enforced)
      values (v_day, v_dir, v_blk, v_page, v_src, v_sample, v_enf)
      on conflict (day, directive, blocked, page, source, enforced)
      do update set n = c.n + 1, last_at = now();
      v_kinds := v_kinds + 1;
    end if;
    v_n := v_n + 1;
  end loop;
  delete from public.csp_reports where day < v_day - 7;
  return v_n;
end
$cn$;

-- The week, for Admin > Settings > Security: the owner, or a role with
-- Settings ticked. Each day's count, the kinds (the 50 latest), since when
-- the reports are kept, the card payments through Lenco in the week, and
-- the verdict:
--   watching         fewer than 7 whole days kept so far
--   reports          something was reported in the last 7 days
--   no_card_payment  nothing reported, but Lenco's card window is on offer
--                    and no Live card payment went through it this week, so
--                    its window and 3-D Secure step have not been seen under
--                    the policy
--   clean            7 days kept, nothing reported, and (when Lenco's card
--                    window is on offer) at least one Live card payment paid
--                    through it: the whole policy can be enforced
--                    (CSP_ENFORCE = on in Netlify)
create or replace function public.csp_week()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $cw$
declare
  v_today date := (now() at time zone 'Africa/Lusaka')::date;
  v_since timestamptz;
  v_cards integer;
  v_paid  integer;
  v_live  integer;
  v_kept  integer;
  v_total bigint;
  v_card_on boolean := false;
  v_mode  text;
  v_out   jsonb;
begin
  if not public.may('settings') then
    raise exception 'Only the owner, or a role with Settings ticked, can see the security policy''s reports.'
      using errcode = '42501';
  end if;
  select w.since into v_since from public.csp_watch w where w.id = 1;
  if to_regclass('public.payments') is not null
     and exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'payments' and column_name = 'method') then
    execute 'select count(*)::int, (count(*) filter (where status = ''paid''))::int,
                    (count(*) filter (where status = ''paid'' and mode = ''live''))::int
               from public.payments
              where provider = ''lenco'' and method = ''card'' and created_at > now() - interval ''7 days'''
      into v_cards, v_paid, v_live;
  end if;
  -- Lenco's card window is on offer when online payment, cards, Lenco and
  -- Lenco's cards are all switched on (netlify/functions/_pay.js, routes).
  select coalesce(s.data ->> 'onlineEnabled', 'false') = 'true'
         and coalesce(s.data ->> 'onlineCard', 'true') <> 'false'
         and coalesce(s.data ->> 'lencoEnabled', 'false') = 'true'
         and coalesce(s.data ->> 'lencoCard', 'false') = 'true',
         coalesce(s.data ->> 'onlineMode', 'test')
    into v_card_on, v_mode
    from public.site_settings s where s.key = 'payments';
  v_card_on := coalesce(v_card_on, false);
  v_kept  := greatest(0, v_today - (v_since at time zone 'Africa/Lusaka')::date);
  v_total := coalesce((select sum(c.n) from public.csp_reports c where c.day > v_today - 7), 0);
  select jsonb_build_object(
    'today',    v_today,
    'since',    v_since,
    'daysKept', v_kept,
    'days',     (select jsonb_agg(jsonb_build_object('day', d.day,
                          'reports', coalesce((select sum(c.n) from public.csp_reports c where c.day = d.day), 0))
                          order by d.day)
                   from (select (v_today - g)::date as day from generate_series(0, 6) g) d),
    'total',    v_total,
    'lastAt',   (select max(c.last_at) from public.csp_reports c where c.day > v_today - 7),
    'kinds',    coalesce((select jsonb_agg(k.j order by k.last_at desc)
                            from (select max(c.last_at) as last_at,
                                         jsonb_build_object('directive', c.directive, 'blocked', c.blocked, 'page', c.page,
                                                            'source', c.source, 'sample', max(c.sample), 'enforced', c.enforced,
                                                            'n', sum(c.n), 'firstAt', min(c.first_at), 'lastAt', max(c.last_at)) as j
                                    from public.csp_reports c
                                   where c.day > v_today - 7
                                   group by c.directive, c.blocked, c.page, c.source, c.enforced
                                   order by max(c.last_at) desc
                                   limit 50) k), '[]'::jsonb),
    'cardPayments',     v_cards,
    'cardPaymentsPaid', v_paid,
    'cardPaymentsLivePaid', v_live,
    'lencoCardOn',      v_card_on,
    'payMode',          v_mode,
    'verdict', case when v_kept < 7 then 'watching'
                    when v_total > 0 then 'reports'
                    when v_card_on and coalesce(v_live, 0) < 1 then 'no_card_payment'
                    else 'clean' end)
  into v_out;
  return v_out;
end
$cw$;


-- 4) THE CHAT PHOTOS: LISTED BY THE SHOP ONLY ---------------------------------
-- The bucket stays public, so each photo still opens by its own address in
-- the customer's chat and the shop's. What changes is LISTING: the rule
-- that let anybody, with the public key, list every file in the bucket now
-- lets only the shop's staff (Live Chats, Delete chats or Settings ticked),
-- who list a conversation's photos to delete them, and the bucket in
-- Settings > System Maintenance. A customer sending a photo is unchanged:
-- that is an upload (supabase-chat-photos.sql), not a listing.
do $cp$
begin
  if to_regclass('storage.objects') is null then return; end if;
  drop policy if exists cu_read on storage.objects;
  create policy cu_read on storage.objects for select to authenticated
    using (bucket_id = 'chat-uploads'
           and (public.may('chats') or public.may('deleteChats') or public.may('settings')));
end
$cp$;


-- 5) REFUNDS AND A PAYMENT'S HISTORY: READ BY THOSE WHO HANDLE ORDERS ---------------
-- Before: any member of staff. The admin shows both only beside an order
-- (Orders > an order > Payment history), which needs Orders ticked; the
-- payment service and the platform's till use their own keys and are not
-- affected. supabase-online-refund.sql and supabase-payment-history.sql,
-- run again, keep this rule.
do $rp$
begin
  if to_regclass('public.refunds') is not null then
    drop policy if exists refunds_admin_read on public.refunds;
    create policy refunds_admin_read on public.refunds
      for select to authenticated using ((select public.may('orders')));
  end if;
  if to_regclass('public.payment_events') is not null then
    drop policy if exists payment_events_admin_read on public.payment_events;
    create policy payment_events_admin_read on public.payment_events
      for select to authenticated using ((select public.may('orders')));
  end if;
end
$rp$;


-- 6) EMPTYING A TABLE: NOBODY THROUGH THE WEBSITE -----------------------------------
-- TRUNCATE empties a whole table and the rules on rows do not apply to it.
-- TRIGGER and REFERENCES let a table be altered from outside. Nothing on the
-- website uses any of the three as a visitor or a signed-in person (it
-- reads, adds, changes and removes rows, each under the rules on rows).
-- The server's key and the SQL Editor keep every right they had.
do $tr$
declare t record;
begin
  for t in select c.oid::regclass as tbl
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind in ('r', 'p')
  loop
    execute format('revoke truncate, trigger, references on %s from public, anon, authenticated', t.tbl);
  end loop;
end
$tr$;

-- And every table made later in the SQL Editor (as the postgres user, as
-- the SQL Editor runs): Supabase gives a new table every right for
-- visitors and signed-in people unless told otherwise. From now on a new
-- table comes without these three; its rules on rows decide the rest, as
-- before.
do $dp$
begin
  if to_regrole('postgres') is null then return; end if;
  alter default privileges for role postgres in schema public
    revoke truncate, trigger, references on tables from public, anon, authenticated;
exception when insufficient_privilege then
  raise notice 'Tables made later keep Supabase''s default rights: run this file as the postgres user (the SQL Editor does) to change that.';
end
$dp$;


-- 7) DELETING A CHAT NEEDS ITS TICK; WHO WROTE IT IS WHO WAS SIGNED IN ------------------
-- The admin deletes a chat through chat_delete(), which checks "Delete
-- chats". The rules on the chat's tables let anybody with Live Chats ticked
-- delete rows directly. One narrowing rule each closes that; chat_delete()
-- itself is unchanged and still works for those with the tick.
do $dc$
begin
  if to_regclass('public.chat_conversations') is not null then
    drop policy if exists chc_delete_tick on public.chat_conversations;
    create policy chc_delete_tick on public.chat_conversations as restrictive
      for delete to authenticated using ((select public.may_delete_chats()));
  end if;
  if to_regclass('public.chat_messages') is not null then
    drop policy if exists chm_delete_tick on public.chat_messages;
    create policy chm_delete_tick on public.chat_messages as restrictive
      for delete to authenticated using ((select public.may_delete_chats()));
  end if;
  if to_regclass('public.chat_notes') is not null then
    drop policy if exists cn_delete_tick on public.chat_notes;
    create policy cn_delete_tick on public.chat_notes as restrictive
      for delete to authenticated using ((select public.may_delete_chats()));
  end if;
end
$dc$;

-- What a member of staff writes through the website carries their own
-- name: the admin already sends exactly this, so nothing it does changes.
-- Only rows written straight through the website's database interface are
-- touched (the role is then anon or authenticated); the database's own
-- functions (a customer's chat message goes through chat_send()), the
-- payment service and the SQL Editor write as before.
create or replace function public.activity_log_who()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  if current_user in ('anon', 'authenticated') then
    new.actor_id    := auth.uid();
    new.actor_email := coalesce(nullif(auth.jwt() ->> 'email', ''),
                                (select a.email from public.admins a where a.id = auth.uid()));
  end if;
  return new;
end
$fn$;

create or replace function public.chat_messages_who()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'UPDATE' then
      raise exception 'A chat message stays as it was sent.' using errcode = '42501';
    end if;
    new.sender    := 'shop';          -- staff write as the shop, never as the customer
    new.author_id := auth.uid();
  end if;
  return new;
end
$fn$;

create or replace function public.chat_notes_who()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'UPDATE' then
      raise exception 'A chat note stays as it was written.' using errcode = '42501';
    end if;
    new.author_id := auth.uid();
    new.kind      := 'note';          -- the events in a chat are written by the database itself
  end if;
  return new;
end
$fn$;

do $wt$
begin
  if to_regclass('public.activity_log') is not null then
    drop trigger if exists activity_log_who_t on public.activity_log;
    create trigger activity_log_who_t before insert on public.activity_log
      for each row execute function public.activity_log_who();
  end if;
  if to_regclass('public.chat_messages') is not null then
    drop trigger if exists chat_msg_a0_who_t on public.chat_messages;
    create trigger chat_msg_a0_who_t before insert or update on public.chat_messages
      for each row execute function public.chat_messages_who();
  end if;
  if to_regclass('public.chat_notes') is not null then
    drop trigger if exists chat_note_a0_who_t on public.chat_notes;
    create trigger chat_note_a0_who_t before insert or update on public.chat_notes
      for each row execute function public.chat_notes_who();
  end if;
end
$wt$;


-- 8) A VISITOR'S QUESTION IS ANSWERED, NOT REFUSED -----------------------------------
-- A rule written for every role is worked out for visitors too. The staff's
-- rules on these two tables ask may() and is_shop_owner(), which visitors
-- may not call, so a visitor's read failed outright: on the product page,
-- the published answers never showed to anybody not signed in. Each rule
-- is now for signed-in people only, word for word as before otherwise;
-- the published answers (pq_read) stay open to all.
do $vq$
begin
  if to_regclass('public.product_questions') is not null then
    drop policy if exists pq_admin on public.product_questions;
    create policy pq_admin on public.product_questions for all to authenticated
      using ((select public.may('reviews'))) with check ((select public.may('reviews')));
  end if;
  if to_regclass('public.chat_staff') is not null then
    drop policy if exists cs_owner on public.chat_staff;
    create policy cs_owner on public.chat_staff for all to authenticated
      using (public.is_shop_owner()) with check (public.is_shop_owner());
  end if;
end
$vq$;


-- 9) WHO MAY CALL WHAT ---------------------------------------------------------------
revoke all on function public.csp_note(jsonb) from public, anon, authenticated;
grant execute on function public.csp_note(jsonb) to service_role;
revoke all on function public.csp_week() from public, anon;
grant execute on function public.csp_week() to authenticated;
revoke all on function public.activity_log_who() from public, anon, authenticated;
revoke all on function public.chat_messages_who() from public, anon, authenticated;
revoke all on function public.chat_notes_who() from public, anon, authenticated;

notify pgrst, 'reload schema';


-- 10) CHECK --------------------------------------------------------------------------
-- One row:
--   limits   OK · every open door has a limit
--   policy   OK · the security policy's reports are kept
--   privacy  OK · what the privacy proof found is closed
select case when (to_regclass('public.site_events') is null
                  or exists (select 1 from pg_trigger where tgname = 'site_events_conn_t'))
             and (to_regprocedure('public.site_beat(text,text)') is null
                  or pg_get_functiondef('public.site_beat(text,text)'::regprocedure) like '%site_beat_new%')
            then 'OK · every open door has a limit' else 'NOT DONE' end as limits,
       case when to_regclass('public.csp_reports') is not null and to_regprocedure('public.csp_note(jsonb)') is not null
             and to_regprocedure('public.csp_week()') is not null
            then 'OK · the security policy''s reports are kept' else 'NOT DONE' end as policy,
       case when (to_regclass('storage.objects') is null
                  or not exists (select 1 from pg_policy p
                                  where p.polrelid = 'storage.objects'::regclass
                                    and pg_get_expr(p.polqual, p.polrelid) like '%chat-uploads%'
                                    and p.polcmd in ('r', '*')
                                    and (p.polroles @> array[0::oid] or p.polroles @> array['anon'::regrole::oid])))
             and not exists (select 1 from pg_policy p
                              where p.polrelid in (select x from (values (to_regclass('public.refunds')),
                                                                         (to_regclass('public.payment_events'))) v(x)
                                                    where x is not null)
                                and pg_get_expr(p.polqual, p.polrelid) not like '%may(''orders''%')
             and not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                              where n.nspname = 'public' and c.relkind in ('r', 'p')
                                and (has_table_privilege('anon', c.oid, 'truncate')
                                     or has_table_privilege('authenticated', c.oid, 'truncate')))
             and (to_regrole('postgres') is null
                  or not exists (select 1 from pg_default_acl d, aclexplode(d.defaclacl) a
                                  where d.defaclrole = to_regrole('postgres')
                                    and d.defaclnamespace = 'public'::regnamespace and d.defaclobjtype = 'r'
                                    and a.grantee in (0, to_regrole('anon'), to_regrole('authenticated'))
                                    and a.privilege_type in ('TRUNCATE', 'TRIGGER', 'REFERENCES')))
             and (to_regclass('public.chat_messages') is null
                  or ((select count(*) from pg_policy where polname in ('chc_delete_tick', 'chm_delete_tick', 'cn_delete_tick')) = 3
                      and (select count(*) from pg_trigger where tgname in ('activity_log_who_t', 'chat_msg_a0_who_t', 'chat_note_a0_who_t')) = 3))
             and not exists (select 1 from pg_policy p join pg_class c on c.oid = p.polrelid
                              where p.polname in ('pq_admin', 'cs_owner') and p.polroles @> array[0::oid])
            then 'OK · what the privacy proof found is closed' else 'NOT DONE' end as privacy;


-- =================================================================================
-- THE UNDO (only if asked)
--
--   drop trigger if exists site_events_conn_t on public.site_events;
--   drop function if exists public.site_events_per_connection();
--   drop function if exists public.csp_week();
--   drop function if exists public.csp_note(jsonb);
-- site_beat() keeps its limit on new visits; the reports' tables can stay
-- (nothing writes them once csp_note() is gone). The privacy proof's fixes
-- are best left as they are: undoing them opens what they closed.
-- =================================================================================
