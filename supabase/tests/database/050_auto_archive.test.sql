begin;
select no_plan();

-- Dates are relative to "today" in Pacific time, which is how the job counts days.
insert into public.clients (id, name, wedding_date, email, deleted_at, auto_archived_at) values
  ('00000000-0000-0000-0000-0000000000d1', 'Old Pair',      (now() at time zone 'America/Los_Angeles')::date - 31, 'o@test.invalid', null, null),
  ('00000000-0000-0000-0000-0000000000d2', 'Edge Pair',     (now() at time zone 'America/Los_Angeles')::date - 30, 'e@test.invalid', null, null),
  ('00000000-0000-0000-0000-0000000000d3', 'Recent Pair',   (now() at time zone 'America/Los_Angeles')::date - 29, 'r@test.invalid', null, null),
  ('00000000-0000-0000-0000-0000000000d4', 'Future Pair',   (now() at time zone 'America/Los_Angeles')::date + 90, 'f@test.invalid', null, null),
  ('00000000-0000-0000-0000-0000000000d6', 'Archived Pair', (now() at time zone 'America/Los_Angeles')::date - 400, 'a@test.invalid', '2026-01-01', null),
  ('00000000-0000-0000-0000-0000000000d7', 'Restored Pair', (now() at time zone 'America/Los_Angeles')::date - 60, 's@test.invalid', null, now() - interval '20 days');

select is(public.archive_past_weddings(), 1, 'one wedding archived');

select isnt((select deleted_at from clients where id = '00000000-0000-0000-0000-0000000000d1'), null, 'more than 30 days past: archived');
select isnt((select auto_archived_at from clients where id = '00000000-0000-0000-0000-0000000000d1'), null, 'marked as auto-archived');
select is((select deleted_at from clients where id = '00000000-0000-0000-0000-0000000000d2'), null, 'exactly 30 days past: not yet');
select is((select deleted_at from clients where id = '00000000-0000-0000-0000-0000000000d3'), null, '29 days past: kept');
select is((select deleted_at from clients where id = '00000000-0000-0000-0000-0000000000d4'), null, 'future wedding kept');
select is((select deleted_at from clients where id = '00000000-0000-0000-0000-0000000000d6'), '2026-01-01'::timestamptz, 'already archived: date untouched');
select is((select deleted_at from clients where id = '00000000-0000-0000-0000-0000000000d7'), null, 'restored by Chris: stays restored');

select is(public.archive_past_weddings(), 0, 'second run archives nothing');

-- A wedding Chris archived by hand and then restored also stays restored.
insert into public.clients (id, name, wedding_date, email) values
  ('00000000-0000-0000-0000-0000000000d8', 'Manual Pair', (now() at time zone 'America/Los_Angeles')::date - 90, 'm@test.invalid');
update clients set deleted_at = now() where id = '00000000-0000-0000-0000-0000000000d8';
update clients set deleted_at = null  where id = '00000000-0000-0000-0000-0000000000d8';
select is(public.archive_past_weddings(), 0, 'hand-archived then restored: not re-archived');
select is((select deleted_at from clients where id = '00000000-0000-0000-0000-0000000000d8'), null, 'hand-restored wedding stays restored');

-- Only the scheduler (postgres) runs it.
select ok(not has_function_privilege('anon', 'public.archive_past_weddings()', 'execute'), 'anon cannot run it');
select ok(not has_function_privilege('authenticated', 'public.archive_past_weddings()', 'execute'), 'signed-in users cannot run it');

select is((select count(*) from cron.job where jobname = 'archive-past-weddings' and command like '%archive_past_weddings%')::int, 1, 'daily job scheduled');

select * from finish();
rollback;
