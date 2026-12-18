-- ===========================================================================
-- Between the two runs of supabase-tracking-messages.sql (website build 104),
-- on the chain tools/sql-tests.sh calls "tracking-messages": the moment the
-- messages began, as the first run wrote it, kept to compare after the
-- second run (it must not move: steps written before it are never told).
-- ===========================================================================
create table if not exists msg_since_first (since text);
delete from msg_since_first;
insert into msg_since_first
select data ->> 'since' from public.site_settings_private where key = 'order-messages';
grant select on msg_since_first to public;
