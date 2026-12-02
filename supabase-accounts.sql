-- =====================================================================
-- Vaultique Boutique Point: ACCOUNTS, ADMINISTRATORS AND LEAVING THE LIST
-- (website build 93)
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
--   Staff sign-ins      every sign-in to a member of staff's account is
--                       written down (staff_signins): when, the device,
--                       the network, and the country when the admin page
--                       was opened. A new device or a new country is
--                       emailed to the owner. Read by the owner only.
--   Sign out everywhere the owner can sign a member of staff out of every
--                       device at once (Settings > Users & Roles), and
--                       each of them can sign their own other devices out
--                       (Settings > Security). From that moment the
--                       database refuses the admin to every sign-in that
--                       began before: at once, not when its hour runs out.
--   Two-factor for all  a switch, off until the owner turns it on
--                       (Settings > Security, decision D9). On, every
--                       member of staff must use two-factor, chat-only
--                       roles included.
--   Leaving the list    subscribers now records how each person left (the
--                       link in an email, the website's unsubscribe page,
--                       their account, or you in Admin > Subscribers), and
--                       newsletter_leave() is the one-press way off.
--
-- WHAT IT CHANGES
--
--   * admins: two new columns, signed_out_at and signed_out_keep.
--   * New tables: staff_security (one row, the switch) and staff_signins.
--   * is_admin(), is_shop_owner(), mfa_ok() and admin_gate(), exactly as
--     supabase-hardening.sql made them, with the two rules above. The same
--     change is in supabase-hardening.sql from this build, so running that
--     file again keeps them.
--   * subscribers: one new column, unsubscribed_via.
--
-- It READS Supabase's own list of sign-ins (auth.sessions), and never
-- changes it or any other part of Supabase's sign-in system.
-- =====================================================================


-- 1) THE RIGHT DATABASE, WITH WHAT THIS STANDS ON? ----------------------------
do $guard$
begin
  if to_regclass('public.app_state') is not null then
    raise exception 'This is the platform''s database (it has app_state). Run this in the WEBSITE''s Supabase. Nothing was changed.';
  end if;
  if to_regclass('public.orders') is null or to_regclass('public.admins') is null
     or to_regclass('public.subscribers') is null then
    raise exception 'This is not the website''s database (no orders, admins or subscribers). Nothing was changed.';
  end if;
  if to_regprocedure('public.mfa_ok()') is null or to_regprocedure('public.may(text)') is null
     or to_regprocedure('public.two_factor_required()') is null then
    raise exception 'Run supabase-hardening.sql first (website 76 to 78): two-factor and the roles'' ticks are not here yet. Nothing was changed.';
  end if;
  -- The sign-ins live in Supabase's own auth schema. If the database
  -- cannot read them, nothing below could tell one sign-in from another,
  -- and the safest thing is not to start.
  begin
    perform 1 from auth.sessions limit 1;
  exception when others then
    raise exception 'This project does not let the database read its sign-ins (auth.sessions): %. Nothing was changed. Send this message to whoever looks after the website.', sqlerrm;
  end;
end
$guard$;


-- 2) WHAT IS KEPT ----------------------------------------------------------------
-- When somebody was last signed out everywhere, and the one sign-in kept
-- (their own, when they signed their OTHER devices out).
alter table public.admins add column if not exists signed_out_at   timestamptz;
alter table public.admins add column if not exists signed_out_keep uuid;

-- The switch for two-factor for everybody (D9). One row.
create table if not exists public.staff_security (
  id             integer primary key default 1 check (id = 1),
  two_factor_all boolean not null default false,
  updated_at     timestamptz not null default now(),
  updated_by     uuid
);
insert into public.staff_security (id) values (1) on conflict (id) do nothing;

-- Every sign-in to a member of staff's account.
create table if not exists public.staff_signins (
  id          bigserial primary key,
  at          timestamptz not null default now(),   -- when the sign-in began
  user_id     uuid not null,
  email       text,
  session_id  uuid,                                  -- Supabase's own name for the sign-in
  seen_by     text not null default 'admin',         -- admin: the admin page was opened | watch: found by the 15-minute watch
  device      text,                                  -- "Chrome on Windows"
  device_key  text,                                  -- tells one device from another; nothing else
  network     text,                                  -- the first three parts of the internet address only: 203.0.113.x
  country     text,                                  -- two letters, when the admin page was opened
  city        text,
  new_device  boolean not null default false,
  new_place   boolean not null default false,
  alerted_at  timestamptz,
  detail      jsonb not null default '{}'::jsonb
);
do $c$ begin
  alter table public.staff_signins add constraint staff_signins_shape check (
    seen_by in ('admin', 'watch') and jsonb_typeof(detail) = 'object'
    and (country is null or country ~ '^[A-Z]{2}$')
    and (device is null or char_length(device) <= 80)
    and (network is null or char_length(network) <= 60)
    and (city is null or char_length(city) <= 80));
exception when duplicate_object then null; end $c$;
create unique index if not exists staff_signins_session on public.staff_signins (session_id) where session_id is not null;
create index if not exists staff_signins_user_at on public.staff_signins (user_id, at desc);


-- 3) THE RULES ---------------------------------------------------------------------
-- Two-factor for everybody on the staff, when the owner has switched it on.
create or replace function public.two_factor_all()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((select s.two_factor_all from public.staff_security s where s.id = 1), false)
     and exists (select 1 from public.admins a where a.id = auth.uid());
$$;

-- Is this sign-in still good for the admin? Always, unless its owner was
-- signed out everywhere after it began: then only the one sign-in they
-- kept (their own, when they signed their other devices out) and any
-- that began afterwards. A sign-in that cannot say which it is (no
-- session_id in its token) is refused once there has been a sign-out.
create or replace function public.staff_session_ok()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((
    select a.signed_out_at is null
        or coalesce(me.sid = a.signed_out_keep, false)
        or (me.sid is not null and exists (select 1 from auth.sessions s
                                            where s.id = me.sid and s.user_id = a.id
                                              and s.created_at > a.signed_out_at))
      from public.admins a,
           (select case when coalesce(auth.jwt() ->> 'session_id', '') ~ '^[0-9a-fA-F-]{36}$'
                        then (auth.jwt() ->> 'session_id')::uuid end as sid) me
     where a.id = auth.uid()), true);
$$;

-- As supabase-hardening.sql made them, with the two rules above.
create or replace function public.mfa_ok()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or (not public.two_factor_required()
          and not public.two_factor_all()
          and not exists (select 1 from auth.mfa_factors f
                           where f.user_id = auth.uid() and f.status = 'verified'));
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.admins a
                  where a.id = auth.uid()
                    and (a.role = 'owner' or coalesce(a.active, true)))
     and public.mfa_ok()
     and public.staff_session_ok();
$$;

create or replace function public.is_shop_owner()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.admins a
                  where a.id = auth.uid() and a.role = 'owner')
     and public.mfa_ok()
     and public.staff_session_ok();
$$;

create or replace function public.admin_gate()
returns json
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select json_build_object(
    'staff',     a.id is not null,
    'owner',     coalesce(a.role = 'owner', false),
    'active',    a.id is not null and (a.role = 'owner' or coalesce(a.active, true)),
    'required',  public.two_factor_required() or public.two_factor_all(),
    'enrolled',  exists (select 1 from auth.mfa_factors f
                          where f.user_id = auth.uid() and f.status = 'verified'),
    'aal',       coalesce(auth.jwt() ->> 'aal', 'aal1'),
    'signedOut', a.id is not null and not public.staff_session_ok(),
    'ok',        public.is_admin())
    from (select auth.uid() as uid) me
    left join public.admins a on a.id = me.uid;
$$;


-- 4) WHO MAY SEE THEM --------------------------------------------------------------
alter table public.staff_security enable row level security;
drop policy if exists ss_read on public.staff_security;
create policy ss_read on public.staff_security for select using (public.is_admin());
revoke insert, update, delete, truncate on public.staff_security from anon, authenticated;
revoke all on public.staff_security from anon;

alter table public.staff_signins enable row level security;
drop policy if exists si_read on public.staff_signins;
create policy si_read on public.staff_signins for select using (public.is_shop_owner());
revoke insert, update, delete, truncate on public.staff_signins from anon, authenticated;
revoke all on public.staff_signins from anon;


-- 5) SIGNING OUT, AND THE SWITCH ---------------------------------------------------
-- The owner signs a member of staff out of every device. Never an owner,
-- never themselves (Settings > Security has their own).
create or replace function public.staff_sign_out(p_user uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $so$
declare
  a public.admins;
begin
  if not public.is_shop_owner() then
    return jsonb_build_object('ok', false, 'why', 'not_allowed');
  end if;
  if p_user is null or p_user = auth.uid() then
    return jsonb_build_object('ok', false, 'why', 'yourself');
  end if;
  select * into a from public.admins where id = p_user for update;
  if not found then
    return jsonb_build_object('ok', false, 'why', 'not_found');
  end if;
  if a.role = 'owner' then
    return jsonb_build_object('ok', false, 'why', 'owner');
  end if;
  update public.admins set signed_out_at = now(), signed_out_keep = null where id = p_user;
  return jsonb_build_object('ok', true, 'at', now());
end
$so$;

-- Anybody on the staff signs their own OTHER devices out, keeping this one.
create or replace function public.staff_sign_out_others()
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $sx$
declare
  v_sid uuid := case when coalesce(auth.jwt() ->> 'session_id', '') ~ '^[0-9a-fA-F-]{36}$'
                     then (auth.jwt() ->> 'session_id')::uuid end;
begin
  if not public.is_admin() then
    return jsonb_build_object('ok', false, 'why', 'not_allowed');
  end if;
  if v_sid is null then
    return jsonb_build_object('ok', false, 'why', 'no_session');
  end if;
  update public.admins set signed_out_at = now(), signed_out_keep = v_sid where id = auth.uid();
  return jsonb_build_object('ok', true, 'at', now());
end
$sx$;

-- Two-factor for everybody (D9): the owner only.
create or replace function public.staff_security_set(p_two_factor_all boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $ssx$
begin
  if not public.is_shop_owner() then
    return jsonb_build_object('ok', false, 'why', 'not_allowed');
  end if;
  update public.staff_security
     set two_factor_all = coalesce(p_two_factor_all, false), updated_at = now(), updated_by = auth.uid()
   where id = 1;
  return jsonb_build_object('ok', true, 'twoFactorAll', coalesce(p_two_factor_all, false));
end
$ssx$;

-- For the fifteen-minute watch (netlify/functions/staff-watch.js, with the
-- service key): the sign-ins to staff accounts that began since then. The
-- device and address come from Supabase's own record, read by name so a
-- project without one of them simply has it empty.
create or replace function public.staff_sessions_since(p_since timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $ssn$
  select coalesce(jsonb_agg(x.j order by x.at), '[]'::jsonb) from (
    select s.created_at as at,
           jsonb_build_object('session_id', s.id, 'user_id', s.user_id, 'email', a.email, 'role', a.role,
                              'at', s.created_at, 'aal', to_jsonb(s) ->> 'aal',
                              'ip', to_jsonb(s) ->> 'ip', 'user_agent', to_jsonb(s) ->> 'user_agent') as j
      from auth.sessions s
      join public.admins a on a.id = s.user_id
     where s.created_at > coalesce(p_since, now() - interval '1 hour')
     order by s.created_at
     limit 500) x;
$ssn$;


-- 6) LEAVING THE LIST ------------------------------------------------------------
-- How each person left: link (the one-press link in an email), page (the
-- website's unsubscribe page), account (their own account), admin (you,
-- in Admin > Subscribers). Empty for those who left before this build.
alter table public.subscribers add column if not exists unsubscribed_via text;
do $c$ begin
  alter table public.subscribers add constraint subscribers_via_shape
    check (unsubscribed_via is null or unsubscribed_via in ('link', 'page', 'account', 'admin'));
exception when duplicate_object then null; end $c$;

-- Coming back clears it; leaving from Admin > Subscribers says so.
create or replace function public.subscribers_via()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $sv$
begin
  if new.unsubscribed_at is null then
    new.unsubscribed_via := null;
  elsif old.unsubscribed_at is null and new.unsubscribed_via is null then
    new.unsubscribed_via := case when public.is_admin() then 'admin' end;
  end if;
  return new;
end
$sv$;
drop trigger if exists subscribers_via_t on public.subscribers;
create trigger subscribers_via_t before update on public.subscribers
  for each row execute function public.subscribers_via();

-- One press, from a link or the unsubscribe page (the website's server,
-- with the service key). Off the list at once; a link to come back that
-- was still waiting is cancelled, because the newest wish is the one
-- that counts. True when the address was on the list.
create or replace function public.newsletter_leave(p_email text, p_via text)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $nl$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if char_length(v_email) < 3 or char_length(v_email) > 200 then
    return false;
  end if;
  update public.subscribers
     set unsubscribed_at = now(),
         unsubscribed_via = case when p_via in ('link', 'page', 'account', 'admin') then p_via end,
         rejoin_hash = null, rejoin_at = null
   where lower(email) = v_email and unsubscribed_at is null;
  return found;
end
$nl$;


-- 7) WHO MAY CALL WHAT ---------------------------------------------------------------
revoke all on function public.two_factor_all() from public, anon;
revoke all on function public.staff_session_ok() from public, anon;
grant execute on function public.two_factor_all() to authenticated, service_role;
grant execute on function public.staff_session_ok() to authenticated, service_role;
revoke all on function public.staff_sign_out(uuid) from public, anon;
revoke all on function public.staff_sign_out_others() from public, anon;
revoke all on function public.staff_security_set(boolean) from public, anon;
grant execute on function public.staff_sign_out(uuid) to authenticated;
grant execute on function public.staff_sign_out_others() to authenticated;
grant execute on function public.staff_security_set(boolean) to authenticated;
revoke all on function public.staff_sessions_since(timestamptz) from public, anon, authenticated;
grant execute on function public.staff_sessions_since(timestamptz) to service_role;
revoke all on function public.newsletter_leave(text, text) from public, anon, authenticated;
grant execute on function public.newsletter_leave(text, text) to service_role;
revoke all on function public.subscribers_via() from public, anon, authenticated;

notify pgrst, 'reload schema';


-- 8) CHECK ---------------------------------------------------------------------------
-- One row:
--   staff        OK · staff sign-ins are watched
--   newsletter   OK · one press takes anybody off the list
select case when to_regclass('public.staff_signins') is not null and to_regclass('public.staff_security') is not null
             and exists (select 1 from information_schema.columns
                          where table_schema = 'public' and table_name = 'admins' and column_name = 'signed_out_at')
             and pg_get_functiondef('public.is_admin()'::regprocedure) like '%staff_session_ok%'
             and pg_get_functiondef('public.mfa_ok()'::regprocedure) like '%two_factor_all%'
            then 'OK · staff sign-ins are watched' else 'NOT DONE' end as staff,
       case when exists (select 1 from information_schema.columns
                          where table_schema = 'public' and table_name = 'subscribers' and column_name = 'unsubscribed_via')
             and to_regprocedure('public.newsletter_leave(text,text)') is not null
             and exists (select 1 from pg_trigger where tgname = 'subscribers_via_t')
            then 'OK · one press takes anybody off the list' else 'NOT DONE' end as newsletter;


-- =================================================================================
-- THE UNDO (only if asked)
--
-- Run supabase-hardening.sql from build 92 or earlier to put is_admin(),
-- is_shop_owner(), mfa_ok() and admin_gate() back as they were; then:
--   drop trigger if exists subscribers_via_t on public.subscribers;
--   drop function if exists public.newsletter_leave(text, text);
--   drop function if exists public.staff_sessions_since(timestamptz);
--   drop function if exists public.staff_security_set(boolean);
--   drop function if exists public.staff_sign_out_others();
--   drop function if exists public.staff_sign_out(uuid);
-- The record (staff_signins), the switch (staff_security) and the new
-- columns can stay: nothing reads them once the functions are gone.
-- =================================================================================
