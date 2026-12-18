-- =====================================================================
-- Vaultique Boutique Point: WHAT THIS DATABASE HAS (website build 98)
-- ---------------------------------------------------------------------
-- Run in THIS WEBSITE's Supabase (not the platform's):
--   SQL Editor > New query > paste all of this > Run
--
-- IT ONLY READS. The whole file is one question (a single SELECT): it
-- cannot change, add or take away anything, and it leaves nothing behind.
-- Run it whenever you like, as often as you like.
--
-- THE REPORT, one line each, in this order:
--   *   a summary
--   1-48  each of the website's 48 SQL files, in the order they are run
--         (SETUP.md): present, MISSING, or PART MISSING with what is
--         missing; and in the last column, what to run
--   *   what a restore of a copy made before build 98 can leave out:
--         the live-update list (Supabase Realtime), the picture-storage
--         rules and pg_net, each present or MISSING, with the one
--         statement that puts it back
--
-- HOW IT KNOWS. For each file it looks for one to four things that only
-- that file makes (a table, a column, a function, a trigger, a check on
-- a column, or a line inside a function), its newest among them, so a
-- file run in an older version shows as PART MISSING. For
-- supabase-hardening.sql it also looks for the line that file writes in
-- schema_migrations.
-- Four files make nothing new of their own any more, because a newer copy
-- of an earlier file already contains their work (supabase-fixes.sql is
-- in supabase-setup.sql, supabase-cart-pieces.sql in
-- supabase-analytics.sql, supabase-browsing-towns.sql in
-- supabase-analytics-live.sql, supabase-test-orders.sql in
-- supabase-pos-orders.sql): their lines look for that work itself.
-- Website 100: for supabase-chat-phase6.sql it no longer looks for the
-- function chat_staff_set_active. Every copy of that file from website
-- 88 on makes it, but nothing on the website calls it (staff are
-- switched on and off with user_set_active, supabase-chat-phase10.sql),
-- and a shop that ran an older copy was told PART MISSING and sent to
-- run the file again, which supabase-hardening.sql refuses. The table
-- chat_staff and the function chat_may_answer show the file ran.
--
-- WHY "WHAT TO RUN" IS SOMETIMES LONG. Once supabase-hardening.sql has
-- run, the 28 files before it refuse to run again (its section 14), and
-- each says why. Running one of them again also puts back an older
-- version of what some later files changed, so those are run again after
-- it, in order. The last column lists exactly which, and only the ones
-- this database already has.
--
-- The same report is made by each backup copy (tools/backup/backup.cjs)
-- and shown in Admin > Infrastructure Health.
-- =====================================================================
with
files (n, file, what, kind, again_old, again_new) as (values
  (1, 'supabase-setup.sql', 'The shop''s own tables, settings and picture storage', 'old', array['supabase-chat-phase2.sql', 'supabase-chat-phase4.sql', 'supabase-chat-phase6.sql', 'supabase-chat-phase7.sql', 'supabase-chat-phase8.sql', 'supabase-chat-phase9.sql', 'supabase-chat-phase10.sql', 'supabase-fixes.sql', 'supabase-chat-mentions.sql', 'supabase-chat-handover.sql']::text[], array['supabase-shopping.sql', 'supabase-risk.sql', 'supabase-accounts.sql', 'supabase-limits.sql']::text[]),
  (2, 'supabase-chat.sql', 'Live chat', 'old', array['supabase-chat-phase2.sql', 'supabase-chat-phase3.sql', 'supabase-chat-phase4.sql', 'supabase-chat-phase6.sql', 'supabase-chat-phase7.sql', 'supabase-chat-phase8.sql', 'supabase-chat-phase9.sql', 'supabase-chat-phase10.sql', 'supabase-fixes.sql', 'supabase-chat-mentions.sql', 'supabase-chat-handover.sql']::text[], array['supabase-shopping.sql', 'supabase-risk.sql', 'supabase-accounts.sql', 'supabase-limits.sql']::text[]),
  (3, 'supabase-chat-phase2.sql', 'Live chat: who is writing, and which page they are on', 'old', array['supabase-chat-phase4.sql', 'supabase-chat-phase6.sql', 'supabase-chat-phase7.sql', 'supabase-chat-phase8.sql', 'supabase-chat-phase9.sql', 'supabase-chat-phase10.sql', 'supabase-fixes.sql', 'supabase-chat-mentions.sql', 'supabase-chat-handover.sql']::text[], array['supabase-shopping.sql', 'supabase-risk.sql', 'supabase-accounts.sql', 'supabase-limits.sql']::text[]),
  (4, 'supabase-chat-phase3.sql', 'Live chat: more than one person answering, and notes', 'old', array['supabase-chat-phase6.sql', 'supabase-chat-phase7.sql', 'supabase-chat-phase9.sql', 'supabase-chat-phase10.sql', 'supabase-fixes.sql', 'supabase-chat-mentions.sql', 'supabase-chat-handover.sql']::text[], array['supabase-shopping.sql', 'supabase-risk.sql', 'supabase-accounts.sql', 'supabase-limits.sql']::text[]),
  (5, 'supabase-chat-phase4.sql', 'Live chat: saved replies, finding an order, photos from the shop', 'old', array['supabase-chat-phase6.sql', 'supabase-chat-phase7.sql', 'supabase-chat-phase8.sql', 'supabase-chat-phase9.sql', 'supabase-chat-phase10.sql', 'supabase-fixes.sql', 'supabase-chat-mentions.sql', 'supabase-chat-handover.sql']::text[], array['supabase-shopping.sql', 'supabase-risk.sql', 'supabase-accounts.sql', 'supabase-limits.sql']::text[]),
  (6, 'supabase-chat-phase5.sql', 'Live chat: removing a conversation, and who may', 'old', array['supabase-chat-phase10.sql']::text[], array['supabase-risk.sql', 'supabase-accounts.sql']::text[]),
  (7, 'supabase-chat-phase6.sql', 'Live chat: people who answer chats and nothing else', 'old', array['supabase-chat-phase7.sql', 'supabase-chat-phase9.sql', 'supabase-chat-phase10.sql', 'supabase-fixes.sql', 'supabase-chat-mentions.sql', 'supabase-chat-handover.sql']::text[], array['supabase-shopping.sql', 'supabase-risk.sql', 'supabase-accounts.sql', 'supabase-limits.sql']::text[]),
  (8, 'supabase-chat-phase7.sql', 'Live chat: one person per conversation, and phone notifications', 'old', array['supabase-chat-mentions.sql', 'supabase-chat-handover.sql']::text[], '{}'::text[]),
  (9, 'supabase-chat-phase8.sql', 'Live chat: the dot while somebody is typing', 'old', array['supabase-fixes.sql']::text[], array['supabase-shopping.sql', 'supabase-risk.sql', 'supabase-accounts.sql', 'supabase-limits.sql']::text[]),
  (10, 'supabase-chat-phase9.sql', 'Staff, and their own way in', 'old', array['supabase-chat-phase10.sql']::text[], array['supabase-risk.sql', 'supabase-accounts.sql']::text[]),
  (11, 'supabase-chat-phase10.sql', 'Users, roles and permissions', 'old', '{}'::text[], array['supabase-risk.sql', 'supabase-accounts.sql']::text[]),
  (12, 'supabase-fixes.sql', 'Fixes: guest orders recorded, the review badge, the shop closed for everyone', 'old', '{}'::text[], array['supabase-shopping.sql', 'supabase-risk.sql', 'supabase-accounts.sql', 'supabase-limits.sql']::text[]),
  (13, 'supabase-product-pulse.sql', 'Open pages learn at once when the shop changes a product', 'old', '{}'::text[], '{}'::text[]),
  (14, 'supabase-analytics.sql', 'Website Analytics', 'old', array['supabase-analytics-live.sql', 'supabase-browsing-towns.sql', 'supabase-cart-pieces.sql']::text[], array['supabase-risk.sql', 'supabase-accounts.sql', 'supabase-limits.sql']::text[]),
  (15, 'supabase-chat-jobs.sql', 'Live chat: the job-enquiry filter', 'old', '{}'::text[], '{}'::text[]),
  (16, 'supabase-chat-realtime.sql', 'Live chat: both sides told at once', 'old', '{}'::text[], '{}'::text[]),
  (17, 'supabase-chat-photos.sql', 'Live chat: customers may send a photo', 'old', '{}'::text[], '{}'::text[]),
  (18, 'supabase-payments.sql', 'Online payment (card and mobile money)', 'old', '{}'::text[], array['supabase-lenco.sql', 'supabase-risk.sql', 'supabase-accounts.sql']::text[]),
  (19, 'supabase-chat-mentions.sql', 'Live chat: taken when opened, and @mentions in notes', 'old', array['supabase-chat-handover.sql']::text[], '{}'::text[]),
  (20, 'supabase-chat-handover.sql', 'Live chat: "handed to" until they answer', 'old', '{}'::text[], '{}'::text[]),
  (21, 'supabase-analytics-live.sql', 'Analytics: live figures, "here now" and the map', 'old', array['supabase-browsing-towns.sql']::text[], '{}'::text[]),
  (22, 'supabase-analytics-sources.sql', 'Analytics: where visitors came from', 'old', '{}'::text[], '{}'::text[]),
  (23, 'supabase-rewards.sql', 'Vaultique Rewards on the website', 'old', '{}'::text[], array['supabase-risk.sql', 'supabase-accounts.sql']::text[]),
  (24, 'supabase-signup.sql', 'Customer accounts, with the link sent by the shop''s own email', 'old', '{}'::text[], '{}'::text[]),
  (25, 'supabase-new-arrivals.sql', 'New Arrivals that leave on their own', 'old', '{}'::text[], '{}'::text[]),
  (26, 'supabase-sold-out.sql', 'When a piece sold out', 'old', '{}'::text[], '{}'::text[]),
  (27, 'supabase-browsing-towns.sql', 'Analytics: the town a visitor gives, beside the network''s guess', 'old', '{}'::text[], '{}'::text[]),
  (28, 'supabase-cart-pieces.sql', 'Analytics: which pieces were added to carts', 'old', '{}'::text[], '{}'::text[]),
  (29, 'supabase-hardening.sql', 'The security hardening, and the record of runs', 'hardening', '{}'::text[], '{}'::text[]),
  (30, 'supabase-pos-orders.sql', 'Website orders at the till (website 76)', 'new', '{}'::text[], array['supabase-order-progress.sql', 'supabase-test-orders.sql', 'supabase-delivery.sql']::text[]),
  (31, 'supabase-payment-history.sql', 'The payment history (website 77)', 'new', '{}'::text[], array['supabase-limits.sql']::text[]),
  (32, 'supabase-order-progress.sql', 'An order''s progress, from the till to the door (website 78)', 'new', '{}'::text[], array['supabase-delivery.sql']::text[]),
  (33, 'supabase-online-refund.sql', 'Online refunds (website 81)', 'new', '{}'::text[], array['supabase-lenco.sql', 'supabase-limits.sql']::text[]),
  (34, 'supabase-chat-reply-push.sql', 'Telling a customer the shop has replied (website 83)', 'new', '{}'::text[], '{}'::text[]),
  (35, 'supabase-test-orders.sql', 'A test payment is never rung up (website 85)', 'new', '{}'::text[], array['supabase-delivery.sql']::text[]),
  (36, 'supabase-customer-requests.sql', 'Customer requests: cancel, return, exchange, a problem (website 87)', 'new', '{}'::text[], '{}'::text[]),
  (37, 'supabase-lenco.sql', 'Lenco payments (website 88)', 'new', '{}'::text[], '{}'::text[]),
  (38, 'supabase-delivery.sql', 'Delivery: instructions, the courier and tracking (website 89)', 'new', '{}'::text[], '{}'::text[]),
  (39, 'supabase-shopping.sql', 'Shopping: back-in-stock alerts, gift lists, questions (website 90)', 'new', '{}'::text[], array['supabase-limits.sql']::text[]),
  (40, 'supabase-risk.sql', 'Payments and fraud: the checks, the review queue, the sealed record (website 91)', 'new', '{}'::text[], '{}'::text[]),
  (41, 'supabase-backup.sql', 'Backups and recovery: the record of copies and restore checks (website 92)', 'new', '{}'::text[], '{}'::text[]),
  (42, 'supabase-accounts.sql', 'Accounts, administrators and leaving the list (website 93)', 'new', '{}'::text[], '{}'::text[]),
  (43, 'supabase-limits.sql', 'Limits, the security policy''s reports, the privacy proof''s fixes (website 94)', 'new', '{}'::text[], '{}'::text[]),
  (44, 'supabase-monitor.sql', 'Monitoring and alerts (website 95)', 'new', '{}'::text[], '{}'::text[]),
  (45, 'supabase-agreement.sql', 'The checkout agreement, and the welcome email''s record (website 97)', 'new', '{}'::text[], '{}'::text[]),
  (46, 'supabase-tracking.sql', 'An order''s tracking history (website 103)', 'new', '{}'::text[], '{}'::text[]),
  (47, 'supabase-tracking-messages.sql', 'Telling customers each step of a delivery (website 104)', 'new', '{}'::text[], '{}'::text[]),
  (48, 'supabase-safety-check.sql', 'The safety check (website 74)', 'check', '{}'::text[], '{}'::text[])
),
marks (file, kind, a, b, label) as (values
  ('supabase-setup.sql', 't', 'product_meta', null, 'table product_meta'),
  ('supabase-setup.sql', 't', 'site_settings', null, 'table site_settings'),
  ('supabase-setup.sql', 't', 'activity_log', null, 'table activity_log'),
  ('supabase-chat.sql', 't', 'chat_messages', null, 'table chat_messages'),
  ('supabase-chat.sql', 'g', 'chat_messages', 'chat_msg_touch', 'trigger chat_msg_touch'),
  ('supabase-chat.sql', 'f', 'chat_seen', null, 'function chat_seen'),
  ('supabase-chat-phase2.sql', 'c', 'chat_conversations', 'started_on', 'column chat_conversations.started_on'),
  ('supabase-chat-phase2.sql', 'c', 'chat_conversations', 'viewing_at', 'column chat_conversations.viewing_at'),
  ('supabase-chat-phase2.sql', 'f', 'chat_resume', null, 'function chat_resume'),
  ('supabase-chat-phase3.sql', 't', 'chat_agents', null, 'table chat_agents'),
  ('supabase-chat-phase3.sql', 't', 'chat_notes', null, 'table chat_notes'),
  ('supabase-chat-phase3.sql', 'g', 'chat_conversations', 'chat_conv_close', 'trigger chat_conv_close'),
  ('supabase-chat-phase3.sql', 'f', 'chat_stats', null, 'function chat_stats'),
  ('supabase-chat-phase4.sql', 'c', 'chat_messages', 'meta', 'column chat_messages.meta'),
  ('supabase-chat-phase4.sql', 't', 'chat_canned', null, 'table chat_canned'),
  ('supabase-chat-phase4.sql', 'f', 'chat_find_orders', null, 'function chat_find_orders'),
  ('supabase-chat-phase5.sql', 'c', 'admins', 'role', 'column admins.role'),
  ('supabase-chat-phase5.sql', 'f', 'chat_delete', null, 'function chat_delete'),
  ('supabase-chat-phase5.sql', 'f', 'is_shop_owner', null, 'function is_shop_owner'),
  ('supabase-chat-phase6.sql', 't', 'chat_staff', null, 'table chat_staff'),
  ('supabase-chat-phase6.sql', 'f', 'chat_may_answer', null, 'function chat_may_answer'),
  ('supabase-chat-phase7.sql', 't', 'chat_push', null, 'table chat_push'),
  ('supabase-chat-phase7.sql', 'g', 'chat_messages', 'chat_nudge_t', 'trigger chat_nudge_t'),
  ('supabase-chat-phase7.sql', 'g', 'chat_conversations', 'chat_nudge_handover_t', 'trigger chat_nudge_handover_t'),
  ('supabase-chat-phase8.sql', 'c', 'chat_conversations', 'customer_typing_at', 'column chat_conversations.customer_typing_at'),
  ('supabase-chat-phase8.sql', 'f', 'chat_typing_peek', null, 'function chat_typing_peek'),
  ('supabase-chat-phase8.sql', 'g', 'chat_messages', 'chat_typing_done_t', 'trigger chat_typing_done_t'),
  ('supabase-chat-phase9.sql', 'c', 'admins', 'must_change_password', 'column admins.must_change_password'),
  ('supabase-chat-phase9.sql', 'f', 'admins_list', null, 'function admins_list'),
  ('supabase-chat-phase9.sql', 'f', 'admin_password_changed', null, 'function admin_password_changed'),
  ('supabase-chat-phase10.sql', 'c', 'admins', 'display_name', 'column admins.display_name'),
  ('supabase-chat-phase10.sql', 'f', 'users_list', null, 'function users_list'),
  ('supabase-chat-phase10.sql', 'g', 'site_settings', 'site_settings_roles_guard', 'trigger site_settings_roles_guard'),
  ('supabase-fixes.sql', 'f', 'shop_is_closed', null, 'function shop_is_closed'),
  ('supabase-fixes.sql', 'f', 'preview_ok', null, 'function preview_ok'),
  ('supabase-product-pulse.sql', 't', 'product_pulse', null, 'table product_pulse'),
  ('supabase-analytics.sql', 't', 'site_events', null, 'table site_events'),
  ('supabase-analytics.sql', 't', 'site_daily', null, 'table site_daily'),
  ('supabase-analytics.sql', 'g', 'site_events', 'site_events_ceiling_t', 'trigger site_events_ceiling_t'),
  ('supabase-analytics.sql', 'f', 'site_clear', null, 'function site_clear'),
  ('supabase-chat-jobs.sql', 'c', 'chat_conversations', 'kind', 'column chat_conversations.kind'),
  ('supabase-chat-jobs.sql', 'g', 'chat_messages', 'chat_msg_zjob', 'trigger chat_msg_zjob'),
  ('supabase-chat-jobs.sql', 'f', 'chat_job_clear', null, 'function chat_job_clear'),
  ('supabase-chat-realtime.sql', 'f', 'chat_channel', null, 'function chat_channel'),
  ('supabase-chat-realtime.sql', 'g', 'chat_conversations', 'chat_conv_nudge_customer', 'trigger chat_conv_nudge_customer'),
  ('supabase-chat-realtime.sql', 'g', 'chat_messages', 'chat_msg_nudge_customer', 'trigger chat_msg_nudge_customer'),
  ('supabase-chat-photos.sql', 't', 'chat_photo_slots', null, 'table chat_photo_slots'),
  ('supabase-chat-photos.sql', 'f', 'chat_send_photo', null, 'function chat_send_photo'),
  ('supabase-chat-photos.sql', 'f', 'chat_photos_on', null, 'function chat_photos_on'),
  ('supabase-payments.sql', 't', 'payments', null, 'table payments'),
  ('supabase-payments.sql', 'g', 'orders', 'orders_payment_guard_t', 'trigger orders_payment_guard_t'),
  ('supabase-payments.sql', 'f', 'pay_sales_split', null, 'function pay_sales_split'),
  ('supabase-chat-mentions.sql', 'c', 'chat_notes', 'mentions', 'column chat_notes.mentions'),
  ('supabase-chat-mentions.sql', 'f', 'chat_take', null, 'function chat_take'),
  ('supabase-chat-mentions.sql', 'g', 'chat_notes', 'chat_nudge_mention_t', 'trigger chat_nudge_mention_t'),
  ('supabase-chat-handover.sql', 'c', 'chat_conversations', 'handed_pending', 'column chat_conversations.handed_pending'),
  ('supabase-chat-handover.sql', 'g', 'chat_messages', 'chat_handover_taken_t', 'trigger chat_handover_taken_t'),
  ('supabase-analytics-live.sql', 't', 'site_places', null, 'table site_places'),
  ('supabase-analytics-live.sql', 'f', 'site_bye', null, 'function site_bye'),
  ('supabase-analytics-live.sql', 'f', 'site_places_report', null, 'function site_places_report'),
  ('supabase-analytics-sources.sql', 'f', 'site_source_name', null, 'function site_source_name'),
  ('supabase-analytics-sources.sql', 'f', 'site_sources', null, 'function site_sources'),
  ('supabase-rewards.sql', 't', 'rewards_links', null, 'table rewards_links'),
  ('supabase-rewards.sql', 't', 'rewards_holds', null, 'table rewards_holds'),
  ('supabase-rewards.sql', 'f', 'rewards_unlink', null, 'function rewards_unlink'),
  ('supabase-signup.sql', 't', 'signup_sends', null, 'table signup_sends'),
  ('supabase-signup.sql', 'f', 'account_signup_state', null, 'function account_signup_state'),
  ('supabase-new-arrivals.sql', 'c', 'product_meta', 'new_since', 'column product_meta.new_since'),
  ('supabase-new-arrivals.sql', 'g', 'product_meta', 'product_meta_new_since_t', 'trigger product_meta_new_since_t'),
  ('supabase-sold-out.sql', 't', 'sold_out_since', null, 'table sold_out_since'),
  ('supabase-browsing-towns.sql', 'c', 'site_places', 'how', 'column site_places.how'),
  ('supabase-browsing-towns.sql', 'k', 'site_places', 'site_places_how', 'rule site_places_how'),
  ('supabase-cart-pieces.sql', 'f', 'site_cart_products', null, 'function site_cart_products'),
  ('supabase-hardening.sql', 'f', 'two_factor_required', null, 'function two_factor_required'),
  ('supabase-hardening.sql', 'g', 'site_settings_private', 'ssp_mail_password', 'trigger ssp_mail_password'),
  ('supabase-hardening.sql', 't', 'schema_migrations', null, 'table schema_migrations'),
  ('supabase-hardening.sql', 'r', null, null, 'its record of runs (083-hardening)'),
  ('supabase-pos-orders.sql', 'c', 'orders', 'pos_claim_id', 'column orders.pos_claim_id'),
  ('supabase-pos-orders.sql', 't', 'pos_door_key', null, 'table pos_door_key'),
  ('supabase-pos-orders.sql', 'f', 'vbp_pos_order_complete', null, 'function vbp_pos_order_complete'),
  ('supabase-payment-history.sql', 't', 'payment_events', null, 'table payment_events'),
  ('supabase-payment-history.sql', 'g', 'payments', 'payment_events_payment_t', 'trigger payment_events_payment_t'),
  ('supabase-payment-history.sql', 'c', 'payments', 'asked_at', 'column payments.asked_at'),
  ('supabase-order-progress.sql', 'c', 'orders', 'auto_deliver_at', 'column orders.auto_deliver_at'),
  ('supabase-order-progress.sql', 'g', 'orders', 'orders_progress_guard_t', 'trigger orders_progress_guard_t'),
  ('supabase-order-progress.sql', 'f', 'order_progress_link', null, 'function order_progress_link'),
  ('supabase-online-refund.sql', 't', 'refunds', null, 'table refunds'),
  ('supabase-online-refund.sql', 'g', 'refunds', 'refunds_to_order_t', 'trigger refunds_to_order_t'),
  ('supabase-online-refund.sql', 'f', 'vbp_pos_refunds', null, 'function vbp_pos_refunds'),
  ('supabase-chat-reply-push.sql', 't', 'chat_reply_push', null, 'table chat_reply_push'),
  ('supabase-chat-reply-push.sql', 'g', 'chat_messages', 'chat_nudge_reply_t', 'trigger chat_nudge_reply_t'),
  ('supabase-chat-reply-push.sql', 'g', 'chat_conversations', 'chat_reply_push_forget_t', 'trigger chat_reply_push_forget_t'),
  ('supabase-test-orders.sql', 'f', 'pos_test_payment', null, 'function pos_test_payment'),
  ('supabase-test-orders.sql', 'b', 'pos_paid_online', '%p.mode = __live__%', 'the newer pos_paid_online'),
  ('supabase-customer-requests.sql', 't', 'order_requests', null, 'table order_requests'),
  ('supabase-customer-requests.sql', 'f', 'vbp_pos_requests', null, 'function vbp_pos_requests'),
  ('supabase-customer-requests.sql', 'f', 'request_decide_admin', null, 'function request_decide_admin'),
  ('supabase-lenco.sql', 't', 'payment_webhooks', null, 'table payment_webhooks'),
  ('supabase-lenco.sql', 't', 'payment_settings_audit', null, 'table payment_settings_audit'),
  ('supabase-lenco.sql', 'c', 'payments', 'method', 'column payments.method'),
  ('supabase-lenco.sql', 'g', 'site_settings_private', 'payment_settings_audit_private_t', 'trigger payment_settings_audit_private_t'),
  ('supabase-delivery.sql', 'c', 'orders', 'ship_courier', 'column orders.ship_courier'),
  ('supabase-delivery.sql', 'c', 'orders', 'delivery_instructions', 'column orders.delivery_instructions'),
  ('supabase-delivery.sql', 'g', 'orders', 'orders_delivery_guard_t', 'trigger orders_delivery_guard_t'),
  ('supabase-delivery.sql', 'f', 'order_shipping_admin', null, 'function order_shipping_admin'),
  ('supabase-shopping.sql', 't', 'product_alerts', null, 'table product_alerts'),
  ('supabase-shopping.sql', 't', 'gift_lists', null, 'table gift_lists'),
  ('supabase-shopping.sql', 'c', 'customers', 'preferences', 'column customers.preferences'),
  ('supabase-shopping.sql', 'f', 'gift_list_get', null, 'function gift_list_get'),
  ('supabase-risk.sql', 't', 'risk_cases', null, 'table risk_cases'),
  ('supabase-risk.sql', 't', 'audit_chain', null, 'table audit_chain'),
  ('supabase-risk.sql', 'f', 'risk_summary', null, 'function risk_summary'),
  ('supabase-backup.sql', 't', 'backup_runs', null, 'table backup_runs'),
  ('supabase-backup.sql', 't', 'restore_findings', null, 'table restore_findings'),
  ('supabase-backup.sql', 'f', 'may_backups', null, 'function may_backups'),
  ('supabase-accounts.sql', 't', 'staff_signins', null, 'table staff_signins'),
  ('supabase-accounts.sql', 'c', 'subscribers', 'unsubscribed_via', 'column subscribers.unsubscribed_via'),
  ('supabase-accounts.sql', 'f', 'newsletter_leave', null, 'function newsletter_leave'),
  ('supabase-limits.sql', 't', 'csp_reports', null, 'table csp_reports'),
  ('supabase-limits.sql', 'f', 'site_events_per_connection', null, 'function site_events_per_connection'),
  ('supabase-limits.sql', 'g', 'chat_notes', 'chat_note_a0_who_t', 'trigger chat_note_a0_who_t'),
  ('supabase-monitor.sql', 't', 'job_health', null, 'table job_health'),
  ('supabase-monitor.sql', 't', 'monitor_alerts', null, 'table monitor_alerts'),
  ('supabase-monitor.sql', 'f', 'monitor_incidents', null, 'function monitor_incidents'),
  ('supabase-agreement.sql', 'c', 'orders', 'agreed_at', 'column orders.agreed_at'),
  ('supabase-agreement.sql', 'c', 'subscribers', 'welcomed_at', 'column subscribers.welcomed_at'),
  ('supabase-agreement.sql', 'g', 'orders', 'orders_agreement_guard_t', 'trigger orders_agreement_guard_t'),
  ('supabase-agreement.sql', 'g', 'subscribers', 'subscribers_welcome_guard_t', 'trigger subscribers_welcome_guard_t'),
  ('supabase-tracking.sql', 't', 'order_tracking', null, 'table order_tracking'),
  ('supabase-tracking.sql', 'c', 'orders', 'tracking_hold_at', 'column orders.tracking_hold_at'),
  ('supabase-tracking.sql', 'g', 'order_tracking', 'order_tracking_kept_t', 'trigger order_tracking_kept_t'),
  ('supabase-tracking.sql', 'f', 'order_tracking_admin', null, 'function order_tracking_admin'),
  ('supabase-tracking-messages.sql', 't', 'order_messages', null, 'table order_messages'),
  ('supabase-tracking-messages.sql', 't', 'order_push', null, 'table order_push'),
  ('supabase-tracking-messages.sql', 't', 'order_update_prefs', null, 'table order_update_prefs'),
  ('supabase-tracking-messages.sql', 'f', 'order_message_claim', null, 'function order_message_claim')
),
rules (n, name, what, comes_with, statement) as (values
  (1, 'vbp_img_read', 'Product pictures: anybody may look at them', 'supabase-setup.sql', 'create policy vbp_img_read on storage.objects for select using ((bucket_id = ''product-images''::text));'),
  (2, 'vbp_img_write', 'Product pictures: staff with Products or Settings may add one', 'supabase-hardening.sql', 'create policy vbp_img_write on storage.objects for insert to authenticated with check (((bucket_id = ''product-images''::text) AND (( SELECT public.may(''products''::text) AS may) OR ( SELECT public.may(''settings''::text) AS may))));'),
  (3, 'vbp_img_update', 'Product pictures: staff with Products or Settings may replace one', 'supabase-hardening.sql', 'create policy vbp_img_update on storage.objects for update to authenticated using (((bucket_id = ''product-images''::text) AND (( SELECT public.may(''products''::text) AS may) OR ( SELECT public.may(''settings''::text) AS may))));'),
  (4, 'vbp_img_delete', 'Product pictures: staff with Products or Settings may take one away', 'supabase-hardening.sql', 'create policy vbp_img_delete on storage.objects for delete to authenticated using (((bucket_id = ''product-images''::text) AND (( SELECT public.may(''products''::text) AS may) OR ( SELECT public.may(''settings''::text) AS may))));'),
  (5, 'cu_read', 'Chat pictures: staff who handle chats, or Settings, may look at them', 'supabase-limits.sql', 'create policy cu_read on storage.objects for select to authenticated using (((bucket_id = ''chat-uploads''::text) AND (public.may(''chats''::text) OR public.may(''deleteChats''::text) OR public.may(''settings''::text))));'),
  (6, 'cu_write', 'Chat pictures: staff who answer chats may send one', 'supabase-chat-phase6.sql', 'create policy cu_write on storage.objects for insert to authenticated with check (((bucket_id = ''chat-uploads''::text) AND public.chat_may_answer()));'),
  (7, 'cu_update', 'Chat pictures: staff who answer chats may replace one', 'supabase-chat-phase6.sql', 'create policy cu_update on storage.objects for update to authenticated using (((bucket_id = ''chat-uploads''::text) AND public.chat_may_answer()));'),
  (8, 'cu_delete', 'Chat pictures: staff who may remove chats may take one away', 'supabase-hardening.sql', 'create policy cu_delete on storage.objects for delete to authenticated using (((bucket_id = ''chat-uploads''::text) AND ( SELECT public.may(''deleteChats''::text) AS may)));'),
  (9, 'cu_customer_write', 'Chat pictures: a customer may send one, into a slot the chat opened', 'supabase-chat-photos.sql', 'create policy cu_customer_write on storage.objects for insert to anon, authenticated with check (((bucket_id = ''chat-uploads''::text) AND public.chat_photo_slot_open(name)));')
),
live (n, tbl, what, comes_with) as (values
  (1, 'chat_messages', 'Live chat: a new message shows at once, on both sides', 'supabase-chat-realtime.sql'),
  (2, 'chat_conversations', 'Live chat: a conversation taken, handed over or closed shows at once', 'supabase-chat-realtime.sql'),
  (3, 'chat_notes', 'Live chat: a note or an @mention shows at once', 'supabase-chat-mentions.sql'),
  (4, 'product_pulse', 'Open pages learn at once when the shop changes a product', 'supabase-product-pulse.sql'),
  (5, 'site_presence', 'Analytics: "here now"', 'supabase-analytics.sql'),
  (6, 'site_events', 'Analytics: the live figures', 'supabase-analytics-live.sql')
),
-- Whether supabase-hardening.sql has run: the line it writes in
-- schema_migrations, read the way its own guard reads it. Asked through
-- query_to_xml because on a project that has never run the hardening the
-- table does not exist, and a plain question naming it would stop here.
hardened as (
  select coalesce(case when to_regclass('public.schema_migrations') is not null
    then position('<x>1</x>' in query_to_xml(
           'select 1 as x from public.schema_migrations where version >= ''076'' limit 1', false, true, '')::text) > 0
  end, false) as yes
),
checked as (
  select m.file, m.label,
         case m.kind
           when 't' then to_regclass('public.' || m.a) is not null
           when 'c' then exists (select 1 from pg_attribute t
                                  where t.attrelid = to_regclass('public.' || m.a) and t.attname = m.b
                                    and t.attnum > 0 and not t.attisdropped)
           when 'f' then exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = m.a)
           when 'g' then exists (select 1 from pg_trigger t
                                  where t.tgrelid = to_regclass('public.' || m.a) and t.tgname = m.b and not t.tgisinternal)
           when 'k' then exists (select 1 from pg_constraint k
                                  where k.conrelid = to_regclass('public.' || m.a) and k.conname = m.b)
           when 'b' then exists (select 1 from pg_proc p
                                  where p.pronamespace = 'public'::regnamespace and p.proname = m.a and p.prosrc like m.b)
           when 'r' then (select yes from hardened)
         end as ok
    from marks m
),
per_file as (
  select f.n, f.file, f.what, f.kind, f.again_old, f.again_new,
         count(c.label) as total,
         count(c.label) filter (where c.ok) as have,
         string_agg(c.label, ', ' order by c.label) filter (where not c.ok) as missing
    from files f left join checked c on c.file = f.file
   group by f.n, f.file, f.what, f.kind, f.again_old, f.again_new
),
judged as (
  select p.*,
         case when p.kind = 'check' then 'not needed'
              when p.have = p.total then 'present'
              when p.have = 0 then 'MISSING'
              else 'PART MISSING: ' || p.missing end as status
    from per_file p
),
-- Of the files to run again after one, only those this database has.
again as (
  select j.file,
         (select string_agg(x.file, ', ' order by x.n) from judged x
           where x.file = any (j.again_old) and x.status <> 'MISSING') as old_list,
         (select string_agg(x.file, ', ' order by x.n) from judged x
           where x.file = any (j.again_new) and x.status <> 'MISSING') as new_list
    from judged j
),
file_lines as (
  select j.n as sort, j.n::text as num, j.file as area, j.what as item, j.status,
         case
           when j.kind = 'check'
             then 'A check from website 74. Since website 76, supabase-hardening.sql''s own report covers it: nothing to run.'
           when j.status = 'present' then ''
           when j.kind = 'hardening' and j.status = 'MISSING'
             then 'Run supabase-hardening.sql, after every file above it.'
           when j.kind = 'hardening'
             then 'Run supabase-hardening.sql again: it is safe to run again.'
           when j.kind = 'old' and (select yes from hardened)
             then 'It refuses to run now that supabase-hardening.sql has. Only if it was never run here, or only in an older version: paste it and Run; it stops, and its HINT gives one line to run first. Run that line, then ' || j.file
                  || coalesce(', then again, in this order: ' || a.old_list, '')
                  || ', then supabase-hardening.sql again'
                  || coalesce(', then again: ' || a.new_list, '') || '.'
           when j.kind = 'old'
             then 'Run ' || j.file || coalesce(', then again, in this order: ' || a.old_list, '') || '.'
           when not (select yes from hardened)
             then 'Run supabase-hardening.sql first (line 29), then ' || j.file || '.'
           when j.status = 'MISSING'
             then 'Run ' || j.file || '.' || coalesce(' Then run again, in this order: ' || a.new_list || '.', '')
           else 'Run ' || j.file || ' again: it is safe to run again.' || coalesce(' Then run again, in this order: ' || a.new_list || '.', '')
         end as todo
    from judged j join again a on a.file = j.file
),
pub as (
  select exists (select 1 from pg_publication where pubname = 'supabase_realtime') as there
),
live_lines as (
  select 100 + l.n as sort, ''::text as num, 'Live updates'::text as area, l.tbl || ': ' || l.what as item,
         case when exists (select 1 from pg_publication_tables t
                            where t.pubname = 'supabase_realtime' and t.schemaname = 'public' and t.tablename = l.tbl)
              then 'present' else 'MISSING' end as status,
         case when exists (select 1 from pg_publication_tables t
                            where t.pubname = 'supabase_realtime' and t.schemaname = 'public' and t.tablename = l.tbl)
                then ''
              when to_regclass('public.' || l.tbl) is null
                or (select j.status from judged j where j.file = l.comes_with) <> 'present'
                then 'Comes with ' || l.comes_with || ' (its line above).'
              when not (select there from pub)
                then 'In a new query, run:  create publication supabase_realtime;  then:  alter publication supabase_realtime add table public.' || l.tbl || ';'
              else 'In a new query, run:  alter publication supabase_realtime add table public.' || l.tbl || ';'
         end as todo
    from live l
),
rule_lines as (
  select 200 + r.n as sort, ''::text as num, 'Picture storage'::text as area, r.name || ': ' || r.what as item,
         case when exists (select 1 from pg_policies p
                            where p.schemaname = 'storage' and p.tablename = 'objects' and p.policyname = r.name)
              then 'present' else 'MISSING' end as status,
         case when exists (select 1 from pg_policies p
                            where p.schemaname = 'storage' and p.tablename = 'objects' and p.policyname = r.name)
                then ''
              when (select j.status from judged j where j.file = r.comes_with) <> 'present'
                then 'Comes with ' || r.comes_with || ' (its line above).'
              else 'In a new query, run:  ' || r.statement
         end as todo
    from rules r
),
ext_lines as (
  select 301 as sort, ''::text as num, 'Extensions'::text as area,
         'pg_net: the phone notifications for live chat'::text as item,
         case when exists (select 1 from pg_extension where extname = 'pg_net') then 'present' else 'MISSING' end as status,
         case when exists (select 1 from pg_extension where extname = 'pg_net') then ''
              when (select j.status from judged j where j.file = 'supabase-chat-phase7.sql') <> 'present'
                then 'Comes with supabase-chat-phase7.sql (its line above).'
              else 'In a new query, run:  create extension if not exists pg_net with schema extensions;'
         end as todo
),
extra as (
  select * from live_lines union all select * from rule_lines union all select * from ext_lines
),
summary as (
  select 0 as sort, ''::text as num, 'Summary'::text as area,
         'The website''s 48 SQL files (supabase-safety-check.sql is a check, not needed since website 76)'::text as item,
         case when count(*) filter (where kind <> 'check' and status <> 'present') = 0
                then 'all ' || count(*) filter (where kind <> 'check') || ' present'
              else count(*) filter (where kind <> 'check' and status = 'present') || ' of ' || count(*) filter (where kind <> 'check') || ' present: '
                   || count(*) filter (where status = 'MISSING') || ' missing, '
                   || count(*) filter (where status like 'PART MISSING%') || ' part missing'
         end as status,
         case when count(*) filter (where kind <> 'check' and status <> 'present') = 0 then ''
              else 'Work down the list in order: each line that is not present says what to run. Then run this file again.' end as todo
    from judged
  union all
  select 100, '', 'After a restore', 'What a restore of a copy made before build 98 can leave out',
         'live updates ' || count(*) filter (where area = 'Live updates' and status = 'present') || ' of ' || count(*) filter (where area = 'Live updates')
         || ', picture-storage rules ' || count(*) filter (where area = 'Picture storage' and status = 'present') || ' of ' || count(*) filter (where area = 'Picture storage')
         || ', pg_net ' || coalesce(max(status) filter (where area = 'Extensions'), 'not known'),
         case when count(*) filter (where status <> 'present') = 0 then ''
              else 'Each line below that is not present says what puts it back.' end
    from extra
)
select num as "#", area, item, status, todo as "do this"
  from (select * from summary union all select * from file_lines union all select * from extra) as report
 order by sort;
