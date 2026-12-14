-- 1. Drop the notify_dj trigger. It called pg_net.http_post with a text body;
--    pg_net's function lives in schema `net` and takes jsonb, so every call
--    failed silently and Chris never got these emails. He doesn't want them.
drop trigger if exists notify_dj_trigger on public.wedding_selections;
drop function if exists public.notify_dj_on_selection_change();

-- 2. Upload limits for client-audio (Chris's call, 2026-12-14).
--    The public key can upload to any switched-off wedding's folder, so
--    without a cap one open link could fill the free-tier storage.
--    A new upload is refused once its wedding's folder holds 150 MB or the
--    whole bucket holds 475 MB, counting what is already stored, so one more
--    file (25 MB max) can pass the line: 475 + 25 = 500 MB, the budget.
--    The admin is never limited.
--    Limit: Storage tests this policy with a dry-run insert that has no size,
--    then writes the real row as a superuser after the upload, so the policy
--    only sees finished uploads. Uploads fired at the same moment all pass
--    (eight parallel 3 MB uploads took a 147 MB folder to 171 MB in local
--    testing; an advisory lock didn't help). The daily storage-watch run is
--    the backstop for that kind of deliberate abuse.
--    The brochure calls this before uploading to show a plain message; the
--    insert policy below calls it again, which is the real guard.
create or replace function public.audio_upload_room(p_key text)
returns boolean language sql stable security definer set search_path = public, storage as $$
  select public.is_admin() or (
    (select coalesce(sum((metadata->>'size')::bigint), 0)
       from storage.objects
      where bucket_id = 'client-audio') < 475 * 1048576::bigint
    and
    (select coalesce(sum((metadata->>'size')::bigint), 0)
       from storage.objects
      where bucket_id = 'client-audio'
        and split_part(name, '/', 1) = p_key) < 150 * 1048576::bigint
  )
$$;
-- Returns only true/false, never sizes or file names.
revoke all on function public.audio_upload_room(text) from public;
grant execute on function public.audio_upload_room(text) to anon, authenticated;

-- Same policy as 20261213001000, plus the room check for everyone but the admin.
drop policy if exists "client-audio insert" on storage.objects;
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
        and public.audio_upload_room(split_part(name, '/', 1))
      )
    )
  );
