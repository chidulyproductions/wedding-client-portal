-- One-time OAuth `state` for the Spotify connect flow.
-- spotify-auth (admin-only) asks for a state; spotify-callback uses it up.
-- A state works once, for ten minutes, so a leaked consent link can't be
-- replayed. Replaces the HMAC-signed state, which was signed with the
-- service-role key and could be reused until it expired.
create table if not exists public.spotify_oauth_states (
  state      text primary key,
  expires_at timestamptz not null
);
alter table public.spotify_oauth_states enable row level security;
-- No policies: only the service role (which skips RLS) touches it, through
-- the two functions below (security invoker, so they run with its rights).
revoke all on table public.spotify_oauth_states from anon, authenticated;
grant select, insert, delete on table public.spotify_oauth_states to service_role;

create or replace function public.new_spotify_oauth_state()
returns text
language plpgsql volatile security invoker set search_path = public as $$
declare
  v_state text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  delete from public.spotify_oauth_states where expires_at <= now();
  insert into public.spotify_oauth_states (state, expires_at)
    values (v_state, now() + interval '10 minutes');
  return v_state;
end;
$$;

-- True once for a live state; it is deleted in the same statement, so two
-- callbacks racing with the same state can't both succeed.
create or replace function public.consume_spotify_oauth_state(p_state text)
returns boolean
language sql volatile security invoker set search_path = public as $$
  with used as (
    delete from public.spotify_oauth_states
    where state = p_state and expires_at > now()
    returning 1
  )
  select exists (select 1 from used)
$$;

revoke all on function public.new_spotify_oauth_state() from public, anon, authenticated;
revoke all on function public.consume_spotify_oauth_state(text) from public, anon, authenticated;
grant execute on function public.new_spotify_oauth_state() to service_role;
grant execute on function public.consume_spotify_oauth_state(text) to service_role;
