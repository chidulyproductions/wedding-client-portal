-- Client portal phase 2: stages, estimates, money. See docs/designs/client-portal-phase-2.md.

-- ── 1. Stages ───────────────────────────────────────────────────────────────
-- Added with default 'booked' so every existing wedding keeps showing what it
-- shows today; new weddings then start 'quoted'. Keep these two statements in
-- this order: swapped, every live wedding would become 'quoted' and lose its
-- music and to-dos. (pgTAP can't see a backfill; it is checked live after the push.)
alter table public.clients add column if not exists stage text not null default 'booked';
alter table public.clients add constraint clients_stage_check check (stage in ('quoted', 'booked', 'closed'));
alter table public.clients alter column stage set default 'quoted';
alter table public.clients add column if not exists chosen_estimate_id uuid;
alter table public.clients add column if not exists chosen_at timestamptz;
alter table public.clients add column if not exists chosen_by text;
alter table public.clients add column if not exists pick_notified_at timestamptz;

-- Closed weddings: members lose access (nothing is deleted; Chris can reopen).
create or replace function public.is_member(p_client_key text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.client_members m
    join public.clients c on c.id = m.client_id
    where c.client_key = p_client_key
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

-- The return type changes, so it must be dropped first.
drop function if exists public.my_weddings();
create function public.my_weddings()
returns table (client_id uuid, client_key text, name text, wedding_date date, venue text, locked boolean,
               stage text, chosen_estimate_id uuid, chosen_at timestamptz, chosen_by text)
language sql stable security definer set search_path = public as $$
  select c.id, c.client_key, c.name, c.wedding_date, c.venue, coalesce(c.locked, false),
         c.stage, c.chosen_estimate_id, c.chosen_at, c.chosen_by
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
revoke all on function public.my_weddings() from public;
grant execute on function public.my_weddings() to anon, authenticated;

-- ── 2. Estimates and payments ──────────────────────────────────────────────
create table public.estimates (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references public.clients(id) on delete cascade,
  label      text not null check (length(label) between 1 and 80),
  total      numeric(10,2) not null check (total >= 0),
  deposit    numeric(10,2) not null check (deposit >= 0),
  pdf_path   text,
  sort       int not null default 0,
  created_at timestamptz not null default now()
);
create index estimates_client_idx on public.estimates (client_id);

-- The pick must be one of this wedding's own estimates, even when set by hand:
-- the key covers (estimate, wedding). Deleting the estimate clears only the pick.
alter table public.estimates add constraint estimates_id_client_key unique (id, client_id);
alter table public.clients add constraint clients_chosen_estimate_fk
  foreign key (chosen_estimate_id, id) references public.estimates(id, client_id)
  on delete set null (chosen_estimate_id);

create table public.payments (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references public.clients(id) on delete cascade,
  kind       text not null check (kind in ('deposit', 'balance', 'extra')),
  label      text not null check (length(label) between 1 and 80),
  amount     numeric(10,2) check (amount is null or amount >= 0),
  due_date   date,
  wave_url   text check (wave_url is null or wave_url ~ '^https://'),
  paid_on    date,
  note       text check (note is null or length(note) <= 500),
  sort       int not null default 0,
  created_at timestamptz not null default now(),
  -- Only a balance line may leave its amount blank ("work it out").
  check (kind = 'balance' or amount is not null)
);
create index payments_client_idx on public.payments (client_id);
-- One balance line per wedding: the page works the balance out for "the" balance.
create unique index payments_one_balance on public.payments (client_id) where kind = 'balance';

alter table public.estimates enable row level security;
alter table public.payments  enable row level security;

create policy estimates_admin_all on public.estimates
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy estimates_member_read on public.estimates
  for select to authenticated using (public.is_member_of_client(client_id));
create policy payments_admin_all on public.payments
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy payments_member_read on public.payments
  for select to authenticated using (public.is_member_of_client(client_id));

revoke all on public.estimates, public.payments from anon;
grant select, insert, update, delete on public.estimates, public.payments to authenticated;

-- The couple's pick. Only while quoted; Chris can still change it directly.
create or replace function public.choose_estimate(p_estimate_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_client uuid;
  v_stage  text;
  v_name   text;
begin
  select e.client_id, c.stage into v_client, v_stage
    from public.estimates e join public.clients c on c.id = e.client_id
   where e.id = p_estimate_id;
  if v_client is null or not public.is_member_of_client(v_client) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_stage <> 'quoted' then
    raise exception 'Your package is set. Ask Chris if you want to change it.' using errcode = '42501';
  end if;
  -- Choosing the package already chosen changes nothing (and so sends no second email).
  if exists (select 1 from public.clients where id = v_client and chosen_estimate_id = p_estimate_id) then
    return;
  end if;
  select display_name into v_name from public.client_members
   where client_id = v_client and email = public.jwt_email() and removed_at is null
   limit 1;
  update public.clients
     -- clock_timestamp, not now(): a changed pick inside one transaction must
     -- still get a new time, or claim_pick_notice would treat it as already noticed.
     set chosen_estimate_id = p_estimate_id, chosen_at = clock_timestamp(), chosen_by = v_name
   where id = v_client
     and stage = 'quoted';  -- re-checked here, so a pick can't land as Chris books the wedding
end;
$$;

-- notify-pick calls this with the couple's own session. It returns the pick
-- once (and marks it noticed in the same statement), so however often it is
-- called, each pick yields one email.
create or replace function public.claim_pick_notice(p_client_id uuid)
returns table (name text, wedding_date date, label text, total numeric, chosen_by text, chosen_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member_of_client(p_client_id) then
    return;
  end if;
  return query
    with claimed as (
      update public.clients c
         set pick_notified_at = c.chosen_at
       where c.id = p_client_id
         and c.chosen_at is not null
         and c.pick_notified_at is distinct from c.chosen_at
      returning c.name, c.wedding_date, c.chosen_estimate_id, c.chosen_by, c.chosen_at
    )
    select cl.name, cl.wedding_date, e.label, e.total, cl.chosen_by, cl.chosen_at
      from claimed cl join public.estimates e on e.id = cl.chosen_estimate_id;
end;
$$;

revoke all on function public.choose_estimate(uuid), public.claim_pick_notice(uuid) from public, anon;
grant execute on function public.choose_estimate(uuid), public.claim_pick_notice(uuid) to authenticated;

-- ── 3. Estimate PDFs: private bucket, one folder per wedding (client id) ───
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('client-docs', 'client-docs', false, 10485760, array['application/pdf'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- is_member_of_client is called on the folder id directly: a subquery on
-- clients would run under the member's RLS, where clients is admin-only.
-- The CASE guards the cast, so a folder that isn't a uuid is simply refused.
create policy "client-docs read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'client-docs'
    and (
      public.is_admin()
      or public.is_member_of_client(
           case when split_part(objects.name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                then split_part(objects.name, '/', 1)::uuid end)
    )
  );
create policy "client-docs admin insert" on storage.objects
  for insert to authenticated with check (bucket_id = 'client-docs' and public.is_admin());
create policy "client-docs admin update" on storage.objects
  for update to authenticated
  using (bucket_id = 'client-docs' and public.is_admin())
  with check (bucket_id = 'client-docs' and public.is_admin());
create policy "client-docs admin delete" on storage.objects
  for delete to authenticated using (bucket_id = 'client-docs' and public.is_admin());
