-- Final-review fixes for the client portal.

-- I1. spotify_playlists was readable by every signed-in person. Only the
-- spotify-export Edge Function (service_role, bypasses RLS) and Chris use it.
drop policy if exists "Authenticated users can read spotify_playlists" on public.spotify_playlists;
drop policy if exists "spotify_playlists_admin_all" on public.spotify_playlists;
revoke all on public.spotify_playlists from anon;
revoke all on public.spotify_playlists from authenticated;
grant select, insert, update, delete on public.spotify_playlists to authenticated;
create policy "spotify_playlists_admin_all" on public.spotify_playlists
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- I2. Listing client-audio was open to everyone. Same rule as the delete
-- policy: admin, a member of the wedding, or a wedding that is not switched on.
-- /object/public/ downloads skip RLS on a public bucket, so audio links keep
-- playing. Anonymous uploads (insert ... returning) pass for switched-off
-- weddings because the new row satisfies this rule too.
drop policy if exists "client-audio anon read" on storage.objects;
drop policy if exists "client-audio read"      on storage.objects;
create policy "client-audio read" on storage.objects
  for select to anon, authenticated
  using (
    bucket_id = 'client-audio'
    and (
      public.is_admin()
      or public.is_member(public.audio_object_client_key(name))
      or public.key_is_open(public.audio_object_client_key(name))
    )
  );

-- wedding_status reports portal_on / locked whether or not the wedding is
-- archived. Before, a switched-on wedding archived by the 30-day job read as
-- off, and the brochure fell into legacy mode with refused loads and saves.
-- Membership (is_member) still requires deleted_at is null, so that visitor
-- gets the no-access screen instead.
create or replace function public.wedding_status(p_client_key text)
returns table (portal_on boolean, locked boolean)
language sql stable security definer set search_path = public as $$
  select coalesce(bool_or(portal_on), false), coalesce(bool_or(locked), false)
  from public.clients
  where client_key = p_client_key
$$;
