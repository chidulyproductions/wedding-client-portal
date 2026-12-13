-- 1. Uploaded audio stays with its wedding after a rename or re-date.
--
-- Folder uploads live at "<client_key>/<file>". Renaming a wedding moves its
-- wedding_selections rows to the new key but leaves the files in the old folder,
-- which then named no wedding at all: members lost delete rights and, because
-- key_is_open() is true for a key nobody owns, anyone could list or delete them.
--
-- Now a file's owner is found from every candidate: its folder name and the key
-- of every row whose audio_url points at it. In order:
--   1. a switched-on folder (a path can't be forged, a row can);
--   2. a switched-on wedding with a row pointing at the file, but only when the
--      folder names no wedding at all, i.e. the file was left behind by a
--      rename, or sits at the bucket root. A row can't take a file away from
--      a wedding that still owns the folder;
--   3. the folder name, as before; root-level files fall back to a row.
create or replace function public.audio_object_client_key(p_name text)
returns text language sql stable security definer set search_path = public as $$
  with refs as (
    select ws.client_key as k
    from public.wedding_selections ws
    where ws.audio_url is not null
      and right(ws.audio_url, length(p_name) + 14) = '/client-audio/' || p_name
  ),
  folder as (
    select split_part(p_name, '/', 1) as k
    where position('/' in p_name) > 0
  )
  select coalesce(
    (select k from folder where not public.key_is_open(k)),
    (select k from refs where not public.key_is_open(k)
       and not exists (select 1 from public.clients c, folder f where c.client_key = f.k)
       order by k limit 1),
    (select k from folder),
    (select k from refs order by k limit 1)
  )
$$;

-- 2. Chris's reply and the Serato setup link are written by the admin only.
--
-- These rows were writable by anyone a wedding's rules let in (a member, or
-- anyone with the link of a switched-off wedding), so a couple could plant a
-- fake "reply from Chris". Restrictive policies AND with the permissive ones.
-- Reads are untouched: there is no SELECT restriction, the couple's page shows
-- both rows. service_role (Edge Functions) bypasses RLS; save-selection now
-- accepts custom moment definitions only.
drop policy if exists ws_admin_rows_insert on public.wedding_selections;
drop policy if exists ws_admin_rows_update on public.wedding_selections;
drop policy if exists ws_admin_rows_delete on public.wedding_selections;

create policy ws_admin_rows_insert on public.wedding_selections
  as restrictive for insert to anon, authenticated
  with check (section_id not in ('admin-reply', 'dj-setup-link') or public.is_admin());

create policy ws_admin_rows_update on public.wedding_selections
  as restrictive for update to anon, authenticated
  using (section_id not in ('admin-reply', 'dj-setup-link') or public.is_admin())
  with check (section_id not in ('admin-reply', 'dj-setup-link') or public.is_admin());

create policy ws_admin_rows_delete on public.wedding_selections
  as restrictive for delete to anon, authenticated
  using (section_id not in ('admin-reply', 'dj-setup-link') or public.is_admin());
