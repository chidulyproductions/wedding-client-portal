-- Client portal phase 1: who is the admin, who belongs to which wedding.
-- Design: docs/designs/client-portal.md

-- Admin list. RLS on with no policies: read only by security-definer functions.
create table if not exists public.admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;

-- The brochure derives the key in JS:
--   (name + '-' + date).toLowerCase().replace(/[^a-z0-9-]/g, '-')
-- Stored here so security rules can join wedding_selections to a wedding.
-- JS regexes without the u flag work on UTF-16 code units, so a character outside
-- the Basic Multilingual Plane (emoji, some CJK) is two units and becomes TWO dashes.
-- Replace those with '--' first. An empty name falls back to 'default' like
-- `params.get('name') || 'default'` (whitespace-only names do not).
create or replace function public.derive_client_key(p_name text, p_date date)
returns text language sql immutable as $$
  select regexp_replace(
    regexp_replace(
      lower(coalesce(nullif(p_name, ''), 'default') || '-' || coalesce(to_char(p_date, 'YYYY-MM-DD'), 'nodate')),
      '[\U00010000-\U0010FFFF]', '--', 'g'),
    '[^a-z0-9-]', '-', 'g')
$$;

alter table public.clients add column if not exists client_key text;
alter table public.clients add column if not exists portal_on  boolean not null default false;
alter table public.clients add column if not exists venue      text;

create or replace function public.clients_set_client_key()
returns trigger language plpgsql as $$
begin
  new.client_key := public.derive_client_key(new.name, new.wedding_date);
  return new;
end $$;

drop trigger if exists clients_set_client_key on public.clients;
create trigger clients_set_client_key
  before insert or update of name, wedding_date on public.clients
  for each row execute function public.clients_set_client_key();

update public.clients set client_key = public.derive_client_key(name, wedding_date);
create index if not exists clients_client_key_idx on public.clients (client_key);

-- One row per person allowed into a wedding. Membership is by verified email
-- (magic-link sign-in proves the address), so no user id is stored.
create table if not exists public.client_members (
  id           uuid primary key default gen_random_uuid(),
  client_id    uuid not null references public.clients(id) on delete cascade,
  email        text not null check (email = lower(btrim(email)) and position('@' in email) > 1),
  display_name text not null check (length(btrim(display_name)) between 1 and 80),
  invited_at   timestamptz,
  removed_at   timestamptz,
  created_at   timestamptz not null default now()
);
create unique index if not exists client_members_one_active
  on public.client_members (client_id, email) where removed_at is null;
create index if not exists client_members_email_idx on public.client_members (email);
alter table public.client_members enable row level security;

-- Membership functions also require auth.users.email_confirmed_at: signup is open and
-- the JWT email claim alone is not proof of owning the address.
create or replace function public.jwt_email()
returns text language sql stable as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid())
$$;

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
      and c.deleted_at is null)
$$;

-- Legacy access: allowed unless a switched-on wedding owns the key. Archived
-- (deleted_at) does not reopen it: once switched on, a wedding stays closed. Unknown keys
-- stay open on purpose: old links with odd keys must keep working until switch-on.
create or replace function public.key_is_open(p_client_key text)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (
    select 1 from public.clients
    where client_key = p_client_key and portal_on)
$$;

-- Stricter: a real, switched-off wedding. Used for anonymous uploads.
create or replace function public.key_is_legacy_client(p_client_key text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.clients
    where client_key = p_client_key and not portal_on and deleted_at is null)
$$;

create or replace function public.my_weddings()
returns table (client_id uuid, client_key text, name text, wedding_date date, venue text, locked boolean)
language sql stable security definer set search_path = public as $$
  select c.id, c.client_key, c.name, c.wedding_date, c.venue, coalesce(c.locked, false)
  from public.clients c
  join public.client_members m on m.client_id = c.id
  where m.email = public.jwt_email()
    and public.jwt_email() <> ''
    and exists (select 1 from auth.users u
                where u.id = auth.uid() and u.email_confirmed_at is not null
                  and lower(u.email) = m.email)
    and m.removed_at is null
    and c.portal_on
    and c.deleted_at is null
  order by c.wedding_date
$$;

-- What the brochure needs before it knows whether to ask for sign-in.
-- Reveals only on/off and locked for a key the caller already has.
create or replace function public.wedding_status(p_client_key text)
returns table (portal_on boolean, locked boolean)
language sql stable security definer set search_path = public as $$
  select coalesce(bool_or(portal_on), false), coalesce(bool_or(locked), false)
  from public.clients
  where client_key = p_client_key and deleted_at is null
$$;

-- The keep-alive workflow pings this instead of reading clients.
create or replace function public.keepalive()
returns int language sql stable as $$ select 1 $$;

revoke all on function public.is_admin(), public.is_member(text), public.is_member_of_client(uuid),
  public.key_is_open(text), public.key_is_legacy_client(text), public.my_weddings(),
  public.wedding_status(text), public.keepalive(), public.jwt_email() from public;
grant execute on function public.is_admin(), public.is_member(text), public.is_member_of_client(uuid),
  public.key_is_open(text), public.key_is_legacy_client(text), public.my_weddings(),
  public.wedding_status(text), public.keepalive(), public.jwt_email() to anon, authenticated;
