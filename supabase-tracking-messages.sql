-- =====================================================================
-- Vaultique Boutique Point: TELLING CUSTOMERS EACH STEP OF A DELIVERY
-- (website build 104)
-- Run once in this WEBSITE's Supabase SQL Editor, after
-- supabase-tracking.sql (website 103). Not the platform's.
--
--   Supabase -> SQL Editor -> New query -> paste all of this -> Run
--
-- Safe to run again. It changes no order, step, payment, refund, setting
-- or key that is already there: it adds three tables and the functions
-- below. Run in the wrong project, or before the files it stands on, it
-- stops at step 1 and changes nothing.
--
-- WHAT IT IS FOR
--
--   Each step of an order's delivery (supabase-tracking.sql) told to the
--   customer by email, and on the phones they ask for, as each customer
--   chooses. The emails the website already sends about an order (on its
--   way, the delivery details, the reminder, delivered or collected)
--   become steps of the same record, with a message on the phone too.
--   Never twice for one step, and how each went, kept.
--
--   order_messages      one row for each message about an order: which
--                       step, email or phone, and how it went (being
--                       sent, sent, not sent and why). Written by the
--                       website's own server (the 15-minute check,
--                       netlify/functions/order-progress.js), which takes
--                       the row BEFORE it sends: the same message is never
--                       sent twice, and one whose sending was interrupted
--                       is never tried again. Read by staff with Orders
--                       ticked (Admin > Orders shows each step's).
--   order_push          the phones and computers a signed-in customer has
--                       asked to be told on: the address each browser's
--                       own push service gave it, and the two keys the
--                       message is encrypted to, so the push service
--                       cannot read it. No name, phone number or email.
--                       Ten at most for one customer; a phone its push
--                       service has given up on is dropped by the sender.
--   order_update_prefs  a signed-in customer's choice of emails: every
--                       step (as when nothing is chosen), or only the main
--                       ones.
--
--   The customer's own doors (signed in, Account > Notifications):
--     order_updates_mine        their choice, their phones (names and
--                               dates only), and whether this one is told
--     order_updates_emails      every step, or only the main ones
--     order_updates_device_on   tell this phone
--     order_updates_device_off  stop telling this phone, or every phone
--   Nobody else reaches the customer's choice or phones directly: not
--   staff, not the owner (only through the service key, the server's).
--
--   Guests (no account) are emailed every step; phones are for accounts.
--   Only steps written after this file is first run are told: the
--   moment is kept (site_settings_private, 'order-messages'), so steps
--   already in the history are never told late.
--
-- WHAT IT NEEDS. Phone messages use the shop's own notification keys:
-- the owner presses "Notify me here" in Live Chats once (as for the
-- chat). Until then only emails go, and the result line says so.
--
-- Before this file is run the website works exactly as build 103: the
-- emails it always sent, and nothing more.
--
-- WHAT IT CHANGES
--   * order_messages, order_push, order_update_prefs: three new tables
--     and their rules.
--   * Five functions: the customer's four doors, and the server's own
--     order_message_claim.
--   * One private row: when the messages began.
--   Nothing else. No existing table, column, rule, policy or function is
--   touched.
-- =====================================================================


-- 1) THE RIGHT DATABASE, WITH WHAT THIS STANDS ON? ----------------------------
do $guard$
begin
  if to_regclass('public.app_state') is not null then
    raise exception 'This is the platform''s database (it has app_state). Run this in the WEBSITE''s Supabase. Nothing was changed.';
  end if;
  if to_regclass('public.orders') is null or to_regclass('public.order_items') is null
     or to_regclass('public.site_settings') is null or to_regclass('public.site_settings_private') is null then
    raise exception 'This is not the website''s database (no orders, order_items or site_settings). Nothing was changed.';
  end if;
  if to_regprocedure('public.may(text)') is null then
    raise exception 'Run supabase-hardening.sql first (website 76 to 78): the roles'' ticks are not here yet. Nothing was changed.';
  end if;
  if to_regclass('public.order_tracking') is null
     or to_regprocedure('public.order_tracking_admin(uuid,text,text,timestamptz,integer,text,text,text,uuid,text)') is null then
    raise exception 'An order''s tracking history is not here yet. Run supabase-tracking.sql first (website 103). Nothing was changed.';
  end if;
end
$guard$;


-- 2) EACH MESSAGE, AND HOW IT WENT ----------------------------------------------
-- step: what it tells.
--   onway:<ms>      "on its way", for the moment the order was sent out
--   details:<ms>    the delivery details, for the moment they were set
--   reminder:<ms>   "has it arrived?", for the day it is marked delivered
--   delivered:<ms>  delivered, for the moment it was
--   collected:<ms>  collected, for the moment it was
--   ev:<id>         a step of the history (order_tracking) the emails
--                   above do not already tell
-- (<ms>: that moment, in milliseconds since 1970, so an order sent out a
-- second time is told a second time, and each step once.)
create table if not exists public.order_messages (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.orders (id) on delete cascade,
  step        text not null,
  channel     text not null,                    -- email or push (the customer's phones)
  state       text not null default 'sending',  -- sending, sent, failed, skipped
  why         text,                             -- for one not sent, or not to every phone
  devices     smallint,                         -- a phone message: how many phones took it
  devices_of  smallint,                         -- and how many it was sent to
  tries       smallint not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (order_id, step, channel)
);

do $c$
begin
  if not exists (select 1 from pg_constraint where conname = 'order_messages_shape') then
    alter table public.order_messages add constraint order_messages_shape check (
      step ~ '^((onway|details|reminder|delivered|collected):[0-9]{1,16}|ev:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'
      and channel in ('email', 'push')
      and state in ('sending', 'sent', 'failed', 'skipped')
      and (why is null or why ~ '^[a-z_]{1,40}$')
      and (devices is null or devices between 0 and 50)
      and (devices_of is null or devices_of between 0 and 50)
      and tries between 1 and 1000);
  end if;
end
$c$;

create index if not exists order_messages_order on public.order_messages (order_id, created_at);
alter table public.order_messages enable row level security;


-- 3) A CUSTOMER'S PHONES ---------------------------------------------------------
create table if not exists public.order_push (
  id          uuid primary key default gen_random_uuid(),
  customer_id uuid not null references auth.users (id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  label       text,                             -- "Chrome on Android": the customer's own list
  created_at  timestamptz not null default now(),
  last_ok_at  timestamptz,                      -- the last time a push service took a message for it
  fails       integer not null default 0
);

do $c$
begin
  if not exists (select 1 from pg_constraint where conname = 'order_push_shape') then
    alter table public.order_push add constraint order_push_shape check (
      char_length(endpoint) between 10 and 1000
      and endpoint ~ '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?/[^[:space:]<>"''`\\]*$'
      and p256dh ~ '^[A-Za-z0-9_+/-]{10,200}={0,2}$'
      and auth ~ '^[A-Za-z0-9_+/-]{8,100}={0,2}$'
      and (label is null or (char_length(label) between 1 and 60 and label !~ '[[:cntrl:]]'))
      and fails between 0 and 1000);
  end if;
end
$c$;

create index if not exists order_push_customer on public.order_push (customer_id);
alter table public.order_push enable row level security;


-- 4) A CUSTOMER'S CHOICE OF EMAILS ---------------------------------------------
-- every: each step (as when nothing is chosen). main: on its way, the
-- delivery details, could not deliver it, a problem, the reminder,
-- delivered or collected (and a correction of one of those).
create table if not exists public.order_update_prefs (
  customer_id uuid primary key references auth.users (id) on delete cascade,
  emails      text not null default 'every',
  updated_at  timestamptz not null default now()
);

do $c$
begin
  if not exists (select 1 from pg_constraint where conname = 'order_update_prefs_shape') then
    alter table public.order_update_prefs add constraint order_update_prefs_shape check (emails in ('every', 'main'));
  end if;
end
$c$;

alter table public.order_update_prefs enable row level security;


-- 5) WHEN THE MESSAGES BEGAN ------------------------------------------------------
-- Only steps written from now on are told. Run again, it keeps the first
-- moment.
insert into public.site_settings_private (key, data, updated_at)
values ('order-messages', jsonb_build_object('since', now()), now())
on conflict (key) do nothing;


-- 6) THE SERVER TAKES A MESSAGE BEFORE SENDING IT --------------------------------
-- {take: true, tries} when this run may send it: never sent before, or
-- tried and failed fewer than p_max times. {take: false, state} when not:
-- sent, being sent (or interrupted while it was: never tried again), not
-- to be sent, or failed too often. Two runs at once: one takes it.
create or replace function public.order_message_claim(p_order uuid, p_step text, p_channel text,
                                                      p_max integer default 3)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $cl$
declare
  r public.order_messages;
begin
  insert into public.order_messages (order_id, step, channel, state, tries)
  values (p_order, p_step, p_channel, 'sending', 1)
  on conflict (order_id, step, channel) do nothing
  returning * into r;
  if found then
    return jsonb_build_object('take', true, 'tries', r.tries);
  end if;
  update public.order_messages m
     set state = 'sending', why = null, tries = m.tries + 1, updated_at = now()
   where m.order_id = p_order and m.step = p_step and m.channel = p_channel
     and m.state = 'failed' and m.tries < least(greatest(coalesce(p_max, 3), 1), 1000)
  returning * into r;
  if found then
    return jsonb_build_object('take', true, 'tries', r.tries);
  end if;
  select * into r from public.order_messages m
   where m.order_id = p_order and m.step = p_step and m.channel = p_channel;
  return jsonb_build_object('take', false, 'state', r.state, 'tries', r.tries);
end
$cl$;


-- 7) THE CUSTOMER'S OWN DOORS --------------------------------------------------------
-- Where they stand: their choice of emails, their phones (the name each
-- was given and when; never the address), whether this browser (its
-- push address, p_endpoint) is one of them, and the shop's public
-- notification key, when phone messages are offered (the shop's keys set
-- up, and phone messages not switched off in Settings > Emails).
create or replace function public.order_updates_mine(p_endpoint text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $um$
declare
  v_uid  uuid := auth.uid();
  v_mail text;
  v_list jsonb;
  v_key  text;
  v_off  boolean;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'why', 'signin');
  end if;
  select p.emails into v_mail from public.order_update_prefs p where p.customer_id = v_uid;
  select coalesce(jsonb_agg(jsonb_build_object('label', d.label, 'added', d.created_at, 'last_ok', d.last_ok_at,
                                               'here', d.endpoint = coalesce(p_endpoint, ''))
                            order by d.created_at), '[]'::jsonb)
    into v_list
    from public.order_push d where d.customer_id = v_uid;
  select nullif(btrim(coalesce(s.data ->> 'vapidPublic', '')), '') into v_key
    from public.site_settings_private s where s.key = 'chat_push';
  select coalesce((s.data ->> 'orderPhones') = 'false', false) into v_off
    from public.site_settings s where s.key = 'emails';
  return jsonb_build_object(
    'ok', true,
    'emails', coalesce(v_mail, 'every'),
    'devices', v_list,
    'here', exists (select 1 from public.order_push d where d.customer_id = v_uid and d.endpoint = p_endpoint),
    'offered', v_key is not null and not coalesce(v_off, false),
    'key', case when v_key is not null and not coalesce(v_off, false) then v_key end);
end
$um$;

create or replace function public.order_updates_emails(p_choice text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $ue$
declare
  v_uid uuid := auth.uid();
  v_c   text := lower(btrim(coalesce(p_choice, '')));
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'why', 'signin');
  end if;
  if v_c not in ('every', 'main') then
    return jsonb_build_object('ok', false, 'why', 'unreadable');
  end if;
  insert into public.order_update_prefs (customer_id, emails, updated_at)
  values (v_uid, v_c, now())
  on conflict (customer_id) do update set emails = excluded.emails, updated_at = now();
  return jsonb_build_object('ok', true, 'emails', v_c);
end
$ue$;

-- Tell this browser. A browser belongs to the account that last asked on
-- it: a phone shared by two people is told about whoever turned it on
-- last (and the website forgets it when they sign out there).
create or replace function public.order_updates_device_on(p_endpoint text, p_p256dh text, p_auth text,
                                                          p_label text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $uo$
declare
  v_uid   uuid := auth.uid();
  v_end   text := btrim(coalesce(p_endpoint, ''));
  v_p     text := btrim(coalesce(p_p256dh, ''));
  v_a     text := btrim(coalesce(p_auth, ''));
  v_label text := nullif(btrim(regexp_replace(left(coalesce(p_label, ''), 200), '[[:cntrl:]]+', ' ', 'g')), '');
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'why', 'signin');
  end if;
  if char_length(v_end) not between 10 and 1000
     or v_end !~ '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?/[^[:space:]<>"''`\\]*$'
     or v_p !~ '^[A-Za-z0-9_+/-]{10,200}={0,2}$'
     or v_a !~ '^[A-Za-z0-9_+/-]{8,100}={0,2}$' then
    return jsonb_build_object('ok', false, 'why', 'unreadable');
  end if;
  if not exists (select 1 from public.site_settings_private s
                  where s.key = 'chat_push' and nullif(btrim(coalesce(s.data ->> 'vapidPublic', '')), '') is not null)
     or exists (select 1 from public.site_settings s where s.key = 'emails' and (s.data ->> 'orderPhones') = 'false') then
    return jsonb_build_object('ok', false, 'why', 'not_offered');
  end if;
  insert into public.order_push as d (customer_id, endpoint, p256dh, auth, label)
  values (v_uid, v_end, v_p, v_a, left(v_label, 60))
  on conflict (endpoint) do update
     set customer_id = excluded.customer_id, p256dh = excluded.p256dh, auth = excluded.auth,
         label = coalesce(excluded.label, d.label), fails = 0,
         created_at = case when d.customer_id = excluded.customer_id then d.created_at else now() end,
         last_ok_at = case when d.customer_id = excluded.customer_id then d.last_ok_at end;
  -- Ten at most for one customer: the oldest goes.
  delete from public.order_push
   where id in (select d.id from public.order_push d
                 where d.customer_id = v_uid
                 order by d.created_at desc, d.id desc offset 10);
  return jsonb_build_object('ok', true);
end
$uo$;

-- Stop telling this browser (p_endpoint), or every one of theirs (p_all).
create or replace function public.order_updates_device_off(p_endpoint text default null, p_all boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $uf$
declare
  v_uid uuid := auth.uid();
  v_n   integer;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'why', 'signin');
  end if;
  if coalesce(p_all, false) then
    delete from public.order_push d where d.customer_id = v_uid;
  else
    delete from public.order_push d where d.customer_id = v_uid and d.endpoint = btrim(coalesce(p_endpoint, ''));
  end if;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'stopped', v_n);
end
$uf$;


-- 8) WHO MAY READ AND CALL WHAT ------------------------------------------------------
-- The record of messages: read by staff with Orders ticked; written by the
-- website's own server only; changed by nobody else.
revoke all on table public.order_messages from public, anon, authenticated;
grant select on table public.order_messages to authenticated;
grant select, insert, update on table public.order_messages to service_role;
revoke delete, truncate on table public.order_messages from service_role;
drop policy if exists order_messages_staff_read on public.order_messages;
create policy order_messages_staff_read on public.order_messages
  for select to authenticated using ((select public.may('orders')));

-- A customer's phones and choice: no policy at all, on purpose. Only the
-- doors above and the server's key reach them.
revoke all on table public.order_push from public, anon, authenticated;
grant select, insert, update, delete on table public.order_push to service_role;
revoke all on table public.order_update_prefs from public, anon, authenticated;
grant select, insert, update, delete on table public.order_update_prefs to service_role;

revoke all on function public.order_message_claim(uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.order_message_claim(uuid, text, text, integer) to service_role;
revoke all on function public.order_updates_mine(text) from public, anon;
revoke all on function public.order_updates_emails(text) from public, anon;
revoke all on function public.order_updates_device_on(text, text, text, text) from public, anon;
revoke all on function public.order_updates_device_off(text, boolean) from public, anon;
grant execute on function public.order_updates_mine(text) to authenticated;
grant execute on function public.order_updates_emails(text) to authenticated;
grant execute on function public.order_updates_device_on(text, text, text, text) to authenticated;
grant execute on function public.order_updates_device_off(text, boolean) to authenticated;

notify pgrst, 'reload schema';


-- 9) CHECK ---------------------------------------------------------------------------------
-- One row:
--   messages   OK · each step of a delivery can be told, once
--   choices    OK · customers choose their emails and phones
--   phones     OK · phone messages are set up, or NOT YET: ... (then emails only)
select case when to_regclass('public.order_messages') is not null
             and exists (select 1 from pg_constraint where conname = 'order_messages_shape')
             and exists (select 1 from pg_constraint c where c.conrelid = 'public.order_messages'::regclass and c.contype = 'u')
             and to_regprocedure('public.order_message_claim(uuid,text,text,integer)') is not null
             and not has_function_privilege('authenticated', 'public.order_message_claim(uuid, text, text, integer)', 'execute')
             and not has_table_privilege('anon', 'public.order_messages', 'select')
             and not has_table_privilege('authenticated', 'public.order_messages', 'insert')
             and not has_table_privilege('authenticated', 'public.order_messages', 'update')
             and exists (select 1 from public.site_settings_private where key = 'order-messages' and data ? 'since')
            then 'OK · each step of a delivery can be told, once' else 'NOT DONE' end as messages,
       case when to_regclass('public.order_push') is not null and to_regclass('public.order_update_prefs') is not null
             and (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                   where n.nspname = 'public'
                     and p.proname in ('order_updates_mine', 'order_updates_emails', 'order_updates_device_on',
                                       'order_updates_device_off')
                     and has_function_privilege('authenticated', p.oid, 'execute')
                     and not has_function_privilege('anon', p.oid, 'execute')) = 4
             and not has_table_privilege('authenticated', 'public.order_push', 'select')
             and not has_table_privilege('authenticated', 'public.order_update_prefs', 'select')
            then 'OK · customers choose their emails and phones' else 'NOT DONE' end as choices,
       case when exists (select 1 from public.site_settings_private
                          where key = 'chat_push' and coalesce(data ->> 'siteUrl', '') <> ''
                            and coalesce(data ->> 'vapidPublic', '') <> '' and coalesce(data ->> 'vapidPrivate', '') <> '')
            then 'OK · phone messages are set up'
            else 'NOT YET: in the admin, open Live Chats and press Notify me here, once (until then, emails only)' end as phones;


-- =================================================================================
-- THE UNDO (only if asked; the website then sends the emails it sent in
-- build 103, and nothing more)
--
--   drop function if exists public.order_updates_device_off(text, boolean);
--   drop function if exists public.order_updates_device_on(text, text, text, text);
--   drop function if exists public.order_updates_emails(text);
--   drop function if exists public.order_updates_mine(text);
--   drop function if exists public.order_message_claim(uuid, text, text, integer);
--   drop table if exists public.order_update_prefs;
--   drop table if exists public.order_push;
--   drop table if exists public.order_messages;
--   delete from public.site_settings_private where key = 'order-messages';
--
-- Dropping the tables forgets each customer's choice and phones, and the
-- record of every message sent so far.
-- =================================================================================
