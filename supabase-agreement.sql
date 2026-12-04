-- =====================================================================
-- Vaultique Boutique Point: THE CHECKOUT AGREEMENT, AND THE WELCOME
-- EMAIL'S RECORD (website build 97)
-- Run once in this WEBSITE's Supabase SQL Editor. Not the platform's.
--
--   Supabase -> SQL Editor -> New query -> paste all of this -> Run
--
-- Safe to run again. It changes no order, payment, refund, subscriber,
-- setting or key that is already there: it only adds columns, two rules
-- and the triggers that keep them. Run in the wrong project, or before
-- supabase-hardening.sql, it stops at step 1 and changes nothing.
--
-- WHAT IT IS FOR
--
--   On each order, the box every customer ticks before ordering (Settings
--   > Shopping > "What customers agree to before ordering"):
--
--     agreed_at        when the order with the ticked box reached the
--                      website, on the website's own clock
--     agreed_click_at  when the box was ticked (the page says how long
--                      before sending; the website takes that from its own
--                      time, so a phone set to the wrong time changes
--                      nothing)
--     agreed_ip        the IP address the order came from, as Netlify saw
--                      the connection
--     agreed_text      the words agreed to, as the shop had them set then
--
--   Written by the website's server alone (the service key), once, the
--   moment the order is recorded. After that nobody can change them: not
--   the website, not an administrator. Only the database's owner, here in
--   the SQL Editor, could. Admin > Orders shows them on each order.
--
--   On each subscriber, the welcome email (sent by itself when somebody
--   joins, or from Admin > Subscribers):
--
--     welcomed_at       when the mail server accepted it
--     welcome_tried_at  when it was last tried
--     welcome_error     why the last try did not go, in the website's own
--                       words (never the mail server's reply)
--     welcome_tries     how many tries
--
--   Written by the website's server alone. Admin > Subscribers shows it,
--   and the website tries again by itself the ones that can pass.
--
-- Before this file is run the website works exactly as it does after,
-- except that none of this is kept: the welcome email still goes, and
-- every order is still taken.
--
-- WHAT IT CHANGES
--
--   * orders: four new columns, one rule on their shape, one trigger
--     (orders_agreement_guard_t).
--   * subscribers: four new columns, one rule on their shape, one trigger
--     (subscribers_welcome_guard_t), one index.
--   Nothing else. No existing column, rule, policy or function is touched.
-- =====================================================================


-- 1) THE RIGHT DATABASE, WITH WHAT THIS STANDS ON? ----------------------------
do $guard$
begin
  if to_regclass('public.app_state') is not null then
    raise exception 'This is the platform''s database (it has app_state). Run this in the WEBSITE''s Supabase. Nothing was changed.';
  end if;
  if to_regclass('public.orders') is null or to_regclass('public.site_settings') is null
     or to_regclass('public.subscribers') is null then
    raise exception 'This is not the website''s database (no orders, site_settings or subscribers). Nothing was changed.';
  end if;
  if to_regprocedure('public.may(text)') is null
     or to_regprocedure('public.throttle(text,text,integer,interval)') is null then
    raise exception 'Run supabase-hardening.sql first (website 76 to 78): the roles'' ticks and the throttle are not here yet. Nothing was changed.';
  end if;
end
$guard$;


-- 2) THE CHECKOUT AGREEMENT, ON EACH ORDER ------------------------------------------
alter table public.orders add column if not exists agreed_at       timestamptz;
alter table public.orders add column if not exists agreed_click_at timestamptz;
alter table public.orders add column if not exists agreed_ip       inet;
alter table public.orders add column if not exists agreed_text     text;

-- Nothing of it without the time the order arrived (the moment of ticking
-- and the IP address are left empty when the website could not know them);
-- words of a sensible length; ticked no later than the order arrived, and
-- no more than a day before.
do $c$
begin
  if not exists (select 1 from pg_constraint where conname = 'orders_agreed_shape') then
    alter table public.orders add constraint orders_agreed_shape check (
      (agreed_at is not null or (agreed_click_at is null and agreed_ip is null and agreed_text is null))
      and (agreed_text is null or char_length(agreed_text) between 1 and 1000)
      and (agreed_click_at is null
           or (agreed_click_at <= agreed_at and agreed_click_at >= agreed_at - interval '1 day')));
  end if;
end
$c$;


-- 3) WRITTEN ONCE, BY THE WEBSITE ALONE ------------------------------------------------
-- Runs as whoever made the change. The website's server uses the service
-- key, and may write the agreement once, where there is none; nobody else
-- may write it at all, an administrator writing the table directly
-- included; and once written, it is never changed. The database's owner
-- (the SQL Editor) is not stopped: it owns the database.
create or replace function public.orders_agreement_guard()
returns trigger
language plpgsql
set search_path = ''
as $ag$
begin
  if current_user in ('postgres', 'supabase_admin') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if num_nonnulls(new.agreed_at, new.agreed_click_at, new.agreed_ip, new.agreed_text) > 0
       and current_user <> 'service_role' then
      raise exception 'an order''s checkout agreement is kept by the website only';
    end if;
    return new;
  end if;
  if (new.agreed_at, new.agreed_click_at, new.agreed_ip, new.agreed_text)
     is distinct from (old.agreed_at, old.agreed_click_at, old.agreed_ip, old.agreed_text) then
    if current_user <> 'service_role' then
      raise exception 'an order''s checkout agreement is kept by the website only';
    end if;
    if old.agreed_at is not null then
      raise exception 'an order''s checkout agreement is written once and never changed';
    end if;
  end if;
  return new;
end
$ag$;

drop trigger if exists orders_agreement_guard_t on public.orders;
create trigger orders_agreement_guard_t
  before insert or update on public.orders
  for each row execute function public.orders_agreement_guard();


-- 4) THE WELCOME EMAIL'S RECORD, ON EACH SUBSCRIBER ----------------------------------
alter table public.subscribers add column if not exists welcomed_at      timestamptz;
alter table public.subscribers add column if not exists welcome_tried_at timestamptz;
alter table public.subscribers add column if not exists welcome_error    text;
alter table public.subscribers add column if not exists welcome_tries    integer not null default 0;

-- The reasons are the website's own (netlify/functions/send-email.js and
-- _welcome.js), and no others.
do $c$
begin
  if not exists (select 1 from pg_constraint where conname = 'subscribers_welcome_shape') then
    alter table public.subscribers add constraint subscribers_welcome_shape check (
      (welcome_error is null or welcome_error in ('not-set-up', 'connect', 'secure', 'greeting', 'login', 'sender',
                                                  'recipient', 'message', 'other', 'slow', 'unconfirmed', 'busy'))
      and welcome_tries between 0 and 1000);
  end if;
end
$c$;

-- The ones still to be tried again, found quickly however long the list.
create index if not exists subscribers_welcome_due on public.subscribers (created_at)
  where welcomed_at is null and welcome_error is not null;

-- Written by the website alone: an administrator changing the table
-- directly cannot make a welcome look sent.
create or replace function public.subscribers_welcome_guard()
returns trigger
language plpgsql
set search_path = ''
as $wg$
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if num_nonnulls(new.welcomed_at, new.welcome_tried_at, new.welcome_error) > 0
       or coalesce(new.welcome_tries, 0) <> 0 then
      raise exception 'the welcome email''s record is kept by the website only';
    end if;
  elsif (new.welcomed_at, new.welcome_tried_at, new.welcome_error, new.welcome_tries)
        is distinct from (old.welcomed_at, old.welcome_tried_at, old.welcome_error, old.welcome_tries) then
    raise exception 'the welcome email''s record is kept by the website only';
  end if;
  return new;
end
$wg$;

drop trigger if exists subscribers_welcome_guard_t on public.subscribers;
create trigger subscribers_welcome_guard_t
  before insert or update on public.subscribers
  for each row execute function public.subscribers_welcome_guard();


-- 5) WHO MAY CALL WHAT ----------------------------------------------------------------
revoke all on function public.orders_agreement_guard() from public, anon, authenticated;
revoke all on function public.subscribers_welcome_guard() from public, anon, authenticated;

notify pgrst, 'reload schema';


-- 6) CHECK ------------------------------------------------------------------------------
-- One row:  OK · the checkout agreement and the welcome email can be recorded
select case when (select count(*) from information_schema.columns
                   where table_schema = 'public' and table_name = 'orders'
                     and column_name in ('agreed_at', 'agreed_click_at', 'agreed_ip', 'agreed_text')) = 4
             and (select count(*) from information_schema.columns
                   where table_schema = 'public' and table_name = 'subscribers'
                     and column_name in ('welcomed_at', 'welcome_tried_at', 'welcome_error', 'welcome_tries')) = 4
             and exists (select 1 from pg_constraint where conname = 'orders_agreed_shape')
             and exists (select 1 from pg_constraint where conname = 'subscribers_welcome_shape')
             and exists (select 1 from pg_trigger where tgname = 'orders_agreement_guard_t' and not tgisinternal)
             and exists (select 1 from pg_trigger where tgname = 'subscribers_welcome_guard_t' and not tgisinternal)
             and to_regclass('public.subscribers_welcome_due') is not null
             and not has_function_privilege('authenticated', 'public.orders_agreement_guard()', 'execute')
            then 'OK · the checkout agreement and the welcome email can be recorded' else 'NOT DONE' end as agreement;


-- =================================================================================
-- THE UNDO (only if asked; orders and subscribers then keep nothing of this,
-- quietly, and the website goes on as before build 97's record)
--
--   drop trigger if exists subscribers_welcome_guard_t on public.subscribers;
--   drop function if exists public.subscribers_welcome_guard();
--   drop index if exists public.subscribers_welcome_due;
--   alter table public.subscribers drop constraint if exists subscribers_welcome_shape;
--   alter table public.subscribers drop column if exists welcome_tries, drop column if exists welcome_error,
--     drop column if exists welcome_tried_at, drop column if exists welcomed_at;
--   drop trigger if exists orders_agreement_guard_t on public.orders;
--   drop function if exists public.orders_agreement_guard();
--   alter table public.orders drop constraint if exists orders_agreed_shape;
--   alter table public.orders drop column if exists agreed_text, drop column if exists agreed_ip,
--     drop column if exists agreed_click_at, drop column if exists agreed_at;
--
-- Dropping the order columns deletes every checkout agreement kept so far.
-- =================================================================================
