-- Planner access (Chris, 2026-12-18; docs/designs/planner-access.md).
-- A wedding's planner now sees and does everything its couple can (Booking:
-- estimates, invoice, payments, package pick, add-on note; Music; To-dos),
-- except sign the contract. Couples often hand the planner the card to pay.
--
-- is_member / is_member_of_client meant *couple* member since the Setup Plan
-- (20261215001500). Every member-facing policy and function calls one of
-- them, so dropping the role test opens all of it to planners at once.
-- Signing stays couple-only: contract_for_signing keeps its own
-- m.role = 'couple' join (20261215003000), and contract-sign refuses a caller
-- it returns no row for. Setup is unchanged: can_edit_setup is still admin or
-- planner, can_view_setup still lets the planner in while quoted.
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

-- Same columns as before; the planner now gets the pick too.
create or replace function public.my_weddings()
returns table (client_id uuid, client_key text, name text, wedding_date date, venue text, locked boolean,
               stage text, chosen_estimate_id uuid, chosen_at timestamptz, chosen_by text, role text)
language sql stable security definer set search_path = public as $$
  select c.id, c.client_key, c.name, c.wedding_date, c.venue, coalesce(c.locked, false), c.stage,
         c.chosen_estimate_id, c.chosen_at, c.chosen_by, m.role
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

-- The couple's drawn signature images (<client id>/contracts/sig-*.png) stay
-- with the couple and Chris. A planner reads the contract PDFs, which show the
-- signatures in place, but not the raw images (review, 2026-12-18).
create or replace function public.is_couple_of_client(p_client_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.client_members m
    where m.client_id = p_client_id
      and m.role = 'couple'
      and m.email = public.jwt_email()
      and m.removed_at is null)
    and public.is_member_of_client(p_client_id)
$$;
revoke all on function public.is_couple_of_client(uuid) from public, anon;
grant execute on function public.is_couple_of_client(uuid) to authenticated, service_role;

drop policy if exists "client-docs read" on storage.objects;
create policy "client-docs read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'client-docs'
    and (
      public.is_admin()
      or (case when split_part(objects.name, '/', 2) = 'contracts' and split_part(objects.name, '/', 3) like 'sig-%'
               then public.is_couple_of_client(
                      case when split_part(objects.name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                           then split_part(objects.name, '/', 1)::uuid end)
               else public.is_member_of_client(
                      case when split_part(objects.name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                           then split_part(objects.name, '/', 1)::uuid end)
          end)
    )
  );
