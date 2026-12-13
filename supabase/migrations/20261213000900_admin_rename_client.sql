-- Rename or re-date a wedding in one transaction.
--
-- admin.html used to do this as two requests: move the wedding_selections rows
-- to the new key, then update clients. Between the two, or if the second
-- failed, a switched-on wedding's rows sat under a key no switched-on wedding
-- owned, so key_is_open() let anyone with the (guessable: names + date) new key
-- read and write them. One function call is one transaction: nobody sees a
-- half-done rename, and any error undoes all of it. (A couple with the page
-- open during the rename can still save under the old key afterwards; that is
-- a separate, older gap, see TODOS.md.)
--
-- Also moves spotify_playlists (the export's record of which Spotify playlist
-- belongs to which moment), which the old flow left behind, so the next export
-- after a rename made duplicate playlists.
--
-- Refuses, with a plain message and nothing changed:
--   * a key another wedding already has (they would share rows and access);
--   * a key that already holds song rows. Nobody owns that key yet, so those
--     rows came from an early visit to a new-name link, or were planted; Chris
--     looks at them before anything is merged into a wedding.
-- Stale spotify_playlists records under the new key (left by the old flow,
-- which never moved them) are cleared, so renaming back to an old name works.
create or replace function public.admin_rename_client(
  p_id uuid, p_name text default null, p_date date default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_old text;
  v_new text;
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;

  select client_key into v_old from public.clients where id = p_id for update;
  if not found then
    raise exception 'no such wedding' using errcode = 'P0002';
  end if;

  update public.clients
     set name = coalesce(nullif(btrim(p_name), ''), name),
         wedding_date = coalesce(p_date, wedding_date)
   where id = p_id
  returning client_key into v_new;  -- set by the clients_set_client_key trigger

  if v_new is distinct from v_old then
    -- Two renames onto the same key at once wait for each other here.
    perform pg_advisory_xact_lock(hashtext('admin_rename_client:' || v_new));
    if exists (select 1 from public.clients where client_key = v_new and id <> p_id) then
      raise exception 'Another wedding already uses the key %. Nothing was changed.', v_new;
    end if;
    if exists (select 1 from public.wedding_selections where client_key = v_new) then
      raise exception 'Song rows already exist under % (not from this wedding). Nothing was changed.', v_new;
    end if;
    delete from public.spotify_playlists where client_key = v_new;
    update public.wedding_selections set client_key = v_new where client_key = v_old;
    update public.spotify_playlists  set client_key = v_new where client_key = v_old;
  end if;

  return v_new;
end
$$;

revoke all on function public.admin_rename_client(uuid, text, date) from public, anon;
grant execute on function public.admin_rename_client(uuid, text, date) to authenticated;
