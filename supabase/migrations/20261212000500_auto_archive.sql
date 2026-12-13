-- Weddings archive themselves 30 days after the wedding date (Chris, 2026-12-12).
-- "Archive" is the same as the admin Archive button: deleted_at is set, the
-- wedding moves under "Show Archived", and Chris can restore it.
--
-- auto_archived_at remembers that the job already archived a wedding once, so a
-- wedding Chris restores is never archived again by the job.

alter table public.clients add column if not exists auto_archived_at timestamptz;

create or replace function public.archive_past_weddings()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  -- Days are counted in Pacific time, where the weddings happen.
  update public.clients
     set deleted_at = now(), auto_archived_at = now()
   where deleted_at is null
     and auto_archived_at is null
     and wedding_date is not null
     and wedding_date < (now() at time zone 'America/Los_Angeles')::date - 30;
  get diagnostics n = row_count;
  return n;
end $$;

-- A restore (archived -> active) is Chris's call to keep the wedding, whoever
-- archived it, so the job must leave it alone from then on.
create or replace function public.clients_mark_restored()
returns trigger language plpgsql as $$
begin
  if old.deleted_at is not null and new.deleted_at is null then
    new.auto_archived_at := coalesce(new.auto_archived_at, now());
  end if;
  return new;
end $$;

drop trigger if exists clients_mark_restored on public.clients;
create trigger clients_mark_restored
  before update of deleted_at on public.clients
  for each row execute function public.clients_mark_restored();

revoke all on function public.archive_past_weddings() from public, anon, authenticated;

create extension if not exists pg_cron;

-- Daily at 10:00 UTC (2-3 am Pacific). Re-running this migration replaces the job.
select cron.unschedule(jobid) from cron.job where jobname = 'archive-past-weddings';
select cron.schedule('archive-past-weddings', '0 10 * * *', 'select public.archive_past_weddings()');
