# Client Portal Phase 2 (Stages, Estimates, Money) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Couples see their Wave estimates (and pick one), their payment lines and their stage in the portal; Chris manages all of it from the admin Portal panel.

**Architecture:** New Postgres tables (`estimates`, `payments`) and `clients` columns with row-level security, one security-definer function for the couple's pick, a private storage bucket for the PDFs, two new static pages (`/estimates`, `/money`), new Home cards, new admin sections, and one Edge Function (`notify-pick`) that emails Chris once per pick. Pure page logic lives in small ES modules under `assets/portal/` with Deno tests.

**Tech Stack:** Supabase (Postgres 15, RLS, Storage, Edge Functions on Deno), pgTAP, static HTML + ES modules served by Cloudflare Pages, supabase-js 2.120.0 from jsDelivr with an SRI pin, Resend.

**Spec:** `docs/designs/client-portal-phase-2.md`

## Global Constraints

- Nothing emails a couple. The only new email goes to chris@chiduly.com, once per pick.
- No per-couple amounts, Wave links or PDFs are committed (the repo is public).
- Every value read from the database reaches the page through `textContent`; links pass `safeHttpsUrl` first.
- Stage values: exactly `quoted`, `booked`, `closed`. Payment kinds: exactly `deposit`, `balance`, `extra`.
- Bucket `client-docs`: private, 10485760 bytes, `application/pdf` only, objects at `<client id>/<uuid>.pdf`.
- Signed PDF links last 600 seconds.
- Card-fee wording on Money: "Card processing fees aren't charged at checkout. They're added to the final balance invoice, due 7 days before the event."
- All migration work goes in one file: `supabase/migrations/20261214001400_portal_phase2.sql`, appended task by task (it is pushed once, at the end).
- Local stack: `colima start`, then `supabase start -x vector,logflare,imgproxy,supavisor,edge-runtime,studio,postgres-meta,realtime`; `supabase db reset` after each migration change; `supabase test db <file>` for one file.
- New top-level pages must be added to `scripts/build.sh` and `scripts/check-sri.js` `PAGES`.

---

### Task 1: Stages, closed weddings, and `my_weddings` columns

**Files:**
- Create: `supabase/migrations/20261214001400_portal_phase2.sql`
- Test: `supabase/tests/database/140_phase2_stages.test.sql`

**Interfaces:**
- Produces: `clients.stage text` (`quoted`/`booked`/`closed`), `clients.chosen_estimate_id uuid`, `clients.chosen_at timestamptz`, `clients.chosen_by text`, `clients.pick_notified_at timestamptz`. `my_weddings()` returns `(client_id uuid, client_key text, name text, wedding_date date, venue text, locked boolean, stage text, chosen_estimate_id uuid, chosen_at timestamptz, chosen_by text)`. `is_member` / `is_member_of_client` / `my_weddings` exclude `stage = 'closed'`.

- [ ] **Step 1: Write the failing test**

```sql
begin;
select no_plan();

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now());
insert into public.clients (id, name, wedding_date, email, portal_on) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true);
insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana');

select has_column('public', 'clients', 'stage', 'clients.stage exists');
select is((select stage from public.clients where id = '00000000-0000-0000-0000-0000000000c1'),
  'quoted', 'new weddings start quoted');
select throws_ok($$ update public.clients set stage = 'maybe' where id = '00000000-0000-0000-0000-0000000000c1' $$,
  '23514', null, 'stage only takes the three values');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select stage from public.my_weddings()), 'quoted', 'my_weddings returns the stage');
select is((select count(*)::int from public.my_weddings() where chosen_estimate_id is null), 1, 'my_weddings returns the pick columns');
reset role;

update public.clients set stage = 'closed' where id = '00000000-0000-0000-0000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from public.my_weddings()), 0, 'a closed wedding is not listed');
select ok(not public.is_member('ana---ben-2027-06-05'), 'closed: not a member by key');
select ok(not public.is_member_of_client('00000000-0000-0000-0000-0000000000c1'), 'closed: not a member by id');
reset role;

select * from finish();
rollback;
```

The backfill (existing rows become `booked`) can't be tested after the fact in pgTAP, because the test database is built from migrations with no rows. Check it on the live data in Task 10, Step 4.

- [ ] **Step 2: Run test to verify it fails**

Run: `supabase test db supabase/tests/database/140_phase2_stages.test.sql`
Expected: FAIL (`clients.stage exists` fails; later tests error on the missing column).

- [ ] **Step 3: Write the migration**

```sql
-- Client portal phase 2: stages, estimates, money. See docs/designs/client-portal-phase-2.md.

-- ── 1. Stages ───────────────────────────────────────────────────────────────
-- Added with default 'booked' so every existing wedding keeps showing what it
-- shows today; new weddings then start 'quoted'.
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `supabase db reset && supabase test db`
Expected: PASS, every file. If an older test breaks because it relied on new weddings being `booked`, add `stage` explicitly to that test's insert instead of changing the migration.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261214001400_portal_phase2.sql supabase/tests/database/140_phase2_stages.test.sql
git commit -m "feat(portal): wedding stages; closed weddings drop out of member access"
```

---

### Task 2: `estimates`, `payments`, the pick and the pick notice

**Files:**
- Modify: `supabase/migrations/20261214001400_portal_phase2.sql` (append)
- Test: `supabase/tests/database/150_estimates_payments.test.sql`

**Interfaces:**
- Consumes: Task 1's columns and `is_member_of_client`.
- Produces: tables `estimates (id, client_id, label, total, deposit, pdf_path, sort, created_at)` and `payments (id, client_id, kind, label, amount, due_date, wave_url, paid_on, note, sort, created_at)`. RPC `choose_estimate(p_estimate_id uuid) returns void`. RPC `claim_pick_notice(p_client_id uuid) returns table (name text, wedding_date date, label text, total numeric, chosen_by text, chosen_at timestamptz)`: one row the first time it's called after a pick, none after.

- [ ] **Step 1: Write the failing test**

```sql
begin;
select no_plan();

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b2', 'cy@test.invalid', now());
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.clients (id, name, wedding_date, email, portal_on, stage) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true, 'quoted'),
  ('00000000-0000-0000-0000-0000000000c2', 'Cy & Di', '2027-07-10', 'cy@test.invalid', true, 'quoted');
insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana'),
  ('00000000-0000-0000-0000-0000000000c2', 'cy@test.invalid', 'Cy');
insert into public.estimates (id, client_id, label, total, deposit, sort) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000c1', 'Basic', 2000, 1000, 1),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000c1', 'Pro', 5000, 2500, 2),
  ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000c2', 'Pro', 5000, 2500, 1);
insert into public.payments (client_id, kind, label, amount, due_date) values
  ('00000000-0000-0000-0000-0000000000c1', 'deposit', 'Deposit', 2500, '2027-01-10'),
  ('00000000-0000-0000-0000-0000000000c2', 'deposit', 'Deposit', 2500, '2027-01-10');

select throws_ok($$ insert into public.payments (client_id, kind, label) values ('00000000-0000-0000-0000-0000000000c1', 'deposit', 'x') $$,
  '23514', null, 'only a balance line may leave the amount blank');
select throws_ok($$ insert into public.payments (client_id, kind, label, amount, wave_url) values ('00000000-0000-0000-0000-0000000000c1', 'extra', 'x', 1, 'javascript:alert(1)') $$,
  '23514', null, 'wave links must be https');

-- Ana, member of c1
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from public.estimates), 2, 'member reads only own estimates');
select is((select count(*)::int from public.payments), 1, 'member reads only own payments');
select throws_ok($$ insert into public.estimates (client_id, label, total, deposit) values ('00000000-0000-0000-0000-0000000000c1', 'Free', 0, 0) $$,
  '42501', null, 'member cannot add estimates');
select is_empty($$ update public.payments set paid_on = now() returning id $$, 'member cannot mark paid');
select throws_ok($$ select public.choose_estimate('00000000-0000-0000-0000-0000000000e3') $$,
  '42501', null, 'cannot choose another wedding''s estimate');
select lives_ok($$ select public.choose_estimate('00000000-0000-0000-0000-0000000000e2') $$, 'member chooses own estimate');
select is((select chosen_estimate_id from public.my_weddings()), '00000000-0000-0000-0000-0000000000e2'::uuid, 'pick recorded');
select is((select chosen_by from public.my_weddings()), 'Ana', 'pick records who');
select is((select count(*)::int from public.claim_pick_notice('00000000-0000-0000-0000-0000000000c1')), 1, 'first notice claim returns the pick');
select is((select label from public.estimates where id = '00000000-0000-0000-0000-0000000000e2'), 'Pro', 'label readable');
select is((select count(*)::int from public.claim_pick_notice('00000000-0000-0000-0000-0000000000c1')), 0, 'second claim returns nothing');
select lives_ok($$ select public.choose_estimate('00000000-0000-0000-0000-0000000000e2') $$, 'choosing the same package again is fine');
select is((select count(*)::int from public.claim_pick_notice('00000000-0000-0000-0000-0000000000c1')), 0, 'same pick again sends no new notice');
select is((select count(*)::int from public.claim_pick_notice('00000000-0000-0000-0000-0000000000c2')), 0, 'no claim on another wedding');
select lives_ok($$ select public.choose_estimate('00000000-0000-0000-0000-0000000000e1') $$, 'member can change the pick while quoted');
select is((select count(*)::int from public.claim_pick_notice('00000000-0000-0000-0000-0000000000c1')), 1, 'a changed pick can be claimed again');
reset role;

update public.clients set stage = 'booked' where id = '00000000-0000-0000-0000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select throws_ok($$ select public.choose_estimate('00000000-0000-0000-0000-0000000000e2') $$,
  '42501', null, 'no change once booked');
reset role;

update public.clients set portal_on = false where id = '00000000-0000-0000-0000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from public.estimates), 0, 'switched-off wedding: nothing readable');
reset role;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select count(*) from public.estimates $$, '42501', null, 'anon cannot read estimates');
select throws_ok($$ select count(*) from public.payments $$, '42501', null, 'anon cannot read payments');
select throws_ok($$ select public.choose_estimate('00000000-0000-0000-0000-0000000000e2') $$, '42501', null, 'anon cannot choose');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from public.estimates), 3, 'admin reads all estimates');
select lives_ok($$ update public.payments set paid_on = '2026-12-14' where client_id = '00000000-0000-0000-0000-0000000000c2' $$, 'admin marks paid');
reset role;

select * from finish();
rollback;
```

- [ ] **Step 2: Run test to verify it fails**

Run: `supabase test db supabase/tests/database/150_estimates_payments.test.sql`
Expected: FAIL (relation `public.estimates` does not exist).

- [ ] **Step 3: Append to the migration**

```sql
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

alter table public.clients add constraint clients_chosen_estimate_fk
  foreign key (chosen_estimate_id) references public.estimates(id) on delete set null;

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
   where id = v_client;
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
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `supabase db reset && supabase test db`
Expected: PASS, every file.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261214001400_portal_phase2.sql supabase/tests/database/150_estimates_payments.test.sql
git commit -m "feat(portal): estimates, payments, the couple's pick and its one-time notice"
```

---

### Task 3: Private `client-docs` bucket for estimate PDFs

**Files:**
- Modify: `supabase/migrations/20261214001400_portal_phase2.sql` (append)
- Test: `supabase/tests/database/160_client_docs.test.sql`

**Interfaces:**
- Produces: bucket `client-docs`; members can `select` objects named `<their client id>/…`; only the admin can insert, update or delete.

- [ ] **Step 1: Write the failing test**

```sql
begin;
select no_plan();

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now());
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.clients (id, name, wedding_date, email, portal_on) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true),
  ('00000000-0000-0000-0000-0000000000c2', 'Cy & Di', '2027-07-10', 'cy@test.invalid', true);
insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana');

select is((select public from storage.buckets where id = 'client-docs'), false, 'client-docs is private');
select is((select file_size_limit from storage.buckets where id = 'client-docs'), 10485760::bigint, '10 MB limit');

insert into storage.objects (bucket_id, name) values
  ('client-docs', '00000000-0000-0000-0000-0000000000c1/a.pdf'),
  ('client-docs', '00000000-0000-0000-0000-0000000000c2/b.pdf'),
  ('client-docs', 'not-a-uuid/c.pdf');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from storage.objects where bucket_id = 'client-docs'), 1, 'member sees only own folder');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('client-docs', '00000000-0000-0000-0000-0000000000c1/x.pdf') $$,
  '42501', null, 'member cannot upload');
reset role;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is((select count(*)::int from storage.objects where bucket_id = 'client-docs'), 0, 'anon sees nothing');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from storage.objects where bucket_id = 'client-docs'), 3, 'admin sees everything');
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('client-docs', '00000000-0000-0000-0000-0000000000c2/y.pdf') $$,
  'admin uploads');
reset role;

select * from finish();
rollback;
```

- [ ] **Step 2: Run test to verify it fails**

Run: `supabase test db supabase/tests/database/160_client_docs.test.sql`
Expected: FAIL (`client-docs is private` gets NULL).

- [ ] **Step 3: Append to the migration**

```sql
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
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `supabase db reset && supabase test db`
Expected: PASS, every file.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261214001400_portal_phase2.sql supabase/tests/database/160_client_docs.test.sql
git commit -m "feat(portal): private client-docs bucket for estimate PDFs"
```

---

### Task 4: Pure money and estimate logic

**Files:**
- Create: `assets/portal/money-logic.js`, `assets/portal/estimates-logic.js`
- Test: `tests/portal/money-logic.test.js`, `tests/portal/estimates-logic.test.js`

**Interfaces:**
- Produces (money-logic.js): `formatUSD(n) -> string` ("" for null), `shortDate(iso) -> "Jan 10"`, `balanceAmount(lines, chosenTotal) -> number|null`, `lineAmount(line, lines, chosenTotal) -> number|null`, `orderLines(lines) -> lines`, `nextDue(lines, chosenTotal) -> {label, amount, due_date}|null`, `moneyCardLine(lines, chosenTotal) -> string|null`, `safeHttpsUrl(u) -> string|null`, `paymentPayload(fields) -> {ok:true,row}|{ok:false,error}`, `CARD_FEE_NOTE` (string).
- Produces (estimates-logic.js): `orderEstimates(list)`, `visibleEstimates(list, stage, chosenId)`, `canChoose(stage) -> boolean`, `chosenEstimate(list, chosenId) -> estimate|null`, `estimatesCardLine(list, chosenId, stage) -> string|null`, `defaultDeposit(total) -> number`, `estimatePayload(fields) -> {ok:true,row}|{ok:false,error}`.

- [ ] **Step 1: Write the failing tests**

`tests/portal/money-logic.test.js`:

```js
import { assertEquals } from "jsr:@std/assert@1";
import {
  balanceAmount, formatUSD, lineAmount, moneyCardLine, nextDue, orderLines,
  paymentPayload, safeHttpsUrl, shortDate,
} from "../../assets/portal/money-logic.js";

const lines = [
  { id: "d", kind: "deposit", label: "Deposit", amount: 2500, due_date: "2027-01-10", paid_on: "2026-12-20", sort: 1 },
  { id: "x", kind: "extra", label: "Uplights", amount: 200, due_date: "2027-03-01", paid_on: null, sort: 2 },
  { id: "b", kind: "balance", label: "Balance", amount: null, due_date: "2027-09-28", paid_on: null, sort: 3 },
];

Deno.test("formatUSD", () => {
  assertEquals(formatUSD(1260.5), "$1,260.50");
  assertEquals(formatUSD("2500"), "$2,500.00");
  assertEquals(formatUSD(null), "");
});

Deno.test("shortDate", () => assertEquals(shortDate("2027-01-10"), "Jan 10"));

Deno.test("balance: total + extras - paid deposit and extras", () => {
  assertEquals(balanceAmount(lines, 5000), 2700); // 5000 + 200 - 2500
  const paidExtra = lines.map((l) => l.id === "x" ? { ...l, paid_on: "2027-02-01" } : l);
  assertEquals(balanceAmount(paidExtra, 5000), 2500);
});

Deno.test("balance: override wins, no package and no override is null", () => {
  const over = lines.map((l) => l.kind === "balance" ? { ...l, amount: 1999 } : l);
  assertEquals(balanceAmount(over, 5000), 1999);
  assertEquals(balanceAmount(lines, null), null);
});

Deno.test("lineAmount uses the balance rule only for balance lines", () => {
  assertEquals(lineAmount(lines[0], lines, 5000), 2500);
  assertEquals(lineAmount(lines[2], lines, 5000), 2700);
});

Deno.test("orderLines by sort, then due date", () => {
  const shuffled = [lines[2], lines[0], lines[1]];
  assertEquals(orderLines(shuffled).map((l) => l.id), ["d", "x", "b"]);
});

Deno.test("nextDue is the earliest unpaid line with a date", () => {
  assertEquals(nextDue(lines, 5000), { label: "Uplights", amount: 200, due_date: "2027-03-01" });
  const allPaid = lines.map((l) => ({ ...l, paid_on: "2027-01-01" }));
  assertEquals(nextDue(allPaid, 5000), null);
});

Deno.test("moneyCardLine", () => {
  assertEquals(moneyCardLine([], 5000), null);
  assertEquals(moneyCardLine(lines, 5000), "Uplights $200.00 due Mar 1");
  assertEquals(moneyCardLine(lines.map((l) => ({ ...l, paid_on: "2027-01-01" })), 5000), "Everything's paid");
  const noDates = [{ kind: "extra", label: "Tip", amount: 50, due_date: null, paid_on: null, sort: 0 }];
  assertEquals(moneyCardLine(noDates, 5000), null);
  const balanceUnknown = [{ kind: "balance", label: "Balance", amount: null, due_date: "2027-09-28", paid_on: null, sort: 0 }];
  assertEquals(moneyCardLine(balanceUnknown, null), "Balance due Sep 28");
});

Deno.test("safeHttpsUrl", () => {
  assertEquals(safeHttpsUrl("https://link.waveapps.com/abc"), "https://link.waveapps.com/abc");
  assertEquals(safeHttpsUrl("javascript:alert(1)"), null);
  assertEquals(safeHttpsUrl("http://example.com"), null);
  assertEquals(safeHttpsUrl(""), null);
});

Deno.test("paymentPayload", () => {
  assertEquals(paymentPayload({ kind: "deposit", label: " Deposit ", amount: "1260.50", due: "2027-01-10", wave: "", paid: "", note: "" }),
    { ok: true, row: { kind: "deposit", label: "Deposit", amount: 1260.5, due_date: "2027-01-10", wave_url: null, paid_on: null, note: null } });
  assertEquals(paymentPayload({ kind: "balance", label: "Balance", amount: "", due: "", wave: "", paid: "", note: "" }).row.amount, null);
  assertEquals(paymentPayload({ kind: "deposit", label: "Deposit", amount: "", due: "", wave: "", paid: "", note: "" }).ok, false);
  assertEquals(paymentPayload({ kind: "extra", label: "", amount: "5", due: "", wave: "", paid: "", note: "" }).ok, false);
  assertEquals(paymentPayload({ kind: "extra", label: "x", amount: "5", due: "", wave: "http://x", paid: "", note: "" }).ok, false);
  assertEquals(paymentPayload({ kind: "extra", label: "x", amount: "-5", due: "", wave: "", paid: "", note: "" }).ok, false);
});
```

`tests/portal/estimates-logic.test.js`:

```js
import { assertEquals } from "jsr:@std/assert@1";
import {
  canChoose, chosenEstimate, defaultDeposit, estimatePayload, estimatesCardLine,
  orderEstimates, visibleEstimates,
} from "../../assets/portal/estimates-logic.js";

const list = [
  { id: "p", label: "Pro", total: 5000, deposit: 2500, sort: 3 },
  { id: "b", label: "Basic", total: 2000, deposit: 1000, sort: 1 },
  { id: "a", label: "Advanced", total: 3500, deposit: 1750, sort: 2 },
];

Deno.test("orderEstimates by sort", () => assertEquals(orderEstimates(list).map((e) => e.id), ["b", "a", "p"]));

Deno.test("visibleEstimates: all while quoted, only the pick after", () => {
  assertEquals(visibleEstimates(list, "quoted", "p").length, 3);
  assertEquals(visibleEstimates(list, "booked", "p").map((e) => e.id), ["p"]);
  assertEquals(visibleEstimates(list, "booked", null), []);
});

Deno.test("canChoose only while quoted", () => {
  assertEquals(canChoose("quoted"), true);
  assertEquals(canChoose("booked"), false);
});

Deno.test("chosenEstimate", () => {
  assertEquals(chosenEstimate(list, "a").label, "Advanced");
  assertEquals(chosenEstimate(list, null), null);
});

Deno.test("estimatesCardLine", () => {
  assertEquals(estimatesCardLine([], null, "quoted"), null);
  assertEquals(estimatesCardLine(list, null, "quoted"), "3 packages to compare");
  assertEquals(estimatesCardLine([list[0]], null, "quoted"), "1 package to look at");
  assertEquals(estimatesCardLine(list, "p", "booked"), "You chose Pro");
  assertEquals(estimatesCardLine(list, null, "booked"), null);
});

Deno.test("defaultDeposit is half, to the cent", () => {
  assertEquals(defaultDeposit(2521), 1260.5);
  assertEquals(defaultDeposit(0.01), 0.01);
});

Deno.test("estimatePayload", () => {
  assertEquals(estimatePayload({ label: " Pro ", total: "5000", deposit: "2500" }),
    { ok: true, row: { label: "Pro", total: 5000, deposit: 2500 } });
  assertEquals(estimatePayload({ label: "", total: "5000", deposit: "2500" }).ok, false);
  assertEquals(estimatePayload({ label: "Pro", total: "abc", deposit: "2500" }).ok, false);
  assertEquals(estimatePayload({ label: "Pro", total: "5000", deposit: "6000" }).ok, false);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `deno test --allow-read tests/portal/money-logic.test.js tests/portal/estimates-logic.test.js`
Expected: FAIL (module not found).

- [ ] **Step 3: Write the modules**

`assets/portal/money-logic.js`:

```js
// Money page and card arithmetic. Pure, so it can be tested; the database
// holds the truth and Chris marks lines paid.

export const CARD_FEE_NOTE =
  "Card processing fees aren't charged at checkout. They're added to the final balance invoice, due 7 days before the event.";

const KINDS = ["deposit", "balance", "extra"];

function num(v) {
  return v === null || v === undefined || v === "" ? null : Number(v);
}
function round2(n) {
  return Math.round(n * 100) / 100;
}

export function formatUSD(n) {
  const v = num(n);
  if (v === null || Number.isNaN(v)) return "";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(v);
}

export function shortDate(iso) {
  return new Date(iso + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

// Balance = package total + extras - every paid deposit and extra line,
// unless Chris typed an amount on the balance line.
export function balanceAmount(lines, chosenTotal) {
  const bal = lines.find((l) => l.kind === "balance");
  if (bal && num(bal.amount) !== null) return num(bal.amount);
  if (num(chosenTotal) === null) return null;
  const extras = lines.filter((l) => l.kind === "extra").reduce((s, l) => s + num(l.amount), 0);
  const paid = lines.filter((l) => l.kind !== "balance" && l.paid_on).reduce((s, l) => s + num(l.amount), 0);
  return round2(num(chosenTotal) + extras - paid);
}

export function lineAmount(line, lines, chosenTotal) {
  return line.kind === "balance" ? balanceAmount(lines, chosenTotal) : num(line.amount);
}

export function orderLines(lines) {
  return [...lines].sort((a, b) =>
    (a.sort ?? 0) - (b.sort ?? 0) || String(a.due_date || "9999").localeCompare(String(b.due_date || "9999")));
}

export function nextDue(lines, chosenTotal) {
  const open = lines.filter((l) => !l.paid_on && l.due_date)
    .sort((a, b) => a.due_date.localeCompare(b.due_date));
  if (!open.length) return null;
  const l = open[0];
  return { label: l.label, amount: lineAmount(l, lines, chosenTotal), due_date: l.due_date };
}

export function moneyCardLine(lines, chosenTotal) {
  if (!lines.length) return null;
  const next = nextDue(lines, chosenTotal);
  if (next) {
    const amount = formatUSD(next.amount);
    return `${next.label}${amount ? " " + amount : ""} due ${shortDate(next.due_date)}`;
  }
  if (lines.every((l) => l.paid_on)) return "Everything's paid";
  return null;
}

export function safeHttpsUrl(u) {
  try {
    const url = new URL(String(u || ""));
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

// Admin form -> payments row. Strings in, typed values out.
export function paymentPayload({ kind, label, amount, due, wave, paid, note }) {
  if (!KINDS.includes(kind)) return { ok: false, error: "Pick deposit, balance or extra." };
  const l = String(label || "").trim();
  if (!l || l.length > 80) return { ok: false, error: "A label needs 1 to 80 characters." };
  const a = String(amount ?? "").trim() === "" ? null : Number(amount);
  if (a === null && kind !== "balance") return { ok: false, error: "Only a balance line can leave the amount blank." };
  if (a !== null && (Number.isNaN(a) || a < 0)) return { ok: false, error: "The amount must be a number, 0 or more." };
  const w = String(wave || "").trim();
  if (w && !safeHttpsUrl(w)) return { ok: false, error: "The Wave link must start with https://" };
  const n = String(note || "").trim();
  if (n.length > 500) return { ok: false, error: "The note is too long (500 characters max)." };
  return { ok: true, row: {
    kind, label: l, amount: a === null ? null : round2(a),
    due_date: due || null, wave_url: w || null, paid_on: paid || null, note: n || null,
  } };
}
```

`assets/portal/estimates-logic.js`:

```js
// Estimates page and card logic. Pure, so it can be tested.

export function orderEstimates(list) {
  return [...list].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || String(a.label).localeCompare(String(b.label)));
}

export function canChoose(stage) {
  return stage === "quoted";
}

// While quoted the couple compares every package; after that, only the pick.
export function visibleEstimates(list, stage, chosenId) {
  const ordered = orderEstimates(list);
  return canChoose(stage) ? ordered : ordered.filter((e) => e.id === chosenId);
}

export function chosenEstimate(list, chosenId) {
  return list.find((e) => e.id === chosenId) || null;
}

export function estimatesCardLine(list, chosenId, stage) {
  if (!list.length) return null;
  const chosen = chosenEstimate(list, chosenId);
  if (chosen) return `You chose ${chosen.label}`;
  if (!canChoose(stage)) return null;
  return list.length === 1 ? "1 package to look at" : `${list.length} packages to compare`;
}

export function defaultDeposit(total) {
  return Math.round((Number(total) / 2) * 100) / 100;
}

export function estimatePayload({ label, total, deposit }) {
  const l = String(label || "").trim();
  if (!l || l.length > 80) return { ok: false, error: "A name needs 1 to 80 characters." };
  const t = Number(total), d = Number(deposit);
  if (String(total ?? "").trim() === "" || Number.isNaN(t) || t < 0) return { ok: false, error: "The total must be a number, 0 or more." };
  if (String(deposit ?? "").trim() === "" || Number.isNaN(d) || d < 0) return { ok: false, error: "The deposit must be a number, 0 or more." };
  if (d > t) return { ok: false, error: "The deposit can't be more than the total." };
  return { ok: true, row: { label: l, total: t, deposit: d } };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `deno test --allow-read tests/portal/`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add assets/portal/money-logic.js assets/portal/estimates-logic.js tests/portal/money-logic.test.js tests/portal/estimates-logic.test.js
git commit -m "feat(portal): money and estimate logic with tests"
```

---

### Task 5: `notify-pick` Edge Function

**Files:**
- Create: `supabase/functions/notify-pick/pick.ts`, `supabase/functions/notify-pick/pick_test.ts`, `supabase/functions/notify-pick/index.ts`

**Interfaces:**
- Consumes: RPC `claim_pick_notice(p_client_id)` (Task 2), Supabase env `SUPABASE_URL`, `SUPABASE_ANON_KEY`, secret `RESEND_API_KEY`.
- Produces: `POST /functions/v1/notify-pick` with the couple's `Authorization: Bearer <access token>` and body `{"clientId":"<uuid>"}`. Returns `{"sent":true}` or `{"sent":false}`; 400 on a bad body, 401 without a token.

- [ ] **Step 1: Write the failing test**

`supabase/functions/notify-pick/pick_test.ts`:

```ts
import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { escapeHtml, isUuid, pickEmail, PICK_EMAIL_TO } from "./pick.ts";

Deno.test("isUuid", () => {
  assertEquals(isUuid("00000000-0000-0000-0000-0000000000c1"), true);
  assertEquals(isUuid("nope"), false);
  assertEquals(isUuid(undefined), false);
});

Deno.test("escapeHtml", () => {
  assertEquals(escapeHtml(`<b>"A&B"</b>`), "&lt;b&gt;&quot;A&amp;B&quot;&lt;/b&gt;");
});

Deno.test("pickEmail goes to Chris, names the pick, escapes values", () => {
  const e = pickEmail({
    name: "Ana & <Ben>", wedding_date: "2027-06-05", label: "Pro", total: 5000,
    chosen_by: "Ana", chosen_at: "2026-12-14T18:00:00Z",
  });
  assertEquals(PICK_EMAIL_TO, "chris@chiduly.com");
  assertEquals(e.subject, "Ana & <Ben> chose Pro");
  assertStringIncludes(e.html, "Ana &amp; &lt;Ben&gt;");
  assertStringIncludes(e.html, "$5,000.00");
  assertStringIncludes(e.html, "Chosen by Ana");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `deno test --allow-read supabase/functions/notify-pick/`
Expected: FAIL (module not found).

- [ ] **Step 3: Write `pick.ts` and `index.ts`**

`supabase/functions/notify-pick/pick.ts`:

```ts
// Pure parts of notify-pick, kept apart so they can be tested.
export const PICK_EMAIL_TO = "chris@chiduly.com";

export type PickRow = {
  name: string; wedding_date: string; label: string; total: number | string;
  chosen_by: string | null; chosen_at: string;
};

export function isUuid(v: unknown): v is string {
  return typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function usd(n: number | string): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(n));
}

// Everything in it comes from the database, read with the couple's own access.
// The subject is plain text (Resend doesn't render it as HTML).
export function pickEmail(r: PickRow): { subject: string; html: string } {
  const when = new Date(r.chosen_at).toLocaleString("en-US", { timeZone: "America/Los_Angeles" });
  return {
    subject: `${r.name} chose ${r.label}`,
    html: `<div style="font-family: Georgia, serif; color: #1a1218;">
  <p><strong>${escapeHtml(r.name)}</strong> (${escapeHtml(r.wedding_date)}) chose <strong>${escapeHtml(r.label)}</strong>, ${escapeHtml(usd(r.total))}.</p>
  <p>Chosen by ${escapeHtml(r.chosen_by || "a member")} on ${escapeHtml(when)}.</p>
  <p>Admin: https://clients.chiduly.com/admin</p>
</div>`,
  };
}
```

`supabase/functions/notify-pick/index.ts`:

```ts
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { bearer } from "../_shared/admin.ts";
import { isUuid, pickEmail, PICK_EMAIL_TO, type PickRow } from "./pick.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";

const cors = {
  "Access-Control-Allow-Origin": "https://clients.chiduly.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const token = bearer(req);
  if (!token) return json({ error: "sign in first" }, 401);
  const body = await req.json().catch(() => ({}));
  if (!isUuid(body?.clientId)) return json({ error: "bad clientId" }, 400);

  // The couple's own session decides access: claim_pick_notice returns the
  // pick only to a member, and only once per pick.
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/claim_pick_notice`, {
    method: "POST",
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_client_id: body.clientId }),
  });
  if (!res.ok) return json({ error: "not allowed" }, 403);
  const rows = (await res.json()) as PickRow[];
  if (!Array.isArray(rows) || !rows.length) return json({ sent: false });

  const { subject, html } = pickEmail(rows[0]);
  const sent = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${RESEND_API_KEY}` },
    body: JSON.stringify({
      from: "Chi Duly Portal <notifications@send.chiduly.com>",
      to: [PICK_EMAIL_TO], subject, html,
    }),
  });
  // The pick is already saved and marked noticed; a failed email is logged, not retried.
  if (!sent.ok) console.error("notify-pick: Resend failed", sent.status, await sent.text());
  return json({ sent: sent.ok });
});
```

- [ ] **Step 4: Run tests and type check**

Run: `deno test --allow-read supabase/functions/notify-pick/ && deno check supabase/functions/notify-pick/index.ts`
Expected: PASS, no type errors.

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/notify-pick
git commit -m "feat(portal): notify-pick emails Chris once per package pick"
```

---

### Task 6: `/estimates` and `/money` pages

**Files:**
- Create: `estimates.html`, `money.html`
- Modify: `scripts/build.sh:7` (copy list), `scripts/check-sri.js:7` (`PAGES`)

**Interfaces:**
- Consumes: `requireWedding()` (returns `{ sb, session, wedding, weddings }`, `wedding` has Task 1's columns), Task 4's modules, `SUPABASE_URL` from `assets/portal/config.js`, RPC `choose_estimate`, `notify-pick`.

- [ ] **Step 1: Add the pages to the build and the SRI check, and see the checks fail**

In `scripts/build.sh` change the first `cp` line to:

```bash
cp index.html home.html todos.html estimates.html money.html admin.html spotify-selections.html 404.html dist/
```

In `scripts/check-sri.js`:

```js
const PAGES = ["index.html", "home.html", "todos.html", "estimates.html", "money.html", "admin.html", "spotify-selections.html"];
```

Run: `node scripts/check-sri.js`
Expected: FAIL (the new pages don't exist yet).

- [ ] **Step 2: Write `estimates.html`**

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Estimates · Chi Duly Productions</title>
  <meta name="robots" content="noindex">
  <link href="https://fonts.googleapis.com/css2?family=Bodoni+Moda:ital@0;1&family=Raleway:wght@400;600&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/assets/portal/portal.css">
  <style>
    .packages { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); margin-top: 16px; }
    .package { border: 1px solid var(--border); border-radius: 12px; padding: 20px; display: flex; flex-direction: column; gap: 8px; }
    .package.chosen { border-color: var(--accent); }
    .package .total { font-size: 1.6rem; }
    .package .meta { font-size: .9rem; color: var(--gray); }
    .package .actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: auto; }
  </style>
  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js" integrity="sha384-52qrr4g2otI6DO3GY9aVkrMvpcIQmZsUFXzMF3SqV/x7cWDxfdXmNBaNj1lio1MV" crossorigin="anonymous"></script>
</head>
<body>
<main>
  <div class="topbar"><a id="back" href="/home">← Home</a><button class="btn-quiet" id="out">Sign out</button></div>
  <h1>Estimates</h1>
  <p class="sub" id="intro"></p>
  <div class="packages" id="packages"></div>
  <p class="msg" id="msg" role="status" aria-live="polite"></p>
</main>
<script type="module">
  import { requireWedding, signOut } from "/assets/portal/session.js";
  import { SUPABASE_URL } from "/assets/portal/config.js";
  import { formatUSD } from "/assets/portal/money-logic.js";
  import { canChoose, visibleEstimates } from "/assets/portal/estimates-logic.js";

  document.getElementById("out").addEventListener("click", signOut);
  const { sb, session, wedding, weddings } = await requireWedding();
  const w = weddings.length > 1 ? `?w=${wedding.client_id}` : "";
  document.getElementById("back").href = "/home" + w;
  const msg = document.getElementById("msg");
  const say = (text, isError = false) => { msg.textContent = text; msg.className = "msg" + (isError ? " error" : ""); };

  const { data: estimates, error } = await sb.from("estimates").select("*").eq("client_id", wedding.client_id);
  if (error) { say("Your estimates didn't load. Refresh to try again.", true); throw error; }

  const choosing = canChoose(wedding.stage);
  const shown = visibleEstimates(estimates, wedding.stage, wedding.chosen_estimate_id);
  document.getElementById("intro").textContent = choosing
    ? (shown.length ? "Compare the packages and choose the one you want. You can change your mind until you're booked." : "Chris hasn't added your estimates yet.")
    : (shown.length ? "Your package." : "Your package will show here once Chris sets it.");

  async function openPdf(path) {
    // Open the tab now, inside the click, so a popup blocker allows it.
    const win = window.open("", "_blank");
    const { data, error } = await sb.storage.from("client-docs").createSignedUrl(path, 600);
    if (error || !data?.signedUrl) {
      if (win) win.close();
      return say("Couldn't open the PDF, try again.", true);
    }
    if (win) { win.opener = null; win.location.href = data.signedUrl; } else location.href = data.signedUrl;
  }

  async function choose(e, btn) {
    btn.disabled = true; say("Saving your choice…");
    const { error } = await sb.rpc("choose_estimate", { p_estimate_id: e.id });
    if (error) { btn.disabled = false; return say(error.message || "Couldn't save your choice, try again.", true); }
    // Tell Chris. The choice is already saved, so a failure here is only logged.
    fetch(`${SUPABASE_URL}/functions/v1/notify-pick`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + session.access_token },
      body: JSON.stringify({ clientId: wedding.client_id }),
    }).catch((err) => console.log("notify-pick failed:", err))
      .finally(() => location.reload());
  }

  const box = document.getElementById("packages");
  for (const e of shown) {
    const chosen = e.id === wedding.chosen_estimate_id;
    const card = document.createElement("div"); card.className = "package" + (chosen ? " chosen" : "");
    const h = document.createElement("h2"); h.textContent = e.label;
    const total = document.createElement("div"); total.className = "total"; total.textContent = formatUSD(e.total);
    const dep = document.createElement("div"); dep.className = "meta"; dep.textContent = `Deposit ${formatUSD(e.deposit)}`;
    const actions = document.createElement("div"); actions.className = "actions";
    if (e.pdf_path) {
      const v = document.createElement("button"); v.className = "btn-quiet"; v.textContent = "View PDF";
      v.addEventListener("click", () => openPdf(e.pdf_path));
      actions.append(v);
    }
    if (chosen) {
      const c = document.createElement("div"); c.className = "meta";
      c.textContent = wedding.chosen_by ? `Chosen by ${wedding.chosen_by}` : "Your package";
      actions.append(c);
    } else if (choosing) {
      const b = document.createElement("button"); b.className = "btn"; b.textContent = "Choose this package";
      b.addEventListener("click", () => choose(e, b));
      actions.append(b);
    }
    card.append(h, total, dep, actions);
    box.append(card);
  }
</script>
</body>
</html>
```

- [ ] **Step 3: Write `money.html`**

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Payments · Chi Duly Productions</title>
  <meta name="robots" content="noindex">
  <link href="https://fonts.googleapis.com/css2?family=Bodoni+Moda:ital@0;1&family=Raleway:wght@400;600&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/assets/portal/portal.css">
  <style>
    .line { display: flex; gap: 12px; align-items: center; padding: 14px 0; border-bottom: 1px solid var(--border); flex-wrap: wrap; }
    .line .what { flex: 1; min-width: 180px; }
    .line .meta { font-size: .85rem; color: var(--gray); }
    .line .amount { font-size: 1.1rem; min-width: 110px; text-align: right; }
    .paid { color: var(--gray); }
    .fee { font-size: .85rem; color: var(--gray); margin-top: 20px; }
  </style>
  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js" integrity="sha384-52qrr4g2otI6DO3GY9aVkrMvpcIQmZsUFXzMF3SqV/x7cWDxfdXmNBaNj1lio1MV" crossorigin="anonymous"></script>
</head>
<body>
<main>
  <div class="topbar"><a id="back" href="/home">← Home</a><button class="btn-quiet" id="out">Sign out</button></div>
  <h1>Payments</h1>
  <p class="sub" id="package"></p>
  <div id="lines"></div>
  <p class="fee" id="fee"></p>
  <p class="msg" id="msg" role="status" aria-live="polite"></p>
</main>
<script type="module">
  import { requireWedding, signOut } from "/assets/portal/session.js";
  import { CARD_FEE_NOTE, formatUSD, lineAmount, orderLines, safeHttpsUrl, shortDate } from "/assets/portal/money-logic.js";
  import { chosenEstimate } from "/assets/portal/estimates-logic.js";

  document.getElementById("out").addEventListener("click", signOut);
  const { sb, wedding, weddings } = await requireWedding();
  const w = weddings.length > 1 ? `?w=${wedding.client_id}` : "";
  document.getElementById("back").href = "/home" + w;
  const msg = document.getElementById("msg");

  const [eRes, pRes] = await Promise.all([
    sb.from("estimates").select("id, label, total").eq("client_id", wedding.client_id),
    sb.from("payments").select("*").eq("client_id", wedding.client_id),
  ]);
  if (eRes.error || pRes.error) {
    msg.className = "msg error"; msg.textContent = "Your payments didn't load. Refresh to try again.";
    throw eRes.error || pRes.error;
  }

  const chosen = chosenEstimate(eRes.data, wedding.chosen_estimate_id);
  const total = chosen ? Number(chosen.total) : null;
  document.getElementById("package").textContent = chosen
    ? `Your package: ${chosen.label}, ${formatUSD(chosen.total)}`
    : "You haven't chosen a package yet.";

  const lines = orderLines(pRes.data);
  const box = document.getElementById("lines");
  if (!lines.length) {
    const p = document.createElement("p"); p.textContent = "Chris hasn't added any payments yet."; box.append(p);
  }
  for (const l of lines) {
    const row = document.createElement("div"); row.className = "line" + (l.paid_on ? " paid" : "");
    const what = document.createElement("div"); what.className = "what";
    const t = document.createElement("div"); t.textContent = l.label;
    const meta = document.createElement("div"); meta.className = "meta";
    meta.textContent = l.paid_on ? `Paid ${shortDate(l.paid_on)}` : (l.due_date ? `Due ${shortDate(l.due_date)}` : "");
    what.append(t, meta);
    if (l.note) { const n = document.createElement("div"); n.className = "meta"; n.textContent = l.note; what.append(n); }
    const amt = document.createElement("div"); amt.className = "amount";
    const a = lineAmount(l, lines, total);
    amt.textContent = a === null ? "Amount to come" : formatUSD(a);
    row.append(what, amt);
    const link = safeHttpsUrl(l.wave_url);
    if (!l.paid_on && link) {
      const pay = document.createElement("a"); pay.className = "btn"; pay.textContent = "Pay on Wave";
      pay.href = link; pay.target = "_blank"; pay.rel = "noopener noreferrer";
      row.append(pay);
    }
    box.append(row);
  }
  document.getElementById("fee").textContent = CARD_FEE_NOTE;
</script>
</body>
</html>
```

- [ ] **Step 4: Run the page checks**

Run: `node scripts/check-sri.js && bash scripts/build.sh >/dev/null && node scripts/check-dist.js`
Expected: PASS (`dist check ok (8 pages)`).

- [ ] **Step 5: Commit**

```bash
git add estimates.html money.html scripts/build.sh scripts/check-sri.js
git commit -m "feat(portal): estimates and payments pages"
```

---

### Task 7: Home cards and the Quoted stage on Home and To-dos

**Files:**
- Modify: `home.html` (the module script)
- Modify: `todos.html` (right after `requireWedding()`)

**Interfaces:**
- Consumes: `estimatesCardLine`, `chosenEstimate` (Task 4), `moneyCardLine` (Task 4), `wedding.stage` and `wedding.chosen_estimate_id` (Task 1).

- [ ] **Step 1: Home**

In `home.html`, add these imports:

```js
  import { estimatesCardLine, chosenEstimate } from "/assets/portal/estimates-logic.js";
  import { moneyCardLine } from "/assets/portal/money-logic.js";
```

Replace everything from `const cards = document.getElementById("cards");` to the end of the script with:

```js
  const cards = document.getElementById("cards");
  const booked = wedding.stage !== "quoted";
  const [estRes, payRes, todosRes, selRes] = await Promise.all([
    sb.from("estimates").select("id, label, total").eq("client_id", wedding.client_id),
    sb.from("payments").select("*").eq("client_id", wedding.client_id),
    booked ? sb.from("todos").select("*").eq("client_id", wedding.client_id) : { data: [], error: null },
    booked ? sb.from("wedding_selections").select("section_id, spotify_url, audio_url, song_title").eq("client_key", wedding.client_key) : { data: [], error: null },
  ]);
  const qs = w ? `?${w.slice(1)}` : "";

  // Cards appear only when they have something in them.
  const estLine = estRes.error ? null : estimatesCardLine(estRes.data, wedding.chosen_estimate_id, wedding.stage);
  if (estLine) cards.append(card(`/estimates${qs}`, "Estimates", estLine));
  if (!estRes.error && !payRes.error) {
    const chosen = chosenEstimate(estRes.data, wedding.chosen_estimate_id);
    const moneyLine = moneyCardLine(payRes.data, chosen ? Number(chosen.total) : null);
    if (moneyLine) cards.append(card(`/money${qs}`, "Payments", moneyLine));
  }
  if (booked) {
    if (!todosRes.error && todosRes.data.length) {
      const open = openCount(groupTodos(todosRes.data, session.user.email));
      cards.append(card(`/todos?x=1${w}`, "To-dos", open ? `${open} open for you` : "All caught up"));
    }
    const musicHref = `/music?name=${encodeURIComponent(wedding.name)}&date=${wedding.wedding_date}`;
    const picked = selRes.error ? null : countPickedMoments(selRes.data);
    cards.append(card(musicHref, "Music",
      picked === null ? "Your music program" : picked ? `${picked} moments picked` : "Start picking your songs"));
  }
  if (estRes.error || payRes.error || todosRes.error || selRes.error) {
    const p = document.createElement("p"); p.className = "msg error";
    p.textContent = "Some details didn't load. Refresh to try again.";
    cards.append(p);
  }
```

- [ ] **Step 2: To-dos while Quoted**

In `todos.html`, directly after the line `const { sb, session, wedding, weddings } = await requireWedding();`, add:

```js
  if (wedding.stage === "quoted") {
    const main = document.querySelector("main");
    const top = main.querySelector(".topbar");
    const h = document.createElement("h1"); h.textContent = "To-dos";
    const p = document.createElement("p"); p.textContent = "Your to-do list opens once your wedding is booked.";
    main.replaceChildren(top, h, p);
    await new Promise(() => {});  // stop here without a console error, like session.js never()
  }
```

- [ ] **Step 3: Run the checks**

Run: `bash scripts/build.sh >/dev/null && node scripts/check-dist.js && deno test --allow-read tests/portal/`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add home.html todos.html
git commit -m "feat(portal): estimates and payments cards on Home; quoted weddings hide to-dos and music"
```

---

### Task 8: Admin: stage, estimates, payments

**Files:**
- Create: `assets/admin/money-admin.js`
- Modify: `assets/admin/portal-admin.js` (load data, mount the sections)

**Interfaces:**
- Consumes: `estimatePayload`, `defaultDeposit`, `orderEstimates` (Task 4); `paymentPayload`, `orderLines`, `formatUSD`, `lineAmount` (Task 4).
- Produces: `export function moneySections({ sb, el, note, client, clientId, estimates, payments, status, refresh }) -> Node[]`.

- [ ] **Step 1: Write `assets/admin/money-admin.js`**

```js
// Admin sections for phase 2: stage, estimates (PDFs in client-docs) and
// payment lines. Every database value is rendered with textContent via el().

import { defaultDeposit, estimatePayload, orderEstimates } from "/assets/portal/estimates-logic.js";
import { formatUSD, lineAmount, orderLines, paymentPayload } from "/assets/portal/money-logic.js";

const STAGES = [["quoted", "Quoted"], ["booked", "Booked"], ["closed", "Closed"]];
const KINDS = [["deposit", "Deposit"], ["balance", "Balance"], ["extra", "Extra"]];

export function moneySections({ sb, el, note, client, clientId, estimates, payments, status, refresh }) {
  const say = (text, isError = false) => status.replaceChildren(note(text, isError));
  const btn = (text, onClick) => el("button", { className: "action-btn", textContent: text, on: { click: onClick } });
  const options = (pairs, current) => pairs.map(([v, t]) => el("option", { value: v, textContent: t, selected: v === current }));

  // ── Stage ──
  const stage = el("select", {}, ...options(STAGES, client.stage));
  const saveStage = btn("Save stage", async () => {
    if (stage.value === "closed" && !confirm(`Close ${client.name}? Their sign-in stops working. Nothing is deleted.`)) return;
    const { error } = await sb.from("clients").update({ stage: stage.value }).eq("id", clientId);
    if (error) return say(error.message, true);
    refresh();
  });

  // ── Estimates ──
  async function openPdf(path) {
    const win = window.open("", "_blank");
    const { data, error } = await sb.storage.from("client-docs").createSignedUrl(path, 600);
    if (error || !data?.signedUrl) { if (win) win.close(); return say("Couldn't open the PDF: " + (error?.message || "no link"), true); }
    if (win) { win.opener = null; win.location.href = data.signedUrl; }
  }
  async function uploadPdf(file) {
    if (!file) return { path: null };
    if (file.type !== "application/pdf") return { error: "Pick a PDF file." };
    const path = `${clientId}/${crypto.randomUUID()}.pdf`;
    const { error } = await sb.storage.from("client-docs").upload(path, file, { contentType: "application/pdf", upsert: false });
    return error ? { error: error.message } : { path };
  }
  const removePdf = (path) => path ? sb.storage.from("client-docs").remove([path]) : Promise.resolve();

  const estimateRows = orderEstimates(estimates).map((e) => {
    const row = el("div", { className: "todo-row" });
    const chosen = client.chosen_estimate_id === e.id;
    const view = () => row.replaceChildren(
      el("span", { textContent: `${chosen ? "✓ " : ""}${e.label} · ${formatUSD(e.total)} · deposit ${formatUSD(e.deposit)}` }),
      e.pdf_path ? btn("PDF", () => openPdf(e.pdf_path)) : el("span", { textContent: " (no PDF)" }),
      chosen
        ? btn("Clear pick", async () => {
            const { error } = await sb.from("clients").update({ chosen_estimate_id: null, chosen_at: null, chosen_by: null }).eq("id", clientId);
            if (error) return say(error.message, true);
            refresh();
          })
        : btn("Set as chosen", async () => {
            const { error } = await sb.from("clients").update({ chosen_estimate_id: e.id, chosen_at: new Date().toISOString(), chosen_by: "Chris" }).eq("id", clientId);
            if (error) return say(error.message, true);
            refresh();
          }),
      btn("Edit", edit),
      btn("Delete", async () => {
        if (!confirm(`Delete the ${e.label} estimate${e.pdf_path ? " and its PDF" : ""}?`)) return;
        const { error } = await sb.from("estimates").delete().eq("id", e.id);
        if (error) return say(error.message, true);
        await removePdf(e.pdf_path);
        refresh();
      }),
    );
    function edit() {
      const label = el("input", { type: "text", value: e.label, maxLength: 80 });
      const total = el("input", { type: "number", step: "0.01", min: "0", value: e.total, style: "width:110px" });
      const deposit = el("input", { type: "number", step: "0.01", min: "0", value: e.deposit, style: "width:110px" });
      const file = el("input", { type: "file", accept: "application/pdf", title: "Replace the PDF (optional)" });
      row.replaceChildren(label, total, deposit, file,
        btn("Save", async (ev) => {
          const p = estimatePayload({ label: label.value, total: total.value, deposit: deposit.value });
          if (!p.ok) return say(p.error, true);
          ev.target.disabled = true;
          const up = await uploadPdf(file.files[0]);
          if (up.error) { ev.target.disabled = false; return say(up.error, true); }
          const changes = up.path ? { ...p.row, pdf_path: up.path } : p.row;
          const { error } = await sb.from("estimates").update(changes).eq("id", e.id);
          if (error) { await removePdf(up.path); ev.target.disabled = false; return say(error.message, true); }
          if (up.path) await removePdf(e.pdf_path);
          refresh();
        }),
        btn("Cancel", view),
      );
    }
    view();
    return row;
  });

  const eFile = el("input", { type: "file", accept: "application/pdf" });
  const eLabel = el("input", { type: "text", placeholder: "Name (e.g. Pro)", maxLength: 80 });
  const eTotal = el("input", { type: "number", step: "0.01", min: "0", placeholder: "Total", style: "width:110px" });
  const eDeposit = el("input", { type: "number", step: "0.01", min: "0", placeholder: "Deposit", style: "width:110px" });
  let depositTouched = false;
  eDeposit.addEventListener("input", () => { depositTouched = true; });
  eTotal.addEventListener("input", () => { if (!depositTouched && eTotal.value !== "") eDeposit.value = defaultDeposit(eTotal.value); });
  const addEstimate = btn("Add estimate", async (ev) => {
    const p = estimatePayload({ label: eLabel.value, total: eTotal.value, deposit: eDeposit.value });
    if (!p.ok) return say(p.error, true);
    ev.target.disabled = true;
    const up = await uploadPdf(eFile.files[0]);
    if (up.error) { ev.target.disabled = false; return say(up.error, true); }
    const sort = (estimates.reduce((m, x) => Math.max(m, x.sort ?? 0), 0)) + 1;
    const { error } = await sb.from("estimates").insert({ ...p.row, client_id: clientId, pdf_path: up.path, sort });
    if (error) { await removePdf(up.path); ev.target.disabled = false; return say(error.message, true); }
    refresh();
  });

  // ── Payments ──
  const chosen = estimates.find((x) => x.id === client.chosen_estimate_id);
  const chosenTotal = chosen ? Number(chosen.total) : null;
  const lines = orderLines(payments);
  const paymentRows = lines.map((l) => {
    const row = el("div", { className: "todo-row" });
    const view = () => {
      const amount = lineAmount(l, lines, chosenTotal);
      row.replaceChildren(
        el("span", { textContent:
          `${l.label} · ${amount === null ? "amount to come" : formatUSD(amount)}${l.kind === "balance" && l.amount === null ? " (auto)" : ""}` +
          `${l.due_date ? " · due " + l.due_date : ""}${l.paid_on ? " · PAID " + l.paid_on : ""}${l.wave_url ? " · Wave link" : ""}` }),
        l.paid_on
          ? btn("Mark unpaid", async () => {
              const { error } = await sb.from("payments").update({ paid_on: null }).eq("id", l.id);
              if (error) return say(error.message, true);
              refresh();
            })
          : btn("Mark paid", async () => {
              const day = prompt("Paid on (YYYY-MM-DD)", new Date().toLocaleDateString("en-CA"));
              if (!day) return;
              if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return say("That date doesn't look right.", true);
              const { error } = await sb.from("payments").update({ paid_on: day }).eq("id", l.id);
              if (error) return say(error.message, true);
              refresh();
            }),
        btn("Edit", edit),
        btn("Delete", async () => {
          if (!confirm(`Delete the ${l.label} line?`)) return;
          const { error } = await sb.from("payments").delete().eq("id", l.id);
          if (error) return say(error.message, true);
          refresh();
        }),
      );
    };
    function edit() {
      const f = paymentFields(l);
      row.replaceChildren(...f.nodes,
        btn("Save", async (ev) => {
          const p = paymentPayload(f.values());
          if (!p.ok) return say(p.error, true);
          ev.target.disabled = true;
          const { error } = await sb.from("payments").update(p.row).eq("id", l.id);
          if (error) { ev.target.disabled = false; return say(error.message, true); }
          refresh();
        }),
        btn("Cancel", view),
      );
    }
    view();
    return row;
  });

  function paymentFields(l = {}) {
    const kind = el("select", {}, ...options(KINDS, l.kind || "deposit"));
    const label = el("input", { type: "text", maxLength: 80, value: l.label || "", placeholder: "Label" });
    const amount = el("input", { type: "number", step: "0.01", min: "0", value: l.amount ?? "", placeholder: "Amount (blank = auto balance)", style: "width:120px" });
    const due = el("input", { type: "date", value: l.due_date || "", title: "Due date" });
    const wave = el("input", { type: "url", value: l.wave_url || "", placeholder: "Wave invoice link (https://…)" });
    const paid = el("input", { type: "date", value: l.paid_on || "", title: "Paid on (blank = not paid)" });
    const noteIn = el("input", { type: "text", maxLength: 500, value: l.note || "", placeholder: "Note for the couple (optional)" });
    kind.addEventListener("change", () => { if (!label.value) label.value = KINDS.find(([v]) => v === kind.value)[1]; });
    return {
      nodes: [kind, label, amount, due, wave, paid, noteIn],
      values: () => ({ kind: kind.value, label: label.value, amount: amount.value, due: due.value, wave: wave.value, paid: paid.value, note: noteIn.value }),
    };
  }
  const newLine = paymentFields();
  const addLine = btn("Add payment line", async (ev) => {
    const p = paymentPayload(newLine.values());
    if (!p.ok) return say(p.error, true);
    ev.target.disabled = true;
    const sort = (payments.reduce((m, x) => Math.max(m, x.sort ?? 0), 0)) + 1;
    const { error } = await sb.from("payments").insert({ ...p.row, client_id: clientId, sort });
    if (error) { ev.target.disabled = false; return say(error.message, true); }
    refresh();
  });

  return [
    el("h3", { textContent: "Stage" }), stage, saveStage,
    el("h3", { textContent: "Estimates" }),
    client.chosen_at ? el("p", { textContent: `Chosen ${new Date(client.chosen_at).toLocaleString()}${client.chosen_by ? " by " + client.chosen_by : ""}` }) : null,
    ...estimateRows,
    el("div", {}, eFile, eLabel, eTotal, eDeposit, addEstimate),
    el("h3", { textContent: "Payments" }),
    ...paymentRows,
    el("div", {}, ...newLine.nodes, addLine),
  ].filter(Boolean);
}
```

- [ ] **Step 2: Mount it in `portal-admin.js`**

Add the import at the top:

```js
import { moneySections } from "/assets/admin/money-admin.js";
```

Change the `Promise.all` in `openPortalPanel` to also load estimates and payments:

```js
  const [{ data: client, error: cErr }, { data: members, error: mErr }, { data: todos, error: tErr },
         { data: estimates, error: eErr }, { data: payments, error: pErr }] = await Promise.all([
    sb.from("clients").select("*").eq("id", clientId).single(),
    sb.from("client_members").select("*").eq("client_id", clientId).is("removed_at", null).order("created_at"),
    sb.from("todos").select("*").eq("client_id", clientId).order("sort"),
    sb.from("estimates").select("*").eq("client_id", clientId),
    sb.from("payments").select("*").eq("client_id", clientId),
  ]);
```

Extend `loadErrors`:

```js
  const loadErrors = [mErr && "people: " + mErr.message, tErr && "to-dos: " + tErr.message,
    eErr && "estimates: " + eErr.message, pErr && "payments: " + pErr.message].filter(Boolean);
```

In the final `d.replaceChildren(...)`, insert the new sections after `venue, saveVenue,`:

```js
    ...moneySections({ sb, el, note, client, clientId, estimates: estimates || [], payments: payments || [], status, refresh }),
```

- [ ] **Step 3: Run the checks**

Run: `bash scripts/build.sh >/dev/null && node scripts/check-dist.js && deno test --allow-read tests/portal/`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add assets/admin/money-admin.js assets/admin/portal-admin.js
git commit -m "feat(admin): stage, estimates and payment lines in the Portal panel"
```

---

### Task 9: Docs, full suite, local browser run-through

**Files:**
- Modify: `CLAUDE.md` (Key Files, Edge Functions table, Supabase Tables, Supabase Storage)
- Create (gitignored): `_backups/rollback-20261214001400.sql`

- [ ] **Step 1: Update `CLAUDE.md`**

- Key Files: add `estimates.html` (`/estimates`) and `money.html` (`/money`), the couple's estimates and payments; `assets/portal/estimates-logic.js` and `money-logic.js`; `assets/admin/money-admin.js`.
- Edge Functions table: add `| notify-pick | estimates page, after a pick | Emails Chris once per package pick. Reads the pick with the couple's own session through claim_pick_notice(), which returns it only once. |`
- Supabase Tables: add to `clients`: `stage` (quoted/booked/closed; closed drops the wedding out of member access), `chosen_estimate_id`, `chosen_at`, `chosen_by`, `pick_notified_at`. Add `estimates` and `payments` (admin writes; members read own; the pick goes through `choose_estimate()` while quoted).
- Supabase Storage: add `client-docs`: private, PDFs only, 10 MB; `<client id>/<uuid>.pdf`; members read own folder through 10-minute signed links; admin writes.

- [ ] **Step 2: Write the rollback script**

`_backups/rollback-20261214001400.sql` (gitignored):

```sql
begin;
drop policy if exists "client-docs read" on storage.objects;
drop policy if exists "client-docs admin insert" on storage.objects;
drop policy if exists "client-docs admin update" on storage.objects;
drop policy if exists "client-docs admin delete" on storage.objects;
-- The bucket is left in place if it holds files; remove them in the dashboard first.
delete from storage.buckets where id = 'client-docs' and not exists (select 1 from storage.objects where bucket_id = 'client-docs');
drop function if exists public.claim_pick_notice(uuid);
drop function if exists public.choose_estimate(uuid);
alter table public.clients drop constraint if exists clients_chosen_estimate_fk;
drop table if exists public.payments;
drop table if exists public.estimates;
-- my_weddings, is_member and is_member_of_client: restore from 20261211000100_portal_access_core.sql
-- (paste those three definitions and the my_weddings grant here before running).
alter table public.clients drop column if exists pick_notified_at, drop column if exists chosen_by,
  drop column if exists chosen_at, drop column if exists chosen_estimate_id, drop column if exists stage;
delete from supabase_migrations.schema_migrations where version = '20261214001400';
commit;
```

Then paste in the three function definitions from `20261211000100_portal_access_core.sql` (with `drop function public.my_weddings();` before re-creating it) where the comment says to.

- [ ] **Step 3: Full suite**

Run: `bash scripts/test.sh`
Expected: exit 0 (pgTAP, Deno, Node, SRI, dist).

- [ ] **Step 4: Local browser run-through**

Serve a copy of `dist/` pointed at the local stack, as in earlier QA. Copy `dist` to the scratchpad, rewrite the production Supabase URL and anon key to the local ones, and rewrite `https://clients.chiduly.com` to `http://localhost:8765`. Serve it with `python3 -m http.server 8765`. Seed one admin and one member with passwords through SQL, and sign in with `signInWithPassword` in the page. Then check:

1. Admin: set the stage to Quoted, add two estimates with PDFs (deposit pre-fills at half), add a deposit line with a Wave link and a blank-amount balance line.
2. Member: Home shows the Estimates and Payments cards and no To-dos or Music. `/todos` says it opens once booked.
3. Member: `/estimates` shows both, View PDF opens, Choose works and reloads with the pick marked. Local `notify-pick` isn't running (edge-runtime is excluded), so the failed call is logged and nothing breaks.
4. Member: `/money` shows the package, the deposit with Pay on Wave, and the balance worked out.
5. Admin: mark the deposit paid. The member's Money shows Paid, the balance drops by the deposit, and the Home card moves to the balance.
6. Admin: set Booked. The member sees only the pick, with no button. To-dos and Music cards show.
7. Admin: set Closed. The member's Home says "No wedding here yet".

- [ ] **Step 5: Commit**

```bash
git add CLAUDE.md
git commit -m "docs: phase 2 tables, pages, bucket and notify-pick"
```

---

### Task 10: Review, ship, check live

- [ ] **Step 1:** Run `/review`, or a code-reviewer subagent, on `git diff main...HEAD`. Fix confirmed findings with a test for each.
- [ ] **Step 2:** Push the branch and open the PR. Chris runs `bash _backups/run-push-0800.sh` in a terminal tab and types the database password. Claude never handles it.
- [ ] **Step 3:** Deploy the function: `supabase functions deploy notify-pick --project-ref lfnlftxqdelcrmbceiob --no-verify-jwt --use-api`.
- [ ] **Step 4:** Live checks with the public key:
  - `estimates` and `payments` answer 401/42501 to anon.
  - `my_weddings` works.
  - The `client-docs` bucket is private.
  - Every existing client row is `booked` (Chris confirms in admin, or check with the admin session).
- [ ] **Step 5:** Merge. After Cloudflare deploys, load `/estimates` and `/money` live and confirm they redirect to sign-in when signed out, with no console errors. Never switch on or invite a real couple.
