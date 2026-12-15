-- Setup Plan: a planner role, floorplans with markers, venue photos.
-- See docs/designs/setup-plan.md.

-- ── 1. Planner role ────────────────────────────────────────────────────────
-- Every existing member is a couple member, so the default changes nothing.
alter table public.client_members add column if not exists role text not null default 'couple';
alter table public.client_members add constraint client_members_role_check check (role in ('couple', 'planner'));

-- is_member / is_member_of_client now mean *couple* member. Every existing
-- policy and function (music, estimates, payments, to-dos, PDFs, audio) calls
-- one of these two, so all of them refuse planners without being touched.
create or replace function public.is_member(p_client_key text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.client_members m
    join public.clients c on c.id = m.client_id
    where c.client_key = p_client_key
      and m.role = 'couple'
      and m.email = public.jwt_email()
      and public.jwt_email() <> ''
      and exists (select 1 from auth.users u
                  where u.id = auth.uid() and u.email_confirmed_at is not null
                    and lower(u.email) = m.email)
      and m.removed_at is null
      and c.portal_on
      and c.stage <> 'closed'
      and c.deleted_at is null)
$$;

create or replace function public.is_member_of_client(p_client_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.client_members m
    join public.clients c on c.id = m.client_id
    where c.id = p_client_id
      and m.role = 'couple'
      and m.email = public.jwt_email()
      and public.jwt_email() <> ''
      and exists (select 1 from auth.users u
                  where u.id = auth.uid() and u.email_confirmed_at is not null
                    and lower(u.email) = m.email)
      and m.removed_at is null
      and c.portal_on
      and c.stage <> 'closed'
      and c.deleted_at is null)
$$;

create or replace function public.is_planner_of_client(p_client_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.client_members m
    join public.clients c on c.id = m.client_id
    where c.id = p_client_id
      and m.role = 'planner'
      and m.email = public.jwt_email()
      and public.jwt_email() <> ''
      and exists (select 1 from auth.users u
                  where u.id = auth.uid() and u.email_confirmed_at is not null
                    and lower(u.email) = m.email)
      and m.removed_at is null
      and c.portal_on
      and c.stage <> 'closed'
      and c.deleted_at is null)
$$;

-- The couple sees Setup once booked; the planner from the start (they often
-- join before the booking is final).
create or replace function public.can_view_setup(p_client_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or public.is_planner_of_client(p_client_id)
      or (public.is_member_of_client(p_client_id)
          and exists (select 1 from public.clients where id = p_client_id and stage = 'booked'))
$$;

create or replace function public.can_edit_setup(p_client_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin() or public.is_planner_of_client(p_client_id)
$$;

-- The return type changes (role is new), so it must be dropped first.
drop function if exists public.my_weddings();
create function public.my_weddings()
returns table (client_id uuid, client_key text, name text, wedding_date date, venue text, locked boolean,
               stage text, chosen_estimate_id uuid, chosen_at timestamptz, chosen_by text, role text)
language sql stable security definer set search_path = public as $$
  -- A planner never sees which package was picked, or by whom.
  select c.id, c.client_key, c.name, c.wedding_date, c.venue, coalesce(c.locked, false), c.stage,
         case when m.role = 'couple' then c.chosen_estimate_id end,
         case when m.role = 'couple' then c.chosen_at end,
         case when m.role = 'couple' then c.chosen_by end,
         m.role
  from public.clients c
  join public.client_members m on m.client_id = c.id
  where m.email = public.jwt_email()
    and public.jwt_email() <> ''
    and exists (select 1 from auth.users u
                where u.id = auth.uid() and u.email_confirmed_at is not null
                  and lower(u.email) = m.email)
    and m.removed_at is null
    and c.portal_on
    and c.stage <> 'closed'
    and c.deleted_at is null
  order by c.wedding_date
$$;

revoke all on function public.is_planner_of_client(uuid), public.can_view_setup(uuid),
  public.can_edit_setup(uuid), public.my_weddings() from public;
grant execute on function public.is_planner_of_client(uuid), public.can_view_setup(uuid),
  public.can_edit_setup(uuid), public.my_weddings() to anon, authenticated;

-- ── 2. Floorplans, markers, venue photos ───────────────────────────────────
-- A file path must sit in its own wedding's folder, so a row can never point
-- a viewer at another wedding's file.
create table public.setup_plans (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references public.clients(id) on delete cascade,
  name       text not null check (length(btrim(name)) between 1 and 60),
  image_path text not null,
  pdf_path   text,
  img_w      int not null check (img_w > 0),
  img_h      int not null check (img_h > 0),
  sort       int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text,
  check (image_path like client_id::text || '/%'),
  check (pdf_path is null or pdf_path like client_id::text || '/%')
);
create index setup_plans_client_idx on public.setup_plans (client_id, sort);
alter table public.setup_plans add constraint setup_plans_id_client_key unique (id, client_id);

create table public.setup_markers (
  id         uuid primary key default gen_random_uuid(),
  plan_id    uuid not null,
  client_id  uuid not null,
  kind       text not null check (kind in ('dj_table', 'speaker', 'sub', 'uplight', 'mic', 'power', 'other')),
  label      text check (label is null or length(label) <= 60),
  x          numeric(6,5) not null check (x between 0 and 1),
  y          numeric(6,5) not null check (y between 0 and 1),
  created_at timestamptz not null default now(),
  -- The wedding is part of the key, so a marker can't claim another wedding's plan.
  foreign key (plan_id, client_id) references public.setup_plans(id, client_id) on delete cascade
);
create index setup_markers_plan_idx on public.setup_markers (plan_id);

create table public.venue_photos (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references public.clients(id) on delete cascade,
  path       text not null check (path like client_id::text || '/%'),
  thumb_path text check (thumb_path is null or thumb_path like client_id::text || '/%'),
  caption    text check (caption is null or length(caption) <= 200),
  source     text check (source is null or source in ('walkthrough', 'planner', 'venue')),
  sort       int not null default 0,
  created_at timestamptz not null default now(),
  added_by   text
);
create index venue_photos_client_idx on public.venue_photos (client_id, sort, created_at);

-- Who is acting, for "Updated by". Set by triggers, so nobody can claim to be
-- someone else, and a row can't be moved to another wedding.
create or replace function public.setup_actor_name(p_client_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select case when public.is_admin() then 'Chris' else
    (select display_name from public.client_members
      where client_id = p_client_id and email = public.jwt_email() and removed_at is null
      limit 1) end
$$;
revoke all on function public.setup_actor_name(uuid) from public, anon, authenticated;

create or replace function public.setup_plans_stamp()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    -- At most 10 floorplans a wedding (each can be a 15 MB PDF plus its picture).
    perform pg_advisory_xact_lock(hashtext('setup_plans:' || new.client_id::text));
    if (select count(*) from public.setup_plans where client_id = new.client_id) >= 10 then
      raise exception 'This wedding already has 10 floorplans. Delete one to add another.';
    end if;
  else
    new.client_id := old.client_id;
    new.created_at := old.created_at;
  end if;
  new.updated_at := clock_timestamp();
  new.updated_by := public.setup_actor_name(new.client_id);
  return new;
end $$;
create trigger setup_plans_stamp before insert or update on public.setup_plans
  for each row execute function public.setup_plans_stamp();

-- A marker change counts as a change to its plan. Security definer, so the
-- stamp lands even though the update below would not pass the caller's RLS
-- (it always would for an editor; this just keeps it independent of that).
create or replace function public.setup_markers_touch_plan()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.setup_plans set updated_at = clock_timestamp()
   where id = coalesce(new.plan_id, old.plan_id);
  return null;
end $$;
create trigger setup_markers_touch_plan after insert or update or delete on public.setup_markers
  for each row execute function public.setup_markers_touch_plan();

-- At most 60 photos a wedding. The lock makes parallel uploads queue for the
-- count (this is a plain table insert, unlike Storage's own rows). An edit
-- (caption, source) keeps who added it, when, and which wedding it is in.
create or replace function public.venue_photos_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtext('venue_photos:' || new.client_id::text));
    if (select count(*) from public.venue_photos where client_id = new.client_id) >= 60 then
      raise exception 'This wedding already has 60 photos. Delete one to add another.';
    end if;
    new.added_by := public.setup_actor_name(new.client_id);
    new.created_at := now();
  else
    new.client_id := old.client_id;
    new.added_by := old.added_by;
    new.created_at := old.created_at;
  end if;
  return new;
end $$;
create trigger venue_photos_guard before insert or update on public.venue_photos
  for each row execute function public.venue_photos_guard();

alter table public.setup_plans   enable row level security;
alter table public.setup_markers enable row level security;
alter table public.venue_photos  enable row level security;

create policy setup_plans_read  on public.setup_plans for select to authenticated using (public.can_view_setup(client_id));
create policy setup_plans_write on public.setup_plans for all to authenticated
  using (public.can_edit_setup(client_id)) with check (public.can_edit_setup(client_id));
create policy setup_markers_read  on public.setup_markers for select to authenticated using (public.can_view_setup(client_id));
create policy setup_markers_write on public.setup_markers for all to authenticated
  using (public.can_edit_setup(client_id)) with check (public.can_edit_setup(client_id));
create policy venue_photos_read  on public.venue_photos for select to authenticated using (public.can_view_setup(client_id));
create policy venue_photos_write on public.venue_photos for all to authenticated
  using (public.can_edit_setup(client_id)) with check (public.can_edit_setup(client_id));

revoke all on public.setup_plans, public.setup_markers, public.venue_photos from anon;
grant select, insert, update, delete on public.setup_plans, public.setup_markers, public.venue_photos to authenticated;

-- ── 3. Files: private bucket, one folder per wedding (client id) ────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('setup-files', 'setup-files', false, 15728640,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- The folder name as a wedding id, or null if it isn't one (the guarded cast
-- from ERRORS.md: never query clients from inside a storage policy).
create or replace function public.object_folder_id(p_name text)
returns uuid language sql immutable as $$
  select case when split_part(p_name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(p_name, '/', 1)::uuid end
$$;
grant execute on function public.object_folder_id(text) to anon, authenticated;

-- Room left for uploads. Setup files share the free plan's 1 GB of storage
-- with client-audio (capped at 475 MB), so this bucket gets 400 MB, and one
-- wedding 100 MB of it. Like audio_upload_room it counts finished uploads
-- only, so a burst of parallel uploads can get a little past it. The admin
-- is exempt. Returns only true/false.
create or replace function public.setup_upload_room(p_client_id uuid)
returns boolean language sql stable security definer set search_path = public, storage as $$
  select public.is_admin() or (
    (select coalesce(sum((metadata->>'size')::bigint), 0)
       from storage.objects where bucket_id = 'setup-files') < 400 * 1048576::bigint
    and
    (select coalesce(sum((metadata->>'size')::bigint), 0)
       from storage.objects
      where bucket_id = 'setup-files' and name like p_client_id::text || '/%') < 100 * 1048576::bigint
  )
$$;
revoke all on function public.setup_upload_room(uuid) from public;
grant execute on function public.setup_upload_room(uuid) to authenticated;

-- Totals for scripts/storage-watch.js: every file, and the ones no row points at.
create or replace function public.setup_files_usage()
returns table (object_count bigint, total_bytes bigint, unreferenced_count bigint, unreferenced_bytes bigint)
language sql stable security definer set search_path = public, storage as $$
  with refs as (
    select image_path as name from public.setup_plans
    union select pdf_path from public.setup_plans where pdf_path is not null
    union select path from public.venue_photos
    union select thumb_path from public.venue_photos where thumb_path is not null
  ), o as (
    select coalesce((so.metadata->>'size')::bigint, 0) as size, (r.name is not null) as referenced
    from storage.objects so
    left join refs r on r.name = so.name
    where so.bucket_id = 'setup-files'
  )
  select count(*), coalesce(sum(size), 0)::bigint,
         count(*) filter (where not referenced),
         coalesce(sum(size) filter (where not referenced), 0)::bigint
  from o
$$;
revoke all on function public.setup_files_usage() from public;
grant execute on function public.setup_files_usage() to anon, authenticated, service_role;

create policy "setup-files read" on storage.objects
  for select to authenticated
  using (bucket_id = 'setup-files' and public.can_view_setup(public.object_folder_id(objects.name)));
create policy "setup-files insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'setup-files' and public.can_edit_setup(public.object_folder_id(objects.name))
              and public.setup_upload_room(public.object_folder_id(objects.name)));
create policy "setup-files update" on storage.objects
  for update to authenticated
  using (bucket_id = 'setup-files' and public.can_edit_setup(public.object_folder_id(objects.name)))
  with check (bucket_id = 'setup-files' and public.can_edit_setup(public.object_folder_id(objects.name)));
create policy "setup-files delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'setup-files' and public.can_edit_setup(public.object_folder_id(objects.name)));
