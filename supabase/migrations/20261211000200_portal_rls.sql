-- Client portal phase 1: row-level security.
-- Replaces every existing policy on these tables. Before this migration any
-- signed-in account could write clients, and wedding_selections had RLS off.

-- Refuse to lock the admin out: on a database with clients, Chris's admins
-- row must exist before these rules switch on. (An empty local database skips this.)
do $$
begin
  if exists (select 1 from public.clients) and not exists (select 1 from public.admins) then
    raise exception 'Add the admin row to public.admins before applying portal RLS';
  end if;
end $$;

do $$
declare p record;
begin
  for p in
    select tablename, policyname from pg_policies
    where schemaname = 'public' and tablename in ('clients', 'client_members', 'wedding_selections')
  loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

alter table public.clients            enable row level security;
alter table public.client_members     enable row level security;
alter table public.wedding_selections enable row level security;

-- clients: admin only. Couples read their wedding through my_weddings();
-- the brochure reads on/off and locked through wedding_status().
create policy clients_admin_all on public.clients
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy client_members_admin_all on public.client_members
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- wedding_selections
create policy ws_admin_all on public.wedding_selections
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy ws_member_all on public.wedding_selections
  for all to authenticated
  using (public.is_member(client_key)) with check (public.is_member(client_key));

-- Legacy: weddings not yet switched on behave exactly as before, for anyone.
-- "authenticated" is included because old magic-link emails leave a session
-- in the browser of people who are not members of anything.
create policy ws_legacy_all on public.wedding_selections
  for all to anon, authenticated
  using (public.key_is_open(client_key)) with check (public.key_is_open(client_key));

-- client_key must always come from name + date. The Task 1 trigger fired only on
-- "update of name, wedding_date", so an update setting client_key alone stuck.
drop trigger if exists clients_set_client_key on public.clients;
create trigger clients_set_client_key
  before insert or update on public.clients
  for each row execute function public.clients_set_client_key();

-- Spotify tokens: no RLS and GRANT ALL to anon meant the public anon key could read
-- stored tokens. Only service-role Edge Functions use this table (service_role
-- bypasses RLS), so no policies. Idempotent: also run by hand on production.
alter table public.spotify_tokens enable row level security;
revoke all on public.spotify_tokens from anon, authenticated;
