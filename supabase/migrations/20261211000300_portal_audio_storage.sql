-- Client portal phase 1: client-audio uploads and deletes belong to a wedding.
-- Reads stay public (random object names), so existing audio links keep playing.

create or replace function public.audio_object_client_key(p_name text)
returns text language sql stable security definer set search_path = public as $$
  select case
    when position('/' in p_name) > 0 then split_part(p_name, '/', 1)
    else (select ws.client_key from public.wedding_selections ws
          where right(ws.audio_url, length(p_name) + 1) = '/' || p_name
          limit 1)
  end
$$;
grant execute on function public.audio_object_client_key(text) to anon, authenticated;

-- Policies are permissive and OR together, so the baseline's open anon
-- policies must go or they would keep unrestricted access alive.
drop policy if exists "client-audio anon insert" on storage.objects;
drop policy if exists "client-audio anon delete" on storage.objects;
drop policy if exists "client-audio insert"      on storage.objects;
drop policy if exists "client-audio delete"      on storage.objects;

-- New uploads: exactly "<client_key>/<file>", no deeper paths, no "..".
create policy "client-audio insert" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'client-audio'
    and name ~ '^[a-z0-9-]+/[A-Za-z0-9._-]+$'
    and name !~ '\.\.'
    and (
      public.is_admin()
      or public.is_member(split_part(name, '/', 1))
      or public.key_is_legacy_client(split_part(name, '/', 1))
    )
  );

create policy "client-audio delete" on storage.objects
  for delete to anon, authenticated
  using (
    bucket_id = 'client-audio'
    and (
      public.is_admin()
      or public.is_member(public.audio_object_client_key(name))
      or public.key_is_open(public.audio_object_client_key(name))
    )
  );
-- "client-audio anon read" (select) is unchanged.
