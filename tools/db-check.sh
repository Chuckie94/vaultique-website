#!/usr/bin/env bash
# =====================================================================
# Vaultique Boutique Point — the database, checked (builds 76 to 104)
# ---------------------------------------------------------------------
# For whoever looks after the website, not for the shop. Builds a scratch
# database the way a real project got here and checks it:
#
#   1. a stand-in for a hosted Supabase (tests/supabase-standin/)
#   2. the 28 supabase-*.sql files, in the order SETUP.md gives them
#   3. supabase-hardening.sql, twice: it must be safe to run again
#   4. build 80: the three files made after the hardening (the platform's
#      till, the payment history, an order's progress), build 81's
#      online refunds and build 83's reply notifications
#      (supabase-chat-reply-push.sql), each twice, then supabase-hardening.sql once more:
#      they must sit beside it, and it must leave the till's door, an
#      order's private link and the refund doors open
#   5. every one of the 28 files again: each must now refuse, untouched
#   6. tests/hardening.sql: every check from the audit, one line each
#   7. tests/after-the-hardening.sql: the platform's till, an order's steps,
#      the customer's two buttons, the private link and the payment history
#      still work, and nothing the hardening closed is open again
#   8. build 92: the backup, on this whole database (tests/backup-cycle.js)
#   9. build 94: the privacy proof (tests/privacy-proof.sql): a visitor, two
#      customers, a member of staff who only answers chats, one who only
#      handles orders and the owner, every table, every way, and every
#      function a visitor or a customer may call
#  10. build 94: the limits, the security policy's reports and the privacy
#      proof's fixes, working (tests/limits.sql), with the same people;
#      every part is undone at its end
#  11. build 95: the jobs' record and the monitor's alerts
#      (tests/monitor.sql), with the same people; undone at its end
#  12. build 97: the checkout agreement on each order and the welcome
#      email's record (tests/agreement.sql), with the same people and
#      orders; undone at its end
#  13. build 98: what the database has (supabase-status.sql, through
#      tests/status-report.js): an empty project, then one file at a time
#      in SETUP.md's order with the report asked after each, then a copy of
#      this database: only reads, every file present, and each gap a
#      restore or a missing file leaves is put right by doing exactly what
#      the report says
#  14. build 103: an order's tracking history (supabase-tracking.sql),
#      after the hardening and the privacy proof: its check row, the
#      private link's history left open by the hardening, and the file
#      refusing the platform's database, another database and a website
#      before the hardening
#  15. build 104: telling customers each step (supabase-tracking-messages.sql),
#      the same way: its check row, the customer's four doors left to
#      somebody signed in by the hardening (and the server's own door to
#      the server), and the file refusing the platform's database, another
#      database, a website before the hardening and one before
#      supabase-tracking.sql
#
# Needs PostgreSQL 16 (psql, createdb, dropdb) and the pg_net stand-in
# installed once (tests/supabase-standin/README.txt). Never point it at the
# shop's real Supabase: it drops and creates the database it is given.
#
#   bash tools/db-check.sh                    database vbp_db_check
#   VBP_CHECK_DB=other bash tools/db-check.sh
#   AS_USER=postgres bash tools/db-check.sh   run psql as that user (sudo/root)
# =====================================================================
set -u
here="$(cd "$(dirname "$0")/.." && pwd)"
DB="${VBP_CHECK_DB:-vbp_db_check}"
FILES="supabase-setup.sql supabase-chat.sql supabase-chat-phase2.sql supabase-chat-phase3.sql
supabase-chat-phase4.sql supabase-chat-phase5.sql supabase-chat-phase6.sql supabase-chat-phase7.sql
supabase-chat-phase8.sql supabase-chat-phase9.sql supabase-chat-phase10.sql supabase-fixes.sql
supabase-product-pulse.sql supabase-analytics.sql supabase-chat-jobs.sql supabase-chat-realtime.sql
supabase-chat-photos.sql supabase-payments.sql supabase-chat-mentions.sql supabase-chat-handover.sql
supabase-analytics-live.sql supabase-analytics-sources.sql supabase-rewards.sql supabase-signup.sql
supabase-new-arrivals.sql supabase-sold-out.sql supabase-browsing-towns.sql supabase-cart-pieces.sql"

as() { if [ -n "${AS_USER:-}" ]; then su "$AS_USER" -c "$*"; else sh -c "$*"; fi; }
# Each file is read here and handed to psql on its standard input, so the
# user psql runs as never needs to be able to read this folder.
run() { as "psql -X -q -1 -v ON_ERROR_STOP=1 -d $DB -f -" < "$1" 2>&1; }

fail=0
as "dropdb --if-exists $DB" >/dev/null 2>&1
as "createdb $DB" || { echo "Could not create the database $DB."; exit 1; }
run "$here/tests/supabase-standin/supabase-standin.sql" >/dev/null || { echo "The Supabase stand-in did not load (is the pg_net stand-in installed?)."; exit 1; }
echo "insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-0000000000a1', 'owner@shop.test', now());" \
  | as "psql -X -q -d $DB -f -" >/dev/null

echo "1. The 28 setup files, in order"
for f in $FILES; do
  out=$(run "$here/$f") || { echo "   FAILED  $f"; echo "$out" | grep -E 'ERROR|LINE' | head -3 | sed 's/^/           /'; fail=1; }
done
[ $fail -eq 0 ] && echo "   all 28 ran"

echo "2. supabase-hardening.sql, twice"
for n in 1 2; do
  out=$(run "$here/supabase-hardening.sql") || { echo "   FAILED on run $n"; echo "$out" | grep -E 'ERROR|LINE|CONTEXT' | head -4 | sed 's/^/           /'; fail=1; }
done
[ $fail -eq 0 ] && echo "   ran, and ran again"
# Before supabase-chat-reply-push.sql (build 83) the report says so.
echo "$out" | grep -q "Telling a customer you have replied.*NOT RUN YET (optional)" \
  || { echo "   the report does not say the customer reply notification is not run yet"; fail=1; }

# Before supabase-test-orders.sql (build 85), and the till, the report says so.
echo "$out" | grep -q "A test payment is never rung up.*NOT RUN YET" \
  || { echo "   the report does not say a test payment's rule is not run yet"; fail=1; }
# Before supabase-customer-requests.sql (build 87), the report says so.
echo "$out" | grep -q "Customer requests.*NOT RUN YET (optional)" \
  || { echo "   the report does not say customers' requests are not run yet"; fail=1; }

echo "3. The files made after the hardening (builds 80, 81, 83, 85, 87, 88, 89, 90, 91, 92, 93, 94, 95, 97, 103 and 104), twice each, then the hardening once more"
AFTER="supabase-pos-orders.sql supabase-payment-history.sql supabase-order-progress.sql supabase-online-refund.sql
supabase-chat-reply-push.sql supabase-test-orders.sql supabase-customer-requests.sql supabase-lenco.sql supabase-delivery.sql
supabase-shopping.sql supabase-risk.sql supabase-backup.sql supabase-accounts.sql supabase-limits.sql supabase-monitor.sql
supabase-agreement.sql supabase-tracking.sql supabase-tracking-messages.sql"
for f in $AFTER; do
  for n in 1 2; do
    out=$(run "$here/$f") || { echo "   FAILED  $f (run $n)"; echo "$out" | grep -E 'ERROR|LINE' | head -3 | sed 's/^/           /'; fail=1; }
  done
done
out=$(run "$here/supabase-hardening.sql") || { echo "   FAILED: the hardening after them"; echo "$out" | grep -E 'ERROR|LINE|CONTEXT' | head -4 | sed 's/^/           /'; fail=1; }
[ $fail -eq 0 ] && echo "   all 18 ran, twice, and the hardening ran after them"
# The hardening, run after supabase-delivery.sql, leaves the platform's new
# door open to its key (build 89: it is on the hardening's own list).
echo "select case when has_function_privilege('anon', 'public.vbp_pos_order_shipping(text, text, text, text, text, text)', 'execute')
              then 'open' else 'CLOSED' end;" \
  | as "psql -X -q -t -d $DB -f -" | grep -q open \
  && echo "   the hardening, run after it, leaves the platform's delivery door open to its key" \
  || { echo "   the hardening, run after supabase-delivery.sql, closed the platform's delivery door"; fail=1; }
# And a gift list's link, from supabase-shopping.sql (build 90: on its list too).
echo "select case when has_function_privilege('anon', 'public.gift_list_get(text)', 'execute')
              and has_function_privilege('anon', 'public.reviews_open_to_all()', 'execute')
              then 'open' else 'CLOSED' end;" \
  | as "psql -X -q -t -d $DB -f -" | grep -q open \
  && echo "   the hardening, run after it, leaves a gift list's link and the review rule open to visitors" \
  || { echo "   the hardening, run after supabase-shopping.sql, closed a gift list's link"; fail=1; }
# And an order's tracking history behind its private link, from
# supabase-tracking.sql (build 103: on its list too). Asked here, straight
# after the hardening, before the file runs again and grants it once more.
echo "select case when has_function_privilege('anon', 'public.order_tracking_link(text, text)', 'execute')
              and not has_function_privilege('anon', 'public.order_tracking_mine(uuid[])', 'execute')
              and not has_function_privilege('anon', 'public.order_tracking_admin(uuid, text, text, timestamptz, integer, text, text, text, uuid, text)', 'execute')
              then 'open' else 'CLOSED' end;" \
  | as "psql -X -q -t -d $DB -f -" | grep -q open \
  && echo "   the hardening, run after it, leaves an order's tracking history open to its private link, and only that" \
  || { echo "   the hardening, run after supabase-tracking.sql, changed who may reach the private link's tracking history"; fail=1; }
# And a customer's four doors for their order messages, from
# supabase-tracking-messages.sql (build 104): somebody signed in keeps them
# (the hardening closes only what a visitor may call), and the server's
# own door stays the server's. Asked straight after the hardening.
echo "select case when (select bool_and(has_function_privilege('authenticated', p, 'execute')
                                     and not has_function_privilege('anon', p, 'execute'))
                     from unnest(array['public.order_updates_mine(text)', 'public.order_updates_emails(text)',
                                       'public.order_updates_device_on(text, text, text, text)',
                                       'public.order_updates_device_off(text, boolean)']) p)
              and not has_function_privilege('authenticated', 'public.order_message_claim(uuid, text, text, integer)', 'execute')
              and not has_function_privilege('anon', 'public.order_message_claim(uuid, text, text, integer)', 'execute')
              and has_function_privilege('service_role', 'public.order_message_claim(uuid, text, text, integer)', 'execute')
              then 'open' else 'CLOSED' end;" \
  | as "psql -X -q -t -d $DB -f -" | grep -q open \
  && echo "   the hardening, run after it, leaves a customer's four doors for order messages to the customer, and the server's to the server" \
  || { echo "   the hardening, run after supabase-tracking-messages.sql, changed who may reach the order messages' doors"; fail=1; }
# supabase-test-orders.sql's own check row (build 85) says OK.
out85=$(run "$here/supabase-test-orders.sql") || fail=1
echo "$out85" | grep -q "OK · a test payment is never rung up" \
  && echo "   supabase-test-orders.sql says: OK · a test payment is never rung up" \
  || { echo "   supabase-test-orders.sql does not say OK"; echo "$out85" | tail -4 | sed 's/^/           /'; fail=1; }
# And after it, that the hardening kept its four doors open (build 83).
echo "$out" | grep -q "Telling a customer you have replied.*OK · the chat window can offer it" \
  && echo "   the report: telling a customer you have replied, OK · the chat window can offer it" \
  || { echo "   the report does not say the customer reply notification is OK"; echo "$out" | grep "Telling a customer" | sed 's/^/           /'; fail=1; }
# And that a test payment is never rung up (build 85).
echo "$out" | grep -q "A test payment is never rung up.*OK · a test payment is never rung up" \
  && echo "   the report: a test payment is never rung up, OK" \
  || { echo "   the report does not say a test payment is never rung up"; echo "$out" | grep "A test payment" | sed 's/^/           /'; fail=1; }
# supabase-customer-requests.sql's own check row (build 87) says OK, and the
# report says the platform can reach the requests with its key.
out87=$(run "$here/supabase-customer-requests.sql") || fail=1
echo "$out87" | grep -q "OK · customers can ask, the shop decides" \
  && echo "   supabase-customer-requests.sql says: OK · customers can ask, the shop decides" \
  || { echo "   supabase-customer-requests.sql does not say OK"; echo "$out87" | tail -4 | sed 's/^/           /'; fail=1; }
echo "$out" | grep -q "Customer requests.*OK · the platform's till can reach it with its own key" \
  && echo "   the report: customer requests, OK · the platform's till can reach it" \
  || { echo "   the report does not say customer requests are OK"; echo "$out" | grep "Customer requests" | sed 's/^/           /'; fail=1; }

# supabase-lenco.sql's own check row (build 88) says OK, after the hardening ran again.
out88=$(run "$here/supabase-lenco.sql") || fail=1
echo "$out88" | grep -q "OK · Lenco payments can be recorded" \
  && echo "   supabase-lenco.sql says: OK · Lenco payments can be recorded" \
  || { echo "   supabase-lenco.sql does not say OK"; echo "$out88" | tail -4 | sed 's/^/           /'; fail=1; }
echo "$out88" | grep -q "OK · an order is paid once" \
  && echo "   supabase-lenco.sql says: OK · an order is paid once" \
  || { echo "   supabase-lenco.sql does not say an order is paid once"; fail=1; }
# Online refunds run again after it keep the build 88 rule (no_refund_api).
run "$here/supabase-online-refund.sql" >/dev/null || fail=1
echo "select case when pg_get_functiondef('public.refund_state_of(uuid)'::regprocedure) like '%no_refund_api%' then 'kept' else 'LOST' end;" \
  | as "psql -X -q -t -d $DB -f -" | grep -q kept \
  && echo "   supabase-online-refund.sql run again keeps the build 88 refund rule" \
  || { echo "   supabase-online-refund.sql run again lost the build 88 refund rule"; fail=1; }

# supabase-delivery.sql's own check row (build 89) says OK; and the two files
# that hand an order out, run again after it, keep its delivery details.
out89=$(run "$here/supabase-delivery.sql") || fail=1
echo "$out89" | grep -q "OK · delivery details can be recorded" \
  && echo "   supabase-delivery.sql says: OK · delivery details can be recorded" \
  || { echo "   supabase-delivery.sql does not say OK"; echo "$out89" | tail -4 | sed 's/^/           /'; fail=1; }
run "$here/supabase-order-progress.sql" >/dev/null || fail=1
run "$here/supabase-test-orders.sql" >/dev/null || fail=1
echo "select case when pg_get_functiondef('public.pos_order_out(uuid,boolean)'::regprocedure) like '%ship_tracking_url%'
              and pg_get_functiondef('public.order_progress_out(uuid)'::regprocedure) like '%ship_tracking_url%'
              then 'kept' else 'LOST' end;" \
  | as "psql -X -q -t -d $DB -f -" | grep -q kept \
  && echo "   supabase-order-progress.sql and supabase-test-orders.sql run again keep the build 89 delivery details" \
  || { echo "   an older file run again lost the build 89 delivery details"; fail=1; }

# supabase-shopping.sql's own check row (build 90) says OK, after the hardening ran again.
out90=$(run "$here/supabase-shopping.sql") || fail=1
echo "$out90" | grep -q "OK · shopping can be recorded" \
  && echo "   supabase-shopping.sql says: OK · shopping can be recorded" \
  || { echo "   supabase-shopping.sql does not say OK"; echo "$out90" | tail -4 | sed 's/^/           /'; fail=1; }

# supabase-risk.sql's own check row (build 91) says OK after the hardening ran
# again; the hardening keeps Fraud & Risk among the rights that need
# two-factor, and leaves none of the check's functions open to visitors.
out91=$(run "$here/supabase-risk.sql") || fail=1
echo "$out91" | grep -q "OK · the fraud check can record" && echo "$out91" | grep -q "OK · the record is sealed" \
  && echo "   supabase-risk.sql says: OK · the fraud check can record, OK · the record is sealed" \
  || { echo "   supabase-risk.sql does not say OK"; echo "$out91" | tail -4 | sed 's/^/           /'; fail=1; }
run "$here/supabase-hardening.sql" >/dev/null || fail=1
echo "select case when pg_get_functiondef('public.two_factor_required()'::regprocedure) like '%''risk''%'
              and not has_function_privilege('anon', 'public.risk_decide(uuid, text, text)', 'execute')
              and not has_function_privilege('anon', 'public.risk_summary(integer)', 'execute')
              and not has_function_privilege('anon', 'public.audit_verify(integer)', 'execute')
              and not has_function_privilege('anon', 'public.risk_facts(jsonb)', 'execute')
              and has_function_privilege('authenticated', 'public.risk_decide(uuid, text, text)', 'execute')
              and (select count(*) from pg_trigger where tgname like 'zz_audit_%') >= 7
              then 'kept' else 'LOST' end;" \
  | as "psql -X -q -t -d $DB -f -" | grep -q kept \
  && echo "   the hardening, run after it, keeps Fraud & Risk needing two-factor, the record's triggers, and the check closed to visitors" \
  || { echo "   the hardening, run after supabase-risk.sql, lost part of the fraud check"; fail=1; }

# supabase-backup.sql's own check row (build 92) says OK.
out92=$(run "$here/supabase-backup.sql") || fail=1
echo "$out92" | grep -q "OK · backups can be recorded" \
  && echo "   supabase-backup.sql says: OK · backups can be recorded" \
  || { echo "   supabase-backup.sql does not say OK"; echo "$out92" | tail -4 | sed 's/^/           /'; fail=1; }

# supabase-accounts.sql's own check row (build 93) says OK, after the
# hardening ran again; and the hardening, run after it, keeps its rules.
out93=$(run "$here/supabase-accounts.sql") || fail=1
echo "$out93" | grep -q "OK · staff sign-ins are watched" \
  && echo "$out93" | grep -q "OK · one press takes anybody off the list" \
  && echo "   supabase-accounts.sql says: OK · staff sign-ins are watched, OK · one press takes anybody off the list" \
  || { echo "   supabase-accounts.sql does not say OK"; echo "$out93" | tail -4 | sed 's/^/           /'; fail=1; }
run "$here/supabase-hardening.sql" >/dev/null || { echo "   FAILED: the hardening after supabase-accounts.sql"; fail=1; }
echo "select case when pg_get_functiondef('public.is_admin()'::regprocedure) like '%staff_session_ok%'
              and pg_get_functiondef('public.mfa_ok()'::regprocedure) like '%two_factor_all%'
              and pg_get_functiondef('public.admin_gate()'::regprocedure) like '%signedOut%'
              then 'kept' else 'LOST' end;" \
  | as "psql -X -q -t -d $DB -f -" | grep -q kept \
  && echo "   the hardening, run after it, keeps sign out everywhere and two-factor for everybody" \
  || { echo "   the hardening, run after supabase-accounts.sql, lost its rules"; fail=1; }
# The two copies of those rules (the hardening's and supabase-accounts.sql's)
# must be the same, word for word; and the database is left as the shop's
# will be, with supabase-accounts.sql run last, for the checks below.
defs="select md5(string_agg(pg_get_functiondef(p.oid), '' order by p.proname)) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname in ('two_factor_all', 'staff_session_ok', 'mfa_ok', 'is_admin', 'is_shop_owner', 'admin_gate');"
byHardening=$(echo "$defs" | as "psql -X -q -t -A -d $DB -f -")
run "$here/supabase-accounts.sql" >/dev/null || { echo "   FAILED: supabase-accounts.sql after the hardening"; fail=1; }
byAccounts=$(echo "$defs" | as "psql -X -q -t -A -d $DB -f -")
[ -n "$byHardening" ] && [ "$byHardening" = "$byAccounts" ] \
  && echo "   the hardening's copies of those rules are word for word supabase-accounts.sql's" \
  || { echo "   the hardening's copies of the sign-in rules differ from supabase-accounts.sql's"; fail=1; }

# supabase-limits.sql's own check row (build 94) says OK. The hardening and
# the three older files whose rules it narrows, run again after it, keep
# every rule it made; then it runs last, as the shop's will have.
out94=$(run "$here/supabase-limits.sql") || fail=1
echo "$out94" | grep -q "OK · every open door has a limit" \
  && echo "$out94" | grep -q "OK · the security policy's reports are kept" \
  && echo "$out94" | grep -q "OK · what the privacy proof found is closed" \
  && echo "   supabase-limits.sql says: OK · every open door has a limit, OK · the security policy's reports are kept, OK · what the privacy proof found is closed" \
  || { echo "   supabase-limits.sql does not say OK"; echo "$out94" | tail -4 | sed 's/^/           /'; fail=1; }
for f in supabase-hardening.sql supabase-online-refund.sql supabase-payment-history.sql supabase-shopping.sql; do
  run "$here/$f" >/dev/null || { echo "   FAILED: $f after supabase-limits.sql"; fail=1; }
done
echo "select case when pg_get_functiondef('public.site_beat(text,text)'::regprocedure) like '%site_beat_new%'
              and exists (select 1 from pg_trigger where tgname = 'site_events_conn_t')
              and (select count(*) from pg_policy where polname in ('refunds_admin_read', 'payment_events_admin_read')
                     and pg_get_expr(polqual, polrelid) like '%may(''orders''%') = 2
              and (select count(*) from pg_policy where polname in ('pq_admin', 'cs_owner', 'cu_read')
                     and polroles = array['authenticated'::regrole::oid]) = 3
              and (select count(*) from pg_policy where polname in ('chc_delete_tick', 'chm_delete_tick', 'cn_delete_tick')) = 3
              and (select count(*) from pg_trigger where tgname in ('activity_log_who_t', 'chat_msg_a0_who_t', 'chat_note_a0_who_t')) = 3
              and not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                               where n.nspname = 'public' and c.relkind = 'r'
                                 and has_table_privilege('authenticated', c.oid, 'truncate'))
              then 'kept' else 'LOST' end;" \
  | as "psql -X -q -t -d $DB -f -" | grep -q kept \
  && echo "   the hardening and the older files, run after it, keep every rule it made" \
  || { echo "   a file run after supabase-limits.sql undid one of its rules"; fail=1; }
run "$here/supabase-limits.sql" >/dev/null || { echo "   FAILED: supabase-limits.sql, run last"; fail=1; }

# supabase-monitor.sql's own check row (build 95) says OK, after the
# hardening and supabase-limits.sql have both run again over it.
out95=$(run "$here/supabase-monitor.sql") || fail=1
echo "$out95" | grep -q "OK · the jobs and the alerts can be recorded" \
  && echo "   supabase-monitor.sql says: OK · the jobs and the alerts can be recorded" \
  || { echo "   supabase-monitor.sql does not say OK"; echo "$out95" | tail -4 | sed 's/^/           /'; fail=1; }

# supabase-agreement.sql's own check row (build 97) says OK, after the
# hardening and supabase-limits.sql have both run again over it.
out97=$(run "$here/supabase-agreement.sql") || fail=1
echo "$out97" | grep -q "OK · the checkout agreement and the welcome email can be recorded" \
  && echo "   supabase-agreement.sql says: OK · the checkout agreement and the welcome email can be recorded" \
  || { echo "   supabase-agreement.sql does not say OK"; echo "$out97" | tail -4 | sed 's/^/           /'; fail=1; }

# supabase-tracking.sql's own check row (build 103) says OK, after the
# hardening (three times since step 3), supabase-limits.sql and the files
# after them have run again over it; and, run again itself, it leaves the
# private link's history open to visitors, and nothing else of it (that
# the hardening leaves it so is asked in step 3, straight after it ran).
out103=$(run "$here/supabase-tracking.sql") || fail=1
echo "$out103" | grep -q "OK · an order's tracking history can be recorded" \
  && echo "$out103" | grep -q "OK · kept as written" \
  && echo "   supabase-tracking.sql says: OK · an order's tracking history can be recorded, OK · kept as written" \
  || { echo "   supabase-tracking.sql does not say OK"; echo "$out103" | tail -4 | sed 's/^/           /'; fail=1; }
echo "select case when has_function_privilege('anon', 'public.order_tracking_link(text, text)', 'execute')
              and not has_function_privilege('anon', 'public.order_tracking_mine(uuid[])', 'execute')
              and not has_function_privilege('anon', 'public.order_tracking_admin(uuid, text, text, timestamptz, integer, text, text, text, uuid, text)', 'execute')
              and not has_table_privilege('anon', 'public.order_tracking', 'select')
              and not has_table_privilege('authenticated', 'public.order_tracking', 'insert')
              then 'kept' else 'LOST' end;" \
  | as "psql -X -q -t -d $DB -f -" | grep -q kept \
  && echo "   run again, it leaves the private link's history open to visitors, and nothing else of it" \
  || { echo "   supabase-tracking.sql, run again, changed who may reach the tracking history"; fail=1; }

# supabase-tracking-messages.sql's own check row (build 104) says OK, after
# the hardening and everything since have run again over it.
out104=$(run "$here/supabase-tracking-messages.sql") || fail=1
echo "$out104" | grep -q "OK · each step of a delivery can be told, once" \
  && echo "$out104" | grep -q "OK · customers choose their emails and phones" \
  && echo "   supabase-tracking-messages.sql says: OK · each step of a delivery can be told, once, OK · customers choose their emails and phones" \
  || { echo "   supabase-tracking-messages.sql does not say OK"; echo "$out104" | tail -4 | sed 's/^/           /'; fail=1; }

echo "4. Each older file again: each must refuse"
refused=0
for f in $FILES; do
  if out=$(run "$here/$f"); then echo "   RAN, and should not have:  $f"; fail=1
  elif echo "$out" | grep -q "supabase-hardening.sql (build 76 or later) has already been run"; then refused=$((refused + 1))
  else echo "   FAILED for another reason:  $f"; echo "$out" | grep -E 'ERROR' | head -2 | sed 's/^/           /'; fail=1
  fi
done
echo "   $refused of 28 refused, changing nothing"

echo "5. tests/hardening.sql"
out=$(as "psql -X -d $DB -f -" < "$here/tests/hardening.sql" 2>&1)
echo "$out" | grep -E '✗' | sed 's/^/   /'
summary=$(echo "$out" | grep -E 'checks passed|checks FAILED' | tail -1)
echo "   ${summary:-no summary: the test file did not finish}"
echo "$summary" | grep -q 'checks passed' || fail=1

echo "6. tests/after-the-hardening.sql (builds 80, 81 and 83: the platform's till, an order's progress, closing an account, online refunds, telling a customer the shop has replied)"
out=$(as "psql -X -d $DB -f -" < "$here/tests/after-the-hardening.sql" 2>&1)
echo "$out" | grep -E '✗|ERROR' | sed 's/^/   /'
summary=$(echo "$out" | grep -E 'checks passed|checks FAILED' | tail -1)
echo "   ${summary:-no summary: the test file did not finish}"
echo "$summary" | grep -q 'checks passed' || fail=1

# BUILD 92 · The backup, on this whole database: a copy made, checked by
# restoring it, sealed, kept, read back; the first drill; a real restore into
# a new (stand-in) project. Needs Node; connects as postgres over TCP, so the
# check sets a password for this scratch server first.
echo "7. The backup: a copy of this database, checked by restoring it, and the first drill (tests/backup-cycle.js)"
echo "alter user postgres password 'backup-cycle-local';" | as "psql -X -q -d $DB -f -" >/dev/null 2>&1
out=$(BACKUP_TEST_DB="postgresql://postgres:backup-cycle-local@127.0.0.1:5432/$DB" \
      BACKUP_TEST_SCRATCH="postgresql://postgres:backup-cycle-local@127.0.0.1:5432/postgres" \
      node "$here/tests/backup-cycle.js" 2>&1)
echo "$out" | grep -E '✗' | sed 's/^/   /'
summary=$(echo "$out" | grep -E 'checks passed|checks FAILED|skipped' | tail -1)
echo "   ${summary:-no summary: the backup cycle did not finish}"
echo "$summary" | grep -q 'checks passed' || fail=1

# BUILD 94 · The privacy proof: six people, every table, every way, and
# every function a visitor or a customer may call (tests/privacy-proof.sql).
echo "8. The privacy proof (tests/privacy-proof.sql): a visitor, two customers, chat staff, an order clerk and the owner, every table, every way"
out=$(as "psql -X -d $DB -f -" < "$here/tests/privacy-proof.sql" 2>&1)
echo "$out" | grep -E '✗|ERROR' | grep -v 'checks FAILED' | sed 's/^/   /'
summary=$(echo "$out" | grep -E 'checks passed|checks FAILED' | tail -1)
echo "   ${summary:-no summary: the privacy proof did not finish}"
echo "$summary" | grep -q 'checks passed' || fail=1

# BUILD 94 · The limits on the visit record and "here now", the security
# policy's reports and their week, who wrote it, the delete tick and
# emptying a table, working (tests/limits.sql). An error anywhere in it is
# a failure too: a part that stops early would otherwise just have fewer
# checks.
echo "9. The limits, the security policy's reports and the privacy proof's fixes, working (tests/limits.sql)"
out=$(as "psql -X -d $DB -f -" < "$here/tests/limits.sql" 2>&1)
echo "$out" | grep -E '✗|ERROR|got:' | grep -v 'checks FAILED' | sed 's/^/   /'
summary=$(echo "$out" | grep -E 'checks passed|checks FAILED' | tail -1)
echo "   ${summary:-no summary: the limits check did not finish}"
echo "$summary" | grep -q 'checks passed' || fail=1
echo "$out" | grep -q 'ERROR' && fail=1

# BUILD 95 · The jobs' record and the monitor's alerts (tests/monitor.sql):
# who may write and read them, a run noted, alerts opened, raised, sent,
# cleared and kept for their time, the counts and the slowest requests.
echo "10. The jobs' record and the monitor's alerts (tests/monitor.sql)"
# Run once more, now that the privacy proof has written rows into its
# tables: the last check in tests/monitor.sql finds every one still there.
run "$here/supabase-monitor.sql" >/dev/null || { echo "   FAILED: supabase-monitor.sql, run again over recorded rows"; fail=1; }
out=$(as "psql -X -d $DB -f -" < "$here/tests/monitor.sql" 2>&1)
echo "$out" | grep -E '✗|ERROR|got:' | grep -v 'checks FAILED' | sed 's/^/   /'
summary=$(echo "$out" | grep -E 'checks passed|checks FAILED' | tail -1)
echo "   ${summary:-no summary: the monitor check did not finish}"
echo "$summary" | grep -q 'checks passed' || fail=1
echo "$out" | grep -q 'ERROR' && fail=1

# BUILD 97 · The checkout agreement on each order and the welcome email's
# record (tests/agreement.sql): written by the server alone, the agreement
# once and never changed, the shape of both, who reads them, thirty
# welcomes an hour by themselves.
echo "11. The checkout agreement and the welcome email's record (tests/agreement.sql)"
# An agreement kept on Bob's order (as the database's owner), then the file
# run once more over it: the last check in tests/agreement.sql finds it
# still there, and puts the order back as it was.
echo "update public.orders set agreed_at = now(), agreed_click_at = now() - interval '30 seconds', agreed_ip = '198.51.100.97',
        agreed_text = 'Kept before the file was run again.' where ref = 'VB-PPB01';" | as "psql -X -q -d $DB -f -" >/dev/null 2>&1
run "$here/supabase-agreement.sql" >/dev/null || { echo "   FAILED: supabase-agreement.sql, run again over a kept agreement"; fail=1; }
out=$(as "psql -X -d $DB -f -" < "$here/tests/agreement.sql" 2>&1)
echo "$out" | grep -E '✗|ERROR|got:' | grep -v 'checks FAILED' | sed 's/^/   /'
summary=$(echo "$out" | grep -E 'checks passed|checks FAILED' | tail -1)
echo "   ${summary:-no summary: the agreement check did not finish}"
echo "$summary" | grep -q 'checks passed' || fail=1
echo "$out" | grep -q 'ERROR' && fail=1

# supabase-monitor.sql (build 95), supabase-agreement.sql (build 97),
# supabase-tracking.sql (build 103) and supabase-tracking-messages.sql
# (build 104) each refuse the platform's database, a database that is not
# the website's, and a website the hardening has not reached yet; each time
# in its own words, making nothing. And build 104's, a website before
# supabase-tracking.sql.
G="${DB}_guard"
guard() {
  local file="$1" made="$2" name="$3" prep="$4" words="$5" o
  as "dropdb --if-exists $G" >/dev/null 2>&1
  as "createdb $G" >/dev/null 2>&1 || { echo "   could not create $G"; fail=1; return; }
  [ -n "$prep" ] && echo "$prep" | as "psql -X -q -d $G -f -" >/dev/null 2>&1
  if o=$(as "psql -X -q -1 -v ON_ERROR_STOP=1 -d $G -f -" < "$here/$file" 2>&1); then
    echo "   $file RAN on $name, and should not have"; fail=1
  elif echo "$o" | grep -q "$words" && [ "$(echo "$made" | as "psql -X -q -t -A -d $G -f -")" = "0" ]; then
    echo "   $file refuses $name, making nothing"
  else
    echo "   $file on $name: not refused as it should be"; echo "$o" | grep ERROR | head -2 | sed 's/^/           /'; fail=1
  fi
}
MADE95="select count(*) from pg_class where relname in ('job_runs','job_health','monitor_alerts');"
guard supabase-monitor.sql "$MADE95" "the platform's database" "create table public.app_state (id int primary key); create table public.orders (id int); create table public.site_settings (key text);" "the platform's database"
guard supabase-monitor.sql "$MADE95" "a database that is not the website's" "" "not the website's database"
guard supabase-monitor.sql "$MADE95" "a website before supabase-hardening.sql" "create table public.orders (id int); create table public.site_settings (key text);" "Run supabase-hardening.sql first"
MADE97="select count(*) from information_schema.columns where table_schema = 'public' and column_name in ('agreed_at','welcomed_at');"
guard supabase-agreement.sql "$MADE97" "the platform's database" "create table public.app_state (id int primary key); create table public.orders (id int); create table public.site_settings (key text); create table public.subscribers (email text);" "the platform's database"
guard supabase-agreement.sql "$MADE97" "a database that is not the website's" "" "not the website's database"
guard supabase-agreement.sql "$MADE97" "a website before supabase-hardening.sql" "create table public.orders (id int); create table public.site_settings (key text); create table public.subscribers (email text);" "Run supabase-hardening.sql first"
MADE103="select count(*) from pg_class where relname in ('order_tracking');"
guard supabase-tracking.sql "$MADE103" "the platform's database" "create table public.app_state (id int primary key); create table public.orders (id int); create table public.order_items (id int); create table public.site_settings (key text);" "the platform's database"
guard supabase-tracking.sql "$MADE103" "a database that is not the website's" "" "not the website's database"
guard supabase-tracking.sql "$MADE103" "a website before supabase-hardening.sql" "create table public.orders (id int); create table public.order_items (id int); create table public.site_settings (key text);" "Run supabase-hardening.sql first"
MADE104="select count(*) from pg_class where relname in ('order_messages','order_push','order_update_prefs');"
WEB104="create table public.orders (id uuid primary key); create table public.order_items (id int); create table public.site_settings (key text primary key, data jsonb); create table public.site_settings_private (key text primary key, data jsonb, updated_at timestamptz);"
guard supabase-tracking-messages.sql "$MADE104" "the platform's database" "create table public.app_state (id int primary key); $WEB104" "the platform's database"
guard supabase-tracking-messages.sql "$MADE104" "a database that is not the website's" "" "not the website's database"
guard supabase-tracking-messages.sql "$MADE104" "a website before supabase-hardening.sql" "$WEB104" "Run supabase-hardening.sql first"
guard supabase-tracking-messages.sql "$MADE104" "a website before supabase-tracking.sql" "$WEB104 create function public.may(text) returns boolean language sql as 'select false';" "Run supabase-tracking.sql first"
as "dropdb --if-exists $G" >/dev/null 2>&1

# BUILD 98 · What the database has: supabase-status.sql, the read-only report
# of each SQL file, on databases of its own (an empty one, one built a file
# at a time, a copy of this one); this database itself is only copied.
echo "12. What the database has (supabase-status.sql, through tests/status-report.js)"
out=$(STATUS_TEST_DB="postgresql://postgres:backup-cycle-local@127.0.0.1:5432/$DB" node "$here/tests/status-report.js" 2>&1)
echo "$out" | grep -E '✗' | sed 's/^/   /'
summary=$(echo "$out" | grep -E 'checks passed|checks FAILED|skipped' | tail -1)
echo "   ${summary:-no summary: the status report check did not finish}"
echo "$summary" | grep -q 'checks passed' || fail=1

[ $fail -eq 0 ] && echo "ALL GOOD" || echo "SOMETHING FAILED (above)"
exit $fail
