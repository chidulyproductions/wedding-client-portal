-- Batch of small database fixes (2026-12-13), from TODOS.md.

-- ── 1. Lock: which rows count, and enforced in the database ──────────────────
-- A wedding's lock comes from its active row. Archived rows with the same key
-- only count when there is no active row (a past wedding stays locked).
-- Before, any archived duplicate's lock leaked into the active wedding.
create or replace function public.key_is_locked(p_client_key text)
returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    bool_or(locked) filter (where deleted_at is null),
    bool_or(locked),
    false)
  from public.clients
  where client_key = p_client_key
$$;
revoke all on function public.key_is_locked(text) from public;
grant execute on function public.key_is_locked(text) to anon, authenticated, service_role;

create or replace function public.wedding_status(p_client_key text)
returns table (portal_on boolean, locked boolean)
language sql stable security definer set search_path = public as $$
  select coalesce(bool_or(portal_on), false), public.key_is_locked(p_client_key)
  from public.clients
  where client_key = p_client_key
$$;

-- The lock used to be enforced only by the page's overlay. A locked wedding's
-- rows are now read-only to everyone but the admin.
drop policy if exists ws_locked_insert on public.wedding_selections;
drop policy if exists ws_locked_update on public.wedding_selections;
drop policy if exists ws_locked_delete on public.wedding_selections;
create policy ws_locked_insert on public.wedding_selections as restrictive
  for insert to anon, authenticated
  with check (not public.key_is_locked(client_key) or public.is_admin());
create policy ws_locked_update on public.wedding_selections as restrictive
  for update to anon, authenticated
  using (not public.key_is_locked(client_key) or public.is_admin())
  with check (not public.key_is_locked(client_key) or public.is_admin());
create policy ws_locked_delete on public.wedding_selections as restrictive
  for delete to anon, authenticated
  using (not public.key_is_locked(client_key) or public.is_admin());

-- ── 2. A rename moves rows without "changing" them ───────────────────────────
-- admin_rename_client only rewrites client_key. Before, every moved row queued
-- a notify-dj request and was relabelled entered_by = 'admin'. An update that
-- changes nothing but client_key now returns early from both triggers.
create or replace function public.wedding_selections_set_entered_by_fn()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
begin
  if TG_OP = 'UPDATE' and (to_jsonb(NEW) - 'client_key') = (to_jsonb(OLD) - 'client_key') then
    return NEW;   -- a rename's key move: keep who entered it
  end if;
  v_role := coalesce(auth.role(), '');
  if v_role = 'authenticated' then
    if public.is_admin() then
      NEW.entered_by := 'admin';
    else
      NEW.entered_by := 'client';
    end if;
  elsif v_role = 'anon' then
    NEW.entered_by := 'client';
  elsif v_role = 'service_role' then
    NEW.entered_by := 'system';
  end if;
  -- else: direct psql / unknown role: leave the caller-supplied value as-is.
  return NEW;
end;
$$;

create or replace function public.notify_dj_on_selection_change()
returns trigger
language plpgsql security definer
as $$
declare
  _url      constant text := 'https://lfnlftxqdelcrmbceiob.supabase.co/functions/v1/notify-dj';
  -- anon key (public, safe to commit)
  _key      constant text := 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxmbmxmdHhxZGVsY3JtYmNlaW9iIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzI5Mzg5NDIsImV4cCI6MjA4ODUxNDk0Mn0._-XQuBtlKW0B87QDR6kF1wYU_0FQLjRnTPMJ7xIp59s';
  _payload  text;
begin
  if TG_OP = 'UPDATE' and (to_jsonb(NEW) - 'client_key') = (to_jsonb(OLD) - 'client_key') then
    return NEW;   -- a rename's key move is not a change of song
  end if;

  _payload := jsonb_build_object(
    'client_key',      NEW.client_key,
    'section_id',      NEW.section_id,
    'old_song_title',  OLD.song_title,
    'old_artist',      OLD.artist,
    'old_spotify_url', OLD.spotify_url,
    'old_audio_url',   OLD.audio_url,
    'new_song_title',  NEW.song_title,
    'new_artist',      NEW.artist,
    'new_spotify_url', NEW.spotify_url,
    'new_audio_url',   NEW.audio_url
  )::text;

  begin
    perform pg_net.http_post(
      url     := _url,
      body    := _payload,
      headers := jsonb_build_object(
        'Content-Type',  'application/json',
        'Authorization', 'Bearer ' || _key
      )
    );
  exception when others then
    raise warning 'notify_dj_on_selection_change: pg_net call failed: %', sqlerrm;
  end;

  return NEW;
end;
$$;

-- ── 3. Storage usage the daily watcher can trust ─────────────────────────────
-- The watcher runs with the public key, which can't list switched-on weddings'
-- folders, so it under-reported. This returns totals only (no file names), so
-- it is safe to expose.
create or replace function public.client_audio_usage()
returns table (object_count bigint, total_bytes bigint, unreferenced_count bigint, unreferenced_bytes bigint)
language sql stable security definer set search_path = public, storage as $$
  -- One pass over each table (a hash join on the object name), so the cost
  -- grows with objects + rows, not objects x rows.
  with refs as (
    select distinct substring(audio_url from '/client-audio/([^?]+)') as name
    from public.wedding_selections
    where audio_url like '%/client-audio/%'
  ), o as (
    select coalesce((so.metadata->>'size')::bigint, 0) as size,
           (r.name is not null) as referenced
    from storage.objects so
    left join refs r on r.name = so.name
    where so.bucket_id = 'client-audio'
  )
  select count(*),
         coalesce(sum(size), 0)::bigint,
         count(*) filter (where not referenced),
         coalesce(sum(size) filter (where not referenced), 0)::bigint
  from o
$$;
revoke all on function public.client_audio_usage() from public;
grant execute on function public.client_audio_usage() to anon, authenticated, service_role;

-- ── 4. The lock covers uploaded audio too ────────────────────────────────────
-- Same policies as 20261211000300, plus: a locked wedding's folder takes no
-- uploads or deletes except from the admin.
drop policy if exists "client-audio insert" on storage.objects;
drop policy if exists "client-audio delete" on storage.objects;

create policy "client-audio insert" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'client-audio'
    and name ~ '^[a-z0-9-]+/[A-Za-z0-9._-]+$'
    and name !~ '\.\.'
    and (
      public.is_admin()
      or (
        not public.key_is_locked(split_part(name, '/', 1))
        and (
          public.is_member(split_part(name, '/', 1))
          or public.key_is_legacy_client(split_part(name, '/', 1))
        )
      )
    )
  );

create policy "client-audio delete" on storage.objects
  for delete to anon, authenticated
  using (
    bucket_id = 'client-audio'
    and (
      public.is_admin()
      or (
        not public.key_is_locked(public.audio_object_client_key(name))
        and (
          public.is_member(public.audio_object_client_key(name))
          or public.key_is_open(public.audio_object_client_key(name))
        )
      )
    )
  );
