-- Booking page: add-on requests and contract signing.
-- Design: docs/designs/booking-page.md. Every contract write goes through the
-- service-role-only functions below (called by the contract-issue and
-- contract-sign Edge Functions), so each write is one transaction.

-- Signature images are PNG; estimate and contract PDFs stay PDF.
update storage.buckets
   set allowed_mime_types = array['application/pdf', 'image/png']
 where id = 'client-docs';

-- ── Add-on requests: one running note per wedding ──
create table public.addon_requests (
  client_id   uuid primary key references public.clients(id) on delete cascade,
  body        text not null default '' check (char_length(body) <= 1000),
  updated_at  timestamptz not null default now(),
  updated_by  text,
  notified_at timestamptz,
  handled_at  timestamptz
);
alter table public.addon_requests enable row level security;
create policy addon_admin_all on public.addon_requests
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy addon_member_read on public.addon_requests
  for select to authenticated using (public.is_member_of_client(client_id));
revoke all on public.addon_requests from anon;
grant select, insert, update, delete on public.addon_requests to authenticated;

create or replace function public.save_addon_request(p_client_id uuid, p_body text)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare
  v_body text := btrim(coalesce(p_body, ''));
  v_name text;
  v_at   timestamptz;
begin
  if not public.is_member_of_client(p_client_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if exists (select 1 from public.clients where id = p_client_id and coalesce(locked, false)) then
    raise exception 'This wedding is locked. Ask Chris.' using errcode = '42501';
  end if;
  if char_length(v_body) > 1000 then
    raise exception 'Keep it under 1,000 characters.' using errcode = '22001';
  end if;
  -- Unchanged text keeps its time, so a second press sends no second email.
  select updated_at into v_at from public.addon_requests where client_id = p_client_id and body = v_body;
  if found then return v_at; end if;
  select display_name into v_name from public.client_members
   where client_id = p_client_id and email = public.jwt_email() and removed_at is null limit 1;
  insert into public.addon_requests (client_id, body, updated_at, updated_by, handled_at)
  values (p_client_id, v_body, clock_timestamp(), v_name, null)
  on conflict (client_id) do update
    set body = excluded.body, updated_at = excluded.updated_at,
        updated_by = excluded.updated_by, handled_at = null
  returning updated_at into v_at;
  return v_at;
end;
$$;

create or replace function public.claim_addon_notice(p_client_id uuid)
returns table (name text, wedding_date date, body text, updated_by text, updated_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member_of_client(p_client_id) then return; end if;
  return query
    with claimed as (
      update public.addon_requests a
         set notified_at = a.updated_at
       where a.client_id = p_client_id and a.body <> ''
         and a.notified_at is distinct from a.updated_at
      returning a.client_id, a.body, a.updated_by, a.updated_at
    )
    select c.name, c.wedding_date, cl.body, cl.updated_by, cl.updated_at
      from claimed cl join public.clients c on c.id = cl.client_id;
end;
$$;

-- ── Contract terms: versioned; the newest row is current ──
create table public.contract_terms (
  version               int generated always as identity primary key,
  late_fee_pct          numeric not null check (late_fee_pct >= 0),
  load_in_hours         numeric not null check (load_in_hours > 0),
  extra_labor_rate      numeric not null check (extra_labor_rate >= 0),
  music_due_days        int not null check (music_due_days >= 0),
  timeline_due_days     int not null check (timeline_due_days >= 0),
  damage_due_days       int not null check (damage_due_days > 0),
  cancel_free_days      int not null check (cancel_free_days > 0),   -- this many days or more before: nothing more owed
  cancel_full_days      int not null check (cancel_full_days > 0),   -- fewer than this: 100%
  cancel_mid_pct        numeric not null check (cancel_mid_pct between 0 and 100),
  reschedule_months     int not null check (reschedule_months > 0),
  force_majeure_months  int not null check (force_majeure_months > 0),
  artist_name           text not null check (char_length(artist_name) between 2 and 120),
  artist_signature_path text,
  created_at            timestamptz not null default now(),
  check (cancel_full_days < cancel_free_days)
);
alter table public.contract_terms enable row level security;
create policy terms_admin_all on public.contract_terms
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.contract_terms from anon;
grant select, insert, update, delete on public.contract_terms to authenticated;

-- ── Contracts ──
create table public.contracts (
  id                uuid primary key default gen_random_uuid(),
  -- restrict: purging a wedding must never silently erase a signed contract.
  client_id         uuid not null references public.clients(id) on delete restrict,
  source            text not null default 'issued' check (source in ('issued', 'uploaded')),
  template_version  text,
  terms_version     int references public.contract_terms(version),
  fields            jsonb not null default '{}'::jsonb,
  body              text,
  body_sha256       text,
  status            text not null check (status in ('issued', 'signed', 'superseded')),
  issued_at         timestamptz not null default now(),
  signed_at         timestamptz,
  unsigned_pdf_path text,
  signed_pdf_path   text,
  check (source = 'uploaded'
         or (body is not null and body_sha256 is not null and template_version is not null and terms_version is not null))
);
create unique index contracts_one_current on public.contracts (client_id) where status <> 'superseded';
alter table public.contracts enable row level security;
create policy contracts_admin_all on public.contracts
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.contracts from anon;
grant select, insert, update, delete on public.contracts to authenticated;

create table public.contract_signatures (
  id                uuid primary key default gen_random_uuid(),
  contract_id       uuid not null references public.contracts(id) on delete cascade,
  member_id         uuid references public.client_members(id),
  email             text,
  typed_name        text check (typed_name is null or char_length(typed_name) between 2 and 120),
  signature_path    text,
  uploaded_pdf_path text,
  method            text not null check (method in ('portal', 'upload', 'admin_upload')),
  signed_at         timestamptz not null default now(),
  ip                text,
  user_agent        text,
  text_sha256       text,
  check (method <> 'portal' or (typed_name is not null and signature_path is not null and text_sha256 is not null)),
  check (method = 'portal' or uploaded_pdf_path is not null)
);
create unique index contract_signatures_once on public.contract_signatures (contract_id, member_id) where member_id is not null;
alter table public.contract_signatures enable row level security;
create policy signatures_admin_all on public.contract_signatures
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.contract_signatures from anon;
grant select, insert, update, delete on public.contract_signatures to authenticated;

-- What a couple (or Chris previewing) sees: names, dates and methods only,
-- never IP or user agent.
create or replace function public.my_contract(p_client_id uuid)
returns table (contract_id uuid, source text, status text, issued_at timestamptz, signed_at timestamptz,
               body text, body_sha256 text, unsigned_pdf_path text, signed_pdf_path text,
               signers jsonb, i_signed boolean, has_upload boolean)
language sql stable security definer set search_path = public as $$
  select k.id, k.source, k.status, k.issued_at, k.signed_at, k.body, k.body_sha256,
         k.unsigned_pdf_path, k.signed_pdf_path,
         coalesce((select jsonb_agg(jsonb_build_object(
                      'name', coalesce(s.typed_name, m.display_name, 'Signed copy'),
                      'method', s.method, 'signed_at', s.signed_at) order by s.signed_at)
                   from public.contract_signatures s
                   left join public.client_members m on m.id = s.member_id
                   where s.contract_id = k.id), '[]'::jsonb),
         exists (select 1 from public.contract_signatures s
                   join public.client_members m on m.id = s.member_id
                  where s.contract_id = k.id and m.email = public.jwt_email()),
         exists (select 1 from public.contract_signatures s where s.contract_id = k.id and s.method <> 'portal')
  from public.contracts k
  where k.client_id = p_client_id
    and k.status <> 'superseded'
    and (public.is_member_of_client(p_client_id) or public.is_admin())
$$;

-- Called by contract-sign with the couple's own token: proves membership.
create or replace function public.contract_for_signing(p_contract_id uuid)
returns table (contract_id uuid, client_id uuid, client_name text, wedding_date date, body_sha256 text, status text,
               member_id uuid, member_email text, member_name text,
               already_signed boolean, has_upload boolean, any_signed boolean)
language sql stable security definer set search_path = public as $$
  select k.id, c.id, c.name, c.wedding_date, k.body_sha256, k.status,
         m.id, m.email, m.display_name,
         exists (select 1 from public.contract_signatures s where s.contract_id = k.id and s.member_id = m.id),
         exists (select 1 from public.contract_signatures s where s.contract_id = k.id and s.method <> 'portal'),
         exists (select 1 from public.contract_signatures s where s.contract_id = k.id)
  from public.contracts k
  join public.clients c on c.id = k.client_id
  join public.client_members m
    on m.client_id = c.id and m.email = public.jwt_email() and m.removed_at is null and m.role = 'couple'
  where k.id = p_contract_id
    and k.source = 'issued'
    -- superseded rows come back too, so contract-sign can say "refresh" rather
    -- than "you can't sign"; record_contract_signature still refuses them.
    and k.status in ('issued', 'signed', 'superseded')
    and public.is_member_of_client(c.id)
    and not coalesce(c.locked, false)
$$;

create or replace function public.admin_issue_contract(
  p_client_id uuid, p_template_version text, p_terms_version int, p_fields jsonb,
  p_body text, p_sha text, p_pdf_path text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  update public.contracts set status = 'superseded'
   where client_id = p_client_id and status <> 'superseded';
  insert into public.contracts (client_id, source, template_version, terms_version, fields, body, body_sha256,
                                status, issued_at, unsigned_pdf_path)
  values (p_client_id, 'issued', p_template_version, p_terms_version, p_fields, p_body, p_sha,
          'issued', clock_timestamp(), p_pdf_path)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.admin_attach_signed_contract(p_client_id uuid, p_pdf_path text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  update public.contracts set status = 'superseded'
   where client_id = p_client_id and status <> 'superseded';
  insert into public.contracts (client_id, source, status, issued_at, signed_at, signed_pdf_path)
  values (p_client_id, 'uploaded', 'signed', clock_timestamp(), clock_timestamp(), p_pdf_path)
  returning id into v_id;
  insert into public.contract_signatures (contract_id, method, uploaded_pdf_path, signed_at)
  values (v_id, 'admin_upload', p_pdf_path, clock_timestamp());
  return v_id;
end;
$$;

create or replace function public.record_contract_signature(
  p_contract_id uuid, p_member_id uuid, p_email text, p_typed_name text, p_signature_path text,
  p_uploaded_pdf_path text, p_method text, p_ip text, p_user_agent text, p_sha text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_status text;
  v_sha    text;
  v_id     uuid;
begin
  -- The row lock makes a reissue and a signature at the same moment take turns.
  select status, body_sha256 into v_status, v_sha from public.contracts where id = p_contract_id for update;
  if v_status is null or v_status = 'superseded' or p_sha is distinct from v_sha then
    raise exception 'stale' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.contract_signatures where contract_id = p_contract_id and method <> 'portal')
     or (p_method = 'upload' and exists (select 1 from public.contract_signatures where contract_id = p_contract_id)) then
    raise exception 'closed' using errcode = 'P0001';
  end if;
  insert into public.contract_signatures (contract_id, member_id, email, typed_name, signature_path, uploaded_pdf_path,
                                          method, signed_at, ip, user_agent, text_sha256)
  values (p_contract_id, p_member_id, p_email, p_typed_name, p_signature_path, p_uploaded_pdf_path,
          p_method, clock_timestamp(), p_ip, p_user_agent, p_sha)
  returning id into v_id;
  update public.contracts
     set status = 'signed',
         signed_at = coalesce(signed_at, clock_timestamp()),
         signed_pdf_path = case when p_method = 'upload' then p_uploaded_pdf_path else signed_pdf_path end
   where id = p_contract_id;
  return v_id;
end;
$$;

revoke all on function public.save_addon_request(uuid, text), public.claim_addon_notice(uuid),
  public.my_contract(uuid), public.contract_for_signing(uuid) from public, anon;
grant execute on function public.save_addon_request(uuid, text), public.claim_addon_notice(uuid),
  public.my_contract(uuid), public.contract_for_signing(uuid) to authenticated;

revoke all on function public.admin_issue_contract(uuid, text, int, jsonb, text, text, text),
  public.admin_attach_signed_contract(uuid, text),
  public.record_contract_signature(uuid, uuid, text, text, text, text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.admin_issue_contract(uuid, text, int, jsonb, text, text, text),
  public.admin_attach_signed_contract(uuid, text),
  public.record_contract_signature(uuid, uuid, text, text, text, text, text, text, text, text)
  to service_role;
