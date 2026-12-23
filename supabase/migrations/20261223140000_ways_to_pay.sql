-- Ways to pay on the Booking page (docs/designs/next-steps-and-ways-to-pay.md).
-- The details themselves are entered in admin, never in a migration: this repo is public.
create table public.payment_methods (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) between 1 and 40),
  send_to    text not null check (length(trim(send_to)) between 1 and 120),
  link       text check (link ~* '^https://' and length(link) <= 300),
  note       text check (length(note) <= 200),
  sort       int not null default 0,
  created_at timestamptz not null default now()
);
create unique index payment_methods_name on public.payment_methods (lower(trim(name)));
alter table public.payment_methods enable row level security;
create policy payment_methods_admin on public.payment_methods
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.payment_methods from anon;
grant select, insert, update, delete on public.payment_methods to authenticated;

-- What a couple or planner reads. Only for their own switched-on wedding that isn't closed
-- (is_member_of_client), and only once its invoice was made in the portal: a Wave invoice is
-- paid on Wave. The page also waits for the signed contract, a nudge like the Wave button's.
create function public.ways_to_pay(p_client_id uuid)
returns table (name text, send_to text, link text, note text)
language sql stable security definer set search_path = public as $$
  select m.name, m.send_to, m.link, m.note
    from public.payment_methods m
   where (public.is_admin() or public.is_member_of_client(p_client_id))
     and exists (select 1 from public.estimates e
                  where e.client_id = p_client_id and e.number is not null
                    and e.kind = 'invoice' and e.published_at is not null)
   order by m.sort, m.created_at, m.id
$$;
revoke all on function public.ways_to_pay(uuid) from public, anon;
grant execute on function public.ways_to_pay(uuid) to authenticated;
