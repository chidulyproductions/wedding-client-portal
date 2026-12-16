# Booking Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Estimates and Payments pages with one Booking page that leads with the estimate until the deposit is paid and with the invoice after, lets couples suggest add-ons, and lets them review and sign their contract on the page (or upload a signed copy).

**Architecture:** Static page `booking.html` reading Supabase under row-level security, with pure logic in `assets/portal/booking-logic.js`. The contract template and renderer are plain JS in `supabase/functions/_shared/contract/`, imported by the Edge Functions and copied to `/assets/contract/` by the build, so page, admin preview and PDF all render the same words. Every contract or signature write goes through two Edge Functions (`contract-issue`, `contract-sign`) that call service-role-only SQL functions, so each write is one transaction.

**Tech Stack:** Supabase Postgres (RLS, pgTAP), Supabase Edge Functions (Deno 2), pdf-lib 1.17.1 via `npm:`, Resend, plain ES modules in the browser, Cloudflare Pages.

**Spec:** `docs/designs/booking-page.md`

## Global Constraints

- Tier 1 (signatures, client files, payment links): `/review` before pushing, `/qa` after deploying.
- This repo is public. Never commit real surnames, per-couple amounts, Wave invoice links, filled contracts or signatures. Test data uses `Ana & Ben`, `Cy & Di`, `@test.invalid` emails.
- No email ever goes to a couple. Only Chris (`chris@chiduly.com`) is emailed: on a signature and on an add-on note change.
- Everything read from the database reaches the page through `textContent` / DOM methods, never markup strings.
- Times and IPs on a signature come from the server, never the browser.
- Chris's read-only preview (`preview === true` from `requireWedding()`) hides every write control.
- Live testing only on the test wedding Madison & Mitchell (`a3ce4829-933f-417c-b855-70f120f1ac37`), never a real couple.
- Back up and write a rollback script before `supabase db push`.
- Write paths in source as `/assets/…` (versioned by `scripts/version-assets.js`); a new top-level file is served only once listed in `scripts/build.sh`.
- No invented contract terms: Issue is refused until Chris has saved every standard term and his Artist signature.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Before you start

```bash
cd "/Users/chiduly/00_CodeVibing/00_ClaudeCode/00_Wedding Business/wcp-phase-1"
git pull && git switch -c feat/booking-page
colima start && supabase start -x vector   # needed for pgTAP (first start downloads ~12 GB of images)
```

Test commands used below:

- pgTAP: `supabase test db`
- Deno: `deno test --allow-read tests/portal/ supabase/functions/`
- Everything: `bash scripts/test.sh`

## File map

| File | Responsibility |
|---|---|
| `supabase/migrations/20261215003000_booking.sql` | Tables `addon_requests`, `contract_terms`, `contracts`, `contract_signatures`; functions `save_addon_request`, `claim_addon_notice`, `my_contract`, `contract_for_signing`, `admin_issue_contract`, `admin_attach_signed_contract`, `record_contract_signature`; PNG allowed in `client-docs` |
| `supabase/tests/database/200_booking.test.sql` | pgTAP for all of the above |
| `assets/portal/booking-logic.js` | Pure: deposit state, layout phase, Home card line, add-on status line |
| `tests/portal/booking-logic.test.js` | Deno tests for it |
| `supabase/functions/_shared/contract/template-2026-v1.js` | The 2026 contract text with `{{blanks}}` |
| `supabase/functions/_shared/contract/render.js` | Pure: `renderContract`, `contractBlocks`, `contractFieldDefaults`, `FIELDS`, `TERM_FIELDS`, `sha256Hex` |
| `supabase/functions/_shared/contract/render_test.js` | Deno tests |
| `supabase/functions/_shared/contract/pdf.ts` | `buildContractPdf`, `winAnsi` |
| `supabase/functions/_shared/contract/pdf_test.ts` | Deno tests |
| `supabase/functions/_shared/contract/store.ts` | Service-role REST + Storage calls shared by both contract functions |
| `supabase/functions/_shared/email.ts` | `CHRIS_EMAIL`, `escapeHtml`, `sendResend` |
| `supabase/functions/contract-issue/{index,handler,handler_test}.ts` | Admin: issue, rebuild PDF, attach a paper-signed PDF |
| `supabase/functions/contract-sign/{index,handler,handler_test}.ts` | Couple: sign on the page, or upload a signed copy |
| `supabase/functions/notify-addon/{index,handler,handler_test}.ts` | Emails Chris once per add-on note change |
| `assets/portal/signature-pad.js` | The drawing canvas |
| `assets/portal/booking.css` | Page styles (moved from the two old pages, plus new blocks) |
| `booking.html` | The page |
| `estimates.html`, `money.html` | Become forwarding stubs to `/booking` |
| `assets/portal/nav.js`, `tests/portal/nav.test.js` | One `booking` section |
| `home.html` | One Booking card |
| `assets/admin/contract-admin.js` | Admin: standard terms + Artist signature, contract fields, preview, issue, reissue, rebuild, attach paper copy, add-on note + Mark handled |
| `assets/admin/portal-admin.js` | Mounts the new admin sections |
| `scripts/build.sh` | Ships `booking.html` and `/assets/contract/` |
| `CLAUDE.md`, `TODOS.md` | Docs |

---

### Task 1: Database (tables, functions, rules)

**Files:**
- Create: `supabase/migrations/20261215003000_booking.sql`
- Test: `supabase/tests/database/200_booking.test.sql`

**Interfaces:**
- Produces (SQL, used by Tasks 5–9):
  - `save_addon_request(p_client_id uuid, p_body text) returns timestamptz` (authenticated)
  - `claim_addon_notice(p_client_id uuid) returns table(name text, wedding_date date, body text, updated_by text, updated_at timestamptz)` (authenticated)
  - `my_contract(p_client_id uuid) returns table(contract_id uuid, source text, status text, issued_at timestamptz, signed_at timestamptz, body text, body_sha256 text, unsigned_pdf_path text, signed_pdf_path text, signers jsonb, i_signed boolean, has_upload boolean)` (authenticated)
  - `contract_for_signing(p_contract_id uuid) returns table(contract_id uuid, client_id uuid, client_name text, wedding_date date, body_sha256 text, status text, member_id uuid, member_email text, member_name text, already_signed boolean, has_upload boolean, any_signed boolean)` (authenticated)
  - `admin_issue_contract(p_client_id uuid, p_template_version text, p_terms_version int, p_fields jsonb, p_body text, p_sha text, p_pdf_path text) returns uuid` (service_role only)
  - `admin_attach_signed_contract(p_client_id uuid, p_pdf_path text) returns uuid` (service_role only)
  - `record_contract_signature(p_contract_id uuid, p_member_id uuid, p_email text, p_typed_name text, p_signature_path text, p_uploaded_pdf_path text, p_method text, p_ip text, p_user_agent text, p_sha text) returns uuid` (service_role only). Raises `P0001` with message `stale` (superseded or text changed) or `closed` (an upload already settled it, or an upload onto a signed contract); `23505` on a second signature by the same member.

- [ ] **Step 1: Write the failing pgTAP test**

Create `supabase/tests/database/200_booking.test.sql`:

```sql
begin;
select no_plan();

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b2', 'ben@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b3', 'cy@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b4', 'pat@test.invalid', now());
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.clients (id, name, wedding_date, email, portal_on, stage) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true, 'booked'),
  ('00000000-0000-0000-0000-0000000000c2', 'Cy & Di', '2027-07-10', 'cy@test.invalid', true, 'booked');
insert into public.client_members (id, client_id, email, display_name, role) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana', 'couple'),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000c1', 'ben@test.invalid', 'Ben', 'couple'),
  ('00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000c2', 'cy@test.invalid', 'Cy', 'couple'),
  ('00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000c1', 'pat@test.invalid', 'Pat', 'planner');

-- ── Add-on requests ──
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select lives_ok($$ select public.save_addon_request('00000000-0000-0000-0000-0000000000c1', '  Uplights please  ') $$, 'couple saves a note');
select is((select body from public.addon_requests), 'Uplights please', 'note is trimmed and readable');
select is((select updated_by from public.addon_requests), 'Ana', 'note records who');
select is((select count(*)::int from public.claim_addon_notice('00000000-0000-0000-0000-0000000000c1')), 1, 'first claim returns the note');
select is((select count(*)::int from public.claim_addon_notice('00000000-0000-0000-0000-0000000000c1')), 0, 'second claim returns nothing');
select lives_ok($$ select public.save_addon_request('00000000-0000-0000-0000-0000000000c1', 'Uplights please') $$, 'same text again');
select is((select count(*)::int from public.claim_addon_notice('00000000-0000-0000-0000-0000000000c1')), 0, 'unchanged text: no new email');
select throws_ok($$ select public.save_addon_request('00000000-0000-0000-0000-0000000000c1', repeat('x', 1001)) $$, '22001', null, 'over 1,000 characters refused');
select throws_ok($$ select public.save_addon_request('00000000-0000-0000-0000-0000000000c2', 'hi') $$, '42501', null, 'another wedding refused');
select throws_ok($$ insert into public.addon_requests (client_id, body) values ('00000000-0000-0000-0000-0000000000c2', 'x') $$, '42501', null, 'no direct insert');
reset role;

update public.addon_requests set handled_at = now() where client_id = '00000000-0000-0000-0000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"ben@test.invalid","role":"authenticated"}', true);
select lives_ok($$ select public.save_addon_request('00000000-0000-0000-0000-0000000000c1', 'Uplights and a sub') $$, 'partner edits the note');
select ok((select handled_at is null from public.addon_requests), 'an edit clears Mark handled');
select is((select updated_by from public.addon_requests), 'Ben', 'edit records the partner');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b4","email":"pat@test.invalid","role":"authenticated"}', true);
select throws_ok($$ select public.save_addon_request('00000000-0000-0000-0000-0000000000c1', 'x') $$, '42501', null, 'planner cannot write');
select is((select count(*)::int from public.addon_requests), 0, 'planner cannot read');
reset role;

update public.clients set locked = true where id = '00000000-0000-0000-0000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select throws_ok($$ select public.save_addon_request('00000000-0000-0000-0000-0000000000c1', 'y') $$, '42501', null, 'locked wedding refused');
reset role;
update public.clients set locked = false where id = '00000000-0000-0000-0000-0000000000c1';

set local role anon;
select throws_ok($$ select public.save_addon_request('00000000-0000-0000-0000-0000000000c1', 'x') $$, '42501', null, 'anon has no execute');
reset role;

-- ── Contracts ──
insert into public.contract_terms (late_fee_pct, load_in_hours, extra_labor_rate, music_due_days, timeline_due_days,
  damage_due_days, cancel_free_days, cancel_full_days, cancel_mid_pct, reschedule_months, force_majeure_months, artist_name, artist_signature_path)
values (1.5, 2, 75, 30, 14, 30, 180, 60, 50, 12, 12, 'Chris D.', '_artist/sig.png');
select throws_ok($$ insert into public.contract_terms (late_fee_pct, load_in_hours, extra_labor_rate, music_due_days, timeline_due_days,
  damage_due_days, cancel_free_days, cancel_full_days, cancel_mid_pct, reschedule_months, force_majeure_months, artist_name)
  values (1, 2, 0, 30, 14, 30, 60, 60, 50, 12, 12, 'x') $$, '23514', null, 'full-fee threshold must be below the free threshold');

select lives_ok($$ select public.admin_issue_contract('00000000-0000-0000-0000-0000000000c1', 'wedding-2026-v1',
  (select max(version) from public.contract_terms), '{}'::jsonb, 'Body one', 'sha-one', 'c1/contracts/one.pdf') $$, 'service issues a contract');
select is((select count(*)::int from public.contracts where status = 'issued'), 1, 'one issued contract');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select throws_ok($$ select public.admin_issue_contract('00000000-0000-0000-0000-0000000000c1', 'v', 1, '{}'::jsonb, 'b', 's', 'p') $$, '42501', null, 'couple cannot issue');
select throws_ok($$ select public.record_contract_signature(null, null, null, null, null, null, 'portal', null, null, null) $$, '42501', null, 'couple cannot record directly');
select is((select count(*)::int from public.contracts), 0, 'contracts table is admin-only');
select is((select count(*)::int from public.contract_signatures), 0, 'signatures table is admin-only');
select is((select body from public.my_contract('00000000-0000-0000-0000-0000000000c1')), 'Body one', 'member reads the contract through my_contract');
select is((select count(*)::int from public.my_contract('00000000-0000-0000-0000-0000000000c2')), 0, 'not another wedding''s');
select is((select member_name from public.contract_for_signing((select contract_id from public.my_contract('00000000-0000-0000-0000-0000000000c1')))), 'Ana', 'contract_for_signing names the member');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b4","email":"pat@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from public.my_contract('00000000-0000-0000-0000-0000000000c1')), 0, 'planner sees no contract');
select is((select count(*)::int from public.contract_for_signing((select id from public.contracts limit 1))), 0, 'planner cannot sign');
reset role;

-- Signing (as the service role would)
select throws_ok($$ select public.record_contract_signature((select id from public.contracts where status = 'issued'),
  '00000000-0000-0000-0000-0000000000d1', 'ana@test.invalid', 'Ana Example', 'c1/contracts/sig.png', null, 'portal', '203.0.113.9', 'UA', 'wrong-sha') $$,
  'P0001', 'stale', 'wrong fingerprint refused');
select lives_ok($$ select public.record_contract_signature((select id from public.contracts where status = 'issued'),
  '00000000-0000-0000-0000-0000000000d1', 'ana@test.invalid', 'Ana Example', 'c1/contracts/sig.png', null, 'portal', '203.0.113.9', 'UA', 'sha-one') $$,
  'first signature recorded');
select is((select status from public.contracts where client_id = '00000000-0000-0000-0000-0000000000c1' and status <> 'superseded'), 'signed', 'contract is signed');
select throws_ok($$ select public.record_contract_signature((select id from public.contracts where status = 'signed'),
  '00000000-0000-0000-0000-0000000000d1', 'ana@test.invalid', 'Ana Example', 'c1/contracts/sig2.png', null, 'portal', null, null, 'sha-one') $$,
  '23505', null, 'same member cannot sign twice');
select throws_ok($$ select public.record_contract_signature((select id from public.contracts where status = 'signed'),
  '00000000-0000-0000-0000-0000000000d2', 'ben@test.invalid', null, null, 'c1/contracts/up.pdf', 'upload', null, null, 'sha-one') $$,
  'P0001', 'closed', 'no upload onto a signed contract');
select lives_ok($$ select public.record_contract_signature((select id from public.contracts where status = 'signed'),
  '00000000-0000-0000-0000-0000000000d2', 'ben@test.invalid', 'Ben Example', 'c1/contracts/sig3.png', null, 'portal', null, null, 'sha-one') $$,
  'partner signs too');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select jsonb_array_length(signers) from public.my_contract('00000000-0000-0000-0000-0000000000c1')), 2, 'two signers listed');
select ok((select i_signed from public.my_contract('00000000-0000-0000-0000-0000000000c1')), 'i_signed for Ana');
select ok((select not (signers::text like '%203.0.113.9%') from public.my_contract('00000000-0000-0000-0000-0000000000c1')), 'my_contract never returns the IP');
reset role;

-- Reissue keeps the signed one as superseded
select lives_ok($$ select public.admin_issue_contract('00000000-0000-0000-0000-0000000000c1', 'wedding-2026-v1',
  (select max(version) from public.contract_terms), '{}'::jsonb, 'Body two', 'sha-two', 'c1/contracts/two.pdf') $$, 'reissue');
select is((select count(*)::int from public.contracts where client_id = '00000000-0000-0000-0000-0000000000c1'), 2, 'old contract kept');
select is((select status from public.contracts where body = 'Body one'), 'superseded', 'old one superseded');
select throws_ok($$ select public.record_contract_signature((select id from public.contracts where body = 'Body one'),
  '00000000-0000-0000-0000-0000000000d2', 'ben@test.invalid', 'Ben', 'p', null, 'portal', null, null, 'sha-one') $$,
  'P0001', 'stale', 'cannot sign a superseded contract');
select throws_ok($$ insert into public.contracts (client_id, status, source, signed_pdf_path) values ('00000000-0000-0000-0000-0000000000c1', 'signed', 'uploaded', 'x.pdf') $$,
  '23505', null, 'only one current contract per wedding');

-- Upload settles a contract; no portal signing after it
select lives_ok($$ select public.record_contract_signature((select id from public.contracts where body = 'Body two'),
  '00000000-0000-0000-0000-0000000000d2', 'ben@test.invalid', null, null, 'c1/contracts/up.pdf', 'upload', null, null, 'sha-two') $$, 'upload signs');
select is((select signed_pdf_path from public.contracts where body = 'Body two'), 'c1/contracts/up.pdf', 'uploaded file is the signed PDF');
select throws_ok($$ select public.record_contract_signature((select id from public.contracts where body = 'Body two'),
  '00000000-0000-0000-0000-0000000000d1', 'ana@test.invalid', 'Ana', 'p', null, 'portal', null, null, 'sha-two') $$,
  'P0001', 'closed', 'no portal signature after an upload');

-- Paper copy attached by Chris to a wedding with no issued contract
select lives_ok($$ select public.admin_attach_signed_contract('00000000-0000-0000-0000-0000000000c2', 'c2/contracts/paper.pdf') $$, 'attach paper copy');
select is((select status || '/' || source from public.contracts where client_id = '00000000-0000-0000-0000-0000000000c2'), 'signed/uploaded', 'paper copy is a signed upload');

-- PNG signatures fit in client-docs
select ok((select 'image/png' = any(allowed_mime_types) from storage.buckets where id = 'client-docs'), 'client-docs takes PNG');

select * from finish();
rollback;
```

- [ ] **Step 2: Run it to see it fail**

Run: `supabase test db`
Expected: FAIL in `200_booking.test.sql` (function `save_addon_request` does not exist).

- [ ] **Step 3: Write the migration**

Create `supabase/migrations/20261215003000_booking.sql`:

```sql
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
  client_id         uuid not null references public.clients(id) on delete cascade,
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
    and k.status in ('issued', 'signed')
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
```

- [ ] **Step 4: Run the tests**

Run: `supabase db reset && supabase test db`
Expected: every file passes, including `200_booking.test.sql`. If the test's `insert into public.client_members (id, …)` fails because `id` is not a column, check `\d public.client_members` and use its key column in both the test and `contract_signatures.member_id`.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261215003000_booking.sql supabase/tests/database/200_booking.test.sql
git commit -m "feat(db): add-on requests, contract terms, contracts and signatures

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Booking page logic

**Files:**
- Create: `assets/portal/booking-logic.js`
- Test: `tests/portal/booking-logic.test.js`

**Interfaces:**
- Consumes: `formatUSD`, `shortDate`, `lineAmount`, `nextDue` from `assets/portal/money-logic.js`; `chosenEstimate` from `assets/portal/estimates-logic.js`.
- Produces:
  - `depositPaid(payments: Line[]): boolean`
  - `bookingPhase(payments: Line[]): "estimate" | "invoice"`
  - `depositWaitsForContract(contract: MyContract | null): boolean` (true while an issued contract has no signature)
  - `bookingCardLine({ stage, estimates, chosenId, payments, contract, today? }): string | null`
  - `addonStatusLine(row: { updated_at, updated_by, handled_at } | null, today?): string`

- [ ] **Step 1: Write the failing test**

Create `tests/portal/booking-logic.test.js`:

```js
import { assertEquals } from "jsr:@std/assert@1";
import {
  addonStatusLine, bookingCardLine, bookingPhase, depositPaid, depositWaitsForContract,
} from "../../assets/portal/booking-logic.js";

const today = new Date("2026-12-20T12:00:00");
const dep = (paid) => ({ kind: "deposit", label: "Deposit", amount: 1000, due_date: "2027-01-10", paid_on: paid ? "2026-12-01" : null, sort: 1 });
const bal = (paid) => ({ kind: "balance", label: "Balance", amount: null, due_date: "2027-06-01", paid_on: paid ? "2027-05-20" : null, sort: 2 });
const est = [{ id: "e1", label: "Basic", total: 2000 }, { id: "e2", label: "Pro", total: 4000 }];
const issued = { status: "issued", signers: [] };
const signed = { status: "signed", signers: [{ name: "Ana" }] };

Deno.test("depositPaid: the deposit line decides", () => {
  assertEquals(depositPaid([dep(false), bal(false)]), false);
  assertEquals(depositPaid([dep(true), bal(false)]), true);
});
Deno.test("depositPaid: no deposit line, a paid balance counts", () => {
  assertEquals(depositPaid([bal(true)]), true);
  assertEquals(depositPaid([bal(false)]), false);
  assertEquals(depositPaid([]), false);
  assertEquals(depositPaid(null), false);
});
Deno.test("bookingPhase follows the deposit", () => {
  assertEquals(bookingPhase([dep(false)]), "estimate");
  assertEquals(bookingPhase([dep(true)]), "invoice");
});
Deno.test("depositWaitsForContract only while issued and unsigned", () => {
  assertEquals(depositWaitsForContract(null), false);
  assertEquals(depositWaitsForContract(issued), true);
  assertEquals(depositWaitsForContract(signed), false);
});
Deno.test("card: quoted with no pick compares packages", () => {
  assertEquals(bookingCardLine({ stage: "quoted", estimates: est, chosenId: null, payments: [], contract: null, today }), "2 packages to compare");
});
Deno.test("card: contract waiting comes first", () => {
  assertEquals(bookingCardLine({ stage: "booked", estimates: est, chosenId: "e2", payments: [dep(false), bal(false)], contract: issued, today }), "Next: sign your contract");
  assertEquals(bookingCardLine({ stage: "booked", estimates: est, chosenId: "e2", payments: [dep(true), bal(false)], contract: issued, today }), "Next: sign your contract");
});
Deno.test("card: signed, deposit unpaid", () => {
  assertEquals(bookingCardLine({ stage: "booked", estimates: est, chosenId: "e2", payments: [dep(false), bal(false)], contract: signed, today }),
    "Next: pay your deposit ($1,000.00, due Jan 10, 2027)");
});
Deno.test("card: deposit paid, balance due", () => {
  assertEquals(bookingCardLine({ stage: "booked", estimates: est, chosenId: "e2", payments: [dep(true), bal(false)], contract: signed, today }),
    "Balance $3,000.00 due Jun 1, 2027");
});
Deno.test("card: all paid", () => {
  assertEquals(bookingCardLine({ stage: "booked", estimates: est, chosenId: "e2", payments: [dep(true), bal(true)], contract: signed, today }), "All paid · Contract signed");
  assertEquals(bookingCardLine({ stage: "booked", estimates: est, chosenId: "e2", payments: [dep(true), bal(true)], contract: null, today }), "All paid");
});
Deno.test("card: nothing to show", () => {
  assertEquals(bookingCardLine({ stage: "booked", estimates: [], chosenId: null, payments: [], contract: null, today }), null);
});
Deno.test("addonStatusLine", () => {
  assertEquals(addonStatusLine(null, today), "");
  assertEquals(addonStatusLine({ updated_at: "2026-12-02T18:00:00Z", updated_by: "Ana", handled_at: null }, today), "Last updated Dec 2 by Ana");
  assertEquals(addonStatusLine({ updated_at: "2026-12-02T18:00:00Z", updated_by: "Ana", handled_at: "2026-12-03T18:00:00Z" }, today),
    "Last updated Dec 2 by Ana · Chris has seen this");
  assertEquals(addonStatusLine({ updated_at: "2026-12-04T18:00:00Z", updated_by: null, handled_at: "2026-12-03T18:00:00Z" }, today), "Last updated Dec 4");
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `deno test --allow-read tests/portal/booking-logic.test.js`
Expected: FAIL, module not found.

- [ ] **Step 3: Write the module**

Create `assets/portal/booking-logic.js`:

```js
// Booking page and Home card logic. Pure, so it can be tested. The page leads
// with the estimate until the deposit is paid, then with the invoice
// (docs/designs/booking-page.md).

import { formatUSD, lineAmount, nextDue, shortDate } from "./money-logic.js";
import { chosenEstimate } from "./estimates-logic.js";

// A wedding with no deposit line (paid in one go) counts as past the deposit
// once any deposit or balance line is paid.
export function depositPaid(payments) {
  const lines = payments || [];
  const deposits = lines.filter((l) => l.kind === "deposit");
  if (deposits.length) return deposits.some((l) => !!l.paid_on);
  return lines.some((l) => l.kind === "balance" && !!l.paid_on);
}

export function bookingPhase(payments) {
  return depositPaid(payments) ? "invoice" : "estimate";
}

// A nudge, not a lock: Wave's own invoice email still lets anyone pay.
export function depositWaitsForContract(contract) {
  return !!contract && contract.status === "issued";
}

export function bookingCardLine({ stage, estimates, chosenId, payments, contract, today = new Date() }) {
  const lines = payments || [];
  const list = estimates || [];
  if (depositWaitsForContract(contract)) return "Next: sign your contract";
  const chosen = chosenEstimate(list, chosenId);
  const total = chosen ? Number(chosen.total) : null;
  if (!depositPaid(lines)) {
    const d = lines.find((l) => l.kind === "deposit" && !l.paid_on);
    if (d) {
      const due = d.due_date ? `, due ${shortDate(d.due_date, today)}` : "";
      return `Next: pay your deposit (${formatUSD(lineAmount(d, lines, total))}${due})`;
    }
    if (stage === "quoted" && !chosen && list.length) {
      return list.length === 1 ? "1 package to look at" : `${list.length} packages to compare`;
    }
    return null;
  }
  const next = nextDue(lines, total);
  if (next) return `${next.label} ${formatUSD(next.amount)} due ${shortDate(next.due_date, today)}`;
  if (lines.length && lines.every((l) => l.paid_on)) {
    return contract && contract.status === "signed" ? "All paid · Contract signed" : "All paid";
  }
  return null;
}

export function addonStatusLine(row, today = new Date()) {
  if (!row || !row.updated_at) return "";
  const day = shortDate(row.updated_at.slice(0, 10), today);
  const who = row.updated_by ? ` by ${row.updated_by}` : "";
  const seen = row.handled_at && row.handled_at >= row.updated_at ? " · Chris has seen this" : "";
  return `Last updated ${day}${who}${seen}`;
}
```

- [ ] **Step 4: Run the test**

Run: `deno test --allow-read tests/portal/booking-logic.test.js`
Expected: PASS (11 tests). If "due Jan 10, 2027" differs, `shortDate` shows the year only when it differs from `today`'s year; the test's `today` is in 2026 on purpose.

- [ ] **Step 5: Commit**

```bash
git add assets/portal/booking-logic.js tests/portal/booking-logic.test.js
git commit -m "feat(portal): booking page logic (deposit state, card line, add-on status)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Contract template and renderer

**Files:**
- Create: `supabase/functions/_shared/contract/template-2026-v1.js`
- Create: `supabase/functions/_shared/contract/render.js`
- Test: `supabase/functions/_shared/contract/render_test.js`

**Interfaces:**
- Produces:
  - `TEMPLATE_2026_V1: { version: "wedding-2026-v1", text: string }` (`#` title, `##` heading, `• ` bullet, blank line between paragraphs, `{{key}}` blanks; `{{key?}}` may be empty)
  - `CURRENT_TEMPLATE = "wedding-2026-v1"`, `TEMPLATES: Record<string, {version, text}>`
  - `FIELDS: {key, label, optional?}[]` (per-wedding), `TERM_FIELDS: {key, label, kind: "pct"|"money"|"int"|"num"|"text"}[]`
  - `class MissingFieldsError extends Error { keys: string[] }`
  - `renderContract(template, fields, terms): string` (throws `MissingFieldsError`)
  - `contractFieldDefaults({ wedding, chosen, planner }): Record<string,string>`
  - `contractBlocks(body: string): {type: "title"|"h"|"p"|"li", text: string}[]`
  - `sha256Hex(text: string): Promise<string>`

- [ ] **Step 1: Write the failing test**

Create `supabase/functions/_shared/contract/render_test.js`:

```js
import { assertEquals, assertRejects, assertThrows, assert } from "jsr:@std/assert@1";
import {
  contractBlocks, contractFieldDefaults, CURRENT_TEMPLATE, FIELDS, MissingFieldsError, renderContract, sha256Hex, TEMPLATES, TERM_FIELDS,
} from "./render.js";

const terms = {
  late_fee_pct: 1.5, load_in_hours: 2, extra_labor_rate: 75, music_due_days: 30, timeline_due_days: 14,
  damage_due_days: 30, cancel_free_days: 180, cancel_full_days: 60, cancel_mid_pct: 50,
  reschedule_months: 12, force_majeure_months: 12, artist_name: "Chris D.",
};
const fields = {
  contract_date: "December 15, 2026", artist: "Chi Duly Productions", purchaser: "Ana Example & Ben Example",
  place_1: "Test Lodge", place_2: "", place_3: "Sisters, OR", event_date: "June 5, 2027",
  performance_window: "Per final timeline", purchaser_contact: "ana@test.invalid", day_of_contact: "Pat (planner)",
  guest_count: "120", wave_invoice_no: "123456", total_fee: "$4,000.00", travel_from: "N/A", travel_to: "N/A",
  travel_cap: "N/A", lodging: "N/A", supplied_music_due: "May 1, 2027",
};
const T = TEMPLATES[CURRENT_TEMPLATE];

Deno.test("every blank is filled", () => {
  const body = renderContract(T, fields, terms);
  assert(!body.includes("{{"), "no placeholder left");
  assert(!body.includes("____"), "no underscores left");
  assert(body.includes("Ana Example & Ben Example"));
  assert(body.includes("late fee of 1.5% per month"));
  assert(body.includes("billed at $75.00"));
  assert(body.includes("• 180 or more days before the event: nothing more."));
  assert(body.includes("• 60 to 179 days before the event: 50% of the total fee"));
  assert(body.includes("• Fewer than 60 days before the event: 100% of the total fee."));
});
Deno.test("all 20 sections are there", () => {
  const body = renderContract(T, fields, terms);
  for (let n = 1; n <= 20; n++) assert(body.includes(`\n## ${n}. `), `section ${n}`);
});
Deno.test("an optional blank may be empty, and its line goes away", () => {
  const body = renderContract(T, fields, terms);
  assert(body.includes("Test Lodge\nSisters, OR"));
});
Deno.test("a missing field or term is refused with every key named", () => {
  const e = assertThrows(() => renderContract(T, { ...fields, purchaser: " ", guest_count: "" }, { ...terms, late_fee_pct: null }), MissingFieldsError);
  assertEquals(e.keys.sort(), ["guest_count", "late_fee_pct", "purchaser"]);
});
Deno.test("FIELDS and TERM_FIELDS cover every placeholder", () => {
  const keys = new Set([...FIELDS.map((f) => f.key), ...TERM_FIELDS.map((f) => f.key), "cancel_mid_to"]);
  for (const m of T.text.matchAll(/\{\{(\w+)\??\}\}/g)) assert(keys.has(m[1]), m[1]);
});
Deno.test("defaults come from the wedding and the package", () => {
  const d = contractFieldDefaults({
    wedding: { name: "Ana & Ben", wedding_date: "2027-06-05", venue: "Test Lodge", email: "ana@test.invalid" },
    chosen: { total: 4000, wave_number: "123456" },
    planner: { display_name: "Pat", email: "pat@test.invalid" },
  });
  assertEquals(d.purchaser, "Ana & Ben");
  assertEquals(d.event_date, "June 5, 2027");
  assertEquals(d.total_fee, "$4,000.00");
  assertEquals(d.wave_invoice_no, "123456");
  assertEquals(d.day_of_contact, "Pat, pat@test.invalid");
  assertEquals(d.place_1, "Test Lodge");
  assertEquals(d.travel_cap, "N/A");
  assertEquals(d.performance_window, "Per final timeline");
});
Deno.test("blocks for the page", () => {
  const b = contractBlocks("# Title\n\n## 1. Heading\nFirst line\nsecond line\n\n• a bullet");
  assertEquals(b, [
    { type: "title", text: "Title" },
    { type: "h", text: "1. Heading" },
    { type: "p", text: "First line\nsecond line" },
    { type: "li", text: "a bullet" },
  ]);
});
Deno.test("sha256Hex is stable", async () => {
  assertEquals(await sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `deno test --allow-read supabase/functions/_shared/contract/render_test.js`
Expected: FAIL, module not found.

- [ ] **Step 3: Write the template**

Create `supabase/functions/_shared/contract/template-2026-v1.js`. The text is the 2026 agreement (`+00_Upcoming Weddings/DJAgreement_CHIDULY_Template 2026.pdf`) word for word, with each blank replaced by a `{{key}}`. Money placeholders carry their own `$`.

```js
// The 2026 wedding performance contract, word for word from
// DJAgreement_CHIDULY_Template 2026.pdf, with each blank as a {{key}}.
// A changed contract is a NEW file and version (wedding-2027-v1, …): an issued
// contract records the version it was rendered from. Never edit this text.
// Markup: "# " title, "## " heading, "• " bullet, blank line between paragraphs.
export const TEMPLATE_2026_V1 = {
  version: "wedding-2026-v1",
  text: `# Chi Duly Productions · PERFORMANCE CONTRACT: Wedding Event

This contract is herewith dated {{contract_date}} by and between {{artist}} (hereinafter referred to as the “Artist”), and {{purchaser}} (hereinafter referred to as the “Purchaser”). Purchaser hereby agrees to engage Artist to provide the agreed upon services. This is a binding agreement between both parties.

## Place of Engagement
{{place_1}}
{{place_2?}}
{{place_3?}}

## Date and Time of Show
Date: {{event_date}}
Time (performance window): {{performance_window}}

## Contacts and Guest Count
Purchaser email / phone: {{purchaser_contact}}
Day-of contact (planner or coordinator): {{day_of_contact}}
Approximate guest count: {{guest_count}}

## Performance Services Description
The Artist is contracted to perform entertainment services and will provide all sound equipment, equipment set up/tear down, sound check, and live DJ set for agreed upon set time. Services and equipment are as listed on Wave estimate / invoice no. {{wave_invoice_no}} (the “Wave Invoice”). Artist uses wired microphones only.

## Compensation
Total fee: {{total_fee}}

## Travel/Additional Compensation
All transportation costs including roundtrip airfare from {{travel_from}} to {{travel_to}} will be paid by Purchaser, to be paid in full within 7 days of the airfare booking. Artist will be held responsible for any transportation costs exceeding {{travel_cap}}. For events reached by driving, a $150 travel fee applies when the round trip is over one hour. Lodging (if needed): {{lodging}}

## Terms and Conditions
Plain-English terms. Each numbered section is part of the contract.

## 1. Services and Equipment
Artist provides the sound equipment, wired microphones (up to two mic locations), set up and tear down, sound check, and the live DJ set listed on the Wave Invoice. Artist does not use wireless microphones. Anything not listed on the Wave Invoice is not included unless both parties agree in writing.

## 2. Performance Window and Overtime
Artist performs during the window written above. If the window is not final at signing, the final timeline sets it. Time past the window is overtime. Overtime is $250 per hour, billed in half-hour increments, unless Artist and Purchaser agree to other terms on site. Overtime is subject to Artist’s availability and venue rules.

## 3. Fee, Deposit and Payment
• Payment methods: ACH bank transfer, Venmo, Cash App, or credit card through the Wave invoice.
• Deposit: A 50% deposit secures the date. Upon receipt and clearance of the deposit, Artist confirms the booking and reserves the date. The deposit is non-refundable.
• Final balance: The remaining 50% is due 7 days before the event.
• Card fees: Card processing fees (2.9% + $0.60 for Visa, Mastercard and Discover; 3.4% + $0.60 for American Express, or Wave’s then-current rates) are not charged at checkout. Fees on any card payment, including the deposit, are added to the final balance invoice, which is due 7 days before the event.
• Late payment: Amounts unpaid after the due date accrue a late fee of {{late_fee_pct}} per month. Artist may withhold services if the balance is not paid in full before load-in.

## 4. Travel, Lodging and Parking
Travel costs and the driving fee are as stated in the Travel section above. If an overnight stay is needed, Purchaser provides or reimburses lodging as written there. Purchaser makes sure Artist has vehicle access, parking near the setup area, and load-in starting {{load_in_hours}} hours before the performance window. Extra labor caused by restricted access is billed at {{extra_labor_rate}}.

## 5. Bonus or Additional Events
A welcome party, after party, or any other extra event listed in this contract or the Wave Invoice and marked complimentary is a bonus. It has no cash value, is not credited or refunded if it is cancelled or shortened, and follows these same terms. Cancelling a bonus event does not reduce the fee.

## 6. Power, Setup Area and Weather
Purchaser provides: (a) a level, dry setup area of about 6 ft by 6 ft; (b) at least two dedicated, grounded 15–20 amp circuits within 25 ft of the setup area, not shared with other loads; and (c) for outdoor setups, overhead shelter and shade for Artist and equipment.

Artist may delay, pause, or stop the performance if weather, power, or the setup area is unsafe for people or equipment. The fee stays due. Artist will resume as soon as it is safe.

## 7. Venue Rules, Volume and Curfew
Artist follows venue sound limits and curfew. A volume limit or early end imposed by the venue or authorities is not a breach and does not reduce the fee. Purchaser agrees not to hold Artist responsible for noise violations or any other event-related violations. If a citation is issued to Artist for sound or other event-related activity, Purchaser pays all fees incurred.

## 8. Music, Requests and Licensing
• Music selections and do-not-play list are due in the client portal {{music_due_days}} days before the event. The final timeline is due {{timeline_due_days}} days before. Later changes are at Artist’s discretion.
• Artist follows Purchaser’s written music program and do-not-play list. Guest requests are played at Artist’s discretion.
• Music Purchaser supplies is due by {{supplied_music_due}}, must be lawfully obtained, and Artist is not responsible for poor quality or missing files.
• Purchaser or the venue is responsible for any public-performance licenses (such as ASCAP, BMI, SESAC) the location requires.
• Custom song edits and the rehearsal track are for Purchaser’s private use at this event. Artist keeps ownership.

## 9. Breaks and Vendor Meal
For events over 5 hours, Purchaser provides Artist a vendor meal and short breaks (about 5 minutes per hour). Recorded music continues during breaks.

## 10. Safety, Guest Conduct and Equipment
Artist may pause or end the performance if the setting is unsafe, if a guest harasses Artist or is too intoxicated to be safe, or if guests interfere with equipment. The fee stays due. Purchaser will have the venue or security address the issue.

Purchaser pays the repair or replacement cost of any Artist equipment damaged or stolen by Purchaser, guests, or other attendees, invited or otherwise. Payment is due within {{damage_due_days}} days of Artist’s invoice.

## 11. Cancellation by Purchaser
Purchaser must cancel in writing. The deposit is not refunded. Beyond the deposit, Purchaser owes:
• {{cancel_free_days}} or more days before the event: nothing more.
• {{cancel_full_days}} to {{cancel_mid_to}} days before the event: {{cancel_mid_pct}} of the total fee, with the deposit counted toward it.
• Fewer than {{cancel_full_days}} days before the event: 100% of the total fee.
The parties agree these amounts are a reasonable estimate of Artist’s lost bookings and are not a penalty.

## 12. Rescheduling
Purchaser may move the date once, in writing, at no fee if Artist is available and the new date is within {{reschedule_months}} months. The deposit moves with the date. Any other date change is handled as a cancellation under the Cancellation by Purchaser section.

## 13. Cancellation or Substitute by Artist
If Artist cannot perform for any reason, including illness or emergency, Artist will provide a qualified substitute DJ of equal or greater professional ability, experience, and reputation, who follows all terms of this contract and the music program. Artist will tell Purchaser as soon as possible. If no substitute performs, Artist refunds all fees paid. That refund is Purchaser’s only remedy.

## 14. Force Majeure
Neither party is liable for failing to perform because of events beyond their control, such as government action, severe weather, wildfire or smoke, road closure, venue closure, power failure, or natural disaster. The affected party gives notice as soon as possible. The parties will move the event to a mutually agreed date within {{force_majeure_months}} months at no added fee, applying amounts paid to the new date. If no new date works, Artist refunds amounts paid less documented costs that cannot be recovered. Artist illness is handled under the previous section, not this one.

## 15. Limit of Liability
Artist’s total liability under this contract is limited to the fees Purchaser has paid. Artist is not liable for lost enjoyment, indirect, or consequential damages.

## 16. Indemnification
Each party will cover the other for third-party claims caused by its own negligence. Purchaser is responsible for the conduct of its guests and invitees, and covers Artist for claims arising from that conduct.

## 17. Photo and Video
Artist may use photos and video from the event for promotion unless Purchaser opts out in writing before the event.

## 18. Governing Law and Disputes
Oregon law governs this contract. The parties will first try mediation. Any lawsuit must be filed in the courts of Multnomah County, Oregon. In any action to enforce this contract, the prevailing party recovers reasonable attorney fees and costs.

## 19. Entire Agreement and Changes
This contract, with the Wave Invoice, is the entire agreement and replaces earlier discussions. If the two conflict, this contract controls. Changes must be in writing and signed or confirmed by email by both parties. If any term is unenforceable, the rest stays in effect.

## 20. Electronic Signatures
The parties agree to sign and deliver this contract electronically. Electronic signatures and signed counterparts have the same effect as originals.

By signing below each party recognizes and agrees to perform all terms laid out above.`,
};
```

Two wording changes from the PDF are deliberate and must be shown to Chris at review: section 4's "as stated in the Travel section on page 1" becomes "…Travel section above" (the portal text has no pages), and the cancellation bullet's "______ to ______" pair is driven by two terms (the full-fee threshold, and one less than the free threshold).

- [ ] **Step 4: Write the renderer**

Create `supabase/functions/_shared/contract/render.js`:

```js
// Renders a contract template into its final plain text. Pure and shared:
// the Booking page, the admin preview and the Edge Functions all import this
// file, so every copy shows the same words. Browser path: /assets/contract/render.js
// (copied by scripts/build.sh).
import { TEMPLATE_2026_V1 } from "./template-2026-v1.js";

export const TEMPLATES = { [TEMPLATE_2026_V1.version]: TEMPLATE_2026_V1 };
export const CURRENT_TEMPLATE = TEMPLATE_2026_V1.version;

export const FIELDS = [
  { key: "contract_date", label: "Contract date (set on Issue)" },
  { key: "artist", label: "Artist" },
  { key: "purchaser", label: "Purchaser (full legal names)" },
  { key: "place_1", label: "Place of engagement, line 1" },
  { key: "place_2", label: "Place, line 2", optional: true },
  { key: "place_3", label: "Place, line 3", optional: true },
  { key: "event_date", label: "Date" },
  { key: "performance_window", label: "Performance window" },
  { key: "purchaser_contact", label: "Purchaser email / phone" },
  { key: "day_of_contact", label: "Day-of contact" },
  { key: "guest_count", label: "Approximate guest count" },
  { key: "wave_invoice_no", label: "Wave estimate / invoice no." },
  { key: "total_fee", label: "Total fee" },
  { key: "travel_from", label: "Airfare from" },
  { key: "travel_to", label: "Airfare to" },
  { key: "travel_cap", label: "Transportation cap" },
  { key: "lodging", label: "Lodging" },
  { key: "supplied_music_due", label: "Purchaser-supplied music due by" },
];

export const TERM_FIELDS = [
  { key: "late_fee_pct", label: "Late fee (% per month)", kind: "pct" },
  { key: "load_in_hours", label: "Load-in starts (hours before)", kind: "num" },
  { key: "extra_labor_rate", label: "Extra labor rate ($)", kind: "money" },
  { key: "music_due_days", label: "Music selections due (days before)", kind: "int" },
  { key: "timeline_due_days", label: "Final timeline due (days before)", kind: "int" },
  { key: "damage_due_days", label: "Damage payment due (days after invoice)", kind: "int" },
  { key: "cancel_free_days", label: "Cancel: nothing more owed at this many days or more", kind: "int" },
  { key: "cancel_full_days", label: "Cancel: 100% owed at fewer than this many days", kind: "int" },
  { key: "cancel_mid_pct", label: "Cancel: % owed in between", kind: "pct" },
  { key: "reschedule_months", label: "Reschedule window (months)", kind: "int" },
  { key: "force_majeure_months", label: "Force majeure window (months)", kind: "int" },
  { key: "artist_name", label: "Your printed name (Artist block)", kind: "text" },
];

export class MissingFieldsError extends Error {
  constructor(keys) {
    super(`Fill in: ${keys.join(", ")}`);
    this.name = "MissingFieldsError";
    this.keys = keys;
  }
}

const money = (n) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(n));
const blank = (v) => v === null || v === undefined || String(v).trim() === "";

function termText(f, v) {
  if (f.kind === "pct") return `${Number(v)}%`;
  if (f.kind === "money") return money(v);
  return String(v).trim();
}

export function renderContract(template, fields, terms) {
  const values = {};
  const missing = [];
  for (const f of FIELDS) {
    const v = fields?.[f.key];
    if (blank(v)) { if (!f.optional) missing.push(f.key); values[f.key] = ""; }
    else values[f.key] = String(v).trim();
  }
  for (const f of TERM_FIELDS) {
    const v = terms?.[f.key];
    if (blank(v)) missing.push(f.key);
    else values[f.key] = termText(f, v);
  }
  if (!blank(terms?.cancel_free_days)) values.cancel_mid_to = String(Number(terms.cancel_free_days) - 1);
  if (missing.length) throw new MissingFieldsError(missing);
  const lines = template.text.split("\n").flatMap((line) => {
    const optional = /^\{\{(\w+)\?\}\}$/.exec(line.trim());
    if (optional) return values[optional[1]] ? [values[optional[1]]] : [];  // an empty optional line goes away
    return [line.replace(/\{\{(\w+)\??\}\}/g, (_, k) => values[k] ?? "")];
  });
  return lines.join("\n");
}

const longDate = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

export function contractFieldDefaults({ wedding, chosen, planner }) {
  return {
    contract_date: "",
    artist: "Chi Duly Productions",
    purchaser: wedding?.name ?? "",
    place_1: wedding?.venue ?? "",
    place_2: "",
    place_3: "",
    event_date: wedding?.wedding_date ? longDate(wedding.wedding_date) : "",
    performance_window: "Per final timeline",
    purchaser_contact: wedding?.email ?? "",
    day_of_contact: planner ? [planner.display_name, planner.email].filter(Boolean).join(", ") : "",
    guest_count: "",
    wave_invoice_no: chosen?.wave_number ?? "",
    total_fee: chosen && chosen.total !== null && chosen.total !== undefined ? money(chosen.total) : "",
    travel_from: "N/A",
    travel_to: "N/A",
    travel_cap: "N/A",
    lodging: "N/A",
    supplied_music_due: "",
  };
}

// The body as blocks for the page (built with textContent there).
export function contractBlocks(body) {
  const out = [];
  for (const chunk of String(body).split(/\n\s*\n/)) {
    let para = [];
    const flush = () => { if (para.length) { out.push({ type: "p", text: para.join("\n") }); para = []; } };
    for (const line of chunk.split("\n")) {
      if (line.startsWith("# ")) { flush(); out.push({ type: "title", text: line.slice(2) }); }
      else if (line.startsWith("## ")) { flush(); out.push({ type: "h", text: line.slice(3) }); }
      else if (line.startsWith("• ")) { flush(); out.push({ type: "li", text: line.slice(2) }); }
      else if (line.trim()) para.push(line);
    }
    flush();
  }
  return out;
}

export async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
```

- [ ] **Step 5: Run the test**

Run: `deno test --allow-read supabase/functions/_shared/contract/render_test.js`
Expected: PASS (8 tests).

- [ ] **Step 6: Commit**

```bash
git add supabase/functions/_shared/contract/
git commit -m "feat(contract): 2026 contract template and shared renderer

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Contract PDF builder

**Files:**
- Create: `supabase/functions/_shared/contract/pdf.ts`
- Test: `supabase/functions/_shared/contract/pdf_test.ts`

**Interfaces:**
- Consumes: `contractBlocks` from `./render.js`.
- Produces:
  - `type PdfSigner = { name: string; email: string | null; method: "portal" | "upload" | "admin_upload"; signedAt: string; ip: string | null; userAgent: string | null; sha256: string | null; png: Uint8Array | null }`
  - `buildContractPdf(o: { body: string; sha256: string; issuedAt: string; artist: { name: string; date: string; png: Uint8Array | null }; signers: PdfSigner[] }): Promise<Uint8Array>`
  - `winAnsi(s: string): string`

- [ ] **Step 1: Write the failing test**

Create `supabase/functions/_shared/contract/pdf_test.ts`:

```ts
import { assert, assertEquals } from "jsr:@std/assert@1";
import { PDFDocument } from "npm:pdf-lib@1.17.1";
import { buildContractPdf, winAnsi } from "./pdf.ts";

// A 1×1 transparent PNG.
const PNG = Uint8Array.from(atob(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
const body = "# Chi Duly Productions · PERFORMANCE CONTRACT: Wedding Event\n\n## 1. Services\n" +
  "Long paragraph ".repeat(400) + "\n\n• bullet “quoted” — 15–20 amp";

Deno.test("winAnsi keeps what Helvetica can draw and replaces the rest", () => {
  assertEquals(winAnsi("“Ana” – 15—20 • é"), "“Ana” – 15—20 • é");
  assertEquals(winAnsi("a − b ≥ c 李"), "a - b >= c ?");
  assertEquals(winAnsi("tab\there"), "tab here");
});

Deno.test("builds an unsigned contract", async () => {
  const bytes = await buildContractPdf({ body, sha256: "ab".repeat(32), issuedAt: "2026-12-15T18:00:00Z",
    artist: { name: "Chris D.", date: "December 15, 2026", png: PNG }, signers: [] });
  assertEquals(new TextDecoder().decode(bytes.slice(0, 5)), "%PDF-");
  const doc = await PDFDocument.load(bytes);
  assert(doc.getPageCount() >= 2, "long text wraps onto a second page");
});

Deno.test("adds the signing record page", async () => {
  const signer = { name: "Ana Example 李", email: "ana@test.invalid", method: "portal" as const, signedAt: "2026-12-16T01:02:03Z",
    ip: "203.0.113.9", userAgent: "UA", sha256: "ab".repeat(32), png: PNG };
  const unsigned = await PDFDocument.load(await buildContractPdf({ body, sha256: "ab".repeat(32), issuedAt: "2026-12-15T18:00:00Z",
    artist: { name: "Chris D.", date: "December 15, 2026", png: PNG }, signers: [] }));
  const signed = await PDFDocument.load(await buildContractPdf({ body, sha256: "ab".repeat(32), issuedAt: "2026-12-15T18:00:00Z",
    artist: { name: "Chris D.", date: "December 15, 2026", png: PNG }, signers: [signer, { ...signer, name: "Ben", email: "ben@test.invalid" }] }));
  // The signing record starts on its own page, so a signed copy is always longer.
  assert(signed.getPageCount() > unsigned.getPageCount());
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `deno test --allow-read --allow-net supabase/functions/_shared/contract/pdf_test.ts`
Expected: FAIL, module not found. (`--allow-net` lets Deno fetch `npm:pdf-lib` the first time; later runs use the cache.)

- [ ] **Step 3: Write the builder**

Create `supabase/functions/_shared/contract/pdf.ts`:

```ts
// Builds the contract PDF: the text, the Artist and Purchaser signature blocks
// and, once anyone has signed, a signing record page. pdf-lib's standard fonts
// only draw WinAnsi (Windows-1252), so every string passes through winAnsi().
import { PDFDocument, PDFFont, PDFPage, rgb, StandardFonts } from "npm:pdf-lib@1.17.1";
import { contractBlocks } from "./render.js";

export type PdfSigner = {
  name: string; email: string | null; method: "portal" | "upload" | "admin_upload";
  signedAt: string; ip: string | null; userAgent: string | null; sha256: string | null; png: Uint8Array | null;
};

// Windows-1252's extra characters above 0x7F (0x80–0x9F block).
const CP1252 = new Set([..."€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ"].map((c) => c.codePointAt(0)!));
const SWAP: Record<string, string> = { "−": "-", "‐": "-", "‑": "-", "≥": ">=", "≤": "<=", "\t": " ", " ": " " };

export function winAnsi(s: string): string {
  let out = "";
  for (const ch of s) {
    if (SWAP[ch] !== undefined) { out += SWAP[ch]; continue; }
    const cp = ch.codePointAt(0)!;
    out += (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff) || CP1252.has(cp) ? ch : "?";
  }
  return out;
}

const W = 612, H = 792, M = 54, SIZE = 10, LEAD = 13.5;
const FOOTER = "Chi Duly Productions · Wedding Performance Contract";

type Ctx = { doc: PDFDocument; page: PDFPage; y: number; font: PDFFont; bold: PDFFont };

function newPage(c: Ctx) {
  c.page = c.doc.addPage([W, H]);
  c.y = H - M;
}
function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const raw of winAnsi(text).split("\n")) {
    let line = "";
    for (const word of raw.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > width && line) { out.push(line); line = word; }
      else line = next;
    }
    out.push(line);
  }
  return out;
}
function write(c: Ctx, text: string, opts: { font?: PDFFont; size?: number; indent?: number; gap?: number } = {}) {
  const font = opts.font ?? c.font, size = opts.size ?? SIZE, indent = opts.indent ?? 0;
  for (const line of wrap(text, font, size, W - 2 * M - indent)) {
    if (c.y < M + 30) newPage(c);
    c.page.drawText(line, { x: M + indent, y: c.y, size, font, color: rgb(0, 0, 0) });
    c.y -= size * 1.35;
  }
  c.y -= opts.gap ?? 4;
}
async function drawSignature(c: Ctx, png: Uint8Array | null) {
  if (c.y < M + 90) newPage(c);
  if (png) {
    const img = await c.doc.embedPng(png);
    const scale = Math.min(180 / img.width, 50 / img.height);
    c.page.drawImage(img, { x: M, y: c.y - 50, width: img.width * scale, height: img.height * scale });
  }
  c.page.drawLine({ start: { x: M, y: c.y - 54 }, end: { x: M + 220, y: c.y - 54 }, thickness: 0.6 });
  c.y -= 66;
}
const pacific = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: "America/Los_Angeles", dateStyle: "long", timeStyle: "long" });
const dateOnly = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", month: "long", day: "numeric", year: "numeric" });

export async function buildContractPdf(o: {
  body: string; sha256: string; issuedAt: string;
  artist: { name: string; date: string; png: Uint8Array | null };
  signers: PdfSigner[];
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle("Chi Duly Productions · Wedding Performance Contract");
  const c: Ctx = { doc, page: doc.addPage([W, H]), y: H - M, font: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold) };

  for (const b of contractBlocks(o.body)) {
    if (b.type === "title") write(c, b.text, { font: c.bold, size: 14, gap: 10 });
    else if (b.type === "h") { c.y -= 4; write(c, b.text, { font: c.bold, size: 11, gap: 2 }); }
    else if (b.type === "li") write(c, "• " + b.text, { indent: 10 });
    else write(c, b.text, { gap: 8 });
  }

  // Signature blocks
  c.y -= 10;
  write(c, "AGREED TO BY: “THE ARTIST”", { font: c.bold });
  await drawSignature(c, o.artist.png);
  write(c, `${o.artist.name} / ${o.artist.date}`);
  write(c, "(an authorized signatory)", { size: 8, gap: 14 });
  write(c, "AGREED TO BY: “PURCHASER”", { font: c.bold });
  const portal = o.signers.filter((s) => s.method === "portal");
  if (!portal.length) {
    await drawSignature(c, null);
    write(c, "Printed Name / Date");
  }
  for (const s of portal) {
    await drawSignature(c, s.png);
    write(c, `${s.name} / ${dateOnly(s.signedAt)}`);
  }
  write(c, "(an authorized signatory)", { size: 8 });

  // Signing record
  if (o.signers.length) {
    newPage(c);
    write(c, "Signing record", { font: c.bold, size: 13, gap: 8 });
    write(c, `Contract issued: ${pacific(o.issuedAt)}`);
    write(c, `Fingerprint of the contract text (SHA-256): ${o.sha256}`, { size: 8, gap: 12 });
    for (const s of o.signers) {
      write(c, s.name, { font: c.bold });
      const how = s.method === "portal" ? "Signed electronically in the client portal (typed name, drawn signature, e-sign consent)"
        : s.method === "upload" ? "Uploaded a signed copy in the client portal" : "Signed copy attached by Chi Duly Productions";
      for (const line of [
        how,
        s.email ? `Email: ${s.email}` : "",
        `Time: ${pacific(s.signedAt)} (${s.signedAt} UTC)`,
        s.ip ? `IP address: ${s.ip}` : "",
        s.userAgent ? `Browser: ${s.userAgent}` : "",
        s.sha256 ? `Text fingerprint seen when signing: ${s.sha256}` : "",
      ].filter(Boolean)) write(c, line, { size: 9, indent: 10, gap: 1 });
      c.y -= 10;
    }
  }

  const pages = doc.getPages();
  pages.forEach((p, i) => p.drawText(winAnsi(`${FOOTER} · Page ${i + 1} of ${pages.length}`),
    { x: M, y: 30, size: 8, font: c.font, color: rgb(0.4, 0.4, 0.4) }));
  return await doc.save();
}
```

- [ ] **Step 4: Run the test**

Run: `deno test --allow-read --allow-net supabase/functions/_shared/contract/pdf_test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Add `--allow-net` to the test script so the npm import resolves**

In `scripts/test.sh`, change the Deno line to:

```bash
deno test --allow-read --allow-net tests/portal/ supabase/functions/
```

and the matching line in `CLAUDE.md` ("The pieces alone") the same way.

- [ ] **Step 6: Commit**

```bash
git add supabase/functions/_shared/contract/pdf.ts supabase/functions/_shared/contract/pdf_test.ts scripts/test.sh CLAUDE.md
git commit -m "feat(contract): PDF builder with signature blocks and signing record

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Shared store and email helpers

**Files:**
- Create: `supabase/functions/_shared/contract/store.ts`
- Create: `supabase/functions/_shared/email.ts`
- Test: `supabase/functions/_shared/email_test.ts`

**Interfaces:**
- Consumes: `ServiceEnv`, `serviceEnv()` from `../_shared/admin.ts`; `PdfSigner`, `buildContractPdf` from `./pdf.ts`.
- Produces:
  - `type Terms` (DB row of `contract_terms`), `type ContractRow` (DB row of `contracts`), `type SigRow` (DB row of `contract_signatures`)
  - `type Store = { latestTerms(): Promise<Terms|null>; termsByVersion(v: number): Promise<Terms|null>; contractById(id: string): Promise<ContractRow|null>; signatures(contractId: string): Promise<SigRow[]>; rpc(fn: string, args: Record<string, unknown>): Promise<{ ok: boolean; status: number; data: unknown; error: string }>; userRpc(token: string, fn: string, args: Record<string, unknown>): Promise<{ ok: boolean; data: unknown }>; setSignedPdf(id: string, path: string): Promise<void>; upload(path: string, bytes: Uint8Array, type: string): Promise<void>; download(path: string): Promise<Uint8Array|null> }`
  - `makeStore(env: ServiceEnv, anonKey: string): Store`
  - `signedPdfBytes(store: Store, contract: ContractRow, sigs: SigRow[]): Promise<Uint8Array>`
  - `CHRIS_EMAIL = "chris@chiduly.com"`, `escapeHtml(s: string): string`, `sendResend(apiKey: string, to: string[], subject: string, html: string): Promise<boolean>`

- [ ] **Step 1: Write the failing test**

Create `supabase/functions/_shared/email_test.ts`:

```ts
import { assertEquals } from "jsr:@std/assert@1";
import { escapeHtml } from "./email.ts";

Deno.test("escapeHtml escapes markup", () => {
  assertEquals(escapeHtml(`<b>"Ana" & 'Ben'</b>`), "&lt;b&gt;&quot;Ana&quot; &amp; &#39;Ben&#39;&lt;/b&gt;");
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `deno test --allow-read supabase/functions/_shared/email_test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Write `email.ts`**

```ts
// Emails from the portal. Only Chris is ever emailed (no couple emails).
export const CHRIS_EMAIL = "chris@chiduly.com";

export function escapeHtml(s: string): string {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

export async function sendResend(apiKey: string, to: string[], subject: string, html: string): Promise<boolean> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ from: "Chi Duly Portal <notifications@send.chiduly.com>", to, subject, html }),
  });
  if (!res.ok) console.error("Resend failed", res.status, await res.text());
  return res.ok;
}
```

- [ ] **Step 4: Write `store.ts`**

```ts
// Service-role database and Storage calls for the two contract functions.
// Kept out of the handlers so the handlers can be tested with fakes.
import type { ServiceEnv } from "../admin.ts";
import { buildContractPdf, type PdfSigner } from "./pdf.ts";

export type Terms = {
  version: number; late_fee_pct: number; load_in_hours: number; extra_labor_rate: number; music_due_days: number;
  timeline_due_days: number; damage_due_days: number; cancel_free_days: number; cancel_full_days: number;
  cancel_mid_pct: number; reschedule_months: number; force_majeure_months: number; artist_name: string;
  artist_signature_path: string | null;
};
export type ContractRow = {
  id: string; client_id: string; source: "issued" | "uploaded"; template_version: string | null; terms_version: number | null;
  body: string | null; body_sha256: string | null; status: "issued" | "signed" | "superseded";
  issued_at: string; signed_at: string | null; unsigned_pdf_path: string | null; signed_pdf_path: string | null;
};
export type SigRow = {
  id: string; contract_id: string; member_id: string | null; email: string | null; typed_name: string | null;
  signature_path: string | null; uploaded_pdf_path: string | null; method: "portal" | "upload" | "admin_upload";
  signed_at: string; ip: string | null; user_agent: string | null; text_sha256: string | null;
};
export type Store = {
  latestTerms(): Promise<Terms | null>;
  termsByVersion(v: number): Promise<Terms | null>;
  contractById(id: string): Promise<ContractRow | null>;
  signatures(contractId: string): Promise<SigRow[]>;
  rpc(fn: string, args: Record<string, unknown>): Promise<{ ok: boolean; status: number; data: unknown; error: string }>;
  userRpc(token: string, fn: string, args: Record<string, unknown>): Promise<{ ok: boolean; data: unknown }>;
  setSignedPdf(id: string, path: string): Promise<void>;
  upload(path: string, bytes: Uint8Array, type: string): Promise<void>;
  download(path: string): Promise<Uint8Array | null>;
};

export function makeStore(env: ServiceEnv, anonKey: string): Store {
  const svc = { apikey: env.serviceKey, Authorization: `Bearer ${env.serviceKey}` };
  const eq = (v: string | number) => `eq.${encodeURIComponent(String(v))}`;
  async function get<T>(path: string): Promise<T[]> {
    const res = await fetch(`${env.url}/rest/v1/${path}`, { headers: svc });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    return await res.json();
  }
  return {
    async latestTerms() { return (await get<Terms>("contract_terms?select=*&order=version.desc&limit=1"))[0] ?? null; },
    async termsByVersion(v) { return (await get<Terms>(`contract_terms?select=*&version=${eq(v)}`))[0] ?? null; },
    async contractById(id) { return (await get<ContractRow>(`contracts?select=*&id=${eq(id)}`))[0] ?? null; },
    async signatures(contractId) { return await get<SigRow>(`contract_signatures?select=*&contract_id=${eq(contractId)}&order=signed_at.asc`); },
    async rpc(fn, args) {
      const res = await fetch(`${env.url}/rest/v1/rpc/${fn}`, {
        method: "POST", headers: { ...svc, "Content-Type": "application/json" }, body: JSON.stringify(args),
      });
      const text = await res.text();
      let data: unknown = null; try { data = JSON.parse(text); } catch { data = text; }
      const error = res.ok ? "" : String((data as { message?: string })?.message ?? text);
      return { ok: res.ok, status: res.status, data, error };
    },
    async userRpc(token, fn, args) {
      const res = await fetch(`${env.url}/rest/v1/rpc/${fn}`, {
        method: "POST", headers: { apikey: anonKey, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(args),
      });
      return { ok: res.ok, data: res.ok ? await res.json() : null };
    },
    async setSignedPdf(id, path) {
      const res = await fetch(`${env.url}/rest/v1/contracts?id=${eq(id)}`, {
        method: "PATCH", headers: { ...svc, "Content-Type": "application/json" }, body: JSON.stringify({ signed_pdf_path: path }),
      });
      if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    },
    async upload(path, bytes, type) {
      const res = await fetch(`${env.url}/storage/v1/object/client-docs/${path}`, {
        method: "POST", headers: { ...svc, "Content-Type": type, "x-upsert": "false" }, body: bytes,
      });
      if (!res.ok) throw new Error(`upload ${res.status} ${await res.text()}`);
    },
    async download(path) {
      const res = await fetch(`${env.url}/storage/v1/object/client-docs/${path}`, { headers: svc });
      return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
    },
  };
}

// The signed PDF for an issued contract, rebuilt from its frozen body and
// every portal signature so far.
export async function signedPdfBytes(store: Store, contract: ContractRow, sigs: SigRow[]): Promise<Uint8Array> {
  const terms = contract.terms_version ? await store.termsByVersion(contract.terms_version) : null;
  const artistPng = terms?.artist_signature_path ? await store.download(terms.artist_signature_path) : null;
  const signers: PdfSigner[] = [];
  for (const s of sigs) {
    signers.push({
      name: s.typed_name ?? "Signed copy", email: s.email, method: s.method, signedAt: s.signed_at,
      ip: s.ip, userAgent: s.user_agent, sha256: s.text_sha256,
      png: s.signature_path ? await store.download(s.signature_path) : null,
    });
  }
  return buildContractPdf({
    body: contract.body ?? "", sha256: contract.body_sha256 ?? "", issuedAt: contract.issued_at,
    artist: { name: terms?.artist_name ?? "", date: new Date(contract.issued_at).toLocaleDateString("en-US",
      { timeZone: "America/Los_Angeles", month: "long", day: "numeric", year: "numeric" }), png: artistPng },
    signers,
  });
}
```

- [ ] **Step 5: Run tests and type-check**

Run: `deno test --allow-read supabase/functions/_shared/email_test.ts && deno check supabase/functions/_shared/contract/store.ts`
Expected: PASS; check reports no errors.

- [ ] **Step 6: Commit**

```bash
git add supabase/functions/_shared/email.ts supabase/functions/_shared/email_test.ts supabase/functions/_shared/contract/store.ts
git commit -m "feat(contract): shared store and email helpers

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: `contract-issue` Edge Function (admin)

**Files:**
- Create: `supabase/functions/contract-issue/handler.ts`, `index.ts`
- Test: `supabase/functions/contract-issue/handler_test.ts`

**Interfaces:**
- Consumes: `Store`, `Terms`, `signedPdfBytes` (Task 5); `renderContract`, `TEMPLATES`, `CURRENT_TEMPLATE`, `MissingFieldsError`, `sha256Hex` (Task 3); `buildContractPdf` (Task 4); `bearer` from `../_shared/admin.ts`.
- Produces (HTTP, called by `contract-admin.js` in Task 10):
  - JSON `{ action: "issue", clientId, fields }` → `200 { contractId }`; `400 { error, missing? }`; `401`; `403`
  - JSON `{ action: "rebuild", contractId }` → `200 { path }`
  - multipart `action=attach`, `clientId`, `file` (PDF ≤ 10 MB) → `200 { contractId }`

- [ ] **Step 1: Write the failing test**

Create `supabase/functions/contract-issue/handler_test.ts`:

```ts
import { assert, assertEquals } from "jsr:@std/assert@1";
import { handle, type Deps } from "./handler.ts";
import type { Store, Terms } from "../_shared/contract/store.ts";

const CLIENT = "00000000-0000-0000-0000-0000000000c1";
// A 1×1 PNG standing in for Chris's saved Artist signature.
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
const terms: Terms = {
  version: 3, late_fee_pct: 1.5, load_in_hours: 2, extra_labor_rate: 75, music_due_days: 30, timeline_due_days: 14,
  damage_due_days: 30, cancel_free_days: 180, cancel_full_days: 60, cancel_mid_pct: 50, reschedule_months: 12,
  force_majeure_months: 12, artist_name: "Chris D.", artist_signature_path: "_artist/sig.png",
};
const fields = {
  artist: "Chi Duly Productions", purchaser: "Ana Example & Ben Example", place_1: "Test Lodge", event_date: "June 5, 2027",
  performance_window: "Per final timeline", purchaser_contact: "ana@test.invalid", day_of_contact: "Pat", guest_count: "120",
  wave_invoice_no: "123456", total_fee: "$4,000.00", travel_from: "N/A", travel_to: "N/A", travel_cap: "N/A", lodging: "N/A",
  supplied_music_due: "May 1, 2027",
};

function fake(over: Partial<Store> = {}) {
  const calls = { rpc: [] as [string, Record<string, unknown>][], uploads: [] as string[] };
  const store = {
    latestTerms: async () => terms,
    termsByVersion: async () => terms,
    contractById: async () => null,
    signatures: async () => [],
    rpc: async (fn: string, args: Record<string, unknown>) => { calls.rpc.push([fn, args]); return { ok: true, status: 200, data: "new-id", error: "" }; },
    userRpc: async () => ({ ok: false, data: null }),
    setSignedPdf: async () => {},
    upload: async (p: string) => { calls.uploads.push(p); },
    download: async () => PNG,
    ...over,
  } as Store;
  const deps: Deps = { isAdmin: async (t) => t === "admin", store, now: () => new Date("2026-12-15T20:00:00Z"), uuid: () => "u1" };
  return { deps, calls };
}
const post = (body: unknown, token = "admin") => new Request("https://x/contract-issue", {
  method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
});

Deno.test("non-admin is refused", async () => {
  const { deps, calls } = fake();
  assertEquals((await handle(post({ action: "issue", clientId: CLIENT, fields }, "couple"), deps)).status, 403);
  assertEquals(calls.rpc.length, 0);
});
Deno.test("issue: renders, stores the PDF, calls admin_issue_contract", async () => {
  const { deps, calls } = fake();
  const res = await handle(post({ action: "issue", clientId: CLIENT, fields }), deps);
  assertEquals(res.status, 200);
  assertEquals((await res.json()).contractId, "new-id");
  assertEquals(calls.uploads, [`${CLIENT}/contracts/u1.pdf`]);
  const [fn, args] = calls.rpc[0];
  assertEquals(fn, "admin_issue_contract");
  assertEquals(args.p_terms_version, 3);
  assertEquals(args.p_template_version, "wedding-2026-v1");
  assert(String(args.p_body).includes("dated December 15, 2026 by and between"), "contract date set by the server");
  assertEquals(String(args.p_sha).length, 64);
});
Deno.test("issue: the browser's contract date is ignored", async () => {
  const { deps, calls } = fake();
  await handle(post({ action: "issue", clientId: CLIENT, fields: { ...fields, contract_date: "January 1, 1999" } }), deps);
  assert(!String(calls.rpc[0][1].p_body).includes("1999"));
});
Deno.test("issue: missing fields are named, nothing stored", async () => {
  const { deps, calls } = fake();
  const res = await handle(post({ action: "issue", clientId: CLIENT, fields: { ...fields, purchaser: "" } }), deps);
  assertEquals(res.status, 400);
  assertEquals((await res.json()).missing, ["purchaser"]);
  assertEquals(calls.uploads.length + calls.rpc.length, 0);
});
Deno.test("issue: no terms, no Artist signature, or its file is gone", async () => {
  assertEquals((await handle(post({ action: "issue", clientId: CLIENT, fields }), fake({ latestTerms: async () => null }).deps)).status, 400);
  const noSig = fake({ latestTerms: async () => ({ ...terms, artist_signature_path: null }) });
  assertEquals((await handle(post({ action: "issue", clientId: CLIENT, fields }), noSig.deps)).status, 400);
  const gone = fake({ download: async () => null });
  assertEquals((await handle(post({ action: "issue", clientId: CLIENT, fields }), gone.deps)).status, 400);
  assertEquals(gone.calls.uploads.length + gone.calls.rpc.length, 0);
});
Deno.test("bad clientId: 400", async () => {
  const { deps } = fake();
  assertEquals((await handle(post({ action: "issue", clientId: "nope", fields }), deps)).status, 400);
});
Deno.test("attach: a PDF goes through admin_attach_signed_contract", async () => {
  const { deps, calls } = fake();
  const fd = new FormData();
  fd.set("action", "attach"); fd.set("clientId", CLIENT);
  fd.set("file", new File([new TextEncoder().encode("%PDF-1.4 test")], "signed.pdf", { type: "application/pdf" }));
  const res = await handle(new Request("https://x", { method: "POST", headers: { Authorization: "Bearer admin" }, body: fd }), deps);
  assertEquals(res.status, 200);
  assertEquals(calls.rpc[0][0], "admin_attach_signed_contract");
});
Deno.test("attach: not a PDF is refused", async () => {
  const { deps } = fake();
  const fd = new FormData();
  fd.set("action", "attach"); fd.set("clientId", CLIENT);
  fd.set("file", new File(["hello"], "x.pdf", { type: "application/pdf" }));
  assertEquals((await handle(new Request("https://x", { method: "POST", headers: { Authorization: "Bearer admin" }, body: fd }), deps)).status, 400);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `deno test --allow-read --allow-net supabase/functions/contract-issue/`
Expected: FAIL, module not found.

- [ ] **Step 3: Write the handler**

Create `supabase/functions/contract-issue/handler.ts`:

```ts
// contract-issue (admin only): issue a contract, rebuild a signed PDF, or
// attach a paper-signed PDF. Design: docs/designs/booking-page.md.
import { bearer } from "../_shared/admin.ts";
import { CURRENT_TEMPLATE, MissingFieldsError, renderContract, sha256Hex, TEMPLATES } from "../_shared/contract/render.js";
import { buildContractPdf } from "../_shared/contract/pdf.ts";
import { signedPdfBytes, type Store, type Terms } from "../_shared/contract/store.ts";

export type Deps = { isAdmin(token: string): Promise<boolean>; store: Store; now(): Date; uuid(): string };

export const cors = {
  "Access-Control-Allow-Origin": "https://clients.chiduly.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_PDF = 10 * 1024 * 1024;
const isPdf = (b: Uint8Array) => new TextDecoder().decode(b.slice(0, 5)) === "%PDF-";
const TERM_KEYS: (keyof Terms)[] = ["late_fee_pct", "load_in_hours", "extra_labor_rate", "music_due_days", "timeline_due_days",
  "damage_due_days", "cancel_free_days", "cancel_full_days", "cancel_mid_pct", "reschedule_months", "force_majeure_months", "artist_name"];

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const token = bearer(req);
  if (!token) return json({ error: "sign in first" }, 401);
  if (!(await deps.isAdmin(token))) return json({ error: "admin only" }, 403);

  if ((req.headers.get("Content-Type") ?? "").startsWith("multipart/form-data")) return attach(req, deps);
  const body = await req.json().catch(() => ({}));
  if (body?.action === "issue") return issue(body, deps);
  if (body?.action === "rebuild") return rebuild(body, deps);
  return json({ error: "unknown action" }, 400);
}

async function issue(body: { clientId?: string; fields?: Record<string, string> }, deps: Deps): Promise<Response> {
  if (!UUID.test(String(body.clientId))) return json({ error: "bad clientId" }, 400);
  const terms = await deps.store.latestTerms();
  if (!terms || TERM_KEYS.some((k) => terms[k] === null || terms[k] === undefined)) {
    return json({ error: "Save your contract terms first." }, 400);
  }
  if (!terms.artist_signature_path) return json({ error: "Draw your Artist signature in Contract terms first." }, 400);
  const date = deps.now().toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", month: "long", day: "numeric", year: "numeric" });
  // The contract date is the day of Issue, set here; the browser's value is ignored.
  const fields = { ...(body.fields ?? {}), contract_date: date };
  let text: string;
  try {
    text = renderContract(TEMPLATES[CURRENT_TEMPLATE], fields, terms);
  } catch (e) {
    if (e instanceof MissingFieldsError) return json({ error: e.message, missing: e.keys }, 400);
    throw e;
  }
  const sha = await sha256Hex(text);
  const png = await deps.store.download(terms.artist_signature_path);
  if (!png) return json({ error: "Your Artist signature file is missing. Draw it again in Contract terms." }, 400);
  const issuedAt = deps.now().toISOString();
  const pdf = await buildContractPdf({ body: text, sha256: sha, issuedAt, artist: { name: terms.artist_name, date, png }, signers: [] });
  const path = `${body.clientId}/contracts/${deps.uuid()}.pdf`;
  await deps.store.upload(path, pdf, "application/pdf");
  const r = await deps.store.rpc("admin_issue_contract", {
    p_client_id: body.clientId, p_template_version: CURRENT_TEMPLATE, p_terms_version: terms.version,
    p_fields: fields, p_body: text, p_sha: sha, p_pdf_path: path,
  });
  if (!r.ok) return json({ error: r.error || "Issue failed." }, 500);
  return json({ contractId: r.data });
}

async function rebuild(body: { contractId?: string }, deps: Deps): Promise<Response> {
  if (!UUID.test(String(body.contractId))) return json({ error: "bad contractId" }, 400);
  const contract = await deps.store.contractById(body.contractId!);
  if (!contract || contract.source !== "issued") return json({ error: "No issued contract to rebuild." }, 404);
  const sigs = await deps.store.signatures(contract.id);
  if (sigs.some((s) => s.method !== "portal")) return json({ error: "This contract was signed by upload; its PDF is the upload." }, 400);
  const pdf = await signedPdfBytes(deps.store, contract, sigs);
  const path = `${contract.client_id}/contracts/${deps.uuid()}.pdf`;
  await deps.store.upload(path, pdf, "application/pdf");
  await deps.store.setSignedPdf(contract.id, path);
  return json({ path });
}

async function attach(req: Request, deps: Deps): Promise<Response> {
  const fd = await req.formData().catch(() => null);
  const clientId = String(fd?.get("clientId") ?? "");
  const file = fd?.get("file");
  if (fd?.get("action") !== "attach" || !UUID.test(clientId)) return json({ error: "bad request" }, 400);
  if (!(file instanceof File) || file.size > MAX_PDF) return json({ error: "Choose a PDF under 10 MB." }, 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isPdf(bytes)) return json({ error: "That file isn't a PDF." }, 400);
  const path = `${clientId}/contracts/${deps.uuid()}.pdf`;
  await deps.store.upload(path, bytes, "application/pdf");
  const r = await deps.store.rpc("admin_attach_signed_contract", { p_client_id: clientId, p_pdf_path: path });
  if (!r.ok) return json({ error: r.error || "Attach failed." }, 500);
  return json({ contractId: r.data });
}
```

- [ ] **Step 4: Write `index.ts`**

```ts
// contract-issue: admin-only. See handler.ts.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { isAdminToken, serviceEnv } from "../_shared/admin.ts";
import { makeStore } from "../_shared/contract/store.ts";
import { handle } from "./handler.ts";

const env = serviceEnv();
const store = makeStore(env, Deno.env.get("SUPABASE_ANON_KEY") ?? "");

Deno.serve((req) => handle(req, {
  isAdmin: (token) => isAdminToken(token, env),
  store,
  now: () => new Date(),
  uuid: () => crypto.randomUUID(),
}).catch((e) => {
  console.error("contract-issue failed:", e);
  return new Response(JSON.stringify({ error: "Something went wrong. Try again." }), { status: 500,
    headers: { "Access-Control-Allow-Origin": "https://clients.chiduly.com", "Content-Type": "application/json" } });
}));
```

- [ ] **Step 5: Run the tests**

Run: `deno test --allow-read --allow-net supabase/functions/contract-issue/`
Expected: PASS (8 tests).

- [ ] **Step 6: Commit**

```bash
git add supabase/functions/contract-issue/
git commit -m "feat(contract): contract-issue function (issue, rebuild, attach paper copy)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: `contract-sign` Edge Function (couple)

**Files:**
- Create: `supabase/functions/contract-sign/handler.ts`, `index.ts`
- Test: `supabase/functions/contract-sign/handler_test.ts`

**Interfaces:**
- Consumes: `Store`, `signedPdfBytes` (Task 5); `escapeHtml`, `CHRIS_EMAIL` (Task 5); `contract_for_signing`, `record_contract_signature` (Task 1).
- Produces (HTTP, called by `booking.html` in Task 9), multipart form:
  - `mode=draw`: `contractId`, `sha256`, `typedName`, `consent=yes`, `signature` (PNG ≤ 300 KB)
  - `mode=upload`: `contractId`, `sha256`, `file` (PDF ≤ 10 MB)
  - → `200 { signed: true, pdf: boolean }`; `400 { error }`; `401`; `403`; `409 { error, stale?: true }`

- [ ] **Step 1: Write the failing test**

Create `supabase/functions/contract-sign/handler_test.ts`:

```ts
import { assert, assertEquals } from "jsr:@std/assert@1";
import { clientIp, handle, type Deps, type Signable } from "./handler.ts";
import type { Store } from "../_shared/contract/store.ts";

const CID = "00000000-0000-0000-0000-0000000000f1";
const SHA = "ab".repeat(32);
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
const row: Signable = {
  contract_id: CID, client_id: "00000000-0000-0000-0000-0000000000c1", client_name: "Ana & Ben", wedding_date: "2027-06-05",
  body_sha256: SHA, status: "issued", member_id: "m1", member_email: "ana@test.invalid", member_name: "Ana",
  already_signed: false, has_upload: false, any_signed: false,
};

function fake(over: { signable?: Signable | null; rpc?: Store["rpc"] } = {}) {
  const calls = { rpc: [] as [string, Record<string, unknown>][], uploads: [] as string[], emails: 0, signedPdf: 0 };
  const store = {
    latestTerms: async () => null, termsByVersion: async () => null,
    contractById: async () => ({ id: CID, client_id: row.client_id, source: "issued", template_version: "wedding-2026-v1", terms_version: 1,
      body: "# T\n\nBody", body_sha256: SHA, status: "signed", issued_at: "2026-12-15T20:00:00Z", signed_at: null, unsigned_pdf_path: null, signed_pdf_path: null }),
    signatures: async () => [],
    rpc: over.rpc ?? (async (fn: string, args: Record<string, unknown>) => { calls.rpc.push([fn, args]); return { ok: true, status: 200, data: "sig-id", error: "" }; }),
    userRpc: async () => ({ ok: true, data: over.signable === null ? [] : [over.signable ?? row] }),
    setSignedPdf: async () => { calls.signedPdf++; },
    upload: async (p: string) => { calls.uploads.push(p); },
    download: async () => null,
  } as unknown as Store;
  const deps: Deps = { store, uuid: () => "u1", sendChris: async () => { calls.emails++; return true; } };
  return { deps, calls };
}
function form(fields: Record<string, string | File>, headers: Record<string, string> = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return new Request("https://x/contract-sign", { method: "POST", headers: { Authorization: "Bearer tok", ...headers }, body: fd });
}
const draw = (extra: Record<string, string | File> = {}) => ({
  mode: "draw", contractId: CID, sha256: SHA, typedName: "Ana Example", consent: "yes",
  signature: new File([PNG], "sig.png", { type: "image/png" }), ...extra,
});

Deno.test("no token: 401", async () => {
  const { deps } = fake();
  const fd = new FormData(); fd.set("mode", "draw");
  assertEquals((await handle(new Request("https://x", { method: "POST", body: fd }), deps)).status, 401);
});
Deno.test("not this wedding's member: 403, nothing stored", async () => {
  const { deps, calls } = fake({ signable: null });
  assertEquals((await handle(form(draw()), deps)).status, 403);
  assertEquals(calls.uploads.length + calls.rpc.length, 0);
});
Deno.test("draw: stores the PNG, records with server IP and UA, emails Chris", async () => {
  const { deps, calls } = fake();
  const res = await handle(form(draw(), { "x-forwarded-for": "203.0.113.9, 10.0.0.1", "user-agent": "TestUA" }), deps);
  assertEquals(res.status, 200);
  assertEquals(calls.uploads[0], `${row.client_id}/contracts/sig-u1.png`);
  const [fn, args] = calls.rpc[0];
  assertEquals(fn, "record_contract_signature");
  assertEquals(args.p_method, "portal");
  assertEquals(args.p_ip, "203.0.113.9");
  assertEquals(args.p_user_agent, "TestUA");
  assertEquals(args.p_typed_name, "Ana Example");
  assertEquals(args.p_member_id, "m1");
  assertEquals(calls.emails, 1);
});
Deno.test("draw: consent, name and signature are required", async () => {
  for (const bad of [{ consent: "" }, { typedName: " A " }, { signature: new File(["nope"], "s.png", { type: "image/png" }) }]) {
    const { deps, calls } = fake();
    assertEquals((await handle(form(draw(bad as Record<string, string | File>)), deps)).status, 400);
    assertEquals(calls.rpc.length, 0);
  }
});
Deno.test("changed text: 409 stale before anything is stored", async () => {
  const { deps, calls } = fake();
  const res = await handle(form(draw({ sha256: "cd".repeat(32) })), deps);
  assertEquals(res.status, 409);
  assert((await res.json()).stale);
  assertEquals(calls.uploads.length, 0);
});
Deno.test("already signed by this member: 409", async () => {
  const { deps } = fake({ signable: { ...row, already_signed: true } });
  assertEquals((await handle(form(draw()), deps)).status, 409);
});
Deno.test("database says stale (reissued meanwhile): 409 stale", async () => {
  const { deps } = fake({ rpc: async () => ({ ok: false, status: 400, data: null, error: "stale" }) });
  const res = await handle(form(draw()), deps);
  assertEquals(res.status, 409);
  assert((await res.json()).stale);
});
Deno.test("upload: a PDF is recorded as an upload", async () => {
  const { deps, calls } = fake();
  const res = await handle(form({ mode: "upload", contractId: CID, sha256: SHA,
    file: new File([new TextEncoder().encode("%PDF-1.4 x")], "s.pdf", { type: "application/pdf" }) }), deps);
  assertEquals(res.status, 200);
  assertEquals(calls.rpc[0][1].p_method, "upload");
  assertEquals(calls.signedPdf, 0, "the upload is the signed PDF; nothing rebuilt");
});
Deno.test("upload onto a signed contract: 409", async () => {
  const { deps } = fake({ signable: { ...row, any_signed: true, status: "signed" } });
  const res = await handle(form({ mode: "upload", contractId: CID, sha256: SHA,
    file: new File([new TextEncoder().encode("%PDF-1.4 x")], "s.pdf", { type: "application/pdf" }) }), deps);
  assertEquals(res.status, 409);
});
Deno.test("clientIp prefers the first forwarded address", () => {
  assertEquals(clientIp(new Request("https://x", { headers: { "x-forwarded-for": "198.51.100.1, 10.0.0.2" } })), "198.51.100.1");
  assertEquals(clientIp(new Request("https://x", { headers: { "cf-connecting-ip": "198.51.100.3" } })), "198.51.100.3");
  assertEquals(clientIp(new Request("https://x")), null);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `deno test --allow-read --allow-net supabase/functions/contract-sign/`
Expected: FAIL, module not found.

- [ ] **Step 3: Write the handler**

Create `supabase/functions/contract-sign/handler.ts`:

```ts
// contract-sign: a couple member signs their contract on the page, or uploads
// a signed copy. Membership is proved by contract_for_signing, called with the
// member's own token; the write is record_contract_signature (service role),
// one transaction. Time and IP come from the server, never the page.
import { bearer } from "../_shared/admin.ts";
import { escapeHtml } from "../_shared/email.ts";
import { signedPdfBytes, type Store } from "../_shared/contract/store.ts";

export type Signable = {
  contract_id: string; client_id: string; client_name: string; wedding_date: string; body_sha256: string; status: string;
  member_id: string; member_email: string; member_name: string | null;
  already_signed: boolean; has_upload: boolean; any_signed: boolean;
};
export type Deps = { store: Store; uuid(): string; sendChris(subject: string, html: string): Promise<boolean> };

export const cors = {
  "Access-Control-Allow-Origin": "https://clients.chiduly.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STALE = { error: "Your contract was updated. Refresh to read the new version.", stale: true };
const MAX_PNG = 300 * 1024, MAX_PDF = 10 * 1024 * 1024;
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const isPng = (b: Uint8Array) => b.length > 8 && PNG_MAGIC.every((x, i) => b[i] === x);
const isPdf = (b: Uint8Array) => new TextDecoder().decode(b.slice(0, 5)) === "%PDF-";

// Supabase passes the caller's address in x-forwarded-for (first entry).
// Confirm on the deployed function during Task 11 and note the result in ERRORS.md if it differs.
export function clientIp(req: Request): string | null {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim() || null;
  return req.headers.get("cf-connecting-ip") || null;
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const token = bearer(req);
  if (!token) return json({ error: "sign in first" }, 401);
  const fd = await req.formData().catch(() => null);
  if (!fd) return json({ error: "bad request" }, 400);
  const mode = String(fd.get("mode") ?? "");
  const contractId = String(fd.get("contractId") ?? "");
  const sha = String(fd.get("sha256") ?? "");
  if (!UUID.test(contractId) || !/^[0-9a-f]{64}$/.test(sha) || (mode !== "draw" && mode !== "upload")) {
    return json({ error: "bad request" }, 400);
  }

  const who = await deps.store.userRpc(token, "contract_for_signing", { p_contract_id: contractId });
  const row = who.ok && Array.isArray(who.data) ? (who.data[0] as Signable | undefined) : undefined;
  if (!row) return json({ error: "You can't sign this contract." }, 403);
  if (row.body_sha256 !== sha) return json(STALE, 409);
  if (row.has_upload) return json({ error: "This contract is already signed." }, 409);
  if (row.already_signed) return json({ error: "You've already signed this contract." }, 409);
  if (mode === "upload" && row.any_signed) return json({ error: "This contract is already signed." }, 409);

  const ip = clientIp(req);
  const ua = (req.headers.get("user-agent") ?? "").slice(0, 500) || null;
  let args: Record<string, unknown>;

  if (mode === "draw") {
    const typedName = String(fd.get("typedName") ?? "").trim().replace(/\s+/g, " ");
    const sig = fd.get("signature");
    if (fd.get("consent") !== "yes") return json({ error: "Tick the box to agree to sign electronically." }, 400);
    if (typedName.length < 2 || typedName.length > 120) return json({ error: "Type your full legal name." }, 400);
    if (!(sig instanceof File) || sig.size > MAX_PNG) return json({ error: "Draw your signature." }, 400);
    const png = new Uint8Array(await sig.arrayBuffer());
    if (!isPng(png)) return json({ error: "Draw your signature." }, 400);
    const path = `${row.client_id}/contracts/sig-${deps.uuid()}.png`;
    await deps.store.upload(path, png, "image/png");
    args = { p_typed_name: typedName, p_signature_path: path, p_uploaded_pdf_path: null, p_method: "portal" };
  } else {
    const file = fd.get("file");
    if (!(file instanceof File) || file.size > MAX_PDF) return json({ error: "Choose a PDF under 10 MB." }, 400);
    const pdf = new Uint8Array(await file.arrayBuffer());
    if (!isPdf(pdf)) return json({ error: "That file isn't a PDF." }, 400);
    const path = `${row.client_id}/contracts/upload-${deps.uuid()}.pdf`;
    await deps.store.upload(path, pdf, "application/pdf");
    args = { p_typed_name: null, p_signature_path: null, p_uploaded_pdf_path: path, p_method: "upload" };
  }

  const r = await deps.store.rpc("record_contract_signature", {
    p_contract_id: contractId, p_member_id: row.member_id, p_email: row.member_email, p_ip: ip, p_user_agent: ua, p_sha: sha, ...args,
  });
  if (!r.ok) {
    if (/stale/.test(r.error)) return json(STALE, 409);
    if (/closed/.test(r.error)) return json({ error: "This contract is already signed." }, 409);
    if (r.status === 409 || /duplicate|23505/.test(r.error)) return json({ error: "You've already signed this contract." }, 409);
    return json({ error: "Your signature didn't save. Try again." }, 500);
  }

  // The signature is recorded. A failed PDF or email never undoes it: admin has Rebuild PDF.
  let pdfOk = mode === "upload";
  if (mode === "draw") {
    try {
      const contract = await deps.store.contractById(contractId);
      if (contract) {
        const bytes = await signedPdfBytes(deps.store, contract, await deps.store.signatures(contractId));
        const path = `${row.client_id}/contracts/${deps.uuid()}.pdf`;
        await deps.store.upload(path, bytes, "application/pdf");
        await deps.store.setSignedPdf(contractId, path);
        pdfOk = true;
      }
    } catch (e) { console.error("contract-sign: PDF build failed", e); }
  }
  const name = mode === "draw" ? String(args.p_typed_name) : (row.member_name ?? row.member_email);
  const how = mode === "draw" ? "signed on the page" : "uploaded a signed copy (check it)";
  await deps.sendChris(`Contract signed: ${row.client_name}`,
    `<p><b>${escapeHtml(name)}</b> ${how} for <b>${escapeHtml(row.client_name)}</b> (${escapeHtml(row.wedding_date)}).</p>` +
    `<p>Open the wedding in the admin page to download it.</p>`).catch((e) => console.error("contract-sign: email failed", e));
  return json({ signed: true, pdf: pdfOk });
}
```

- [ ] **Step 4: Write `index.ts`**

```ts
// contract-sign: see handler.ts.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serviceEnv } from "../_shared/admin.ts";
import { CHRIS_EMAIL, sendResend } from "../_shared/email.ts";
import { makeStore } from "../_shared/contract/store.ts";
import { cors, handle } from "./handler.ts";

const env = serviceEnv();
const store = makeStore(env, Deno.env.get("SUPABASE_ANON_KEY") ?? "");
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";

Deno.serve((req) => handle(req, {
  store,
  uuid: () => crypto.randomUUID(),
  sendChris: (subject, html) => sendResend(RESEND_API_KEY, [CHRIS_EMAIL], subject, html),
}).catch((e) => {
  console.error("contract-sign failed:", e);
  return new Response(JSON.stringify({ error: "Your signature didn't save. Try again." }),
    { status: 500, headers: { ...cors, "Content-Type": "application/json" } });
}));
```

- [ ] **Step 5: Run the tests**

Run: `deno test --allow-read --allow-net supabase/functions/contract-sign/`
Expected: PASS (10 tests).

- [ ] **Step 6: Commit**

```bash
git add supabase/functions/contract-sign/
git commit -m "feat(contract): contract-sign function (sign on the page or upload)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: `notify-addon` Edge Function

**Files:**
- Create: `supabase/functions/notify-addon/handler.ts`, `index.ts`
- Test: `supabase/functions/notify-addon/handler_test.ts`

**Interfaces:**
- Consumes: `claim_addon_notice` (Task 1), `escapeHtml`, `CHRIS_EMAIL`, `sendResend` (Task 5).
- Produces: `POST { clientId }` with the couple's token → `200 { sent: boolean }`, `401`, `400`, `403`.

- [ ] **Step 1: Write the failing test**

Create `supabase/functions/notify-addon/handler_test.ts`:

```ts
import { assert, assertEquals } from "jsr:@std/assert@1";
import { handle, type Deps } from "./handler.ts";

const ID = "00000000-0000-0000-0000-0000000000c1";
const note = { name: "Ana & Ben", wedding_date: "2027-06-05", body: "Uplights <please>", updated_by: "Ana", updated_at: "2026-12-14T18:00:00Z" };
function deps(over: Partial<Deps> = {}) {
  const calls = { claim: 0, html: [] as string[] };
  const d: Deps = {
    claim: async () => { calls.claim++; return { ok: true, rows: [note] }; },
    send: async (_to, _s, html) => { calls.html.push(html); return true; },
    ...over,
  };
  return { d, calls };
}
const post = (body: unknown, token = "tok") => new Request("https://x", {
  method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body),
});

Deno.test("no token: 401", async () => {
  const { d, calls } = deps();
  assertEquals((await handle(post({ clientId: ID }, ""), d)).status, 401);
  assertEquals(calls.claim, 0);
});
Deno.test("bad id: 400", async () => {
  const { d } = deps();
  assertEquals((await handle(post({ clientId: "x" }), d)).status, 400);
});
Deno.test("claim refused: 403", async () => {
  const { d } = deps({ claim: async () => ({ ok: false, rows: [] }) });
  assertEquals((await handle(post({ clientId: ID }), d)).status, 403);
});
Deno.test("nothing new: no email", async () => {
  const { d, calls } = deps({ claim: async () => ({ ok: true, rows: [] }) });
  assertEquals((await (await handle(post({ clientId: ID }), d)).json()).sent, false);
  assertEquals(calls.html.length, 0);
});
Deno.test("new note: one escaped email", async () => {
  const { d, calls } = deps();
  assertEquals((await (await handle(post({ clientId: ID }), d)).json()).sent, true);
  assert(calls.html[0].includes("Uplights &lt;please&gt;"));
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `deno test --allow-read supabase/functions/notify-addon/`
Expected: FAIL, module not found.

- [ ] **Step 3: Write the handler and index**

`supabase/functions/notify-addon/handler.ts`:

```ts
// notify-addon: emails Chris when a couple's add-on note changes. The couple's
// own session decides access: claim_addon_notice returns the note only to a
// member, and only once per change. Built like notify-pick.
import { bearer } from "../_shared/admin.ts";
import { CHRIS_EMAIL, escapeHtml } from "../_shared/email.ts";

export type Note = { name: string; wedding_date: string; body: string; updated_by: string | null; updated_at: string };
export type Deps = {
  claim: (token: string, clientId: string) => Promise<{ ok: boolean; rows: Note[] }>;
  send: (to: string[], subject: string, html: string) => Promise<boolean>;
};
export const cors = {
  "Access-Control-Allow-Origin": "https://clients.chiduly.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const token = bearer(req);
  if (!token) return json({ error: "sign in first" }, 401);
  const body = await req.json().catch(() => ({}));
  if (!UUID.test(String(body?.clientId))) return json({ error: "bad clientId" }, 400);
  const claimed = await deps.claim(token, body.clientId);
  if (!claimed.ok) return json({ error: "not allowed" }, 403);
  if (!claimed.rows.length) return json({ sent: false });
  const n = claimed.rows[0];
  const html = `<p><b>${escapeHtml(n.updated_by ?? "The couple")}</b> asked about add-ons for <b>${escapeHtml(n.name)}</b> (${escapeHtml(n.wedding_date)}):</p>` +
    `<blockquote style="white-space:pre-wrap">${escapeHtml(n.body)}</blockquote>` +
    `<p>Update their package in Wave and pull it again, then press Mark handled in the admin page.</p>`;
  return json({ sent: await deps.send([CHRIS_EMAIL], `Add-on request: ${n.name}`, html) });
}
```

`supabase/functions/notify-addon/index.ts`:

```ts
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { sendResend } from "../_shared/email.ts";
import { handle, type Note } from "./handler.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";

Deno.serve((req) => handle(req, {
  async claim(token, clientId) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/claim_addon_notice`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_client_id: clientId }),
    });
    if (!res.ok) return { ok: false, rows: [] };
    const rows = await res.json();
    return { ok: true, rows: Array.isArray(rows) ? rows as Note[] : [] };
  },
  send: (to, subject, html) => sendResend(RESEND_API_KEY, to, subject, html),
}));
```

- [ ] **Step 4: Run the tests**

Run: `deno test --allow-read supabase/functions/notify-addon/`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/notify-addon/
git commit -m "feat(portal): notify-addon emails Chris once per add-on note change

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: The Booking page, menu, Home card and build

**Files:**
- Create: `booking.html`, `assets/portal/booking.css`, `assets/portal/signature-pad.js`
- Modify: `assets/portal/nav.js` (SECTIONS), `tests/portal/nav.test.js`, `home.html` (cards), `scripts/build.sh`
- Replace: `estimates.html`, `money.html` with forwarding stubs

**Interfaces:**
- Consumes: Task 1 RPCs (`my_contract`, `save_addon_request`), table `addon_requests`; Task 2 `bookingPhase`, `depositWaitsForContract`, `bookingCardLine`, `addonStatusLine`; Task 3 `contractBlocks`, `sha256Hex` at `/assets/contract/render.js`; Task 7 `contract-sign`; Task 8 `notify-addon`; existing `estimates-logic.js`, `money-logic.js`, `session.js`, `nav.js`.
- Produces: nav section key `booking` (path `/booking`, couple: quoted and booked) replacing `estimates` and `money`.

- [ ] **Step 1: Update the nav test first**

In `tests/portal/nav.test.js`, change every expectation that lists `estimates` and `money` (labels `Estimates`, `Payments`; paths `/estimates`, `/money`) to the single `booking` item (label `Booking`, path `/booking`). Add:

```js
Deno.test("quoted couple: Home and Booking only", () => {
  const items = navItems({ stage: "quoted", role: "couple", current: "booking" });
  assertEquals(items.map((i) => i.label), ["Home", "Booking"]);
  assertEquals(items[1].href, "/booking");
});
Deno.test("old section keys are gone", () => {
  assertEquals(sectionAllowed({ stage: "booked", role: "couple" }, "estimates"), false);
  assertEquals(sectionAllowed({ stage: "booked", role: "couple" }, "money"), false);
});
```

Run: `deno test --allow-read tests/portal/nav.test.js` — Expected: FAIL.

- [ ] **Step 2: Change `nav.js`**

Replace the two lines in `SECTIONS`:

```js
  { key: "estimates", label: "Estimates", path: "/estimates", couple: ["quoted", "booked"] },
  { key: "money", label: "Payments", path: "/money", couple: ["quoted", "booked"] },
```

with:

```js
  { key: "booking", label: "Booking", path: "/booking", couple: ["quoted", "booked"] },
```

and in the file's top comment change "a quoted couple sees Estimates and Payments" to "a quoted couple sees Booking".

Run: `deno test --allow-read tests/portal/nav.test.js` — Expected: PASS.

- [ ] **Step 3: Write the signature pad**

Create `assets/portal/signature-pad.js`:

```js
// The drawing box for a signature: pointer events, so a finger on a phone and
// a mouse both work. Resizing clears it (the canvas is redrawn at the new size).
export function signaturePad(canvas) {
  const ctx = canvas.getContext("2d");
  let points = 0;
  let drawing = false;
  function fit() {
    const r = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 2.2; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#111";
    points = 0;
  }
  const at = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.style.touchAction = "none";  // the finger draws instead of scrolling the page
  canvas.addEventListener("pointerdown", (e) => {
    drawing = true; canvas.setPointerCapture(e.pointerId);
    ctx.beginPath(); ctx.moveTo(...at(e));
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drawing) return;
    ctx.lineTo(...at(e)); ctx.stroke(); points++;
  });
  const stop = () => { drawing = false; };
  canvas.addEventListener("pointerup", stop);
  canvas.addEventListener("pointercancel", stop);
  new ResizeObserver(fit).observe(canvas);
  fit();
  return {
    isEmpty: () => points < 8,  // a dot or a slip is not a signature
    clear: fit,
    toBlob: () => new Promise((resolve) => canvas.toBlob(resolve, "image/png")),
  };
}
```

- [ ] **Step 4: Write the styles**

Create `assets/portal/booking.css`: move the whole `<style>` block of `estimates.html` (lines 12–25) and of `money.html` (lines 12–17) into it, then add:

```css
.lead { border: 1px solid var(--accent); border-radius: 14px; padding: 24px; margin-top: 16px; }
.lead h2 { margin-top: 0; }
.section { margin-top: 32px; }
.section h2 { font-size: 1.2rem; }
.addon textarea { width: 100%; min-height: 90px; font: inherit; padding: 10px; border: 1px solid var(--border); border-radius: 8px; }
.addon .meta { font-size: .9rem; color: var(--gray); margin: 6px 0; }
.contract-text { max-height: 420px; overflow: auto; border: 1px solid var(--border); border-radius: 8px; padding: 16px; background: #fff; }
.contract-text h3 { font-size: 1rem; margin: 18px 0 6px; }
.contract-text h3.title { font-size: 1.1rem; margin-top: 0; }
.contract-text p { white-space: pre-wrap; margin: 0 0 10px; }
.contract-text li { margin: 0 0 6px 18px; }
.sign { display: grid; gap: 12px; margin-top: 16px; max-width: 520px; }
.sign input[type=text] { font: inherit; padding: 10px; border: 1px solid var(--border); border-radius: 8px; }
.sign canvas { width: 100%; height: 150px; border: 1px dashed var(--gray); border-radius: 8px; background: #fff; }
.sign label.check { display: flex; gap: 8px; align-items: flex-start; }
.signed-line { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
.waiting { font-size: .95rem; color: var(--gray); }
```

- [ ] **Step 5: Write `booking.html`**

Create `booking.html` (head mirrors `estimates.html`: same fonts, `/assets/portal/portal.css`, `/assets/portal/nav.css`, plus `/assets/portal/booking.css`; same pinned supabase-js `<script>` with its integrity hash copied from `estimates.html` line 19 area):

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Booking · Chi Duly Productions</title>
  <meta name="robots" content="noindex">
  <link href="https://fonts.googleapis.com/css2?family=Bodoni+Moda:ital@0;1&family=Raleway:wght@400;600&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/assets/portal/portal.css">
  <link rel="stylesheet" href="/assets/portal/nav.css">
  <link rel="stylesheet" href="/assets/portal/booking.css">
  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js" integrity="sha384-52qrr4g2otI6DO3GY9aVkrMvpcIQmZsUFXzMF3SqV/x7cWDxfdXmNBaNj1lio1MV" crossorigin="anonymous"></script>
</head>
<body>
<main>
  <div class="topbar"><nav class="portal-nav" id="nav" aria-label="Your wedding"><a href="/home">Home</a></nav><button class="btn-quiet" id="out">Sign out</button></div>
  <h1>Booking</h1>
  <p class="sub" id="intro"></p>
  <div id="lead"></div>
  <section class="section addon" id="addon" hidden>
    <h2>Want to add something?</h2>
    <p class="meta">Uplights, a second ceremony speaker, more hours… tell Chris what you'd like added and he'll update your package.</p>
    <textarea id="addonText" maxlength="1000" aria-label="What you'd like added"></textarea>
    <p class="meta" id="addonStatus"></p>
    <button class="btn" id="addonSend">Send to Chris</button>
  </section>
  <section class="section" id="contract" hidden><h2>Your contract</h2><div id="contractBody"></div></section>
  <section class="section" id="money" hidden><h2 id="moneyTitle">Payments</h2><div id="lines"></div><p class="fee" id="fee"></p></section>
  <p class="msg" id="msg" role="status" aria-live="polite"></p>
</main>
<script type="module">
  import { requireWedding, signOut } from "/assets/portal/session.js";
  import { SUPABASE_URL } from "/assets/portal/config.js";
  import { CARD_FEE_NOTE, formatUSD, lineAmount, orderLines, safeHttpsUrl, shortDate } from "/assets/portal/money-logic.js";
  import { canChoose, chosenEstimate, lineItems, visibleEstimates } from "/assets/portal/estimates-logic.js";
  import { addonStatusLine, bookingPhase, depositWaitsForContract } from "/assets/portal/booking-logic.js";
  import { contractBlocks, sha256Hex } from "/assets/contract/render.js";
  import { signaturePad } from "/assets/portal/signature-pad.js";
  import { guardSection, mountNav, weddingParam } from "/assets/portal/nav.js";

  document.getElementById("out").addEventListener("click", signOut);
  const { sb, session, wedding, weddings, preview } = await requireWedding();
  if (!guardSection(wedding, "booking", weddingParam({ wedding, weddings, preview }))) await new Promise(() => {});
  mountNav(document.getElementById("nav"), { wedding, weddings, preview, current: "booking" });

  const msg = document.getElementById("msg");
  const say = (text, isError = false) => { msg.textContent = text; msg.className = "msg" + (isError ? " error" : ""); };
  const h = (tag, props = {}, ...kids) => { const n = document.createElement(tag); Object.assign(n, props); n.append(...kids.filter(Boolean)); return n; };
  const freshToken = async () => (await sb.auth.getSession()).data.session?.access_token || session.access_token;

  const [eRes, pRes, cRes, aRes] = await Promise.all([
    sb.from("estimates").select("*").eq("client_id", wedding.client_id),
    sb.from("payments").select("*").eq("client_id", wedding.client_id),
    sb.rpc("my_contract", { p_client_id: wedding.client_id }),
    sb.from("addon_requests").select("*").eq("client_id", wedding.client_id).maybeSingle(),
  ]);
  if (eRes.error || pRes.error || cRes.error) {
    // Without payments we can't tell which layout is right, so say so rather than guess.
    say("Your booking didn't load. Refresh to try again.", true);
    throw eRes.error || pRes.error || cRes.error;
  }
  const estimates = eRes.data, payments = pRes.data;
  const contract = (cRes.data || [])[0] || null;
  const chosen = chosenEstimate(estimates, wedding.chosen_estimate_id);
  const total = chosen ? Number(chosen.total) : null;
  const phase = bookingPhase(payments);

  async function openPdf(path) {
    const win = window.open("", "_blank");  // inside the click, so popup blockers allow it
    const { data, error } = await sb.storage.from("client-docs").createSignedUrl(path, 600);
    if (error || !data?.signedUrl) { if (win) win.close(); return say("Couldn't open the PDF, try again.", true); }
    if (win) { win.opener = null; win.location.href = data.signedUrl; } else location.href = data.signedUrl;
  }
  const pdfButton = (path, text = "View PDF") => path
    ? h("button", { className: "btn-quiet", textContent: text, onclick: () => openPdf(path) }) : null;

  function itemList(e) {
    const { items, discounts, subtotal } = lineItems(e);
    if (!items.length) return null;
    const ul = h("ul", { className: "items" });
    const li = (name, amount, cls = "", detail = "") => {
      const row = h("div", { className: "row" }, h("span", { textContent: name }), h("span", { className: "amt", textContent: amount }));
      ul.append(h("li", { className: cls }, row, detail ? h("div", { className: "detail", textContent: detail }) : null));
    };
    for (const i of items) li(i.name, formatUSD(i.amount), "", [i.qty !== 1 ? `${i.qty} × ${formatUSD(i.unitPrice)}` : "", i.description].filter(Boolean).join("\n"));
    if (discounts.length) {
      li("Subtotal", formatUSD(subtotal), "sum");
      for (const d of discounts) li(d.name[0].toUpperCase() + d.name.slice(1), "−" + formatUSD(d.amount), "sum");
    }
    return ul;
  }

  // ── The lead card ──
  const lead = document.getElementById("lead");
  const intro = document.getElementById("intro");
  if (phase === "estimate") {
    const choosing = canChoose(wedding.stage) && !preview;
    let showAll = canChoose(wedding.stage) && !chosen;
    const draw = () => {
      lead.replaceChildren();
      const shown = showAll ? visibleEstimates(estimates, "quoted", null) : (chosen ? [chosen] : []);
      intro.textContent = !estimates.length ? "Chris hasn't added your estimate yet."
        : showAll ? "Compare the packages and choose the one you want." : "Your package.";
      const grid = h("div", { className: "packages" });
      for (const e of shown) {
        const isPick = chosen && e.id === chosen.id;
        const actions = h("div", { className: "actions" }, pdfButton(e.pdf_path));
        if (showAll && choosing && !isPick) {
          actions.append(h("button", { className: "btn", textContent: "Choose this package", onclick: async (ev) => {
            ev.target.disabled = true; say("Saving your choice…");
            const { error } = await sb.rpc("choose_estimate", { p_estimate_id: e.id });
            if (error) { ev.target.disabled = false; return say(error.message || "Couldn't save your choice, try again.", true); }
            fetch(`${SUPABASE_URL}/functions/v1/notify-pick`, { method: "POST",
              headers: { "Content-Type": "application/json", Authorization: "Bearer " + await freshToken() },
              body: JSON.stringify({ clientId: wedding.client_id }) })
              .catch((err) => console.log("notify-pick failed:", err)).finally(() => location.reload());
          } }));
        }
        grid.append(h("div", { className: "package" + (isPick ? " chosen" : "") },
          h("h2", { textContent: e.label }), itemList(e),
          h("div", { className: "total", textContent: formatUSD(e.total) }),
          h("div", { className: "meta", textContent: `Deposit ${formatUSD(e.deposit)}` }), actions));
      }
      lead.append(grid);
      if (chosen && canChoose(wedding.stage) && !preview && estimates.length > 1) {
        lead.append(h("button", { className: "btn-quiet", textContent: showAll ? "Show only my package" : "Change package",
          onclick: () => { showAll = !showAll; draw(); } }));
      }
    };
    draw();
  } else {
    intro.textContent = "Your invoice.";
    const paid = payments.filter((l) => l.paid_on).reduce((s, l) => s + Number(lineAmount(l, payments, total) || 0), 0);
    const open = orderLines(payments).find((l) => !l.paid_on);
    const openAmt = open ? lineAmount(open, payments, total) : null;
    const pay = open && safeHttpsUrl(open.wave_url) && !preview
      ? h("a", { className: "btn", textContent: "Pay balance on Wave", href: safeHttpsUrl(open.wave_url), target: "_blank", rel: "noopener noreferrer" }) : null;
    lead.append(h("div", { className: "lead" },
      h("h2", { textContent: chosen?.wave_kind === "invoice" && chosen.wave_number ? `Invoice #${chosen.wave_number}` : (chosen?.label || "Your package") }),
      chosen ? itemList(chosen) : null,
      h("div", { className: "total", textContent: chosen ? formatUSD(chosen.total) : "" }),
      h("div", { className: "meta", textContent: `Paid so far ${formatUSD(paid)}` }),
      open ? h("div", { className: "meta", textContent: `${open.label} ${openAmt === null ? "amount to come" : formatUSD(openAmt)}${open.due_date ? ` due ${shortDate(open.due_date)}` : ""}` }) : h("div", { className: "meta", textContent: "Paid in full. Thank you!" }),
      h("div", { className: "actions" }, pay, pdfButton(chosen?.pdf_path))));
  }

  // ── Add-ons (both layouts) ──
  if (!preview) {
    const box = document.getElementById("addon"); box.hidden = false;
    const text = document.getElementById("addonText"), status = document.getElementById("addonStatus"), send = document.getElementById("addonSend");
    let row = aRes.data || null;
    text.value = row?.body || "";
    status.textContent = addonStatusLine(row);
    send.addEventListener("click", async () => {
      send.disabled = true; status.textContent = "Sending…";
      const { error } = await sb.rpc("save_addon_request", { p_client_id: wedding.client_id, p_body: text.value });
      send.disabled = false;
      if (error) { status.textContent = error.message || "Didn't send. Try again."; status.classList.add("error"); return; }
      status.classList.remove("error");
      const { data } = await sb.from("addon_requests").select("*").eq("client_id", wedding.client_id).maybeSingle();
      row = data; status.textContent = addonStatusLine(row) || "Sent to Chris.";
      fetch(`${SUPABASE_URL}/functions/v1/notify-addon`, { method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + await freshToken() },
        body: JSON.stringify({ clientId: wedding.client_id }) }).catch((err) => console.log("notify-addon failed:", err));
    });
  }

  // ── Contract ──
  const cBox = document.getElementById("contract"), cBody = document.getElementById("contractBody");
  cBox.hidden = false;
  if (!contract) {
    cBody.append(h("p", { className: "waiting", textContent: "Chris will add your contract here." }));
  } else {
    const signers = contract.signers || [];
    if (signers.length) {
      const s = signers[0];
      const who = signers.map((x) => x.name).join(" and ");
      cBody.append(h("div", { className: "signed-line" },
        h("span", { textContent: `Signed ${shortDate(String(s.signed_at).slice(0, 10))} by ${who}` }),
        pdfButton(contract.signed_pdf_path, "Download signed contract")));
    }
    const canSign = !preview && contract.source === "issued" && !contract.i_signed && !contract.has_upload;
    if (contract.body && (contract.status === "issued" || canSign)) {
      const textBox = h("div", { className: "contract-text" });
      for (const b of contractBlocks(contract.body)) {
        if (b.type === "title") textBox.append(h("h3", { className: "title", textContent: b.text }));
        else if (b.type === "h") textBox.append(h("h3", { textContent: b.text }));
        else if (b.type === "li") textBox.append(h("li", { textContent: b.text }));
        else textBox.append(h("p", { textContent: b.text }));
      }
      cBody.append(textBox);
    }
    if (canSign) {
      const name = h("input", { type: "text", maxLength: 120, placeholder: "Your full legal name", autocomplete: "name" });
      const canvas = h("canvas", { ariaLabel: "Draw your signature" });
      const consent = h("input", { type: "checkbox" });
      const signBtn = h("button", { className: "btn", textContent: "Sign" });
      const clear = h("button", { className: "btn-quiet", textContent: "Clear", type: "button" });
      const form = h("div", { className: "sign" },
        h("label", { textContent: "Full legal name" }), name,
        h("label", { textContent: "Signature" }), canvas, clear,
        h("label", { className: "check" }, consent, h("span", { textContent: "I agree to sign this contract electronically." })),
        signBtn);
      cBody.append(form);
      const pad = signaturePad(canvas);
      clear.addEventListener("click", () => pad.clear());

      async function submit(fd) {
        fd.set("contractId", contract.contract_id);
        // The fingerprint of the exact text shown above, so a reissue can't be signed blind.
        fd.set("sha256", await sha256Hex(contract.body ?? ""));
        const res = await fetch(`${SUPABASE_URL}/functions/v1/contract-sign`, {
          method: "POST", headers: { Authorization: "Bearer " + await freshToken() }, body: fd });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) { say(out.error || "Your signature didn't save. Try again.", true); return false; }
        location.reload(); return true;
      }
      signBtn.addEventListener("click", async () => {
        if (name.value.trim().length < 2) return say("Type your full legal name.", true);
        if (pad.isEmpty()) return say("Draw your signature in the box.", true);
        if (!consent.checked) return say("Tick the box to agree to sign electronically.", true);
        signBtn.disabled = true; say("Signing…");
        const fd = new FormData();
        fd.set("mode", "draw"); fd.set("typedName", name.value); fd.set("consent", "yes");
        fd.set("signature", new File([await pad.toBlob()], "signature.png", { type: "image/png" }));
        if (!(await submit(fd))) signBtn.disabled = false;  // name and drawing stay, nothing to redo
      });

      if (!(contract.signers || []).length) {
        const file = h("input", { type: "file", accept: "application/pdf" });
        const up = h("button", { className: "btn-quiet", textContent: "Upload signed copy" });
        cBody.append(h("details", {}, h("summary", { textContent: "Prefer paper? Download the contract, sign it, and upload it here." }),
          h("p", {}, pdfButton(contract.unsigned_pdf_path, "Download the contract")), file, up));
        up.addEventListener("click", async () => {
          const f = file.files?.[0];
          if (!f) return say("Choose the signed PDF first.", true);
          if (f.size > 10 * 1024 * 1024) return say("Choose a PDF under 10 MB.", true);
          up.disabled = true; say("Uploading…");
          const fd = new FormData(); fd.set("mode", "upload"); fd.set("file", f);
          if (!(await submit(fd))) up.disabled = false;
        });
      }
    }
  }

  // ── Payments ──
  const mBox = document.getElementById("money"), linesBox = document.getElementById("lines");
  const lines = orderLines(payments);
  const blockDeposit = phase === "estimate" && depositWaitsForContract(contract);
  if (lines.length) {
    mBox.hidden = false;
    document.getElementById("moneyTitle").textContent = phase === "estimate" ? "Deposit" : "Payments";
    for (const l of phase === "estimate" ? lines.filter((x) => x.kind === "deposit") : lines) {
      const a = lineAmount(l, lines, total);
      const row = h("div", { className: "line" + (l.paid_on ? " paid" : "") },
        h("div", { className: "what" }, h("div", { textContent: l.label }),
          h("div", { className: "meta", textContent: l.paid_on ? `Paid ${shortDate(l.paid_on)}` : (l.due_date ? `Due ${shortDate(l.due_date)}` : "") }),
          l.note ? h("div", { className: "meta", textContent: l.note }) : null),
        h("div", { className: "amount", textContent: a === null ? "Amount to come" : formatUSD(a) }));
      const link = safeHttpsUrl(l.wave_url);
      if (!l.paid_on && !preview) {
        if (l.kind === "deposit" && blockDeposit) row.append(h("div", { className: "waiting", textContent: "Sign your contract first, then pay your deposit here." }));
        else if (link && (a === null || a > 0)) row.append(h("a", { className: "btn", textContent: "Pay on Wave", href: link, target: "_blank", rel: "noopener noreferrer" }));
      }
      linesBox.append(row);
    }
    document.getElementById("fee").textContent = CARD_FEE_NOTE;
  }
  // Estimate layout order: estimate, add-on box, contract, deposit (the DOM order above).
  // Invoice layout order: invoice, add-on box, payments, contract.
  if (phase === "invoice") cBox.before(mBox);
</script>
</body>
</html>
```

- [ ] **Step 6: Turn the two old pages into forwarding stubs**

Replace all of `estimates.html` and `money.html` with (only the `<title>` differs):

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="robots" content="noindex">
  <title>Booking · Chi Duly Productions</title>
  <script>location.replace("/booking" + location.search + location.hash);</script>
</head>
<body><p><a href="/booking">Go to your Booking page</a></p></body>
</html>
```

(A stub instead of a `_redirects` rule keeps `?w=` for certain; Cloudflare's query-string handling in `_redirects` then doesn't matter.)

- [ ] **Step 7: Home: one Booking card**

In `home.html`:
- add `import { bookingCardLine } from "/assets/portal/booking-logic.js";` and drop the `estimatesCardLine`, `chosenEstimate` and `moneyCardLine` imports;
- in the `Promise.all`, replace the two `can("estimates")` / `can("money")` entries with:

```js
    can("booking") ? sb.from("estimates").select("id, label, total").eq("client_id", wedding.client_id) : none,
    can("booking") ? sb.from("payments").select("*").eq("client_id", wedding.client_id) : none,
```

  and add a seventh entry `can("booking") ? sb.rpc("my_contract", { p_client_id: wedding.client_id }) : none,` destructured as `conRes`;
- replace the Estimates and Payments card blocks with:

```js
  if (can("booking") && !estRes.error && !payRes.error && !conRes.error) {
    const line = bookingCardLine({ stage: wedding.stage, estimates: estRes.data, chosenId: wedding.chosen_estimate_id,
      payments: payRes.data, contract: (conRes.data || [])[0] || null });
    if (line) cards.append(card(`/booking${qs}`, "Booking", line));
  }
```

- and add `conRes.error` to the final error check.

- [ ] **Step 8: Build**

In `scripts/build.sh`, change the first `cp` line to include `booking.html`, and after `cp -r assets dist/` add:

```bash
# The contract renderer is shared with the Edge Functions; the page loads it from /assets/contract/.
mkdir -p dist/assets/contract
cp supabase/functions/_shared/contract/render.js supabase/functions/_shared/contract/template-2026-v1.js dist/assets/contract/
```

Run: `bash scripts/build.sh && node scripts/check-dist.js dist`
Expected: build succeeds; `check-dist` reports no missing file (it checks `/assets/contract/render.js` and the relative `./template-2026-v1.js` import).

- [ ] **Step 9: Run all unit tests**

Run: `deno test --allow-read --allow-net tests/portal/ supabase/functions/ && node --test tests/*.test.js`
Expected: PASS.

- [ ] **Step 10: Check it in the browser locally**

Point the local build at the local Supabase (`supabase start`, seed one test wedding with the SQL from Task 1's test setup, made permanent with `portal_on = true` and a member whose email you can sign in with locally through Inbucket at http://127.0.0.1:54324). Serve `dist/` and check:
1. Quoted, no pick: packages side by side; choose one; "Change package" brings the others back.
2. Insert an issued contract with `admin_issue_contract` (via `supabase db` psql as `service_role`) and a matching `body_sha256` (the hex SHA-256 of the body): the contract shows, and the deposit row says "Sign your contract first…".
3. Sign at a phone width (DevTools 375×812): name, drawing, tick, Sign → reload shows "Signed … by …" with a download link (the PDF needs Task 7's function served by `supabase functions serve`).
4. Mark the deposit paid in SQL: the page switches to the invoice layout, the other packages are gone, Payments sit above the contract.
5. The add-on box saves; Send twice with the same text gives one email in Inbucket.
6. `/estimates?w=…` and `/money?w=…` land on `/booking?w=…`.

- [ ] **Step 11: Commit**

```bash
git add booking.html assets/portal/booking.css assets/portal/signature-pad.js assets/portal/nav.js tests/portal/nav.test.js home.html estimates.html money.html scripts/build.sh
git commit -m "feat(portal): Booking page replaces Estimates and Payments

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Admin: contract terms, issuing, add-on notes

**Files:**
- Create: `assets/admin/contract-admin.js`
- Modify: `assets/admin/portal-admin.js` (mount the new sections next to `moneySections`)

**Interfaces:**
- Consumes: `renderContract`, `contractFieldDefaults`, `FIELDS`, `TERM_FIELDS`, `TEMPLATES`, `CURRENT_TEMPLATE`, `MissingFieldsError` from `/assets/contract/render.js`; `signaturePad` from `/assets/portal/signature-pad.js`; `contract-issue` (Task 6); tables `contract_terms`, `contracts`, `contract_signatures`, `addon_requests`, `client_members` (admin RLS).
- Produces: `contractSections({ sb, el, note, client, clientId, estimates, refresh }): HTMLElement[]` (same `el()`/`note()` helpers `portal-admin.js` passes to `moneySections`).

- [ ] **Step 1: Write `contract-admin.js`**

```js
// Admin: the add-on note, standard contract terms (once, versioned), and each
// wedding's contract (fields, preview, issue, reissue, rebuild, paper copy).
// Every database value is rendered with textContent via el().
import { CURRENT_TEMPLATE, FIELDS, MissingFieldsError, TEMPLATES, TERM_FIELDS, contractFieldDefaults, renderContract } from "/assets/contract/render.js";
import { signaturePad } from "/assets/portal/signature-pad.js";

export function contractSections({ sb, el, note, client, clientId, estimates, refresh }) {
  const status = el("div");
  const say = (text, isError = false) => status.replaceChildren(note(text, isError));
  const btn = (text, onClick) => el("button", { className: "action-btn", textContent: text, on: { click: onClick } });
  const addonBox = el("div"), termsBox = el("div"), contractBox = el("div");

  async function openPdf(path) {
    const win = window.open("", "_blank");
    const { data, error } = await sb.storage.from("client-docs").createSignedUrl(path, 600);
    if (error || !data?.signedUrl) { if (win) win.close(); return say("Couldn't open the PDF: " + (error?.message || "no link"), true); }
    if (win) { win.opener = null; win.location.href = data.signedUrl; }
  }

  async function load() {
    const [aRes, tRes, cRes, mRes] = await Promise.all([
      sb.from("addon_requests").select("*").eq("client_id", clientId).maybeSingle(),
      sb.from("contract_terms").select("*").order("version", { ascending: false }).limit(1).maybeSingle(),
      sb.from("contracts").select("*, contract_signatures(*)").eq("client_id", clientId).order("issued_at", { ascending: false }),
      sb.from("client_members").select("display_name, email, role").eq("client_id", clientId).is("removed_at", null),
    ]);
    if (aRes.error || tRes.error || cRes.error || mRes.error) return say((aRes.error || tRes.error || cRes.error || mRes.error).message, true);
    drawAddon(aRes.data);
    drawTerms(tRes.data);
    drawContract(cRes.data || [], tRes.data, mRes.data || []);
  }

  // ── Add-on note ──
  function drawAddon(row) {
    if (!row || !row.body) return addonBox.replaceChildren(el("p", { textContent: "No add-on requests." }));
    const handled = row.handled_at && row.handled_at >= row.updated_at;
    addonBox.replaceChildren(
      el("p", { textContent: row.body, style: "white-space:pre-wrap" }),
      el("p", { textContent: `${row.updated_by || "Couple"} · ${new Date(row.updated_at).toLocaleString()}${handled ? " · handled" : ""}` }),
      handled ? null : btn("Mark handled", async () => {
        const { error } = await sb.from("addon_requests").update({ handled_at: new Date().toISOString() }).eq("client_id", clientId);
        if (error) return say(error.message, true);
        load();
      }));
  }

  // ── Standard terms (shared by every wedding; saving adds a new version) ──
  function drawTerms(terms) {
    const inputs = {};
    const rows = TERM_FIELDS.map((f) => {
      inputs[f.key] = el("input", { type: f.kind === "text" ? "text" : "number", step: "any", value: terms?.[f.key] ?? "" });
      return el("label", { textContent: f.label + " " }, inputs[f.key]);
    });
    const canvas = el("canvas", { style: "width:320px;height:100px;border:1px dashed #999;background:#fff" });
    const save = btn("Save terms (new version)", async () => {
      const row = {};
      for (const f of TERM_FIELDS) {
        const v = inputs[f.key].value.trim();
        if (!v) return say(`Fill in: ${f.label}`, true);
        row[f.key] = f.kind === "text" ? v : Number(v);
      }
      row.artist_signature_path = terms?.artist_signature_path ?? null;
      if (!pad.isEmpty()) {
        const path = `_artist/signature-${crypto.randomUUID()}.png`;
        const { error: upErr } = await sb.storage.from("client-docs").upload(path, await pad.toBlob(), { contentType: "image/png" });
        if (upErr) return say(upErr.message, true);
        row.artist_signature_path = path;
      }
      if (!row.artist_signature_path) return say("Draw your signature in the box first.", true);
      const { error } = await sb.from("contract_terms").insert(row);
      if (error) return say(error.message, true);
      say("Terms saved."); load();
    });
    const details = el("details", {}, el("summary", { textContent: terms ? `Contract terms (version ${terms.version})` : "Contract terms (not set yet)" }),
      ...rows, el("p", { textContent: terms?.artist_signature_path ? "Your signature is saved. Draw again only to replace it." : "Draw your Artist signature:" }),
      canvas, btn("Clear", () => pad.clear()), save);
    termsBox.replaceChildren(details);
    const pad = signaturePad(canvas);
  }

  // ── This wedding's contract ──
  function drawContract(contracts, terms, members) {
    const current = contracts.find((c) => c.status !== "superseded") || null;
    const chosen = estimates.find((e) => e.id === client.chosen_estimate_id) || null;
    const planner = members.find((m) => m.role === "planner") || null;
    const base = current?.fields && Object.keys(current.fields).length
      ? current.fields : contractFieldDefaults({ wedding: client, chosen, planner });
    const inputs = {};
    const form = FIELDS.filter((f) => f.key !== "contract_date").map((f) => {
      inputs[f.key] = el("input", { type: "text", value: base[f.key] ?? "", style: "width:340px" });
      return el("label", { textContent: f.label + (f.optional ? " (optional) " : " ") }, inputs[f.key]);
    });
    const values = () => Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value]));
    const preview = el("pre", { style: "white-space:pre-wrap;max-height:360px;overflow:auto;border:1px solid #ddd;padding:8px", hidden: true });
    const show = btn("Preview", () => {
      try {
        preview.textContent = renderContract(TEMPLATES[CURRENT_TEMPLATE], { ...values(), contract_date: "(the day you press Issue)" }, terms || {});
        preview.hidden = false; say("");
      } catch (e) { say(e instanceof MissingFieldsError ? e.message : String(e), true); }
    });
    const issue = btn(current ? "Reissue" : "Issue", async (ev) => {
      if (current?.status === "signed" && !confirm("This contract is signed. Reissue anyway? The signed one is kept as superseded.")) return;
      ev.target.disabled = true; say("Issuing…");
      const { error } = await sb.functions.invoke("contract-issue", { body: { action: "issue", clientId, fields: values() } });
      ev.target.disabled = false;
      if (error) { const b = await error.context?.json?.().catch(() => null); return say(b?.error || error.message, true); }
      say("Issued. Nothing was emailed: tell the couple yourself."); load();
    });

    const stateLine = !current ? "No contract yet."
      : current.status === "issued" ? `Issued ${new Date(current.issued_at).toLocaleDateString()}, waiting for a signature.`
      : `Signed ${new Date(current.signed_at).toLocaleDateString()}.`;
    const sigs = (current?.contract_signatures || []).map((s) =>
      el("li", { textContent: `${s.typed_name || s.email || "Signed copy"} · ${s.method} · ${new Date(s.signed_at).toLocaleString()}${s.ip ? " · " + s.ip : ""}` }));
    const file = el("input", { type: "file", accept: "application/pdf" });
    const attach = btn("Attach paper-signed PDF", async () => {
      const f = file.files?.[0];
      if (!f) return say("Choose the signed PDF first.", true);
      const fd = new FormData(); fd.set("action", "attach"); fd.set("clientId", clientId); fd.set("file", f);
      const { error } = await sb.functions.invoke("contract-issue", { body: fd });
      if (error) { const b = await error.context?.json?.().catch(() => null); return say(b?.error || error.message, true); }
      say("Attached as the signed contract."); load();
    });
    const rebuild = current?.status === "signed" && current.source === "issued" && !(current.contract_signatures || []).some((s) => s.method !== "portal")
      ? btn("Rebuild PDF", async () => {
          const { error } = await sb.functions.invoke("contract-issue", { body: { action: "rebuild", contractId: current.id } });
          if (error) return say(error.message, true);
          say("PDF rebuilt."); load();
        }) : null;
    const old = contracts.filter((c) => c.status === "superseded").map((c) =>
      el("li", {}, el("span", { textContent: `Superseded · issued ${new Date(c.issued_at).toLocaleDateString()} ` }),
        c.signed_pdf_path ? btn("Signed PDF", () => openPdf(c.signed_pdf_path)) : null));

    contractBox.replaceChildren(
      el("p", { textContent: stateLine }),
      sigs.length ? el("ul", {}, ...sigs) : null,
      current?.unsigned_pdf_path ? btn("Unsigned PDF", () => openPdf(current.unsigned_pdf_path)) : null,
      current?.signed_pdf_path ? btn("Signed PDF", () => openPdf(current.signed_pdf_path)) : null,
      rebuild,
      el("details", {}, el("summary", { textContent: "Contract details" }), ...form, show, issue, preview),
      el("details", {}, el("summary", { textContent: "Attach a paper-signed copy" }), file, attach),
      old.length ? el("details", {}, el("summary", { textContent: "Earlier versions" }), el("ul", {}, ...old)) : null);
  }

  load();
  return [
    el("h3", { textContent: "Add-on requests" }), addonBox,
    el("h3", { textContent: "Contract" }), contractBox, termsBox,
    status,
  ];
}
```

If `el()` in `portal-admin.js` does not accept `null` children or `hidden`/`style` props, filter nulls (`...[a, b].filter(Boolean)`) and set those attributes after creation; check `el()`'s definition at the top of `portal-admin.js` before using it.

- [ ] **Step 2: Mount it**

In `assets/admin/portal-admin.js`, add `import { contractSections } from "/assets/admin/contract-admin.js";` and, directly after the `...moneySections({ … }),` entry (line ~188), add:

```js
    ...contractSections({ sb, el, note, client, clientId, estimates: estimates || [], refresh }),
```

Make sure the `client` object it passes includes `venue`, `email`, `name`, `wedding_date` and `chosen_estimate_id` (check the `clients` select that feeds the panel and add the missing columns to it).

- [ ] **Step 3: Build and check in the browser locally**

Run `bash scripts/build.sh`, serve `dist/`, sign in locally as an admin and open a test wedding's Portal panel:
1. Contract terms: save with one field empty → refused, naming it; fill all, draw a signature, save → "version 1".
2. Contract details pre-fill from the wedding and package; Preview shows the full text with no `{{`.
3. Issue → "Issued…"; Unsigned PDF opens and shows your signature in the Artist block.
4. Sign as the couple on `/booking`, return: signers list with IP; Signed PDF has the signing record page; Rebuild PDF works.
5. Reissue a signed contract → confirm prompt → the old one under "Earlier versions".
6. Attach a paper-signed PDF on a second test wedding → shows as signed; the couple sees "Signed … by Signed copy" with a download.
7. Add-on note shows with Mark handled; after pressing it the couple sees "Chris has seen this".

- [ ] **Step 4: Commit**

```bash
git add assets/admin/contract-admin.js assets/admin/portal-admin.js
git commit -m "feat(admin): contract terms, issue/reissue, paper copies and add-on notes

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Docs, review, deploy and live check

**Files:**
- Modify: `CLAUDE.md`, `TODOS.md`, `supabase/config.toml` (only if the deploy needs per-function settings)

- [ ] **Step 1: Docs**

In `CLAUDE.md`:
- Key Files: replace the `estimates.html`/`money.html` entry with `booking.html` (`/booking`): the estimate-then-invoice layout, add-on box, contract signing; note `estimates.html`/`money.html` are forwarding stubs; add `assets/portal/booking-logic.js`, `signature-pad.js`, `assets/admin/contract-admin.js`, and `supabase/functions/_shared/contract/` (template, renderer shared with the page via `/assets/contract/`, PDF builder, store).
- Edge Functions table: add `contract-issue` (admin page: issue, reissue, rebuild PDF, attach a paper copy), `contract-sign` (Booking page: sign on the page or upload; records server time, IP, UA, text fingerprint; emails Chris), `notify-addon` (Booking page: emails Chris once per add-on note change).
- Supabase Tables: add `addon_requests`, `contract_terms`, `contracts`, `contract_signatures`, with the access rules from the spec ("Data" table).
- Storage: `client-docs` now also takes PNG (signature images) and holds `<client id>/contracts/…` and `_artist/…`.
- Nav description: Home, Booking, and once booked To-dos, Music and Setup.

In `TODOS.md`, add a "Booking Page Follow-ups" section with the spec's two open questions (balance due date vs contract's 7 days; Hilary & Sam's older-template contract) and anything deferred during the build, each with priority, effort and why.

Commit: `git commit -am "docs: Booking page, contract signing and add-on requests" ` (with the Co-Authored-By line).

- [ ] **Step 2: Full test run**

Run: `bash scripts/test.sh`
Expected: every check passes.

- [ ] **Step 3: `/review`**

Run the `/review` skill on the branch (required for Tier 1). Fix what it finds, re-run `bash scripts/test.sh`, commit each fix.

- [ ] **Step 4: Back up and write the rollback**

```bash
TS=$(date +%Y%m%d-%H%M)
mkdir -p "_backups/booking-$TS"
supabase db dump --linked -f "_backups/booking-$TS/before.sql"
cat > "_backups/booking-$TS/rollback.sql" <<'SQL'
drop function if exists public.record_contract_signature(uuid, uuid, text, text, text, text, text, text, text, text);
drop function if exists public.admin_attach_signed_contract(uuid, text);
drop function if exists public.admin_issue_contract(uuid, text, int, jsonb, text, text, text);
drop function if exists public.contract_for_signing(uuid);
drop function if exists public.my_contract(uuid);
drop function if exists public.claim_addon_notice(uuid);
drop function if exists public.save_addon_request(uuid, text);
drop table if exists public.contract_signatures;
drop table if exists public.contracts;
drop table if exists public.contract_terms;
drop table if exists public.addon_requests;
update storage.buckets set allowed_mime_types = array['application/pdf'] where id = 'client-docs';
delete from supabase_migrations.schema_migrations where version = '20261215003000';
SQL
```

- [ ] **Step 5: Push the migration and deploy the functions**

```bash
supabase db push
for f in contract-issue contract-sign notify-addon; do
  supabase functions deploy $f --project-ref lfnlftxqdelcrmbceiob --no-verify-jwt --use-api
done
supabase functions list --project-ref lfnlftxqdelcrmbceiob
```

`RESEND_API_KEY` is already a secret (used by `notify-pick`); no new secret is needed.

- [ ] **Step 6: Merge to deploy the site**

Push the branch, open a PR with the spec link, what was verified and what is outstanding, and merge to `main` once the PR's checks pass. Cloudflare builds `main`.

- [ ] **Step 7: `/qa` on the live site, test wedding only**

On Madison & Mitchell (`a3ce4829-933f-417c-b855-70f120f1ac37`), signed in as its couple member in Chrome:
1. Admin: save real-looking test terms only if Chris hasn't saved his yet (and tell him they are placeholders to replace); issue a contract to the test wedding.
2. As the couple: Booking shows the invoice layout (its deposit is paid), the add-on box, the contract; sign at phone width; download the signed PDF and read the signing record. **Confirm the IP shown is a public address, not a Supabase internal one**; if it's wrong, find the right header in the function logs, fix `clientIp`, add a regression test, and log it in `ERRORS.md`.
3. Wrong path: open the contract in two tabs, Reissue from admin, then sign in the stale tab → "Your contract was updated. Refresh…".
4. Upload path on a reissued copy; Chris's emails arrive (contract signed, add-on request) at chris@chiduly.com and nothing goes anywhere else.
5. Old links `/estimates` and `/money` forward; Home shows one Booking card with the right line.
6. Afterwards, reissue or leave the test wedding's contract as Chris prefers; never touch a real couple.

- [ ] **Step 8: Hand-off to Chris**

Tell Chris: his standard terms and Artist signature are needed before the first real Issue; for each 2027 couple, Pull the Wave invoice, check the legal names, Issue; switching on and inviting stays his press. Record the two open questions' answers in the spec when he gives them.

---

## Self-review notes (done while writing)

- Spec coverage: estimate layout (Task 9 lead, Change package), invoice layout (Task 9), deposit nudge (Tasks 2, 9), Home card (Tasks 2, 9), old addresses (Task 9 stubs), add-on box + email + Mark handled (Tasks 1, 8, 9, 10), template versioning and no invented defaults (Tasks 1, 3, 6, 10), Issue with server date and Artist signature (Task 6), Reissue keeping signed copies (Tasks 1, 10), sign on page with server time/IP/UA/fingerprint (Tasks 1, 7, 9), second partner (Tasks 1, 7), upload fallback (Tasks 1, 7, 9), admin paper copy (Tasks 1, 6, 10), signed PDF with signing record (Tasks 4, 5, 7), Rebuild PDF (Tasks 6, 10), access rules incl. never exposing IP to couples (Task 1), locked/closed refuse signing (Task 1 via `is_member_of_client` and `locked`), preview hides writes (Task 9), tests and rollout (Task 11).
- Deviations from the spec, to mention to Chris: the template lives in `supabase/functions/_shared/contract/` (copied to `/assets/contract/` by the build) instead of `contracts/`, so Edge Functions can import it; couples read contracts only through `my_contract()` rather than a table policy; the two template wording changes listed in Task 3.
</content>
</invoke>
