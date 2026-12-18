-- =====================================================================
-- Vaultique Boutique Point: AN ORDER'S TRACKING HISTORY (website build 103)
-- Run once in this WEBSITE's Supabase SQL Editor, after
-- supabase-delivery.sql (website 89). Not the platform's.
--
--   Supabase -> SQL Editor -> New query -> paste all of this -> Run
--
-- Safe to run again. It changes no order, payment, refund, setting or key
-- that is already there: it adds one table, one column on orders, the
-- triggers that keep them, and the functions below. Run in the wrong
-- project, or before the files it stands on, it stops at step 1 and
-- changes nothing.
--
-- WHAT IT IS FOR
--
--   Each step of a parcel's journey, kept as it was written, never changed
--   (order_tracking):
--
--     courier            the courier, the tracking number and the
--                        courier's own tracking page (https only)
--     dispatched         handed to the courier
--     at_hub             at the courier's hub
--     out_for_delivery   out for delivery
--     attempt_failed     the courier could not deliver it this time
--     problem            a problem with the delivery (in the staff's words)
--     delivered          the courier delivered it
--     update             a short line for the customer
--     correction         puts right an earlier entry; the earlier entry
--                        stays, marked corrected
--
--   Each entry says where it came from (a member of staff, the platform's
--   till, a courier, the website, or kept before this history began) and,
--   when it came from outside, the outside's own id for it, so the same
--   step is never kept twice. An order may go in more than one parcel
--   (shipment 1, 2 ...); every order there is today is one parcel.
--
--   Written by Admin > Orders (order_tracking_admin, for staff with Orders
--   ticked) and by the website's own server. The platform's till and an
--   older admin page go on writing the courier and the short updates on
--   the order exactly as before (supabase-delivery.sql), and each such
--   change is copied into this history as it happens. Each entry made here
--   is also copied into the order's short updates (the newest 20), so the
--   till and older pages see what they saw before.
--
--   Read by staff with Orders ticked; by the customer, for their own order
--   only, through order_tracking_mine (signed in) and order_tracking_link
--   (the order's private link); never the member of staff's name, never
--   the outside id.
--
--   On the order (tracking_hold_at): while the newest step of a parcel is
--   "the courier could not deliver it" or "a problem", the order is not
--   marked delivered by itself on the day the shop set, and the reminder
--   before that day is not sent (netlify/functions/order-progress.js). When
--   the next step comes, the customer has at least the shop's extra days
--   (3 unless the till set others) before that day.
--
--   Staff entries that move the order on, as the till's own buttons do:
--     dispatched  on the first parcel of an order that is Preparing (rung
--                 up at the till): On its way, with the till's usual days
--                 (marked delivered after 7 days; 2 extensions of 3 days;
--                 a reminder 2 days before), and the email.
--     delivered   when every parcel's newest step is delivered, on an order
--                 that is On its way: marked delivered by the shop, and the
--                 email.
--   Nothing here marks an order delivered from a courier's message.
--   Payment, the sale at the till, the courier's delivery, the customer's
--   own confirmation and the day the shop set stay separate records.
--   Collection orders never have courier steps.
--
-- Before this file is run the website works exactly as before: the
-- courier and the short updates are recorded on the order, and the
-- timeline shows them.
--
-- WHAT IT CHANGES
--
--   * order_tracking: a new table, its rules, three triggers.
--   * orders: one new column (tracking_hold_at), one trigger that keeps it
--     (orders_tracking_guard_t) and one that copies the till's and older
--     pages' courier changes into the history (orders_tracking_mirror_t).
--   * Each order's courier and short updates already recorded, copied into
--     the history once (marked "kept before this history began").
--   Nothing else. No existing column, rule, policy or function is touched.
-- =====================================================================


-- 1) THE RIGHT DATABASE, WITH WHAT THIS STANDS ON? ----------------------------
do $guard$
begin
  if to_regclass('public.app_state') is not null then
    raise exception 'This is the platform''s database (it has app_state). Run this in the WEBSITE''s Supabase. Nothing was changed.';
  end if;
  if to_regclass('public.orders') is null or to_regclass('public.order_items') is null
     or to_regclass('public.site_settings') is null then
    raise exception 'This is not the website''s database (no orders, order_items or site_settings). Nothing was changed.';
  end if;
  if to_regprocedure('public.may(text)') is null then
    raise exception 'Run supabase-hardening.sql first (website 76 to 78): the roles'' ticks are not here yet. Nothing was changed.';
  end if;
  if to_regprocedure('public.order_progress_out(uuid)') is null
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'orders' and column_name = 'auto_deliver_at') then
    raise exception 'An order''s progress is not here yet. Run supabase-order-progress.sql first (website 78). Nothing was changed.';
  end if;
  if to_regprocedure('public.order_ship_set(uuid,text,text,text,text)') is null
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'orders' and column_name = 'ship_updates') then
    raise exception 'Delivery is not here yet. Run supabase-delivery.sql first (website 89). Nothing was changed.';
  end if;
end
$guard$;


-- 2) THE HISTORY ---------------------------------------------------------------
create table if not exists public.order_tracking (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null references public.orders (id) on delete cascade,
  shipment     smallint not null default 1,      -- the parcel: 1, 2 ... (every order today is parcel 1)
  kind         text not null,                    -- see the header
  happened_at  timestamptz not null default now(),
  recorded_at  timestamptz not null default now(),
  note         text,                             -- one line, the customer sees it
  courier      text,                             -- kind courier only
  tracking     text,
  tracking_url text,
  source       text not null,                    -- staff, platform, courier, website, earlier
  source_id    text,                             -- the outside's own id for it (a courier's, the admin page's)
  corrects     uuid references public.order_tracking (id),
  staff_id     uuid,                             -- who, for an entry by staff
  staff_name   text                              -- and their name then
);

do $c$
begin
  if not exists (select 1 from pg_constraint where conname = 'order_tracking_shape') then
    alter table public.order_tracking add constraint order_tracking_shape check (
      shipment between 1 and 9
      and kind in ('courier', 'dispatched', 'at_hub', 'out_for_delivery', 'attempt_failed', 'problem',
                   'delivered', 'update', 'correction')
      and source in ('staff', 'platform', 'courier', 'website', 'earlier')
      and (note is null or (char_length(note) between 1 and 200 and note !~ '[[:cntrl:]]'))
      and (source_id is null or char_length(source_id) between 1 and 120)
      and (staff_name is null or char_length(staff_name) <= 120)
      and happened_at <= recorded_at + interval '10 minutes'
      -- the courier's details only on a courier entry, as the order keeps them
      and (kind = 'courier' or (courier is null and tracking is null and tracking_url is null))
      and (courier is null or char_length(courier) between 1 and 60)
      and (tracking is null or (char_length(tracking) <= 60 and tracking ~ '^[A-Za-z0-9][A-Za-z0-9 ./#_-]*$'))
      and (tracking_url is null
           or (char_length(tracking_url) <= 300
               and tracking_url ~ '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?(/[^[:space:]<>"''`\\]*)?$'))
      -- a correction names the entry it puts right, and says how
      and ((kind = 'correction') = (corrects is not null))
      and (kind <> 'correction' or note is not null)
      -- words for these, always
      and (kind not in ('problem', 'update') or note is not null)
      -- a courier's step always carries the courier's own id for it
      and (source <> 'courier' or source_id is not null));
  end if;
end
$c$;

-- The same step from the same place is kept once.
create unique index if not exists order_tracking_once on public.order_tracking (source, source_id)
  where source_id is not null;
create index if not exists order_tracking_order on public.order_tracking (order_id, happened_at, recorded_at);
create index if not exists order_tracking_corrects on public.order_tracking (corrects) where corrects is not null;

alter table public.order_tracking enable row level security;


-- 3) KEPT AS WRITTEN -----------------------------------------------------------
-- Nobody changes or removes an entry: not the website's server, not an
-- administrator, not the platform. A correction is a new entry. The
-- database's owner, here in the SQL Editor, is not stopped (it owns the
-- database); and an order removed takes its history with it.
create or replace function public.order_tracking_kept()
returns trigger
language plpgsql
set search_path = ''
as $kt$
begin
  if current_user in ('postgres', 'supabase_admin') then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' and not exists (select 1 from public.orders o where o.id = old.order_id) then
    return old;
  end if;
  raise exception 'an order''s tracking history is kept as it was written: add a correction instead';
end
$kt$;

drop trigger if exists order_tracking_kept_t on public.order_tracking;
create trigger order_tracking_kept_t
  before update or delete on public.order_tracking
  for each row execute function public.order_tracking_kept();

-- A new entry: recorded now, whatever it says (but a copy brought back by
-- the database's owner keeps its own time); a correction puts right an
-- entry of the same order that is not itself a correction, and belongs to
-- its parcel.
create or replace function public.order_tracking_new()
returns trigger
language plpgsql
set search_path = ''
as $nt$
declare
  c public.order_tracking;
begin
  if current_user not in ('postgres', 'supabase_admin') then
    new.recorded_at := now();
  end if;
  if new.corrects is not null then
    select * into c from public.order_tracking t where t.id = new.corrects;
    if not found or c.order_id <> new.order_id then
      raise exception 'a correction puts right an entry of the same order';
    end if;
    if c.kind = 'correction' then
      raise exception 'a correction puts right an entry, not another correction';
    end if;
    new.shipment := c.shipment;
  end if;
  return new;
end
$nt$;

drop trigger if exists order_tracking_new_t on public.order_tracking;
create trigger order_tracking_new_t
  before insert on public.order_tracking
  for each row execute function public.order_tracking_new();


-- 4) THE HOLD ON THE ORDER ------------------------------------------------------
alter table public.orders add column if not exists tracking_hold_at timestamptz;   -- since when a parcel's newest step is a problem

-- Whether a parcel's newest step (by when it happened; an entry put right
-- by a correction does not count) is a failed attempt or a problem.
create or replace function public.order_tracking_held(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $th$
  select coalesce(bool_or(s.kind in ('attempt_failed', 'problem')), false)
    from (select distinct on (t.shipment) t.shipment, t.kind
            from public.order_tracking t
           where t.order_id = p_id
             and t.kind in ('dispatched', 'at_hub', 'out_for_delivery', 'attempt_failed', 'problem', 'delivered')
             and not exists (select 1 from public.order_tracking c where c.corrects = t.id)
           order by t.shipment, t.happened_at desc, t.recorded_at desc, t.id desc) s
$th$;

-- Whether every parcel that has an entry has, as its newest step, delivered.
create or replace function public.order_tracking_all_delivered(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $ad$
  select count(*) > 0 and bool_and(coalesce(s.kind, '') = 'delivered')
    from (select p.shipment,
                 (select t.kind from public.order_tracking t
                   where t.order_id = p_id and t.shipment = p.shipment
                     and t.kind in ('dispatched', 'at_hub', 'out_for_delivery', 'attempt_failed', 'problem', 'delivered')
                     and not exists (select 1 from public.order_tracking c where c.corrects = t.id)
                   order by t.happened_at desc, t.recorded_at desc, t.id desc limit 1) as kind
            from (select distinct x.shipment from public.order_tracking x
                   where x.order_id = p_id and x.kind <> 'correction'
                     and not exists (select 1 from public.order_tracking c where c.corrects = x.id)) p) s
$ad$;

-- After each new entry: the hold, set or lifted. When it lifts on an order
-- still on its way, the customer has at least the shop's extra days from
-- now before it is marked delivered by itself.
create or replace function public.order_tracking_after()
returns trigger
language plpgsql
security definer
set search_path = ''
as $at$
declare
  o      public.orders;
  v_hold boolean;
begin
  select * into o from public.orders where id = new.order_id;
  if not found then
    return null;
  end if;
  v_hold := public.order_tracking_held(new.order_id);
  if v_hold and o.tracking_hold_at is null then
    update public.orders set tracking_hold_at = now() where id = o.id;
  elsif not v_hold and o.tracking_hold_at is not null then
    update public.orders
       set tracking_hold_at = null,
           auto_deliver_at = case when o.status = 'dispatched' and o.auto_deliver_at is not null
                                  then greatest(o.auto_deliver_at,
                                                now() + make_interval(days => greatest(1, coalesce(o.extend_days, 3))))
                                  else o.auto_deliver_at end
     where id = o.id;
  end if;
  return null;
end
$at$;

drop trigger if exists order_tracking_after_t on public.order_tracking;
create trigger order_tracking_after_t
  after insert on public.order_tracking
  for each row execute function public.order_tracking_after();

-- The hold is the history's alone: nobody writes it but the trigger above.
-- And while it is on, the 15-minute check's "the day has passed, marked
-- delivered" leaves the order as it is (the customer, the till and staff
-- still may).
create or replace function public.orders_tracking_guard()
returns trigger
language plpgsql
set search_path = ''
as $og$
begin
  if tg_op = 'INSERT' then
    if new.tracking_hold_at is not null and current_user not in ('postgres', 'supabase_admin') then
      raise exception 'an order''s tracking hold is kept by its history only';
    end if;
    return new;
  end if;
  if new.tracking_hold_at is distinct from old.tracking_hold_at
     and current_user not in ('postgres', 'supabase_admin') then
    raise exception 'an order''s tracking hold is kept by its history only';
  end if;
  if old.tracking_hold_at is not null and coalesce(old.status, '') = 'dispatched'
     and new.status = 'delivered' and coalesce(new.delivered_by, '') = 'auto' then
    return null;
  end if;
  return new;
end
$og$;

drop trigger if exists orders_tracking_guard_t on public.orders;
create trigger orders_tracking_guard_t
  before insert or update on public.orders
  for each row execute function public.orders_tracking_guard();


-- 5) SMALL PARTS ------------------------------------------------------------------
-- A moment written in an update line, or nothing.
create or replace function public.tracking_at(p text)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $ta$
begin
  return nullif(btrim(coalesce(p, '')), '')::timestamptz;
exception when others then
  return null;
end
$ta$;

-- A tracking number and a courier's link as the order may keep them, or
-- nothing (the same rules as supabase-delivery.sql's).
create or replace function public.tracking_number_ok(p text)
returns text
language sql
immutable
set search_path = ''
as $tn$
  select case when public.delivery_text(p, 60) ~ '^[A-Za-z0-9][A-Za-z0-9 ./#_-]*$' then public.delivery_text(p, 60) end
$tn$;

create or replace function public.tracking_link_ok(p text)
returns text
language sql
immutable
set search_path = ''
as $tlk$
  select case when char_length(btrim(coalesce(p, ''))) <= 300
               and btrim(p) ~ '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?(/[^[:space:]<>"''`\\]*)?$' then btrim(p) end
$tlk$;

-- Who is writing, when the till or an older page writes the order's courier
-- or updates (read from the request, as the website's database interface
-- passes it).
create or replace function public.tracking_writer()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $tw$
declare
  j      jsonb;
  v_role text;
  v_id   uuid;
begin
  begin
    j := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  exception when others then
    j := null;
  end;
  -- The role the request came with (a function running as its owner does
  -- not change it).
  v_role := coalesce(nullif(j ->> 'role', ''), nullif(current_setting('role', true), 'none'), '');
  if v_role = 'service_role' then
    return jsonb_build_object('source', 'website');
  end if;
  begin
    v_id := auth.uid();
  exception when others then
    v_id := null;
  end;
  if v_id is not null then
    return jsonb_build_object('source', 'staff', 'id', v_id,
      'name', (select left(coalesce(nullif(btrim(a.display_name), ''), a.email), 120)
                 from public.admins a where a.id = v_id));
  end if;
  if v_role = 'anon' then
    return jsonb_build_object('source', 'platform');
  end if;
  return jsonb_build_object('source', 'website');
end
$tw$;

-- The words an entry adds to the order's short updates, for the till and
-- older pages.
create or replace function public.tracking_line(p_kind text, p_note text, p_shipment integer,
                                                p_courier text default null, p_tracking text default null)
returns text
language sql
immutable
set search_path = ''
as $tl$
  select public.delivery_text(
           case when coalesce(p_shipment, 1) > 1 then 'Parcel ' || p_shipment || ': ' else '' end ||
           case p_kind
             when 'courier' then coalesce(nullif(concat_ws(' · ', p_courier, p_tracking), ''), 'Tracking details') ||
                                 coalesce(': ' || p_note, '')
             when 'dispatched' then 'Handed to the courier' || coalesce(': ' || p_note, '')
             when 'at_hub' then 'At the courier''s hub' || coalesce(': ' || p_note, '')
             when 'out_for_delivery' then 'Out for delivery' || coalesce(': ' || p_note, '')
             when 'attempt_failed' then 'The courier could not deliver it this time' || coalesce(': ' || p_note, '')
             when 'problem' then 'A problem with the delivery' || coalesce(': ' || p_note, '')
             when 'delivered' then 'Delivered by the courier' || coalesce(': ' || p_note, '')
             when 'correction' then 'Correction: ' || p_note
             else p_note end, 200)
$tl$;


-- 6) WHAT THE TILL AND OLDER PAGES WRITE, COPIED IN ---------------------------------
-- The courier, tracking number and link changed on the order, or a short
-- update added (supabase-delivery.sql: the platform's door, Admin > Orders
-- before build 103): each kept here too, as it happens. Not what an entry
-- made here wrote on the order itself (it says so for the moment it
-- writes).
create or replace function public.order_tracking_mirror()
returns trigger
language plpgsql
security definer
set search_path = ''
as $mt$
declare
  w      jsonb;
  v_line jsonb;
  v_note text;
  v_at   timestamptz;
begin
  if coalesce(current_setting('vbp.tracking_mirror', true), '') = 'off' then
    return null;
  end if;
  if coalesce(new.fulfilment, 'delivery') <> 'delivery' then
    return null;
  end if;
  -- Whatever happens here, what the till or the page wrote stands: a copy
  -- that cannot be made is a warning in the database's log, not a refusal.
  begin
    w := public.tracking_writer();
    if (new.ship_courier, new.ship_tracking, new.ship_tracking_url)
       is distinct from (old.ship_courier, old.ship_tracking, old.ship_tracking_url) then
      insert into public.order_tracking (order_id, shipment, kind, courier, tracking, tracking_url, source, staff_id, staff_name)
      values (new.id, 1, 'courier', public.delivery_text(new.ship_courier, 60), public.tracking_number_ok(new.ship_tracking),
              public.tracking_link_ok(new.ship_tracking_url), w ->> 'source', (w ->> 'id')::uuid, w ->> 'name');
    end if;
    for v_line in
      select e.value
        from jsonb_array_elements(case when jsonb_typeof(new.ship_updates) = 'array' then new.ship_updates else '[]'::jsonb end) e
       where jsonb_typeof(e.value) = 'object'
         and not (e.value ? 'ev')
         and not (case when jsonb_typeof(old.ship_updates) = 'array' then old.ship_updates else '[]'::jsonb end
                  @> jsonb_build_array(e.value))
    loop
      v_note := public.delivery_text(v_line ->> 'text', 200);
      if v_note is null then
        continue;
      end if;
      v_at := least(coalesce(public.tracking_at(v_line ->> 'at'), now()), now());
      insert into public.order_tracking (order_id, shipment, kind, happened_at, note, source, staff_id, staff_name)
      values (new.id, 1, 'update', v_at, v_note, w ->> 'source', (w ->> 'id')::uuid, w ->> 'name');
    end loop;
  exception when others then
    raise warning 'The tracking history could not copy a change to order %: %', new.ref, sqlerrm;
  end;
  return null;
end
$mt$;

drop trigger if exists orders_tracking_mirror_t on public.orders;
create trigger orders_tracking_mirror_t
  after update of ship_courier, ship_tracking, ship_tracking_url, ship_updates on public.orders
  for each row execute function public.order_tracking_mirror();


-- 7) WHAT EACH ORDER ALREADY HAS, KEPT ONCE --------------------------------------------
-- The courier as it is now, and each short update not already in the
-- history (the same order, the same moment, the same words). Marked
-- "kept before this history began". Run again, it adds nothing.
insert into public.order_tracking (order_id, shipment, kind, happened_at, courier, tracking, tracking_url, source)
select o.id, 1, 'courier', least(coalesce(o.ship_set_at, o.updated_at, o.created_at, now()), now()),
       public.delivery_text(o.ship_courier, 60), public.tracking_number_ok(o.ship_tracking),
       public.tracking_link_ok(o.ship_tracking_url), 'earlier'
  from public.orders o
 where coalesce(o.fulfilment, 'delivery') = 'delivery'
   and coalesce(o.ship_courier, o.ship_tracking, o.ship_tracking_url) is not null
   and not exists (select 1 from public.order_tracking t where t.order_id = o.id and t.kind = 'courier');

insert into public.order_tracking (order_id, shipment, kind, happened_at, note, source)
select x.id, 1, 'update', x.at, x.note, 'earlier'
  from (select o.id, least(coalesce(public.tracking_at(e.value ->> 'at'), o.ship_set_at, o.created_at, now()), now()) as at,
               public.delivery_text(e.value ->> 'text', 200) as note
          from public.orders o
         cross join lateral jsonb_array_elements(case when jsonb_typeof(o.ship_updates) = 'array'
                                                      then o.ship_updates else '[]'::jsonb end) e
         where coalesce(o.fulfilment, 'delivery') = 'delivery'
           and jsonb_typeof(e.value) = 'object'
           and not (e.value ? 'ev')) x
 where x.note is not null
   and not exists (select 1 from public.order_tracking t
                    where t.order_id = x.id and t.happened_at = x.at
                      and t.note is not distinct from x.note);


-- 8) WHAT THE CUSTOMER SEES OF IT ---------------------------------------------------------
-- Their order's history: the steps, the courier, the words, which entry a
-- correction puts right, and whether it came from the courier or the shop.
-- Never who in the team wrote it, never an outside id. The newest 100.
create or replace function public.order_tracking_out(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $to$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id, 'shipment', t.shipment, 'kind', t.kind, 'at', t.happened_at, 'note', t.note,
           'courier', t.courier, 'tracking', t.tracking, 'url', t.tracking_url, 'corrects', t.corrects,
           'from', case when t.source = 'courier' then 'courier' else 'shop' end)
           order by t.happened_at, t.recorded_at, t.id), '[]'::jsonb)
    from (select * from public.order_tracking x
           where x.order_id = p_id
           order by x.happened_at desc, x.recorded_at desc, x.id desc
           limit 100) t
$to$;

-- Signed in: their own orders' histories, those that have one.
create or replace function public.order_tracking_mine(p_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $tm$
declare
  v_out jsonb := '{}'::jsonb;
  r     record;
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'why', 'signin');
  end if;
  if p_ids is null or cardinality(p_ids) = 0 then
    return jsonb_build_object('ok', true, 'orders', v_out);
  end if;
  if cardinality(p_ids) > 200 then
    return jsonb_build_object('ok', false, 'why', 'too_many');
  end if;
  for r in
    select o.id from public.orders o
     where o.id = any (p_ids) and o.customer_id = auth.uid()
       and exists (select 1 from public.order_tracking t where t.order_id = o.id)
  loop
    v_out := v_out || jsonb_build_object(r.id::text, public.order_tracking_out(r.id));
  end loop;
  return jsonb_build_object('ok', true, 'orders', v_out);
end
$tm$;

-- Behind the order's private link: the same, for that order alone. Its
-- number and its own long key, as the link's progress asks them
-- (supabase-order-progress.sql); either wrong is "not found".
create or replace function public.order_tracking_link(p_ref text, p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $tk$
declare
  v_ref text := upper(btrim(left(coalesce(p_ref, ''), 20)));
  v_tok text := lower(btrim(left(coalesce(p_token, ''), 80)));
  v_id  uuid;
begin
  if v_ref !~ '^VB-[0-9A-Z]{3,10}$' or v_tok !~ '^[0-9a-f]{32,64}$' then
    return jsonb_build_object('ok', false, 'why', 'not_found');
  end if;
  select x.id into v_id from public.orders x where upper(x.ref) = v_ref and x.progress_token = v_tok;
  if v_id is null then
    return jsonb_build_object('ok', false, 'why', 'not_found');
  end if;
  return jsonb_build_object('ok', true, 'events', public.order_tracking_out(v_id));
end
$tk$;


-- 9) A NEW ENTRY ------------------------------------------------------------------------
-- One way in, for staff (below) and, later, the website's own server.
-- p_kind: as in the header. p_note: one line the customer sees (needed for
-- a problem, an update and a correction). p_at: when it happened (now if
-- not said; never later than now, never before the order). p_shipment: the
-- parcel, 1 unless said; a new parcel is the next number. p_courier,
-- p_tracking, p_url: a courier entry's, as on the order ('' or nothing for
-- none). p_corrects: the entry a correction puts right. p_source and
-- p_source_id: where it came from, and the outside's own id (the same id
-- again changes nothing). p_move: whether a dispatched or delivered entry
-- may move the order on, as the till's buttons do.
create or replace function public.order_tracking_add(p_id uuid, p_kind text, p_note text, p_at timestamptz,
                                                     p_shipment integer, p_courier text, p_tracking text, p_url text,
                                                     p_corrects uuid, p_source text, p_source_id text,
                                                     p_staff uuid, p_staff_name text, p_move boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $ta$
declare
  o        public.orders;
  e        public.order_tracking;
  c        public.order_tracking;
  v_kind   text := lower(btrim(coalesce(p_kind, '')));
  v_note   text := public.delivery_text(p_note, 200);
  v_at     timestamptz := coalesce(p_at, now());
  v_ship   integer := coalesce(p_shipment, 1);
  v_sid    text := nullif(btrim(coalesce(p_source_id, '')), '');
  v_cour   text;
  v_track  text;
  v_url    text;
  v_status text;
  v_max    integer;
  v_line   text;
  v_list   jsonb;
  v_moved  text := null;
  v_stays  text := null;
  v_tok    text;
begin
  if v_kind not in ('courier', 'dispatched', 'at_hub', 'out_for_delivery', 'attempt_failed', 'problem',
                    'delivered', 'update', 'correction')
     or coalesce(p_source, '') not in ('staff', 'platform', 'courier', 'website')
     or (v_sid is not null and char_length(v_sid) > 120) then
    return jsonb_build_object('ok', false, 'why', 'unreadable');
  end if;

  select * into o from public.orders where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'why', 'not_found');
  end if;

  -- The same entry again (a second press, a courier's message sent twice).
  if v_sid is not null then
    select * into e from public.order_tracking t where t.source = p_source and t.source_id = v_sid;
    if found then
      if e.order_id <> o.id then
        return jsonb_build_object('ok', false, 'why', 'unreadable');
      end if;
      return jsonb_build_object('ok', true, 'again', true, 'event', to_jsonb(e) - 'source_id',
                                'status', coalesce(o.status, 'pending'));
    end if;
  end if;

  if coalesce(o.fulfilment, 'delivery') <> 'delivery' then
    return jsonb_build_object('ok', false, 'why', 'not_delivery');
  end if;
  v_status := coalesce(o.status, 'pending');

  if v_kind = 'correction' then
    if p_corrects is null then
      return jsonb_build_object('ok', false, 'why', 'unreadable');
    end if;
    select * into c from public.order_tracking t where t.id = p_corrects and t.order_id = o.id;
    if not found then
      return jsonb_build_object('ok', false, 'why', 'no_entry');
    end if;
    if c.kind = 'correction' then
      return jsonb_build_object('ok', false, 'why', 'not_correctable');
    end if;
    v_ship := c.shipment;
  else
    if v_status = 'cancelled' then
      return jsonb_build_object('ok', false, 'why', 'cancelled');
    end if;
    if v_status = 'completed' then
      return jsonb_build_object('ok', false, 'why', 'handed_over');
    end if;
    if v_status not in ('confirmed', 'dispatched', 'delivered') then
      return jsonb_build_object('ok', false, 'why', 'not_confirmed');
    end if;
  end if;

  -- The parcel: 1, or one already started, or the next.
  select coalesce(max(t.shipment), 1) into v_max from public.order_tracking t where t.order_id = o.id;
  if v_ship < 1 or v_ship > 9 or v_ship > v_max + 1 then
    return jsonb_build_object('ok', false, 'why', 'bad_shipment');
  end if;
  if v_ship > 1 and v_kind <> 'correction' and v_status not in ('dispatched', 'delivered') then
    return jsonb_build_object('ok', false, 'why', 'not_on_its_way');
  end if;

  -- The words, and when.
  if p_note is not null and char_length(btrim(p_note)) > 200 then
    return jsonb_build_object('ok', false, 'why', 'too_long');
  end if;
  if v_note is null and v_kind in ('problem', 'update', 'correction') then
    return jsonb_build_object('ok', false, 'why', 'note_needed');
  end if;
  if v_at > now() + interval '5 minutes' then
    return jsonb_build_object('ok', false, 'why', 'later_than_now');
  end if;
  v_at := least(v_at, now());
  if v_at < o.created_at - interval '1 hour' then
    return jsonb_build_object('ok', false, 'why', 'before_the_order');
  end if;

  -- Which steps fit the order as it is.
  if v_kind in ('at_hub', 'out_for_delivery', 'attempt_failed', 'problem', 'delivered')
     and v_status = 'confirmed' then
    return jsonb_build_object('ok', false, 'why', 'not_on_its_way');
  end if;
  if v_kind = 'dispatched' and v_ship = 1 and v_status = 'confirmed' then
    if not coalesce(p_move, false) then
      return jsonb_build_object('ok', false, 'why', 'not_on_its_way');
    end if;
    if o.pos_sale_id is null then
      return jsonb_build_object('ok', false, 'why', 'not_rung_up');
    end if;
  end if;

  -- A courier entry: the details as the order keeps them.
  if v_kind = 'courier' then
    if (p_courier is not null and char_length(btrim(p_courier)) > 60)
       or (p_tracking is not null and char_length(btrim(p_tracking)) > 60) then
      return jsonb_build_object('ok', false, 'why', 'too_long');
    end if;
    v_cour  := public.delivery_text(p_courier, 60);
    v_track := public.delivery_text(p_tracking, 60);
    v_url   := public.delivery_text(p_url, 300);
    if v_track is not null and v_track !~ '^[A-Za-z0-9][A-Za-z0-9 ./#_-]*$' then
      return jsonb_build_object('ok', false, 'why', 'bad_tracking');
    end if;
    if v_url is not null and (char_length(v_url) > 300
       or v_url !~ '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?(/[^[:space:]<>"''`\\]*)?$') then
      return jsonb_build_object('ok', false, 'why', 'bad_link');
    end if;
    -- The same as the parcel has now, and nothing to say: nothing new.
    if v_ship = 1 then
      if (v_cour, v_track, v_url) is not distinct from (o.ship_courier, o.ship_tracking, o.ship_tracking_url)
         and v_note is null then
        return jsonb_build_object('ok', true, 'again', true, 'status', v_status);
      end if;
    else
      select * into c from public.order_tracking t
       where t.order_id = o.id and t.shipment = v_ship and t.kind = 'courier'
         and not exists (select 1 from public.order_tracking x where x.corrects = t.id)
       order by t.happened_at desc, t.recorded_at desc, t.id desc limit 1;
      if found and (v_cour, v_track, v_url) is not distinct from (c.courier, c.tracking, c.tracking_url)
         and v_note is null then
        return jsonb_build_object('ok', true, 'again', true, 'status', v_status);
      end if;
      if not found and coalesce(v_cour, v_track, v_url) is null then
        return jsonb_build_object('ok', false, 'why', 'nothing');
      end if;
    end if;
  end if;

  -- Kept.
  begin
    insert into public.order_tracking (order_id, shipment, kind, happened_at, note, courier, tracking, tracking_url,
                                       source, source_id, corrects, staff_id, staff_name)
    values (o.id, v_ship, v_kind, v_at, v_note, v_cour, v_track, v_url,
            p_source, v_sid, case when v_kind = 'correction' then p_corrects end,
            p_staff, left(nullif(btrim(coalesce(p_staff_name, '')), ''), 120))
    returning * into e;
  exception when unique_violation then
    -- The same entry, sent twice at the same moment: the one kept first.
    -- Never another order's (the same id from the same place is one entry).
    select * into e from public.order_tracking t where t.source = p_source and t.source_id = v_sid;
    if not found then
      raise;
    end if;
    if e.order_id <> o.id then
      return jsonb_build_object('ok', false, 'why', 'unreadable');
    end if;
    return jsonb_build_object('ok', true, 'again', true, 'event', to_jsonb(e) - 'source_id', 'status', v_status);
  end;

  -- On the order: the courier (the first parcel's), the line for the till
  -- and older pages, and the step, as the till's buttons make it. Written
  -- here, so not copied back in (section 6).
  perform set_config('vbp.tracking_mirror', 'off', true);
  if v_kind = 'courier' and v_ship = 1
     and (v_cour, v_track, v_url) is distinct from (o.ship_courier, o.ship_tracking, o.ship_tracking_url) then
    update public.orders
       set ship_courier = v_cour, ship_tracking = v_track, ship_tracking_url = v_url,
           ship_set_at = now(), updated_at = now()
     where id = o.id;
  end if;
  v_line := case when v_kind = 'courier' and v_ship = 1 then public.delivery_text(v_note, 200)
                 else public.tracking_line(v_kind, v_note, v_ship, v_cour, v_track) end;
  if v_line is not null then
    select coalesce(o2.ship_updates, '[]'::jsonb) into v_list from public.orders o2 where o2.id = o.id;
    if jsonb_typeof(v_list) <> 'array' then
      v_list := '[]'::jsonb;
    end if;
    v_list := v_list || jsonb_build_array(jsonb_build_object('at', v_at, 'text', v_line, 'ev', e.id));
    if jsonb_array_length(v_list) > 20 then
      select coalesce(jsonb_agg(x.value order by x.i), '[]'::jsonb) into v_list
        from jsonb_array_elements(v_list) with ordinality x(value, i)
       where x.i > jsonb_array_length(v_list) - 20;
    end if;
    update public.orders set ship_updates = v_list, updated_at = now() where id = o.id;
  end if;

  if coalesce(p_move, false) then
    v_tok := coalesce(o.progress_token, left(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 40));
    if v_kind = 'dispatched' and v_ship = 1 and v_status = 'confirmed' then
      -- The till's Dispatched, with its usual days (supabase-order-progress.sql),
      -- counted, as the till counts them, from now: a step entered with an
      -- earlier time still gives the customer all their days.
      update public.orders
         set status = 'dispatched', updated_at = now(), dispatched_at = v_at,
             ship_note = coalesce(v_note, ship_note),
             auto_deliver_at = now() + make_interval(days => 7),
             extend_days = 3, extend_max = 2, extend_used = 0,
             remind_days = 2, reminded_at = null, dispatch_mailed_at = null,
             progress_token = v_tok
       where id = o.id;
      v_moved := 'dispatched';
    elsif v_kind = 'delivered' and v_status = 'dispatched' then
      if o.pos_sale_id is null then
        v_stays := 'not_rung_up';
      elsif not public.order_tracking_all_delivered(o.id) then
        v_stays := 'other_parcels';
      else
        -- The till's Delivered: marked by the shop, when the courier did.
        update public.orders
           set status = 'delivered', updated_at = now(), delivered_at = v_at, delivered_by = 'shop',
               delivered_mailed_at = null, progress_token = v_tok
         where id = o.id;
        v_moved := 'delivered';
      end if;
    end if;
  end if;
  perform set_config('vbp.tracking_mirror', '', true);

  select coalesce(o2.status, 'pending') into v_status from public.orders o2 where o2.id = o.id;
  return jsonb_build_object('ok', true, 'again', false, 'event', to_jsonb(e) - 'source_id',
                            'moved', v_moved, 'stays', v_stays, 'status', v_status);
end
$ta$;

-- Admin > Orders, for staff with Orders ticked (and, since build 76, their
-- second step at sign-in). p_key: the page's own id for this entry, so a
-- second press keeps it once.
create or replace function public.order_tracking_admin(p_id uuid, p_kind text, p_note text default null,
                                                       p_at timestamptz default null, p_shipment integer default 1,
                                                       p_courier text default null, p_tracking text default null,
                                                       p_url text default null, p_corrects uuid default null,
                                                       p_key text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $tad$
declare
  w jsonb;
begin
  if not coalesce(public.may('orders'), false) then
    return jsonb_build_object('ok', false, 'why', 'not_allowed');
  end if;
  if p_key is not null and p_key !~ '^[A-Za-z0-9_-]{8,80}$' then
    return jsonb_build_object('ok', false, 'why', 'unreadable');
  end if;
  w := public.tracking_writer();
  return public.order_tracking_add(p_id, p_kind, p_note, p_at, p_shipment, p_courier, p_tracking, p_url,
                                   p_corrects, 'staff', p_key, auth.uid(), w ->> 'name', true);
end
$tad$;


-- 10) WHO MAY READ AND CALL WHAT ----------------------------------------------------------
-- The table: read by staff with Orders ticked; written by the functions
-- above and the website's own server; changed by nobody.
revoke all on table public.order_tracking from public, anon, authenticated;
grant select on table public.order_tracking to authenticated;
grant select, insert on table public.order_tracking to service_role;
revoke update, delete, truncate on table public.order_tracking from service_role;
drop policy if exists order_tracking_staff_read on public.order_tracking;
create policy order_tracking_staff_read on public.order_tracking
  for select to authenticated using ((select public.may('orders')));

revoke all on function public.order_tracking_kept() from public, anon, authenticated;
revoke all on function public.order_tracking_new() from public, anon, authenticated;
revoke all on function public.order_tracking_after() from public, anon, authenticated;
revoke all on function public.orders_tracking_guard() from public, anon, authenticated;
revoke all on function public.order_tracking_mirror() from public, anon, authenticated;
revoke all on function public.order_tracking_held(uuid) from public, anon, authenticated;
revoke all on function public.order_tracking_all_delivered(uuid) from public, anon, authenticated;
revoke all on function public.tracking_at(text) from public, anon, authenticated;
revoke all on function public.tracking_number_ok(text) from public, anon, authenticated;
revoke all on function public.tracking_link_ok(text) from public, anon, authenticated;
revoke all on function public.tracking_writer() from public, anon, authenticated;
revoke all on function public.tracking_line(text, text, integer, text, text) from public, anon, authenticated;
revoke all on function public.order_tracking_out(uuid) from public, anon, authenticated;
revoke all on function public.order_tracking_add(uuid, text, text, timestamptz, integer, text, text, text, uuid, text, text, uuid, text, boolean)
  from public, anon, authenticated;
grant execute on function public.order_tracking_add(uuid, text, text, timestamptz, integer, text, text, text, uuid, text, text, uuid, text, boolean)
  to service_role;
revoke all on function public.order_tracking_mine(uuid[]) from public, anon;
grant execute on function public.order_tracking_mine(uuid[]) to authenticated;
revoke all on function public.order_tracking_admin(uuid, text, text, timestamptz, integer, text, text, text, uuid, text) from public, anon;
grant execute on function public.order_tracking_admin(uuid, text, text, timestamptz, integer, text, text, text, uuid, text) to authenticated;
revoke all on function public.order_tracking_link(text, text) from public;
grant execute on function public.order_tracking_link(text, text) to anon, authenticated;

notify pgrst, 'reload schema';


-- 11) CHECK ---------------------------------------------------------------------------------
-- One row:
--   tracking   OK · an order's tracking history can be recorded
--   kept       OK · kept as written
select case when to_regclass('public.order_tracking') is not null
             and exists (select 1 from pg_constraint where conname = 'order_tracking_shape')
             and to_regclass('public.order_tracking_once') is not null
             and exists (select 1 from information_schema.columns
                          where table_schema = 'public' and table_name = 'orders' and column_name = 'tracking_hold_at')
             and exists (select 1 from pg_trigger where tgname = 'order_tracking_after_t' and not tgisinternal)
             and exists (select 1 from pg_trigger where tgname = 'orders_tracking_guard_t' and not tgisinternal)
             and exists (select 1 from pg_trigger where tgname = 'orders_tracking_mirror_t' and not tgisinternal)
             and (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                   where n.nspname = 'public'
                     and p.proname in ('order_tracking_admin', 'order_tracking_mine', 'order_tracking_link')) = 3
             and has_function_privilege('anon', 'public.order_tracking_link(text, text)', 'execute')
             and not has_function_privilege('anon', 'public.order_tracking_admin(uuid, text, text, timestamptz, integer, text, text, text, uuid, text)', 'execute')
             and not has_table_privilege('anon', 'public.order_tracking', 'select')
            then 'OK · an order''s tracking history can be recorded' else 'NOT DONE' end as tracking,
       case when exists (select 1 from pg_trigger where tgname = 'order_tracking_kept_t' and not tgisinternal)
             and exists (select 1 from pg_trigger where tgname = 'order_tracking_new_t' and not tgisinternal)
             and not has_table_privilege('authenticated', 'public.order_tracking', 'update')
             and not has_table_privilege('authenticated', 'public.order_tracking', 'delete')
             and not has_table_privilege('authenticated', 'public.order_tracking', 'insert')
            then 'OK · kept as written' else 'NOT DONE' end as kept;


-- =================================================================================
-- THE UNDO (only if asked; the website then goes back to the courier and
-- the short updates on the order alone, as in build 102)
--
--   drop function if exists public.order_tracking_admin(uuid, text, text, timestamptz, integer, text, text, text, uuid, text);
--   drop function if exists public.order_tracking_add(uuid, text, text, timestamptz, integer, text, text, text, uuid, text, text, uuid, text, boolean);
--   drop function if exists public.order_tracking_link(text, text);
--   drop function if exists public.order_tracking_mine(uuid[]);
--   drop function if exists public.order_tracking_out(uuid);
--   drop trigger if exists orders_tracking_mirror_t on public.orders;
--   drop function if exists public.order_tracking_mirror();
--   drop function if exists public.tracking_line(text, text, integer, text, text);
--   drop function if exists public.tracking_writer();
--   drop function if exists public.tracking_link_ok(text);
--   drop function if exists public.tracking_number_ok(text);
--   drop function if exists public.tracking_at(text);
--   drop trigger if exists orders_tracking_guard_t on public.orders;
--   drop function if exists public.orders_tracking_guard();
--   drop table if exists public.order_tracking;
--   drop function if exists public.order_tracking_after();
--   drop function if exists public.order_tracking_all_delivered(uuid);
--   drop function if exists public.order_tracking_held(uuid);
--   drop function if exists public.order_tracking_new();
--   drop function if exists public.order_tracking_kept();
--   alter table public.orders drop column if exists tracking_hold_at;
--
-- Dropping the table deletes every order's tracking history kept so far
-- (the courier and the newest 20 short updates stay on each order).
-- =================================================================================
