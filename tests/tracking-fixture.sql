-- ===========================================================================
-- Before supabase-tracking.sql (website build 103), on the chain tools/sql-tests.sh
-- calls "tracking": what the hardening adds that the file stands on (the
-- roles' ticks, may(), copied as supabase-hardening.sql writes it), the
-- people (the owner, an order clerk, a member of staff on the chat desk, two
-- customers), and an order whose courier and short updates were recorded
-- before the file was run, the way the platform's door records them.
-- ===========================================================================
create or replace function public.may(p_perm text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_admin()
     and (public.is_shop_owner()
          or coalesce((select (s.data -> a.role -> 'permissions' ->> p_perm) = 'true'
                         from public.admins a
                         join public.site_settings s on s.key = 'roles'
                        where a.id = auth.uid()), false));
$$;

insert into auth.users values
  ('44444444-4444-4444-4444-444444444444', 'clerk@shop.test'),
  ('55555555-5555-5555-5555-555555555555', 'chat@shop.test')
on conflict do nothing;
insert into public.site_settings (key, data) values ('roles', '{}'::jsonb) on conflict (key) do nothing;
update public.site_settings
   set data = data || '{"trk_clerk": {"label": "Order clerk", "permissions": {"orders": true}},
                        "trk_chat":  {"label": "Chat desk",   "permissions": {"chats": true}}}'::jsonb
 where key = 'roles';
insert into public.admins (id, email, role, display_name) values
  ('11111111-1111-1111-1111-111111111111', 'owner@shop.test', 'owner', 'The Owner'),
  ('44444444-4444-4444-4444-444444444444', 'clerk@shop.test', 'trk_clerk', 'Chanda Clerk'),
  ('55555555-5555-5555-5555-555555555555', 'chat@shop.test', 'trk_chat', 'Mutale Chat')
on conflict (id) do update set role = excluded.role, display_name = excluded.display_name;

-- An order on its way before build 103, with its courier and two updates
-- recorded through the door's own function, as the platform did.
insert into public.orders (id, ref, customer_id, name, phone, email, address, total, currency, status, fulfilment,
                           created_at, pos_sale_id, pos_receipt_no, pos_completed_at)
values ('eeeeeeee-0000-0000-0000-000000000001', 'VB-TRK00', '22222222-2222-2222-2222-222222222222', 'Test Buyer',
        '0970000001', 'buyer@shop.test', 'Plot 9, Lusaka', 1200, 'ZMW', 'confirmed', 'delivery',
        now() - interval '5 days', 'S-TRK-0', 'R-TRK-0', now() - interval '5 days');
select public.order_ship_set('eeeeeeee-0000-0000-0000-000000000001', 'Zampost', 'ZP 100/1',
                             'https://track.zampost.example/?n=ZP100-1', 'Left the shop this morning');
select public.order_ship_set('eeeeeeee-0000-0000-0000-000000000001', null, null, null, 'In Kabwe tonight');
