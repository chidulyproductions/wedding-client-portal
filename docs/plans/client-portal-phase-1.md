# Client Portal Phase 1 (Access and Shell) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Couples sign in at clients.chiduly.com with their own email link, see a Home page and a shared to-do list, and reach their music brochure behind sign-in, while every wedding stays on today's open link until Chris switches it on.

**Architecture:** Same repo and Supabase project. Row-level security (RLS) decides every read and write: `is_admin()` (Chris, from an `admins` table) and `is_member(client_key)` (signed-in email listed in `client_members` for a wedding that is switched on). Weddings that are off keep today's anonymous access ("legacy"). Static HTML and vanilla JS pages deploy to a new Cloudflare Pages project; one Pages Function (`/api/send-link`) holds the Supabase service key for admin-only sign-in emails. GitHub Pages shrinks to a redirect stub.

**Tech Stack:** Static HTML/CSS/vanilla JS, `@supabase/supabase-js@2` from jsDelivr (already used), Supabase Postgres + RLS + Storage + Edge Functions (Deno), Cloudflare Pages + Pages Functions, pgTAP via `supabase test db`, Deno for JS unit tests.

**Spec:** `docs/designs/client-portal.md`

## Global Constraints

- DJ business only: no code, data, hosting, Stripe setup or records shared with Chi Duly Designs.
- The portal never emails a client on its own. Every invite is Chris pressing a button; the only other client email is a sign-in link the client requests.
- Every wedding starts with `portal_on = false`, and its old link must keep working exactly as today until Chris switches it on.
- Nothing in this repo ships with client data. The repo is **public**: backups, dumps and `.env` files are git-ignored and never committed. No real client names in code, tests, fixtures or commit messages.
- To-do owners are labelled **Chris** and **Couple** (never "Chi").
- All user-entered text is rendered with DOM methods (`textContent`), never `innerHTML`, matching the brochure's rule.
- The Supabase service role key lives only in Supabase function secrets and the Cloudflare Pages secret `SUPABASE_SERVICE_ROLE_KEY`. Claude never types a secret into a dashboard or a file; Chris does.
- Tier 1: run `/review` before every push to `main`; run `/qa` after every production deploy, including the failure paths.
- Never use `supabase db push` before the task's pgTAP tests pass locally.

## Before you start (read once)

- The brochure is `spotify-selections.html` (about 3,400 lines). Read the "Custom audio" gotchas in `CLAUDE.md` before touching it.
- The client key rule, used in three places today (`spotify-selections.html` `getClientKey`, `admin.html` `deriveClientKey`, `supabase/functions/notify-dj/index.ts`):
  `(name + '-' + date).toLowerCase().replace(/[^a-z0-9-]/g, '-')`, where `date` is `YYYY-MM-DD`.
- Test fixtures insert `clients` with `id, name, wedding_date, email, portal_on`. If the baseline shows other `NOT NULL` columns without defaults, add them to every fixture insert.
- `wedding_date` is a Postgres `date` column (per `notify-dj`). The type of `clients.id` is confirmed from the baseline dump in Task 0; this plan writes `uuid`. If the dump shows another type, use that type everywhere this plan says `uuid` for a client id.
- Found while planning (2026-12-10), and fixed in this plan because couples getting logins makes them worse:
  - `clients` allows writes from **any** signed-in account. With couple logins, any couple could edit every wedding. (Task 2)
  - `admin-delete-client` only checks an email allow-list when its env var is set; otherwise any signed-in account may delete. `send-reply-email` and `spotify-export` check nothing. (Task 5)
  - The Edge Functions `load-selections` and `save-selection` use the service key for any client key, which would bypass the new rules. (Task 5)

## File map

| Path | Responsibility |
|---|---|
| `supabase/migrations/20261210000000_baseline.sql` | Production schema as of Task 0 (dumped, not hand-written) |
| `supabase/migrations-applied/` | The pre-baseline migration files, kept for history |
| `supabase/migrations/20261211000100_portal_access_core.sql` | `admins`, `client_members`, `clients.client_key/portal_on/venue`, access functions, RPCs |
| `supabase/migrations/20261211000200_portal_rls.sql` | RLS on `clients`, `client_members`, `wedding_selections` |
| `supabase/migrations/20261211000300_portal_audio_storage.sql` | `client-audio` upload/delete rules |
| `supabase/migrations/20261211000400_portal_todos.sql` | `todos`, `todo_template`, RPCs, seeding trigger, starter template |
| `supabase/migrations/20261211000500_portal_todo_notify.sql` | Trigger that emails Chris on couple to-do changes |
| `supabase/tests/database/*.test.sql` | pgTAP security tests |
| `supabase/functions/_shared/admin.ts`, `portal_guard.ts` (+ tests) | Admin check and portal-on guard for Edge Functions |
| `supabase/functions/notify-todo/` | Email Chris about couple to-do changes |
| `functions/api/send-link.js` | Pages Function: admin-only sign-in email |
| `lib/send-link.js`, `lib/admin-check.js` | Testable logic behind the Pages Function |
| `assets/portal/config.js` | Supabase URL, public key, site origin |
| `assets/portal/session.js` | Session, expired-link handling, wedding picking |
| `assets/portal/moments.js` | Pure: count picked music moments |
| `assets/portal/todos-logic.js` | Pure: grouping, permissions, due-date labels |
| `assets/portal/portal.css` | Shared look for new pages (brochure tokens from `DESIGN.md`) |
| `index.html` | Sign-in (replaces the old landing page) |
| `home.html`, `todos.html` | Couple pages |
| `assets/admin/portal-admin.js` | Admin panels: members, portal switch, venue, to-dos, template |
| `spotify-selections.html`, `admin.html` | Modified |
| `_headers`, `_redirects`, `scripts/build.sh` | Cloudflare Pages config and build |
| `legacy-redirect/` + `.github/workflows/pages-redirect.yml` | github.io redirect stub |
| `tests/portal/*.test.js` | Deno unit tests for `assets/portal` and `lib` |
| `scripts/test.sh` | Runs every test suite |

---

### Task 0: Prerequisites, backup and a local test database

This task needs Chris at four points (marked **Chris**). Nothing here changes production data.

**Files:**
- Modify: `.gitignore`
- Create: `supabase/migrations/20261210000000_baseline.sql` (dumped)
- Move: `supabase/migrations/2026*.sql` (all 12 existing files) and `supabase/migrations/ROLLBACK-attribution.md` → `supabase/migrations-applied/`
- Create: `supabase/tests/database/000_smoke.test.sql`
- Create: `scripts/test.sh`

- [ ] **Step 1: Open PRs that touch the brochure.** Run `gh pr list --state open`. As of 2026-12-10: #36 `fix/brochure-redundancy-and-date` (9 commits) and draft #37 (save-pill states, print, lock overlay, progress, XSS fixes, storage watch) both change `spotify-selections.html`. **Chris** decides for each: merge, or close. Do not start Task 10 until neither is open. Record the decision in the PR body of this phase.

- [ ] **Step 2: Git-ignore backups and build output before any dump exists.** Append to `.gitignore`:

```gitignore
# Client data exports. This repo is public: these must never be committed.
_backups/
# Cloudflare Pages build output
dist/
# Local Supabase
supabase/.branches/
supabase/.temp/
```

Run: `git check-ignore -v _backups/x.sql dist/x`
Expected: both paths reported as ignored.

- [ ] **Step 3: Docker runtime.** `supabase start` needs Docker. **Chris** approves installing OrbStack (free for personal use, ~150 MB, from orbstack.dev or `brew install --cask orbstack`) or Docker Desktop. Then run `docker info` and expect a server version, not an error.

- [ ] **Step 4: Link the project and record migration state.** **Chris** runs (it prompts for the database password; it must not pass through Claude):

```bash
supabase link --project-ref lfnlftxqdelcrmbceiob
```

Then:

```bash
mkdir -p _backups && supabase migration list > _backups/migration-list-before.txt && cat _backups/migration-list-before.txt
```

Expected: every local migration shows a matching remote version. If any row is local-only or remote-only, stop and show Chris the table.

- [ ] **Step 5: Back up production data (git-ignored).**

```bash
supabase db dump --data-only -f _backups/prod-data-$(date +%Y%m%d).sql
supabase db dump --role-only -f _backups/prod-roles-$(date +%Y%m%d).sql
```

Expected: both files are non-empty, and `git status --short` does not list them.

- [ ] **Step 6: Dump the schema as the new baseline.**

```bash
supabase db dump --schema public -f supabase/migrations/20261210000000_baseline.sql
```

Open it and confirm it contains `create table "public"."clients"` and `"public"."wedding_selections"`. Write down in the commit message: the type of `clients.id`, the existing policies on `clients` (names), and whether `wedding_selections_audit`'s trigger function is `security definer`. The storage bucket and storage policies are not in a `public` dump. Append the bucket insert and the three `client-audio` policies **verbatim** from `supabase/migrations/20260805_audio_upload.sql` (lines from `insert into storage.buckets` to the end) to the bottom of the baseline file, under the comment `-- storage: copied from 20260805_audio_upload.sql (production state)`.

- [ ] **Step 7: Archive old migrations and rewrite the remote history table only.**

```bash
mkdir -p supabase/migrations-applied
git mv supabase/migrations/2026*_*.sql supabase/migrations-applied/
git mv supabase/migrations/ROLLBACK-attribution.md supabase/migrations-applied/
git mv supabase/migrations-applied/20261210000000_baseline.sql supabase/migrations/ 2>/dev/null || true
ls supabase/migrations
```

Expected: only `20261210000000_baseline.sql`.

Then, for each version listed in `_backups/migration-list-before.txt` (the 12 old ones):

```bash
supabase migration repair --status reverted <version>
```

and:

```bash
supabase migration repair --status applied 20261210000000
supabase migration list
```

Expected: one row, `20261210000000`, both local and remote. This edits only `supabase_migrations.schema_migrations`, not any table or data. Save the output as `_backups/migration-list-after.txt`.

- [ ] **Step 8: Start the local database and write a smoke test.**

`supabase/tests/database/000_smoke.test.sql`:

```sql
begin;
select no_plan();
select has_table('public', 'clients', 'clients exists locally');
select has_table('public', 'wedding_selections', 'wedding_selections exists locally');
select has_column('public', 'wedding_selections', 'audio_url', 'audio_url exists');
select * from finish();
rollback;
```

`scripts/test.sh`:

```bash
#!/usr/bin/env bash
# Runs every test suite. Database tests need `supabase start` (Docker) first.
set -euo pipefail
cd "$(dirname "$0")/.."
supabase test db
deno test --allow-read tests/portal/ supabase/functions/
```

```bash
chmod +x scripts/test.sh
supabase start
supabase db reset
supabase test db
```

Expected: `000_smoke.test.sql .. ok`, `All tests successful.`

- [ ] **Step 9: Who sends sign-in email.** **Chris** opens Supabase dashboard → Authentication → Emails → SMTP Settings and reports whether custom SMTP is on and which host.
  - If it is `smtp.resend.com`: note it in the commit message, nothing else to do.
  - If custom SMTP is off: the built-in mailer allows only a handful of emails per hour and only to team members (Supabase docs; confirm on the dashboard page). **Chris** enables custom SMTP: host `smtp.resend.com`, port `465`, username `resend`, password = a Resend API key with sending access for `send.chiduly.com`, sender `Chi Duly <notifications@send.chiduly.com>`. Then Authentication → Rate Limits: emails per hour `30`.

- [ ] **Step 10: Commit**

```bash
git add .gitignore supabase/migrations supabase/migrations-applied supabase/tests scripts/test.sh
git commit -m "chore(db): baseline migration from production, local pgTAP harness

clients.id type: <from dump>. Existing clients policies: <names>.
Auth email sender: <finding from step 9>."
```

---

### Task 1: Access core (who is admin, who is a member)

**Files:**
- Create: `supabase/migrations/20261211000100_portal_access_core.sql`
- Test: `supabase/tests/database/010_access_core.test.sql`

**Interfaces:**
- Produces (SQL, all in `public`):
  - `derive_client_key(p_name text, p_date date) returns text`
  - `jwt_email() returns text` (lowercased email claim, `''` when absent)
  - `is_admin() returns boolean`
  - `is_member(p_client_key text) returns boolean`
  - `is_member_of_client(p_client_id uuid) returns boolean`
  - `key_is_open(p_client_key text) returns boolean`: no switched-on, undeleted wedding has this key (legacy access allowed)
  - `key_is_legacy_client(p_client_key text) returns boolean`: an undeleted, switched-off wedding has this key
  - `my_weddings() returns table (client_id uuid, client_key text, name text, wedding_date date, venue text, locked boolean)`
  - `wedding_status(p_client_key text) returns table (portal_on boolean, locked boolean)`
  - `keepalive() returns int`
  - tables `admins(user_id)`, `client_members(id, client_id, email, display_name, invited_at, removed_at, created_at)`
  - columns `clients.client_key`, `clients.portal_on`, `clients.venue`

- [ ] **Step 1: Write the failing test** `supabase/tests/database/010_access_core.test.sql`:

```sql
begin;
select no_plan();

-- Fixtures (fake people only; never real clients)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid');
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');

insert into public.clients (id, name, wedding_date, email, portal_on)
values ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true),
       ('00000000-0000-0000-0000-0000000000c2', 'Cy & Di',  '2027-07-10', 'cy@test.invalid',  false);

insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana'),
  ('00000000-0000-0000-0000-0000000000c1', 'ben@test.invalid', 'Ben');

-- client_key is derived exactly like the brochure's getClientKey
select is(derive_client_key('Ana & Ben', '2027-06-05'), 'ana---ben-2027-06-05', 'key rule matches JS');
select is(derive_client_key('Zoë O''Neil', '2027-01-02'), 'zo--o-neil-2027-01-02', 'non-ascii and quotes become dashes');
select is((select client_key from clients where id = '00000000-0000-0000-0000-0000000000c1'),
          'ana---ben-2027-06-05', 'trigger fills client_key on insert');
update clients set name = 'Ana & Benji' where id = '00000000-0000-0000-0000-0000000000c1';
select is((select client_key from clients where id = '00000000-0000-0000-0000-0000000000c1'),
          'ana---benji-2027-06-05', 'trigger updates client_key on rename');
update clients set name = 'Ana & Ben' where id = '00000000-0000-0000-0000-0000000000c1';

-- Emails are stored lowercased
select throws_ok($$ insert into client_members (client_id, email, display_name)
  values ('00000000-0000-0000-0000-0000000000c1', 'Mixed@Test.invalid', 'X') $$,
  '23514', null, 'uppercase email rejected');

-- Admin
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
select ok(is_admin(), 'chris is admin');
reset role;

-- Member of a switched-on wedding
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"Ben@Test.invalid","role":"authenticated"}', true);
select ok(not is_admin(), 'ben is not admin');
select ok(is_member('ana---ben-2027-06-05'), 'ben is a member (email case-insensitive)');
select is((select count(*) from my_weddings())::int, 1, 'ben sees one wedding');
select is((select client_key from my_weddings()), 'ana---ben-2027-06-05', 'and it is his');
reset role;

-- Switching off removes membership
update clients set portal_on = false where id = '00000000-0000-0000-0000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ben@test.invalid","role":"authenticated"}', true);
select ok(not is_member('ana---ben-2027-06-05'), 'off wedding: not a member');
reset role;
update clients set portal_on = true where id = '00000000-0000-0000-0000-0000000000c1';

-- Removed member and deleted wedding
update client_members set removed_at = now() where email = 'ben@test.invalid';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ben@test.invalid","role":"authenticated"}', true);
select ok(not is_member('ana---ben-2027-06-05'), 'removed member locked out');
reset role;
update clients set deleted_at = now() where id = '00000000-0000-0000-0000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","email":"ana@test.invalid","role":"authenticated"}', true);
select ok(not is_member('ana---ben-2027-06-05'), 'deleted wedding locks out remaining members');
reset role;
update clients set deleted_at = null where id = '00000000-0000-0000-0000-0000000000c1';

-- Legacy helpers
select ok(not key_is_open('ana---ben-2027-06-05'), 'on wedding is not open');
select ok(key_is_open('cy---di-2027-07-10'), 'off wedding is open');
select ok(key_is_open('some-old-link-nodate'), 'unknown key is open (old links keep working)');
select ok(key_is_legacy_client('cy---di-2027-07-10'), 'off wedding is a legacy client');
select ok(not key_is_legacy_client('some-old-link-nodate'), 'unknown key is not a legacy client');

-- Anonymous callers
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is((select count(*) from my_weddings())::int, 0, 'anon has no weddings');
select is((select portal_on from wedding_status('ana---ben-2027-06-05')), true, 'anon can read on/off');
select is((select portal_on from wedding_status('nobody-nodate')), false, 'unknown key reads as off');
select is(keepalive(), 1, 'keepalive works for anon');
select throws_ok('select * from public.admins', '42501', null, 'anon cannot read admins');
reset role;

select * from finish();
rollback;
```

- [ ] **Step 2: Run it and watch it fail**

Run: `supabase db reset && supabase test db`
Expected: FAIL, `relation "public.admins" does not exist`.

- [ ] **Step 3: Write the migration** `supabase/migrations/20261211000100_portal_access_core.sql`:

```sql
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
create or replace function public.derive_client_key(p_name text, p_date date)
returns text language sql immutable as $$
  select regexp_replace(
    lower(coalesce(p_name, 'default') || '-' || coalesce(to_char(p_date, 'YYYY-MM-DD'), 'nodate')),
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
      and m.removed_at is null
      and c.portal_on
      and c.deleted_at is null)
$$;

-- Legacy access: allowed unless a switched-on wedding owns the key. Unknown keys
-- stay open on purpose: old links with odd keys must keep working until switch-on.
create or replace function public.key_is_open(p_client_key text)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (
    select 1 from public.clients
    where client_key = p_client_key and portal_on and deleted_at is null)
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
```

- [ ] **Step 4: Run tests**

Run: `supabase db reset && supabase test db`
Expected: `010_access_core.test.sql .. ok`. If the `Zoë` assertion fails, compare against the JS rule in a browser console (`('Zoë O\'Neil' + '-' + '2027-01-02').toLowerCase().replace(/[^a-z0-9-]/g, '-')`) and make the expected value match JS. JS is the truth.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261211000100_portal_access_core.sql supabase/tests/database/010_access_core.test.sql
git commit -m "feat(db): admins, client_members and access functions for the client portal"
```

---

### Task 2: Row-level security for clients, members and music selections

**Files:**
- Create: `supabase/migrations/20261211000200_portal_rls.sql`
- Modify: `.github/workflows/keepalive.yml`
- Test: `supabase/tests/database/020_rls.test.sql`

**Interfaces:**
- Consumes: Task 1 functions.
- Produces: the access matrix in the design for `clients`, `client_members`, `wedding_selections`.

- [ ] **Step 1: Write the failing test** `supabase/tests/database/020_rls.test.sql`:

```sql
begin;
select no_plan();

-- Keep test writes from reaching the live notify-dj function. The audit
-- trigger stays on so its permissions are tested too.
alter table public.wedding_selections disable trigger notify_dj_trigger;

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid');
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.clients (id, name, wedding_date, email, portal_on) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true),
  ('00000000-0000-0000-0000-0000000000c2', 'Cy & Di',  '2027-07-10', 'cy@test.invalid',  true),
  ('00000000-0000-0000-0000-0000000000c3', 'Ed & Flo', '2027-08-14', 'ed@test.invalid',  false);
insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana'),
  ('00000000-0000-0000-0000-0000000000c2', 'cy@test.invalid', 'Cy');
insert into public.wedding_selections (client_key, section_id, spotify_url) values
  ('ana---ben-2027-06-05', 'first-dance', 'https://open.spotify.com/track/a'),
  ('cy---di-2027-07-10',   'first-dance', 'https://open.spotify.com/track/c'),
  ('ed---flo-2027-08-14',  'first-dance', 'https://open.spotify.com/track/e');

-- Couple A
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select count(*) from wedding_selections where client_key = 'ana---ben-2027-06-05')::int, 1, 'A reads own');
select is((select count(*) from wedding_selections where client_key = 'cy---di-2027-07-10')::int, 0, 'A cannot read B');
select lives_ok($$ insert into wedding_selections (client_key, section_id, spotify_url)
  values ('ana---ben-2027-06-05', 'cake-cutting', 'https://open.spotify.com/track/x') $$, 'A writes own');
select throws_ok($$ insert into wedding_selections (client_key, section_id, spotify_url)
  values ('cy---di-2027-07-10', 'cake-cutting', 'https://open.spotify.com/track/x') $$, '42501', null, 'A cannot write B');
update wedding_selections set notes = 'hacked' where client_key = 'cy---di-2027-07-10';
select is((select count(*) from clients)::int, 0, 'A cannot read clients table directly');
update clients set locked = true;
select is((select count(*) from client_members)::int, 0, 'A cannot read member list');
select throws_ok($$ insert into client_members (client_id, email, display_name)
  values ('00000000-0000-0000-0000-0000000000c2', 'ana@test.invalid', 'Ana') $$, '42501', null, 'A cannot add herself to B');
-- A reaches the legacy wedding like anyone else (old links keep working)
select is((select count(*) from wedding_selections where client_key = 'ed---flo-2027-08-14')::int, 1, 'legacy rows open to signed-in too');
reset role;
select is((select notes from wedding_selections where client_key = 'cy---di-2027-07-10'), null, 'B row untouched by A update');
select is((select count(*) from clients where locked)::int, 0, 'A could not lock weddings');

-- Anonymous
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is((select count(*) from wedding_selections where client_key in ('ana---ben-2027-06-05','cy---di-2027-07-10'))::int, 0, 'anon cannot read on weddings');
select is((select count(*) from wedding_selections where client_key = 'ed---flo-2027-08-14')::int, 1, 'anon reads off wedding (legacy)');
select lives_ok($$ insert into wedding_selections (client_key, section_id, spotify_url)
  values ('ed---flo-2027-08-14', 'cake-cutting', 'https://open.spotify.com/track/y') $$, 'anon writes off wedding');
select throws_ok($$ insert into wedding_selections (client_key, section_id, spotify_url)
  values ('ana---ben-2027-06-05', 'bouquet-toss', 'https://open.spotify.com/track/y') $$, '42501', null, 'anon cannot write on wedding');
select is((select count(*) from clients)::int, 0, 'anon cannot read clients');
reset role;

-- Admin
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
select is((select count(*) from clients)::int, 3, 'admin reads all clients');
select is((select count(*) from wedding_selections)::int, 5, 'admin reads all selections');
select lives_ok($$ update clients set venue = 'Barn' where id = '00000000-0000-0000-0000-0000000000c1' $$, 'admin edits clients');
select lives_ok($$ insert into client_members (client_id, email, display_name)
  values ('00000000-0000-0000-0000-0000000000c1', 'ben@test.invalid', 'Ben') $$, 'admin adds members');
reset role;

alter table public.wedding_selections enable trigger notify_dj_trigger;
select * from finish();
rollback;
```

- [ ] **Step 2: Run it and watch it fail**

Run: `supabase db reset && supabase test db`
Expected: FAIL at `A cannot read B` (RLS is off today).

- [ ] **Step 3: Write the migration** `supabase/migrations/20261211000200_portal_rls.sql`:

```sql
-- Client portal phase 1: row-level security.
-- Replaces every existing policy on these tables. Before this migration any
-- signed-in account could write clients, and wedding_selections had RLS off.

-- Refuse to lock the admin out: on a database with clients, Chris's admins
-- row must exist before these rules switch on. (An empty local database skips this.)
do $$
begin
  if exists (select 1 from public.clients) and not exists (select 1 from public.admins) then
    raise exception 'Add the admin row to public.admins before applying portal RLS';
  end if;
end $$;

do $$
declare p record;
begin
  for p in
    select tablename, policyname from pg_policies
    where schemaname = 'public' and tablename in ('clients', 'client_members', 'wedding_selections')
  loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

alter table public.clients            enable row level security;
alter table public.client_members     enable row level security;
alter table public.wedding_selections enable row level security;

-- clients: admin only. Couples read their wedding through my_weddings();
-- the brochure reads on/off and locked through wedding_status().
create policy clients_admin_all on public.clients
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy client_members_admin_all on public.client_members
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- wedding_selections
create policy ws_admin_all on public.wedding_selections
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy ws_member_all on public.wedding_selections
  for all to authenticated
  using (public.is_member(client_key)) with check (public.is_member(client_key));

-- Legacy: weddings not yet switched on behave exactly as before, for anyone.
-- "authenticated" is included because old magic-link emails leave a session
-- in the browser of people who are not members of anything.
create policy ws_legacy_all on public.wedding_selections
  for all to anon, authenticated
  using (public.key_is_open(client_key)) with check (public.key_is_open(client_key));
```

If Task 0 found that the `wedding_selections_audit` trigger function is **not** `security definer`, add at the end of this file:

```sql
-- The audit trigger runs as the caller; with RLS now on for writers it must
-- not depend on the caller's rights.
alter function public.<audit trigger function name from baseline>() security definer;
```

- [ ] **Step 4: Run tests**

Run: `supabase db reset && supabase test db`
Expected: all files ok.

- [ ] **Step 5: Point the keep-alive at the new function.** In `.github/workflows/keepalive.yml`, replace the curl URL line:

```yaml
            -X POST -H "Content-Type: application/json" -d '{}' \
            "$SUPABASE_URL/rest/v1/rpc/keepalive")
```

(The old line read `clients`, which anon can no longer see. An empty result would still be 200, but an RPC is an unambiguous real query.)

- [ ] **Step 6: Commit (do not push yet; Tasks 3 to 5 ship together with this)**

```bash
git add supabase/migrations/20261211000200_portal_rls.sql supabase/tests/database/020_rls.test.sql .github/workflows/keepalive.yml
git commit -m "feat(db): RLS on clients, members and selections; legacy access for weddings not yet switched on"
```

---

### Task 3: Audio uploads limited to the right wedding

**Files:**
- Create: `supabase/migrations/20261211000300_portal_audio_storage.sql`
- Test: `supabase/tests/database/030_audio_storage.test.sql`

**Interfaces:**
- Consumes: `is_admin`, `is_member`, `key_is_open`, `key_is_legacy_client`.
- Produces: `audio_object_client_key(p_name text) returns text`. New uploads must use the object path `<client_key>/<uuid>.<ext>` (Task 10 changes the brochure).

- [ ] **Step 1: Write the failing test** `supabase/tests/database/030_audio_storage.test.sql`:

```sql
begin;
select no_plan();
alter table public.wedding_selections disable trigger notify_dj_trigger;

insert into public.clients (id, name, wedding_date, email, portal_on) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true),
  ('00000000-0000-0000-0000-0000000000c3', 'Ed & Flo', '2027-08-14', 'ed@test.invalid', false);
insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana');
-- An old root-level upload that belongs to Ana & Ben
insert into public.wedding_selections (client_key, section_id, audio_url) values
  ('ana---ben-2027-06-05', 'first-dance',
   'http://127.0.0.1:54321/storage/v1/object/public/client-audio/11111111-aaaa.mp3');

select is(audio_object_client_key('ed---flo-2027-08-14/x.mp3'), 'ed---flo-2027-08-14', 'folder names the wedding');
select is(audio_object_client_key('11111111-aaaa.mp3'), 'ana---ben-2027-06-05', 'root object resolved by its selection');
select is(audio_object_client_key('99999999-orphan.mp3'), null, 'orphan has no wedding');

-- Anonymous
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('client-audio', 'ed---flo-2027-08-14/a.mp3') $$, 'anon uploads to legacy wedding folder');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('client-audio', 'ana---ben-2027-06-05/a.mp3') $$, '42501', null, 'anon cannot upload to on wedding');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('client-audio', 'made-up-key/a.mp3') $$, '42501', null, 'anon cannot upload to a key with no wedding');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('client-audio', 'rootfile.mp3') $$, '42501', null, 'new uploads need a folder');
reset role;

-- Member
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('client-audio', 'ana---ben-2027-06-05/b.mp3') $$, 'member uploads to own folder');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('client-audio', 'ed---flo-2027-08-14/zz/../b.mp3') $$, '42501', null, 'path tricks refused');
reset role;

alter table public.wedding_selections enable trigger notify_dj_trigger;
select * from finish();
rollback;
```

Note: deletes on `storage.objects` are blocked by a Supabase storage trigger when run as SQL (`storage.protect_delete`); delete permission is checked in `/qa` through the brochure (Task 14), not here.

- [ ] **Step 2: Run it and watch it fail**

Run: `supabase db reset && supabase test db`
Expected: FAIL, `function audio_object_client_key(unknown) does not exist`.

- [ ] **Step 3: Write the migration** `supabase/migrations/20261211000300_portal_audio_storage.sql`:

```sql
-- Client portal phase 1: client-audio uploads and deletes belong to a wedding.
-- Reads stay public (random object names), so existing audio links keep playing.

create or replace function public.audio_object_client_key(p_name text)
returns text language sql stable security definer set search_path = public as $$
  select case
    when position('/' in p_name) > 0 then split_part(p_name, '/', 1)
    else (select ws.client_key from public.wedding_selections ws
          where right(ws.audio_url, length(p_name) + 1) = '/' || p_name
          limit 1)
  end
$$;
grant execute on function public.audio_object_client_key(text) to anon, authenticated;

drop policy if exists "client-audio anon insert" on storage.objects;
drop policy if exists "client-audio anon delete" on storage.objects;
drop policy if exists "client-audio insert"      on storage.objects;
drop policy if exists "client-audio delete"      on storage.objects;

-- New uploads: exactly "<client_key>/<file>", no deeper paths, no "..".
create policy "client-audio insert" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'client-audio'
    and name ~ '^[a-z0-9-]+/[A-Za-z0-9._-]+$'
    and name !~ '\.\.'
    and (
      public.is_admin()
      or public.is_member(split_part(name, '/', 1))
      or public.key_is_legacy_client(split_part(name, '/', 1))
    )
  );

create policy "client-audio delete" on storage.objects
  for delete to anon, authenticated
  using (
    bucket_id = 'client-audio'
    and (
      public.is_admin()
      or public.is_member(public.audio_object_client_key(name))
      or public.key_is_open(public.audio_object_client_key(name))
    )
  );
-- "client-audio anon read" (select) is unchanged.
```

- [ ] **Step 4: Run tests**

Run: `supabase db reset && supabase test db`
Expected: all ok.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261211000300_portal_audio_storage.sql supabase/tests/database/030_audio_storage.test.sql
git commit -m "feat(db): client-audio uploads and deletes limited to the owning wedding"
```

---

### Task 4: To-dos

**Files:**
- Create: `supabase/migrations/20261211000400_portal_todos.sql`
- Test: `supabase/tests/database/040_todos.test.sql`

**Interfaces:**
- Consumes: Task 1 functions.
- Produces:
  - table `todos(id uuid, client_id uuid, owner text 'chris'|'couple', body text, due_date date, private boolean, done_at timestamptz, done_by text, created_by text, sort int, created_at timestamptz)`
  - table `todo_template(id uuid, owner text, body text, days_before int, private boolean, sort int)`
  - RPCs (couples): `todo_add(p_client_id uuid, p_body text, p_due date) returns todos`, `todo_set_done(p_id uuid, p_done boolean) returns todos`, `todo_edit(p_id uuid, p_body text, p_due date) returns todos`, `todo_delete(p_id uuid) returns void`
  - Admin uses the tables directly (RLS admin policy).
  - Trigger: switching `clients.portal_on` from false to true seeds `todos` from `todo_template` if the wedding has none.

- [ ] **Step 1: Write the failing test** `supabase/tests/database/040_todos.test.sql`:

```sql
begin;
select no_plan();

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid');
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.clients (id, name, wedding_date, email, portal_on) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', false),
  ('00000000-0000-0000-0000-0000000000c2', 'Cy & Di',  '2027-07-10', 'cy@test.invalid',  true);
insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana'),
  ('00000000-0000-0000-0000-0000000000c1', 'ben@test.invalid', 'Ben'),
  ('00000000-0000-0000-0000-0000000000c2', 'cy@test.invalid',  'Cy');

delete from public.todo_template;
insert into public.todo_template (owner, body, days_before, private, sort) values
  ('couple', 'Pick ceremony songs', 60, false, 1),
  ('chris',  'Build the crate',      7,  true,  2);

-- Seeding on switch-on
update clients set portal_on = true where id = '00000000-0000-0000-0000-0000000000c1';
select is((select count(*) from todos where client_id = '00000000-0000-0000-0000-0000000000c1')::int, 2, 'template seeded');
select is((select due_date from todos where body = 'Pick ceremony songs'), '2027-04-06'::date, 'due = wedding - 60 days');
update clients set portal_on = false where id = '00000000-0000-0000-0000-0000000000c1';
update clients set portal_on = true  where id = '00000000-0000-0000-0000-0000000000c1';
select is((select count(*) from todos where client_id = '00000000-0000-0000-0000-0000000000c1')::int, 2, 'not seeded twice');
insert into todos (client_id, owner, body, created_by) values
  ('00000000-0000-0000-0000-0000000000c1', 'chris', 'Confirm load-in', 'chris');
select throws_ok($$ insert into todos (client_id, owner, body, private, created_by)
  values ('00000000-0000-0000-0000-0000000000c1', 'couple', 'x', true, 'chris') $$, '23514', null, 'couple items cannot be private');

-- Ana (member)
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select count(*) from todos)::int, 2, 'Ana sees shared items only (private hidden, other wedding hidden)');
select ok((select owner from todo_add('00000000-0000-0000-0000-0000000000c1', 'Send timeline', '2027-05-20')) = 'couple', 'Ana adds a Couple item');
select is((select created_by from todos where body = 'Send timeline'), 'ana@test.invalid', 'created_by is her email');
select ok((select done_by from todo_set_done((select id from todos where body = 'Pick ceremony songs'), true)) = 'Ana', 'check-off records Ana');
select ok((select done_at from todos where body = 'Pick ceremony songs') is not null, 'done_at set');
select ok((select done_at from todo_set_done((select id from todos where body = 'Pick ceremony songs'), false)) is null, 'can un-check');
select throws_ok($$ select todo_set_done((select id from todos where body = 'Confirm load-in'), true) $$, '42501', null, 'cannot check off Chris item');
select throws_ok($$ select todo_edit((select id from todos where body = 'Pick ceremony songs'), 'changed', null) $$, '42501', null, 'cannot edit an item she did not add');
select lives_ok($$ select todo_edit((select id from todos where body = 'Send timeline'), 'Send final timeline', null) $$, 'edits her own item');
select throws_ok($$ select todo_add('00000000-0000-0000-0000-0000000000c2', 'sneaky', null) $$, '42501', null, 'cannot add to another wedding');
select throws_ok($$ select todo_add('00000000-0000-0000-0000-0000000000c1', '   ', null) $$, '23514', null, 'blank item rejected');
select throws_ok($$ update todos set body = 'direct' $$, '42501', null, 'no direct writes');
reset role;

-- Ben cannot edit or delete Ana's item, but can check Couple items
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"ben@test.invalid","role":"authenticated"}', true);
select throws_ok($$ select todo_delete((select id from todos where body = 'Send final timeline')) $$, '42501', null, 'Ben cannot delete Ana''s item');
select ok((select done_by from todo_set_done((select id from todos where body = 'Send final timeline'), true)) = 'Ben', 'Ben checks it off');
reset role;

-- Anonymous
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is((select count(*) from todos)::int, 0, 'anon sees nothing');
reset role;

-- Admin sees everything
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
select ok((select count(*) from todos where private) = 1, 'admin sees private items');
reset role;

select * from finish();
rollback;
```

Note: `update todos set body = 'direct'` raises `42501` because Step 3 grants members no update right on `todos` at all (RLS alone would silently update zero rows). Keep that revoke.

- [ ] **Step 2: Run it and watch it fail**

Run: `supabase db reset && supabase test db`
Expected: FAIL, `relation "public.todo_template" does not exist`.

- [ ] **Step 3: Write the migration** `supabase/migrations/20261211000400_portal_todos.sql`:

```sql
-- Client portal phase 1: shared to-do list.

create table if not exists public.todos (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references public.clients(id) on delete cascade,
  owner      text not null check (owner in ('chris', 'couple')),
  body       text not null check (length(btrim(body)) between 1 and 500),
  due_date   date,
  private    boolean not null default false,
  done_at    timestamptz,
  done_by    text,
  created_by text not null,  -- member email, 'chris', or 'template'
  sort       int not null default 0,
  created_at timestamptz not null default now(),
  check (not private or owner = 'chris')
);
create index if not exists todos_client_idx on public.todos (client_id, sort);

create table if not exists public.todo_template (
  id          uuid primary key default gen_random_uuid(),
  owner       text not null check (owner in ('chris', 'couple')),
  body        text not null check (length(btrim(body)) between 1 and 500),
  days_before int check (days_before is null or days_before >= 0),
  private     boolean not null default false,
  sort        int not null default 0,
  check (not private or owner = 'chris')
);

alter table public.todos         enable row level security;
alter table public.todo_template enable row level security;

create policy todos_admin_all on public.todos
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy todos_member_read on public.todos
  for select to authenticated using (public.is_member_of_client(client_id) and not private);
create policy todo_template_admin_all on public.todo_template
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Couples write only through the todo_* functions; Chris writes through the
-- admin_todo_* functions. Nobody gets direct insert/update/delete on todos, so
-- RLS never has to tell a member's write apart from an admin's.
revoke all on public.todos, public.todo_template from anon;
revoke insert, update, delete on public.todos from authenticated;
grant select on public.todos to authenticated;
grant select, insert, update, delete on public.todo_template to authenticated;

create or replace function public.admin_todo_upsert(
  p_id uuid, p_client_id uuid, p_owner text, p_body text, p_due date, p_private boolean)
returns public.todos language plpgsql security definer set search_path = public as $$
declare r public.todos;
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if p_id is null then
    insert into public.todos (client_id, owner, body, due_date, private, created_by, sort)
    values (p_client_id, p_owner, btrim(p_body), p_due, coalesce(p_private, false), 'chris',
            coalesce((select max(sort) + 1 from public.todos where client_id = p_client_id), 0))
    returning * into r;
  else
    update public.todos
       set owner = p_owner, body = btrim(p_body), due_date = p_due, private = coalesce(p_private, false)
     where id = p_id
    returning * into r;
  end if;
  return r;
end $$;

create or replace function public.admin_todo_set_done(p_id uuid, p_done boolean)
returns public.todos language plpgsql security definer set search_path = public as $$
declare r public.todos;
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  update public.todos
     set done_at = case when p_done then now() end,
         done_by = case when p_done then 'Chris' end
   where id = p_id
  returning * into r;
  return r;
end $$;

create or replace function public.admin_todo_delete(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  delete from public.todos where id = p_id;
end $$;
```

Continue the same file with the couple functions, the seeding trigger and the starter template:

```sql
create or replace function public.member_display_name(p_client_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select display_name from public.client_members
  where client_id = p_client_id and email = public.jwt_email() and removed_at is null
  limit 1
$$;

create or replace function public.todo_add(p_client_id uuid, p_body text, p_due date default null)
returns public.todos language plpgsql security definer set search_path = public as $$
declare r public.todos;
begin
  if not public.is_member_of_client(p_client_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.todos (client_id, owner, body, due_date, created_by, sort)
  values (p_client_id, 'couple', btrim(coalesce(p_body, '')), p_due, public.jwt_email(),
          coalesce((select max(sort) + 1 from public.todos where client_id = p_client_id), 0))
  returning * into r;
  return r;
end $$;

create or replace function public.todo_set_done(p_id uuid, p_done boolean)
returns public.todos language plpgsql security definer set search_path = public as $$
declare t public.todos; r public.todos;
begin
  select * into t from public.todos where id = p_id;
  if t.id is null or not public.is_member_of_client(t.client_id)
     or t.owner <> 'couple' or t.private then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.todos
     set done_at = case when p_done then now() end,
         done_by = case when p_done then public.member_display_name(t.client_id) end
   where id = p_id
  returning * into r;
  return r;
end $$;

create or replace function public.todo_edit(p_id uuid, p_body text, p_due date)
returns public.todos language plpgsql security definer set search_path = public as $$
declare t public.todos; r public.todos;
begin
  select * into t from public.todos where id = p_id;
  if t.id is null or not public.is_member_of_client(t.client_id)
     or t.created_by <> public.jwt_email() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.todos set body = btrim(coalesce(p_body, '')), due_date = p_due
   where id = p_id returning * into r;
  return r;
end $$;

create or replace function public.todo_delete(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t public.todos;
begin
  select * into t from public.todos where id = p_id;
  if t.id is null or not public.is_member_of_client(t.client_id)
     or t.created_by <> public.jwt_email() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  delete from public.todos where id = p_id;
end $$;

revoke all on function public.todo_add(uuid, text, date), public.todo_set_done(uuid, boolean),
  public.todo_edit(uuid, text, date), public.todo_delete(uuid), public.member_display_name(uuid),
  public.admin_todo_upsert(uuid, uuid, text, text, date, boolean),
  public.admin_todo_set_done(uuid, boolean), public.admin_todo_delete(uuid) from public, anon;
grant execute on function public.todo_add(uuid, text, date), public.todo_set_done(uuid, boolean),
  public.todo_edit(uuid, text, date), public.todo_delete(uuid),
  public.admin_todo_upsert(uuid, uuid, text, text, date, boolean),
  public.admin_todo_set_done(uuid, boolean), public.admin_todo_delete(uuid) to authenticated;

-- Seed from the template the first time a wedding is switched on.
create or replace function public.seed_todos_on_portal_on()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.portal_on and not coalesce(old.portal_on, false)
     and not exists (select 1 from public.todos where client_id = new.id) then
    insert into public.todos (client_id, owner, body, due_date, private, created_by, sort)
    select new.id, t.owner, t.body,
           case when t.days_before is null or new.wedding_date is null then null
                else new.wedding_date - t.days_before end,
           t.private, 'template', t.sort
    from public.todo_template t;
  end if;
  return new;
end $$;

drop trigger if exists seed_todos_on_portal_on on public.clients;
create trigger seed_todos_on_portal_on
  after update of portal_on on public.clients
  for each row execute function public.seed_todos_on_portal_on();

-- Starter template. Chris edits it in admin; nothing here is final wording.
insert into public.todo_template (owner, body, days_before, private, sort)
select * from (values
  ('couple', 'Pick your ceremony songs (walk down the aisle, recessional)', 90, false, 1),
  ('couple', 'Pick your first dance and any parent dances',                 75, false, 2),
  ('couple', 'Fill in cocktail hour, dinner and dance floor picks',         45, false, 3),
  ('couple', 'Add your do-not-play list',                                   30, false, 4),
  ('couple', 'Upload any family songs or recordings you want played',       30, false, 5),
  ('couple', 'Send your final timeline (or have your planner send it)',     14, false, 6),
  ('chris',  'Review your music picks and flag anything to talk through',   21, false, 7),
  ('chris',  'Confirm load-in time and power with the venue',               10, false, 8),
  ('chris',  'Confirm rentals and gear list',                               14, true,  9),
  ('chris',  'Build the Serato crate and custom edits',                     7,  true,  10)
) v(owner, body, days_before, private, sort)
where not exists (select 1 from public.todo_template);
```

- [ ] **Step 4: Run tests**

Run: `supabase db reset && supabase test db`
Expected: all ok.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261211000400_portal_todos.sql supabase/tests/database/040_todos.test.sql
git commit -m "feat(db): shared to-dos with private items, template seeding and member-safe functions"
```

---

### Task 5: Edge Functions stop bypassing the rules

**Files:**
- Create: `supabase/functions/_shared/admin.ts`, `supabase/functions/_shared/admin_test.ts`
- Create: `supabase/functions/_shared/portal_guard.ts`, `supabase/functions/_shared/portal_guard_test.ts`
- Modify: `supabase/functions/load-selections/index.ts`, `supabase/functions/save-selection/index.ts`, `supabase/functions/admin-delete-client/index.ts`, `supabase/functions/send-reply-email/index.ts`, `supabase/functions/spotify-export/index.ts`

**Interfaces:**
- Produces:
  - `isAdminToken(token: string, env: {url: string; serviceKey: string}, fetchImpl?: typeof fetch): Promise<boolean>`
  - `bearer(req: Request): string` (token or `''`)
  - `isPortalOnKey(clientKey: string, env: {url: string; serviceKey: string}, fetchImpl?: typeof fetch): Promise<boolean>`

- [ ] **Step 1: Write the failing tests**

`supabase/functions/_shared/admin_test.ts`:

```ts
import { assertEquals } from "jsr:@std/assert@1";
import { bearer, isAdminToken } from "./admin.ts";

const env = { url: "https://x.supabase.co", serviceKey: "svc" };

function fakeFetch(routes: Record<string, Response>): typeof fetch {
  return ((input: RequestInfo | URL) => {
    const url = String(input);
    for (const [prefix, res] of Object.entries(routes)) {
      if (url.startsWith(prefix)) return Promise.resolve(res.clone());
    }
    return Promise.resolve(new Response("not found", { status: 404 }));
  }) as typeof fetch;
}

Deno.test("bearer extracts the token", () => {
  assertEquals(bearer(new Request("http://a", { headers: { Authorization: "Bearer abc" } })), "abc");
  assertEquals(bearer(new Request("http://a")), "");
});

Deno.test("admin when the user is in admins", async () => {
  const f = fakeFetch({
    "https://x.supabase.co/auth/v1/user": Response.json({ id: "u1" }),
    "https://x.supabase.co/rest/v1/admins": Response.json([{ user_id: "u1" }]),
  });
  assertEquals(await isAdminToken("tok", env, f), true);
});

Deno.test("not admin when not in admins", async () => {
  const f = fakeFetch({
    "https://x.supabase.co/auth/v1/user": Response.json({ id: "u2" }),
    "https://x.supabase.co/rest/v1/admins": Response.json([]),
  });
  assertEquals(await isAdminToken("tok", env, f), false);
});

Deno.test("not admin when the token is invalid", async () => {
  const f = fakeFetch({ "https://x.supabase.co/auth/v1/user": new Response("bad", { status: 401 }) });
  assertEquals(await isAdminToken("tok", env, f), false);
});

Deno.test("not admin with an empty token", async () => {
  assertEquals(await isAdminToken("", env, fakeFetch({})), false);
});
```

`supabase/functions/_shared/portal_guard_test.ts`:

```ts
import { assertEquals } from "jsr:@std/assert@1";
import { isPortalOnKey } from "./portal_guard.ts";

const env = { url: "https://x.supabase.co", serviceKey: "svc" };

Deno.test("portal-on key is detected", async () => {
  let seen = "";
  const f = ((input: RequestInfo | URL) => {
    seen = String(input);
    return Promise.resolve(Response.json([{ id: "c1" }]));
  }) as typeof fetch;
  assertEquals(await isPortalOnKey("ana---ben-2027-06-05", env, f), true);
  assertEquals(seen.includes("client_key=eq.ana---ben-2027-06-05"), true);
  assertEquals(seen.includes("portal_on=eq.true"), true);
});

Deno.test("legacy key passes", async () => {
  const f = (() => Promise.resolve(Response.json([]))) as typeof fetch;
  assertEquals(await isPortalOnKey("ed---flo-2027-08-14", env, f), false);
});

Deno.test("lookup failure counts as on (fail closed)", async () => {
  const f = (() => Promise.resolve(new Response("x", { status: 500 }))) as typeof fetch;
  assertEquals(await isPortalOnKey("k", env, f), true);
});
```

- [ ] **Step 2: Run and watch them fail**

Run: `deno test supabase/functions/_shared/`
Expected: FAIL, module `./admin.ts` not found.

- [ ] **Step 3: Implement**

`supabase/functions/_shared/admin.ts`:

```ts
// Admin = a signed-in user listed in public.admins. Shared by every
// admin-only Edge Function; the email allow-list it replaces was optional.
export type ServiceEnv = { url: string; serviceKey: string };

export function bearer(req: Request): string {
  const h = req.headers.get("Authorization") ?? "";
  return h.startsWith("Bearer ") ? h.slice(7).trim() : "";
}

export async function isAdminToken(
  token: string,
  env: ServiceEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (!token) return false;
  const userRes = await fetchImpl(`${env.url}/auth/v1/user`, {
    headers: { apikey: env.serviceKey, Authorization: `Bearer ${token}` },
  });
  if (!userRes.ok) return false;
  const user = await userRes.json();
  if (!user?.id) return false;
  const adminRes = await fetchImpl(
    `${env.url}/rest/v1/admins?select=user_id&user_id=eq.${encodeURIComponent(user.id)}`,
    { headers: { apikey: env.serviceKey, Authorization: `Bearer ${env.serviceKey}` } },
  );
  if (!adminRes.ok) return false;
  const rows = await adminRes.json();
  return Array.isArray(rows) && rows.length > 0;
}

export function serviceEnv(): ServiceEnv {
  return {
    url: Deno.env.get("SUPABASE_URL") ?? "",
    serviceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  };
}
```

`supabase/functions/_shared/portal_guard.ts`:

```ts
import type { ServiceEnv } from "./admin.ts";

// The legacy load/save functions use the service key, which ignores RLS.
// They must refuse any wedding that has been switched on to the portal.
// A failed lookup counts as "on": refusing a legacy save is recoverable,
// leaking a portal wedding is not.
export async function isPortalOnKey(
  clientKey: string,
  env: ServiceEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const res = await fetchImpl(
    `${env.url}/rest/v1/clients?select=id&portal_on=eq.true&deleted_at=is.null&client_key=eq.${encodeURIComponent(clientKey)}`,
    { headers: { apikey: env.serviceKey, Authorization: `Bearer ${env.serviceKey}` } },
  );
  if (!res.ok) return true;
  const rows = await res.json();
  return !Array.isArray(rows) || rows.length > 0;
}
```

- [ ] **Step 4: Run the tests**

Run: `deno test supabase/functions/_shared/`
Expected: 8 passed.

- [ ] **Step 5: Wire the guard into the two legacy functions.** In `supabase/functions/load-selections/index.ts`, add at the top:

```ts
import { isPortalOnKey, } from "../_shared/portal_guard.ts";
import { serviceEnv } from "../_shared/admin.ts";
```

and right after the `if (!clientKey) { ... }` block:

```ts
    if (await isPortalOnKey(clientKey, serviceEnv())) {
      return new Response(JSON.stringify({ error: 'portal_on' }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }
```

Do the same in `supabase/functions/save-selection/index.ts` right after its `if (!clientKey || !sectionId) { ... }` block (same two imports, same 403 body).

- [ ] **Step 6: Require admin in the three admin functions.** In each of `admin-delete-client/index.ts`, `send-reply-email/index.ts`, `spotify-export/index.ts`, add the imports:

```ts
import { bearer, isAdminToken, serviceEnv } from "../_shared/admin.ts";
```

and as the first statement after the `OPTIONS` early return:

```ts
  if (!(await isAdminToken(bearer(req), serviceEnv()))) {
    return new Response(JSON.stringify({ error: "admins only" }), {
      status: 403,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
```

In `admin-delete-client/index.ts`, delete the `ADMIN_DELETE_ALLOWED_EMAILS` constant and the block that checks it (the `adminEmail` lines); the `admins` table replaces it. Then check that `admin.html` sends the signed-in session token (not the anon key) to all three: `grep -n "send-reply-email\|spotify-export\|admin-delete-client" -A8 admin.html`. Where a call sends `Bearer ${SUPABASE_ANON_KEY}`, change it to:

```js
const { data: { session } } = await sb.auth.getSession();
// ...
'Authorization': 'Bearer ' + (session?.access_token || ''),
```

- [ ] **Step 7: Type-check**

Run: `deno check supabase/functions/load-selections/index.ts supabase/functions/save-selection/index.ts supabase/functions/admin-delete-client/index.ts supabase/functions/send-reply-email/index.ts supabase/functions/spotify-export/index.ts`
Expected: no errors.

- [ ] **Step 8: Commit**

```bash
git add supabase/functions
git commit -m "fix(functions): admin-only functions check the admins table; legacy load/save refuse portal weddings"
```

---

### Task 6: Ship the database and function changes (production)

This is the first production change. Before it, all couples are on the legacy link and must see no difference after it.

- [ ] **Step 1: Run every test.** `scripts/test.sh`. Expected: all pass.
- [ ] **Step 2: `/review`.** Required (Tier 1). Fix findings, re-run Step 1.
- [ ] **Step 3: Push the first migration only.** Migration `…0200_portal_rls.sql` refuses to run until an admin row exists, so the first push stops after `…0100`:

```bash
supabase db push
```

Expected: `20261211000100` applied, then `20261211000200` fails with "Add the admin row to public.admins before applying portal RLS". Nothing else changed; production behaves as before.

- [ ] **Step 4: Add Chris's admin row, then push the rest.** Ask Chris which email he signs in to admin with. Do not commit it. **Chris** runs in Supabase dashboard → SQL Editor:

```sql
insert into public.admins (user_id)
select id from auth.users where email = '<the admin email Chris gave>'
on conflict do nothing
returning user_id;
```

Expected: one `user_id`. Then:

```bash
supabase db push
supabase functions deploy load-selections --no-verify-jwt
supabase functions deploy save-selection --no-verify-jwt
supabase functions deploy admin-delete-client --no-verify-jwt
supabase functions deploy send-reply-email --no-verify-jwt
supabase functions deploy spotify-export --no-verify-jwt
```

Expected: the remaining migrations apply; five functions deployed.

- [ ] **Step 5: Check production.**
  - In SQL Editor (Chris) or `supabase db query --linked` if this CLI version has it: `select count(*) filter (where client_key is null) as missing, count(*) as total from clients;` Expected `missing = 0`.
  - Orphan keys, for Chris to look at, not to fix: `select client_key, count(*) from wedding_selections ws where not exists (select 1 from clients c where c.client_key = ws.client_key) group by 1;`
  - Open each upcoming wedding's old github.io link in the browser: brochure loads, a test note saves and is then removed. (All weddings are off, so nothing should differ.)
  - Admin: sign in, client list loads, lock toggle works on a dummy client.
  - Keep-alive: run the workflow by hand (`gh workflow run keepalive.yml`), expect success.
- [ ] **Step 6: Push the branch, merge per the repo's PR habit.** Rollback if anything above fails: in SQL Editor run `alter table public.wedding_selections disable row level security;` to restore legacy behaviour at once, then investigate.

---

### Task 7: Cloudflare Pages scaffold and the send-link function

**Files:**
- Create: `scripts/build.sh`, `_headers`, `_redirects`
- Create: `assets/portal/config.js`
- Create: `lib/admin-check.js`, `lib/send-link.js`, `functions/api/send-link.js`
- Test: `tests/portal/send-link.test.js`

**Interfaces:**
- Produces:
  - `assets/portal/config.js` exports `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SITE_ORIGIN`
  - `lib/send-link.js` exports `handleSendLink(request, env, fetchImpl = fetch): Promise<Response>`; `normalizeEmail(s): string | null`; `safeRedirect(path, origin): string | null`
  - `POST /api/send-link` with JSON `{ email, redirectPath }` and `Authorization: Bearer <admin session token>` → `200 {ok:true}` | `400` | `401` | `403` | `429` | `502 {error}`
  - Env (Cloudflare): `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SITE_ORIGIN` (plain), `SUPABASE_SERVICE_ROLE_KEY` (secret)

- [ ] **Step 1: Write the failing test** `tests/portal/send-link.test.js`:

```js
import { assertEquals } from "jsr:@std/assert@1";
import { handleSendLink, normalizeEmail, safeRedirect } from "../../lib/send-link.js";

const env = {
  SUPABASE_URL: "https://x.supabase.co",
  SUPABASE_ANON_KEY: "anon",
  SUPABASE_SERVICE_ROLE_KEY: "svc",
  SITE_ORIGIN: "https://clients.chiduly.com",
};

function router(handlers) {
  const calls = [];
  const f = (input, init = {}) => {
    const url = String(input);
    calls.push({ url, init });
    for (const [prefix, fn] of handlers) if (url.startsWith(prefix)) return Promise.resolve(fn(url, init));
    return Promise.resolve(new Response("nf", { status: 404 }));
  };
  return { f, calls };
}

const adminOk = [
  ["https://x.supabase.co/auth/v1/user", () => Response.json({ id: "u1" })],
  ["https://x.supabase.co/rest/v1/admins", () => Response.json([{ user_id: "u1" }])],
];

function req(body, token = "tok") {
  return new Request("https://clients.chiduly.com/api/send-link", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
}

Deno.test("normalizeEmail", () => {
  assertEquals(normalizeEmail("  Ana@Test.Invalid "), "ana@test.invalid");
  assertEquals(normalizeEmail("nope"), null);
  assertEquals(normalizeEmail(""), null);
});

Deno.test("safeRedirect keeps same-origin paths only", () => {
  assertEquals(safeRedirect("/home", env.SITE_ORIGIN), "https://clients.chiduly.com/home");
  assertEquals(safeRedirect("/spotify-selections?name=A&date=2027-01-01", env.SITE_ORIGIN),
    "https://clients.chiduly.com/spotify-selections?name=A&date=2027-01-01");
  assertEquals(safeRedirect("//evil.example", env.SITE_ORIGIN), null);
  assertEquals(safeRedirect("https://evil.example", env.SITE_ORIGIN), null);
  assertEquals(safeRedirect("/\\evil.example", env.SITE_ORIGIN), null);
});

Deno.test("401 without a token", async () => {
  const { f } = router([]);
  const res = await handleSendLink(req({ email: "a@b.co", redirectPath: "/home" }, ""), env, f);
  assertEquals(res.status, 401);
});

Deno.test("403 for a non-admin", async () => {
  const { f } = router([
    ["https://x.supabase.co/auth/v1/user", () => Response.json({ id: "u9" })],
    ["https://x.supabase.co/rest/v1/admins", () => Response.json([])],
  ]);
  const res = await handleSendLink(req({ email: "a@b.co", redirectPath: "/home" }), env, f);
  assertEquals(res.status, 403);
});

Deno.test("creates the user then sends the link with redirect_to", async () => {
  const { f, calls } = router([
    ...adminOk,
    ["https://x.supabase.co/auth/v1/admin/users", () => Response.json({ id: "new" })],
    ["https://x.supabase.co/auth/v1/otp", () => Response.json({})],
  ]);
  const res = await handleSendLink(req({ email: "Ana@Test.invalid", redirectPath: "/home" }), env, f);
  assertEquals(res.status, 200);
  const create = calls.find((c) => c.url.includes("/admin/users"));
  assertEquals(JSON.parse(create.init.body), { email: "ana@test.invalid", email_confirm: true });
  assertEquals(create.init.headers.Authorization, "Bearer svc");
  const otp = calls.find((c) => c.url.includes("/otp"));
  assertEquals(otp.url, "https://x.supabase.co/auth/v1/otp?redirect_to=" + encodeURIComponent("https://clients.chiduly.com/home"));
  assertEquals(JSON.parse(otp.init.body), { email: "ana@test.invalid", create_user: false });
});

Deno.test("an existing user is fine", async () => {
  const { f } = router([
    ...adminOk,
    ["https://x.supabase.co/auth/v1/admin/users", () => Response.json({ code: 422, error_code: "email_exists" }, { status: 422 })],
    ["https://x.supabase.co/auth/v1/otp", () => Response.json({})],
  ]);
  const res = await handleSendLink(req({ email: "a@b.co", redirectPath: "/home" }), env, f);
  assertEquals(res.status, 200);
});

Deno.test("rate limit is passed through as 429", async () => {
  const { f } = router([
    ...adminOk,
    ["https://x.supabase.co/auth/v1/admin/users", () => Response.json({ id: "x" })],
    ["https://x.supabase.co/auth/v1/otp", () => Response.json({ msg: "rate limit" }, { status: 429 })],
  ]);
  const res = await handleSendLink(req({ email: "a@b.co", redirectPath: "/home" }), env, f);
  assertEquals(res.status, 429);
});

Deno.test("400 for a bad redirect", async () => {
  const { f } = router(adminOk);
  const res = await handleSendLink(req({ email: "a@b.co", redirectPath: "https://evil.example" }), env, f);
  assertEquals(res.status, 400);
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `deno test tests/portal/send-link.test.js`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement**

`lib/admin-check.js`:

```js
// Same rule as supabase/functions/_shared/admin.ts: a signed-in user listed in
// public.admins. Duplicated because Pages Functions and Edge Functions run in
// different runtimes and deploy separately.
export async function isAdminToken(token, env, fetchImpl = fetch) {
  if (!token) return false;
  const userRes = await fetchImpl(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${token}` },
  });
  if (!userRes.ok) return false;
  const user = await userRes.json();
  if (!user?.id) return false;
  const adminRes = await fetchImpl(
    `${env.SUPABASE_URL}/rest/v1/admins?select=user_id&user_id=eq.${encodeURIComponent(user.id)}`,
    { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` } },
  );
  if (!adminRes.ok) return false;
  const rows = await adminRes.json();
  return Array.isArray(rows) && rows.length > 0;
}
```

`lib/send-link.js`:

```js
import { isAdminToken } from "./admin-check.js";

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export function normalizeEmail(s) {
  const e = String(s ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

// Only paths on our own site: "/x", never "//host" or "/\host".
export function safeRedirect(path, origin) {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return null;
  const url = new URL(path, origin);
  return url.origin === origin ? url.toString() : null;
}

// Admin-only. Makes sure the person has an account (sign-ups are closed to the
// public), then asks Supabase to email them a sign-in link. Supabase sends the
// email through the project's SMTP settings.
export async function handleSendLink(request, env, fetchImpl = fetch) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return json({ error: "Not signed in" }, 401);
  if (!(await isAdminToken(token, env, fetchImpl))) return json({ error: "Admins only" }, 403);

  let body;
  try { body = await request.json(); } catch { return json({ error: "Bad request" }, 400); }
  const email = normalizeEmail(body?.email);
  if (!email) return json({ error: "That email address doesn't look right" }, 400);
  const redirectTo = safeRedirect(body?.redirectPath, env.SITE_ORIGIN);
  if (!redirectTo) return json({ error: "Bad redirect" }, 400);

  const svc = {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    "Content-Type": "application/json",
  };
  const created = await fetchImpl(`${env.SUPABASE_URL}/auth/v1/admin/users`, {
    method: "POST", headers: svc, body: JSON.stringify({ email, email_confirm: true }),
  });
  if (!created.ok && created.status !== 422) {
    return json({ error: `Could not create the account (${created.status})` }, 502);
  }

  const otp = await fetchImpl(`${env.SUPABASE_URL}/auth/v1/otp?redirect_to=${encodeURIComponent(redirectTo)}`, {
    method: "POST",
    headers: { apikey: env.SUPABASE_ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email, create_user: false }),
  });
  if (otp.status === 429) return json({ error: "Too many emails just now. Try again in a few minutes." }, 429);
  if (!otp.ok) {
    const detail = await otp.text();
    return json({ error: `Email not sent (${otp.status}): ${detail.slice(0, 200)}` }, 502);
  }
  return json({ ok: true });
}
```

`functions/api/send-link.js`:

```js
import { handleSendLink } from "../../lib/send-link.js";

export async function onRequestPost({ request, env }) {
  return handleSendLink(request, env);
}
```

`assets/portal/config.js`:

```js
// Public values. The anon key is meant to be public; RLS is its protection.
export const SUPABASE_URL = "https://lfnlftxqdelcrmbceiob.supabase.co";
export const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxmbmxmdHhxZGVsY3JtYmNlaW9iIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzI5Mzg5NDIsImV4cCI6MjA4ODUxNDk0Mn0._-XQuBtlKW0B87QDR6kF1wYU_0FQLjRnTPMJ7xIp59s";
export const SITE_ORIGIN = "https://clients.chiduly.com";
```

(The same public anon key as `spotify-selections.html`'s `SUPABASE_ANON_KEY`.)

`scripts/build.sh`:

```bash
#!/usr/bin/env bash
# Assembles dist/ exactly as Cloudflare Pages publishes it. A new top-level
# file or folder is not served until it is listed here.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf dist && mkdir -p dist
cp index.html home.html todos.html admin.html spotify-selections.html dist/
cp chi-duly-logo.svg logo2.png dist/
cp _headers _redirects dist/
cp -r assets dist/
echo "dist/ ready:" && ls dist
```

`_headers`:

```text
/*
  X-Robots-Tag: noindex, nofollow
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
```

`_redirects`:

```text
/music  /spotify-selections  200
```

```bash
chmod +x scripts/build.sh
```

- [ ] **Step 4: Run the tests**

Run: `deno test tests/portal/send-link.test.js`
Expected: 8 passed. (`home.html` and `todos.html` do not exist yet, so `scripts/build.sh` is first run in Task 9.)

- [ ] **Step 5: Commit**

```bash
git add scripts/build.sh _headers _redirects assets/portal/config.js lib functions tests/portal/send-link.test.js
git commit -m "feat(portal): Cloudflare Pages scaffold and admin-only send-link function"
```

---

### Task 8: Sign-in page and session handling

**Files:**
- Create: `assets/portal/session.js`, `assets/portal/portal.css`
- Replace: `index.html` (old landing page; it stays in git history)
- Test: `tests/portal/session.test.js`

**Interfaces:**
- Consumes: `assets/portal/config.js`.
- Produces (`assets/portal/session.js`):
  - `linkErrorFromHash(hash: string): 'expired' | 'error' | null` (pure)
  - `pickWedding(weddings: Array<{client_id, ...}>, requestedId: string | null): {wedding} | {choose: Array} | {none: true}` (pure)
  - `getClient(): SupabaseClient` (one shared client from `window.supabase`)
  - `requireWedding(): Promise<{ sb, session, wedding, weddings }>`: on no session or a link error it navigates away and never resolves; on several weddings with no `?w=` it renders a chooser and never resolves.
  - `signOut(): Promise<void>`

- [ ] **Step 1: Write the failing test** `tests/portal/session.test.js`:

```js
import { assertEquals } from "jsr:@std/assert@1";
import { linkErrorFromHash, pickWedding } from "../../assets/portal/session.js";

Deno.test("expired link is recognised", () => {
  assertEquals(linkErrorFromHash("#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired"), "expired");
  assertEquals(linkErrorFromHash("#error=server_error&error_code=unexpected_failure"), "error");
  assertEquals(linkErrorFromHash("#access_token=abc&type=magiclink"), null);
  assertEquals(linkErrorFromHash(""), null);
});

const a = { client_id: "c1", name: "A" };
const b = { client_id: "c2", name: "B" };

Deno.test("one wedding is picked", () => {
  assertEquals(pickWedding([a], null), { wedding: a });
});
Deno.test("requested wedding is picked", () => {
  assertEquals(pickWedding([a, b], "c2"), { wedding: b });
});
Deno.test("several weddings, none requested: choose", () => {
  assertEquals(pickWedding([a, b], null), { choose: [a, b] });
});
Deno.test("a request for someone else's wedding is ignored", () => {
  assertEquals(pickWedding([a], "c9"), { wedding: a });
});
Deno.test("no weddings", () => {
  assertEquals(pickWedding([], null), { none: true });
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `deno test tests/portal/session.test.js`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `assets/portal/session.js`**

```js
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

// Supabase sends people back with "#error_code=otp_expired" when a link is
// old or already used. That lands on whatever redirect page the link named.
export function linkErrorFromHash(hash) {
  const p = new URLSearchParams(String(hash || "").replace(/^#/, ""));
  if (!p.get("error") && !p.get("error_code")) return null;
  return p.get("error_code") === "otp_expired" ? "expired" : "error";
}

export function pickWedding(weddings, requestedId) {
  if (!weddings.length) return { none: true };
  const asked = requestedId && weddings.find((w) => w.client_id === requestedId);
  if (asked) return { wedding: asked };
  if (weddings.length === 1) return { wedding: weddings[0] };
  return { choose: weddings };
}

let client = null;
export function getClient() {
  if (!client) {
    // Implicit flow on purpose: a link requested on a laptop must still work
    // when opened on a phone. PKCE would tie it to the requesting browser.
    client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "implicit" },
    });
  }
  return client;
}

export async function signOut() {
  await getClient().auth.signOut();
  location.replace("/");
}

function never() { return new Promise(() => {}); }

function renderMessage(title, text) {
  const main = document.querySelector("main") || document.body;
  main.replaceChildren();
  const h = document.createElement("h1"); h.textContent = title;
  const p = document.createElement("p"); p.textContent = text;
  const btn = document.createElement("button"); btn.className = "btn-quiet"; btn.textContent = "Sign out";
  btn.addEventListener("click", signOut);
  main.append(h, p, btn);
}

function renderChooser(weddings) {
  const main = document.querySelector("main") || document.body;
  main.replaceChildren();
  const h = document.createElement("h1"); h.textContent = "Which wedding?";
  const ul = document.createElement("ul"); ul.className = "chooser";
  for (const w of weddings) {
    const li = document.createElement("li");
    const a = document.createElement("a");
    const u = new URL(location.href); u.searchParams.set("w", w.client_id);
    a.href = u.pathname + u.search;
    a.textContent = `${w.name} · ${w.wedding_date}`;
    li.append(a); ul.append(li);
  }
  main.append(h, ul);
}

export async function requireWedding() {
  const linkError = linkErrorFromHash(location.hash);
  if (linkError) { location.replace(`/?link=${linkError}`); return never(); }

  const sb = getClient();
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    const back = location.pathname + location.search;
    location.replace(`/?next=${encodeURIComponent(back)}`);
    return never();
  }

  const { data: weddings, error } = await sb.rpc("my_weddings");
  if (error) {
    renderMessage("Something went wrong", "We couldn't load your wedding. Refresh to try again.");
    return never();
  }
  const pick = pickWedding(weddings || [], new URL(location.href).searchParams.get("w"));
  if (pick.none) {
    renderMessage("No wedding here yet", "This email isn't linked to a wedding right now. Ask Chris to check which address he added.");
    return never();
  }
  if (pick.choose) { renderChooser(pick.choose); return never(); }
  return { sb, session, wedding: pick.wedding, weddings };
}
```

- [ ] **Step 4: Run the tests**

Run: `deno test tests/portal/session.test.js`
Expected: 6 passed.

- [ ] **Step 5: Pin supabase-js with an integrity hash.** These pages handle sign-in tokens, so the library must not change under them. Run:

```bash
V=$(curl -s https://data.jsdelivr.com/v1/package/npm/@supabase/supabase-js | python3 -c "import sys,json;print(json.load(sys.stdin)['tags']['latest'])")
H=$(curl -s "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@$V/dist/umd/supabase.js" | openssl dgst -sha384 -binary | openssl base64 -A)
echo "<script src=\"https://cdn.jsdelivr.net/npm/@supabase/supabase-js@$V/dist/umd/supabase.js\" integrity=\"sha384-$H\" crossorigin=\"anonymous\"></script>"
```

Use the printed tag wherever this plan shows `<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>`: `index.html`, `home.html`, `todos.html`, and (in Tasks 10 and 11) the existing tag in `spotify-selections.html` and `admin.html`. Add this guard to `scripts/test.sh`, before the `supabase test db` line:

```bash
# Every page loads the pinned, integrity-checked supabase-js.
if grep -l 'supabase-js@2"' ./*.html; then echo "Unpinned supabase-js in the files above"; exit 1; fi
```

The guard fails until Tasks 10 and 11 replace the tag in the two existing pages; do those replacements in this step so the suite stays green.

- [ ] **Step 6: Shared styles** `assets/portal/portal.css` (tokens from `DESIGN.md`, light mode):

```css
:root {
  --background: #f5f0ea; --card: #faf6f1; --text: #1a1218; --accent: #a07840;
  --blush: #b06878; --gray: #7a7275; --border: #ddd8d2;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--background); color: var(--text);
  font-family: 'Raleway', system-ui, sans-serif; line-height: 1.6; }
main { max-width: 640px; margin: 0 auto; padding: 32px 20px 64px; }
h1, h2 { font-family: 'Bodoni Moda', Georgia, serif; font-weight: 400; }
h1 { font-size: 2rem; margin: 0 0 4px; }
.sub { color: var(--gray); margin: 0 0 24px; }
.card { display: block; background: var(--card); border: 1px solid var(--border); border-radius: 12px;
  padding: 18px 20px; margin: 0 0 12px; color: inherit; text-decoration: none; }
a.card:hover, a.card:focus-visible { border-color: var(--accent); }
.card h2 { font-size: 1.2rem; margin: 0 0 2px; }
.card p { margin: 0; color: var(--gray); }
label { display: block; font-size: .85rem; color: var(--gray); margin: 0 0 6px; }
input[type=email], input[type=text], input[type=date] { width: 100%; padding: 12px 14px; font: inherit;
  border: 1px solid var(--border); border-radius: 8px; background: #fff; }
.btn { display: inline-block; padding: 12px 20px; border: 0; border-radius: 8px; font: inherit; font-weight: 600;
  background: var(--accent); color: #fff; cursor: pointer; }
.btn:disabled { opacity: .6; cursor: default; }
.btn-quiet { background: none; border: 0; color: var(--gray); text-decoration: underline; font: inherit; cursor: pointer; padding: 0; }
.msg { margin: 16px 0 0; }
.msg.error { color: #9b2c2c; }
.topbar { display: flex; justify-content: space-between; align-items: center; margin-bottom: 24px; font-size: .9rem; }
.topbar a { color: var(--gray); }
.chooser { list-style: none; padding: 0; } .chooser li { margin: 0 0 10px; }
```

- [ ] **Step 7: Replace `index.html` with the sign-in page**

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Sign in · Chi Duly Productions</title>
  <meta name="robots" content="noindex">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link href="https://fonts.googleapis.com/css2?family=Bodoni+Moda:ital@0;1&family=Raleway:wght@400;600&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/assets/portal/portal.css">
  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
</head>
<body>
<main>
  <img src="/chi-duly-logo.svg" alt="Chi Duly Productions" width="120">
  <h1>Your wedding portal</h1>
  <p class="sub">Type the email Chris has for you and we'll send a sign-in link.</p>
  <form id="f" novalidate>
    <label for="email">Email</label>
    <input id="email" type="email" autocomplete="email" required>
    <p><button class="btn" id="go" type="submit">Send me a sign-in link</button></p>
  </form>
  <p class="msg" id="msg" role="status" aria-live="polite"></p>
</main>
<script type="module">
  import { getClient } from "/assets/portal/session.js";
  import { SITE_ORIGIN } from "/assets/portal/config.js";

  const sb = getClient();
  const msg = document.getElementById("msg");
  const params = new URLSearchParams(location.search);
  const next = params.get("next");
  // Only our own paths; anything else goes to Home.
  const nextPath = next && next.startsWith("/") && !next.startsWith("//") ? next : "/home";

  if (params.get("link") === "expired") {
    msg.textContent = "That link has expired or was already used. Send yourself a new one.";
  } else if (params.get("link") === "error") {
    msg.textContent = "That link didn't work. Send yourself a new one.";
  }

  const { data: { session } } = await sb.auth.getSession();
  if (session) location.replace(nextPath);

  document.getElementById("f").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("email").value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      msg.className = "msg error"; msg.textContent = "That email address doesn't look right."; return;
    }
    const btn = document.getElementById("go");
    btn.disabled = true; msg.className = "msg"; msg.textContent = "Sending…";
    const { error } = await sb.auth.signInWithOtp({
      email, options: { shouldCreateUser: false, emailRedirectTo: SITE_ORIGIN + nextPath },
    });
    btn.disabled = false;
    // Same message whether or not the address belongs to a client, so this
    // page never reveals who Chris works with. Only a rate limit is different.
    if (error && error.status === 429) {
      msg.className = "msg error"; msg.textContent = "Too many tries just now. Wait a few minutes and try again.";
    } else {
      msg.className = "msg";
      msg.textContent = "If that email is on a wedding, a sign-in link is on its way. Check your inbox (and spam).";
    }
  });
</script>
</body>
</html>
```

- [ ] **Step 8: Check it renders.** `python3 -m http.server 8790` from the repo root, open `http://localhost:8790/` in the browser pane: form shows, `?link=expired` shows the expired message, a malformed email shows the inline error. (Sending a real link waits for Task 13, when the Supabase redirect list includes the site.)

- [ ] **Step 9: Commit**

```bash
git add index.html assets/portal/session.js assets/portal/portal.css tests/portal/session.test.js scripts/test.sh spotify-selections.html admin.html
git commit -m "feat(portal): sign-in page, session handling and expired-link messages"
```

---

### Task 9: Home and To-dos pages

**Files:**
- Create: `assets/portal/moments.js`, `assets/portal/todos-logic.js`
- Create: `home.html`, `todos.html`
- Test: `tests/portal/moments.test.js`, `tests/portal/todos-logic.test.js`

**Interfaces:**
- Consumes: `requireWedding`, `signOut` (Task 8); RPCs `todo_add`, `todo_set_done`, `todo_edit`, `todo_delete` (Task 4).
- Produces:
  - `countPickedMoments(rows: Array<{section_id, spotify_url, audio_url, song_title}>): number`
  - `daysUntil(dateStr: 'YYYY-MM-DD', today: Date): number`
  - `groupTodos(rows, myEmail): { couple: Item[], chris: Item[] }` where `Item = row & { canToggle: boolean, canEdit: boolean }`; order: not done first, then by due date (nulls last), then `sort`
  - `dueLabel(dateStr | null, today: Date): string` (`""`, `"Due today"`, `"Due in 5 days"`, `"Due Mar 3"` beyond 14 days, `"Overdue (Mar 3)"`)
  - `openCount(groups): number` (open Couple items)

- [ ] **Step 1: Write the failing tests**

`tests/portal/moments.test.js`:

```js
import { assertEquals } from "jsr:@std/assert@1";
import { countPickedMoments, daysUntil } from "../../assets/portal/moments.js";

Deno.test("counts real picks only", () => {
  const rows = [
    { section_id: "first-dance", spotify_url: "https://open.spotify.com/track/a" },
    { section_id: "cake-cutting", spotify_url: null, audio_url: "https://x/client-audio/k/a.mp3" },
    { section_id: "bouquet-toss", spotify_url: null, audio_url: null },              // tombstone
    { section_id: "first-dance-notes", spotify_url: null, notes: "slow" },           // notes
    { section_id: "additional-notes", notes: "hi" },
    { section_id: "admin-reply", notes: "ok" },
    { section_id: "announcement", notes: "Mr & Mrs" },
    { section_id: "custom-def-1", song_title: "__custom_def__", spotify_url: null },
    { section_id: "custom-1", spotify_url: "https://open.spotify.com/track/z" },
  ];
  assertEquals(countPickedMoments(rows), 3);
});

Deno.test("days until the wedding", () => {
  assertEquals(daysUntil("2027-06-05", new Date(2027, 5, 1, 15, 0)), 4);
  assertEquals(daysUntil("2027-06-05", new Date(2027, 5, 5, 9, 0)), 0);
  assertEquals(daysUntil("2027-06-05", new Date(2027, 5, 6)), -1);
});
```

`tests/portal/todos-logic.test.js`:

```js
import { assertEquals } from "jsr:@std/assert@1";
import { dueLabel, groupTodos, openCount } from "../../assets/portal/todos-logic.js";

const today = new Date(2027, 2, 1); // Mar 1 2027
const rows = [
  { id: "1", owner: "couple", body: "a", due_date: "2027-03-10", done_at: null, created_by: "template", sort: 1 },
  { id: "2", owner: "couple", body: "b", due_date: null, done_at: null, created_by: "ana@test.invalid", sort: 2 },
  { id: "3", owner: "couple", body: "c", due_date: "2027-03-02", done_at: "2027-02-20T10:00:00Z", created_by: "template", sort: 0 },
  { id: "4", owner: "chris", body: "d", due_date: "2027-03-05", done_at: null, created_by: "chris", sort: 3 },
];

Deno.test("groups and orders: open first, then due date, nulls last", () => {
  const g = groupTodos(rows, "ana@test.invalid");
  assertEquals(g.couple.map((i) => i.id), ["1", "2", "3"]);
  assertEquals(g.chris.map((i) => i.id), ["4"]);
});

Deno.test("permissions", () => {
  const g = groupTodos(rows, "ana@test.invalid");
  const byId = Object.fromEntries([...g.couple, ...g.chris].map((i) => [i.id, i]));
  assertEquals([byId["1"].canToggle, byId["1"].canEdit], [true, false]);
  assertEquals([byId["2"].canToggle, byId["2"].canEdit], [true, true]);
  assertEquals([byId["4"].canToggle, byId["4"].canEdit], [false, false]);
});

Deno.test("open count is Couple items not done", () => {
  assertEquals(openCount(groupTodos(rows, "x@y.z")), 2);
});

Deno.test("due labels", () => {
  assertEquals(dueLabel(null, today), "");
  assertEquals(dueLabel("2027-03-01", today), "Due today");
  assertEquals(dueLabel("2027-03-06", today), "Due in 5 days");
  assertEquals(dueLabel("2027-03-02", today), "Due tomorrow");
  assertEquals(dueLabel("2027-04-20", today), "Due Apr 20");
  assertEquals(dueLabel("2027-02-27", today), "Overdue (Feb 27)");
});
```

- [ ] **Step 2: Run and watch them fail**

Run: `deno test tests/portal/moments.test.js tests/portal/todos-logic.test.js`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement**

`assets/portal/moments.js`:

```js
// A "picked" moment has a song link or an uploaded file. Rows that hold notes,
// replies, announcements or custom-moment definitions are not moments, and a
// row with neither link nor audio is a tombstone (a removed section).
const NOT_MOMENTS = new Set(["additional-notes", "admin-reply", "announcement"]);

export function countPickedMoments(rows) {
  return rows.filter((r) => {
    const id = r.section_id || "";
    if (NOT_MOMENTS.has(id) || id.endsWith("-notes") || id.startsWith("custom-def-")) return false;
    if (r.song_title === "__custom_def__") return false;
    return Boolean(r.spotify_url || r.audio_url);
  }).length;
}

function localMidnight(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }

export function daysUntil(dateStr, today = new Date()) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const target = new Date(y, m - 1, d);
  return Math.round((target - localMidnight(today)) / 86400000);
}
```

`assets/portal/todos-logic.js`:

```js
import { daysUntil } from "./moments.js";

function compare(a, b) {
  if (!!a.done_at !== !!b.done_at) return a.done_at ? 1 : -1;
  if (a.due_date !== b.due_date) {
    if (!a.due_date) return 1;
    if (!b.due_date) return -1;
    return a.due_date < b.due_date ? -1 : 1;
  }
  return (a.sort ?? 0) - (b.sort ?? 0);
}

// Mirrors the database rules (todo_set_done / todo_edit); the database is
// still the one that enforces them.
export function groupTodos(rows, myEmail) {
  const me = String(myEmail || "").toLowerCase();
  const decorate = (r) => ({
    ...r,
    canToggle: r.owner === "couple",
    canEdit: r.owner === "couple" && r.created_by === me,
  });
  return {
    couple: rows.filter((r) => r.owner === "couple").map(decorate).sort(compare),
    chris: rows.filter((r) => r.owner === "chris").map(decorate).sort(compare),
  };
}

export function openCount(groups) {
  return groups.couple.filter((i) => !i.done_at).length;
}

const fmt = (dateStr) => {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

export function dueLabel(dateStr, today = new Date()) {
  if (!dateStr) return "";
  const n = daysUntil(dateStr, today);
  if (n < 0) return `Overdue (${fmt(dateStr)})`;
  if (n === 0) return "Due today";
  if (n === 1) return "Due tomorrow";
  if (n <= 14) return `Due in ${n} days`;
  return `Due ${fmt(dateStr)}`;
}
```

- [ ] **Step 4: Run the tests**

Run: `deno test tests/portal/`
Expected: all pass.

- [ ] **Step 5: `home.html`**

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Your wedding · Chi Duly Productions</title>
  <meta name="robots" content="noindex">
  <link href="https://fonts.googleapis.com/css2?family=Bodoni+Moda:ital@0;1&family=Raleway:wght@400;600&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/assets/portal/portal.css">
  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
</head>
<body>
<main>
  <div class="topbar"><span>Chi Duly Productions</span><button class="btn-quiet" id="out">Sign out</button></div>
  <h1 id="names">Loading…</h1>
  <p class="sub" id="when"></p>
  <div id="cards"></div>
</main>
<script type="module">
  import { requireWedding, signOut } from "/assets/portal/session.js";
  import { countPickedMoments, daysUntil } from "/assets/portal/moments.js";
  import { groupTodos, openCount } from "/assets/portal/todos-logic.js";

  document.getElementById("out").addEventListener("click", signOut);
  const { sb, session, wedding, weddings } = await requireWedding();
  const w = weddings.length > 1 ? `&w=${wedding.client_id}` : "";

  document.getElementById("names").textContent = wedding.name;
  const days = daysUntil(wedding.wedding_date);
  const dateText = new Date(wedding.wedding_date + "T12:00:00").toLocaleDateString("en-US",
    { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  const countdown = days > 1 ? `${days} days to go` : days === 1 ? "Tomorrow" : days === 0 ? "Today" : "";
  document.getElementById("when").textContent =
    [dateText, wedding.venue, countdown].filter(Boolean).join(" · ");

  function card(href, title, line) {
    const a = document.createElement("a"); a.className = "card"; a.href = href;
    const h = document.createElement("h2"); h.textContent = title;
    const p = document.createElement("p"); p.textContent = line;
    a.append(h, p); return a;
  }

  const cards = document.getElementById("cards");
  const [todosRes, selRes] = await Promise.all([
    sb.from("todos").select("*").eq("client_id", wedding.client_id),
    sb.from("wedding_selections").select("section_id, spotify_url, audio_url, song_title").eq("client_key", wedding.client_key),
  ]);

  // Cards appear only when they have something in them.
  if (!todosRes.error && todosRes.data.length) {
    const open = openCount(groupTodos(todosRes.data, session.user.email));
    cards.append(card(`/todos?x=1${w}`, "To-dos", open ? `${open} open for you` : "All caught up"));
  }
  const musicHref = `/music?name=${encodeURIComponent(wedding.name)}&date=${wedding.wedding_date}`;
  const picked = selRes.error ? null : countPickedMoments(selRes.data);
  cards.append(card(musicHref, "Music",
    picked === null ? "Your music program" : picked ? `${picked} moments picked` : "Start picking your songs"));
  if (todosRes.error || selRes.error) {
    const p = document.createElement("p"); p.className = "msg error";
    p.textContent = "Some details didn't load. Refresh to try again.";
    cards.append(p);
  }
</script>
</body>
</html>
```

- [ ] **Step 6: `todos.html`**

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>To-dos · Chi Duly Productions</title>
  <meta name="robots" content="noindex">
  <link href="https://fonts.googleapis.com/css2?family=Bodoni+Moda:ital@0;1&family=Raleway:wght@400;600&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/assets/portal/portal.css">
  <style>
    .todo { display: flex; gap: 12px; align-items: flex-start; padding: 12px 0; border-bottom: 1px solid var(--border); }
    .todo input[type=checkbox] { width: 20px; height: 20px; margin-top: 3px; accent-color: var(--accent); }
    .todo .body { flex: 1; }
    .todo.done .text { text-decoration: line-through; color: var(--gray); }
    .todo .meta { font-size: .85rem; color: var(--gray); }
    .todo .meta.overdue { color: #9b2c2c; }
    .row { display: flex; gap: 8px; } .row input[type=text] { flex: 1; } .row input[type=date] { width: 160px; }
  </style>
  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
</head>
<body>
<main>
  <div class="topbar"><a id="back" href="/home">← Home</a><button class="btn-quiet" id="out">Sign out</button></div>
  <h1>To-dos</h1>
  <h2>Couple</h2>
  <div id="couple"></div>
  <form id="add" class="row" style="margin-top:12px">
    <input id="new-body" type="text" maxlength="500" placeholder="Add something to do" aria-label="New to-do">
    <input id="new-due" type="date" aria-label="Due date (optional)">
    <button class="btn" type="submit">Add</button>
  </form>
  <h2>Chris</h2>
  <div id="chris"></div>
  <p class="msg" id="msg" role="status" aria-live="polite"></p>
</main>
<script type="module">
  import { requireWedding, signOut } from "/assets/portal/session.js";
  import { groupTodos, dueLabel } from "/assets/portal/todos-logic.js";

  document.getElementById("out").addEventListener("click", signOut);
  const { sb, session, wedding, weddings } = await requireWedding();
  if (weddings.length > 1) document.getElementById("back").href = `/home?w=${wedding.client_id}`;
  const msg = document.getElementById("msg");
  const fail = (text) => { msg.className = "msg error"; msg.textContent = text; };

  async function load() {
    const { data, error } = await sb.from("todos").select("*").eq("client_id", wedding.client_id);
    if (error) return fail("Couldn't load the list. Refresh to try again.");
    render(groupTodos(data, session.user.email));
  }

  function item(t) {
    const row = document.createElement("div");
    row.className = "todo" + (t.done_at ? " done" : "");
    const box = document.createElement("input");
    box.type = "checkbox"; box.checked = !!t.done_at; box.disabled = !t.canToggle;
    box.setAttribute("aria-label", t.body);
    box.addEventListener("change", async () => {
      box.disabled = true;
      const { error } = await sb.rpc("todo_set_done", { p_id: t.id, p_done: box.checked });
      if (error) fail("That didn't save. Try again.");
      await load();
    });
    const body = document.createElement("div"); body.className = "body";
    const text = document.createElement("div"); text.className = "text"; text.textContent = t.body;
    const meta = document.createElement("div"); meta.className = "meta";
    const due = t.done_at ? "" : dueLabel(t.due_date);
    if (due.startsWith("Overdue")) meta.classList.add("overdue");
    const done = t.done_at
      ? `Done${t.done_by ? " by " + t.done_by : ""}, ${new Date(t.done_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`
      : "";
    meta.textContent = [due, done].filter(Boolean).join(" · ");
    body.append(text, meta);
    row.append(box, body);
    if (t.canEdit) {
      const edit = document.createElement("button"); edit.className = "btn-quiet"; edit.textContent = "Edit";
      edit.addEventListener("click", async () => {
        const next = prompt("Edit to-do", t.body);
        if (next === null || !next.trim()) return;
        const { error } = await sb.rpc("todo_edit", { p_id: t.id, p_body: next, p_due: t.due_date });
        if (error) fail("That didn't save. Try again.");
        await load();
      });
      const del = document.createElement("button"); del.className = "btn-quiet"; del.textContent = "Delete";
      del.addEventListener("click", async () => {
        if (!confirm("Delete this to-do?")) return;
        const { error } = await sb.rpc("todo_delete", { p_id: t.id });
        if (error) fail("That didn't delete. Try again.");
        await load();
      });
      row.append(edit, del);
    }
    return row;
  }

  function render(groups) {
    for (const who of ["couple", "chris"]) {
      const el = document.getElementById(who);
      el.replaceChildren(...groups[who].map(item));
      if (!groups[who].length) {
        const p = document.createElement("p"); p.className = "sub"; p.textContent = "Nothing here.";
        el.append(p);
      }
    }
  }

  document.getElementById("add").addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = document.getElementById("new-body").value.trim();
    if (!body) return;
    const due = document.getElementById("new-due").value || null;
    const { error } = await sb.rpc("todo_add", { p_client_id: wedding.client_id, p_body: body, p_due: due });
    if (error) return fail("That didn't save. Try again.");
    document.getElementById("new-body").value = ""; document.getElementById("new-due").value = "";
    msg.textContent = ""; await load();
  });

  await load();
</script>
</body>
</html>
```

- [ ] **Step 7: Build and check.** `scripts/build.sh` lists all five pages. Full sign-in checks wait for Task 13; here confirm with `python3 -m http.server 8790 -d dist` that `/home.html` without a session sends you to `/?next=%2Fhome.html`.

- [ ] **Step 8: Commit**

```bash
git add assets/portal/moments.js assets/portal/todos-logic.js home.html todos.html tests/portal
git commit -m "feat(portal): Home and shared To-dos pages"
```

---

### Task 10: The brochure behind sign-in

Blocked until Task 0 Step 1 (PRs #36 and #37 resolved). Read `CLAUDE.md` "Custom audio" first.

**Files:**
- Create: `assets/portal/brochure-mode.js`
- Modify: `spotify-selections.html`
- Test: `tests/portal/brochure-mode.test.js`

**Interfaces:**
- Consumes: RPC `wedding_status(p_client_key)`, RPC `is_member(p_client_key)`, `getClient()` is **not** used (the brochure keeps its own `sb`, see Step 4).
- Produces: `decideMode({ status: {portal_on, locked} | null, hasSession: boolean, isMember: boolean }): 'legacy' | 'portal' | 'signin' | 'no-access'`

- [ ] **Step 1: Write the failing test** `tests/portal/brochure-mode.test.js`:

```js
import { assertEquals } from "jsr:@std/assert@1";
import { decideMode } from "../../assets/portal/brochure-mode.js";

Deno.test("off wedding: legacy, signed in or not", () => {
  assertEquals(decideMode({ status: { portal_on: false }, hasSession: false, isMember: false }), "legacy");
  assertEquals(decideMode({ status: { portal_on: false }, hasSession: true, isMember: false }), "legacy");
});
Deno.test("on wedding, no session: sign in", () => {
  assertEquals(decideMode({ status: { portal_on: true }, hasSession: false, isMember: false }), "signin");
});
Deno.test("on wedding, member: portal", () => {
  assertEquals(decideMode({ status: { portal_on: true }, hasSession: true, isMember: true }), "portal");
});
Deno.test("on wedding, signed in but not a member: no access", () => {
  assertEquals(decideMode({ status: { portal_on: true }, hasSession: true, isMember: false }), "no-access");
});
Deno.test("status lookup failed: legacy (today's behaviour; RLS still guards on weddings)", () => {
  assertEquals(decideMode({ status: null, hasSession: false, isMember: false }), "legacy");
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `deno test tests/portal/brochure-mode.test.js`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement** `assets/portal/brochure-mode.js`:

```js
// Which way the brochure runs. Pure so it can be tested; the database rules
// are the real guard, this only decides what to show.
export function decideMode({ status, hasSession, isMember }) {
  if (!status || !status.portal_on) return "legacy";
  if (!hasSession) return "signin";
  return isMember ? "portal" : "no-access";
}
```

Run: `deno test tests/portal/brochure-mode.test.js`. Expected: 5 passed.

- [ ] **Step 4: Change `spotify-selections.html`.** The brochure stays a classic script; it loads the helper with a dynamic `import()`. Make exactly these changes:

(a) Supabase client options. Replace:

```js
      sb = window.supabase?.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
```

with:

```js
      // Same options as the portal pages so a portal session is shared.
      sb = window.supabase?.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' },
      });
```

(b) Add after that `try { ... } catch` block:

```js
    // 'legacy' = not switched on yet, works exactly as before (open link).
    // 'portal' = switched on and the visitor is a signed-in member.
    let brochureMode = 'legacy';

    async function resolveBrochureMode() {
      if (!sb) return 'legacy';
      const key = getClientKey();
      const { decideMode } = await import('/assets/portal/brochure-mode.js');
      const statusRes = await sb.rpc('wedding_status', { p_client_key: key });
      const status = statusRes.error ? null : (statusRes.data && statusRes.data[0]) || null;
      const { data: { session } } = await sb.auth.getSession();
      let isMember = false;
      if (status && status.portal_on && session) {
        const m = await sb.rpc('is_member', { p_client_key: key });
        isMember = !m.error && m.data === true;
      }
      const mode = decideMode({ status, hasSession: !!session, isMember });
      if (mode === 'signin') {
        location.replace('/?next=' + encodeURIComponent(location.pathname + location.search));
        return new Promise(() => {});
      }
      if (mode === 'no-access') {
        document.body.replaceChildren();
        const p = document.createElement('p');
        p.style.cssText = 'max-width:420px;margin:80px auto;font-family:Raleway,sans-serif;text-align:center';
        p.textContent = "You're signed in, but not to this wedding. Go to clients.chiduly.com to open yours.";
        document.body.append(p);
        return new Promise(() => {});
      }
      if (status && status.locked) {
        document.getElementById('locked-overlay').style.display = 'flex';
        portalLocked = true;
      }
      return mode;
    }
```

(c) Replace the whole body of `checkLockStatus()` with a call that keeps old call sites working:

```js
    async function checkLockStatus() {
      // Lock state now comes from wedding_status() inside resolveBrochureMode;
      // the old direct read of the clients table is no longer allowed.
    }
```

(d) Find where the page starts loading (the code that calls `loadSelections()` on page load; `grep -n "loadSelections()" spotify-selections.html`). Make the first call wait for the mode:

```js
    brochureMode = await resolveBrochureMode();
```

placed immediately before the first `loadSelections()` call, inside the same async function (if that call site is not inside an async function, wrap the startup lines in `(async () => { ... })();`).

(e) In `loadSelections()`, replace the `fetch(.../functions/v1/load-selections...)` block and the two lines after it (`const data = await response.json();` and the `if (!response.ok)` line) with:

```js
        let data;
        if (brochureMode === 'portal') {
          // Signed-in member: read through the database rules.
          const res = await sb.from('wedding_selections').select('*')
            .eq('client_key', clientKey).order('updated_at', { ascending: true });
          if (res.error) { console.log('Load error:', res.error); return; }
          data = res.data;
        } else {
          const response = await fetch(`https://lfnlftxqdelcrmbceiob.supabase.co/functions/v1/load-selections?clientKey=${encodeURIComponent(clientKey)}`, {
            headers: { 'apikey': SUPABASE_ANON_KEY, 'Authorization': 'Bearer ' + SUPABASE_ANON_KEY }
          });
          data = await response.json();
          if (!response.ok) { console.log('Load error:', data); return; }
        }
```

(f) In `saveCustomMomentDef(id, label)`, look at the JSON body it sends to `save-selection` and reproduce those fields as an upsert in portal mode. Wrap the existing `fetch(... save-selection ...)` call:

```js
        if (brochureMode === 'portal') {
          const { error } = await sb.from('wedding_selections').upsert({
            client_key: clientKey,
            section_id: 'custom-def-' + id,
            song_title: '__custom_def__',
            notes: label,
            spotify_url: null,
            updated_at: new Date().toISOString(),
          }, { onConflict: 'client_key,section_id' });
          if (error) console.log('Custom moment save error:', error);
        } else {
          /* existing fetch(... save-selection ...) call, unchanged */
        }
```

Before writing this, read `supabase/functions/save-selection/index.ts` for the `customDef` branch and copy its exact column values (including any `entered_by`, `custom_anchor` or sort columns it writes); the snippet above lists the minimum.

Do the same for every other `save-selection` call site (`grep -n "functions/v1/save-selection" spotify-selections.html`): portal mode writes through `sb.from('wedding_selections').upsert(..., { onConflict: 'client_key,section_id' })` with the same columns the function would write; legacy mode keeps the existing fetch.

(g) Audio uploads go in the wedding's folder. Replace:

```js
      const objectPath = crypto.randomUUID() + '.' + audioFileExt(file.name);
```

with:

```js
      // Uploads live under the wedding's own folder; the storage rules check it.
      const objectPath = getClientKey() + '/' + crypto.randomUUID() + '.' + audioFileExt(file.name);
```

`isTrustedAudioUrl` and `audioPathFromUrl` already accept any path after the bucket prefix, so no change there. Confirm with: `grep -n "AUDIO_URL_PREFIX =" spotify-selections.html`.

(h) A "← Home" link for signed-in members. After `brochureMode` resolves to `'portal'`, insert at the top of the page:

```js
      if (brochureMode === 'portal') {
        const a = document.createElement('a');
        a.href = '/home'; a.textContent = '← Home';
        a.style.cssText = 'position:fixed;top:12px;left:12px;z-index:50;font-family:Raleway,sans-serif;font-size:.85rem;color:#7a7275;background:#faf6f1;padding:6px 10px;border-radius:8px;border:1px solid #ddd8d2;text-decoration:none';
        document.body.append(a);
      }
```

- [ ] **Step 5: Run the whole suite and check by hand**

Run: `scripts/test.sh`. Expected: all pass.

Then against the **local** Supabase (`supabase start`; temporarily point `SUPABASE_URL`/`SUPABASE_ANON_KEY` in a scratch copy, never commit that) or wait for Task 13's preview deploy, and check:
1. Off wedding, no session: brochure loads, saving a link works, uploading audio works, removing it works.
2. On wedding, no session: redirected to `/?next=…`.
3. On wedding, member signed in: loads, saves, uploads into `<key>/…`, custom moment add and remove work, "← Home" shows.
4. On wedding, signed in as a different couple: "not to this wedding" message.
5. Locked wedding: overlay shows in both modes.

- [ ] **Step 6: Commit**

```bash
git add assets/portal/brochure-mode.js tests/portal/brochure-mode.test.js spotify-selections.html
git commit -m "feat(brochure): sign-in for switched-on weddings, legacy mode unchanged, uploads per wedding"
```

---

### Task 11: Admin additions

**Files:**
- Create: `assets/admin/portal-admin.js`
- Modify: `admin.html`

**Interfaces:**
- Consumes: `POST /api/send-link`; tables `client_members`, `clients`, `todo_template`; RPCs `admin_todo_upsert`, `admin_todo_set_done`, `admin_todo_delete`.
- Produces: `window.openPortalPanel(clientId)` and `window.openTemplatePanel()`; `admin.html` sets `window.__adminSb = sb`.

- [ ] **Step 1: Expose the admin client and load the module.** In `admin.html`, after `const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);` add:

```js
    window.__adminSb = sb;
```

and before `</body>`:

```html
  <script type="module" src="/assets/admin/portal-admin.js"></script>
  <dialog id="portal-dialog" style="max-width:720px;width:92vw;background:#1a1720;color:#f0ecf5;border:1px solid #2e2a35;border-radius:12px;padding:24px"></dialog>
```

- [ ] **Step 2: Per-client "Portal" button.** In `loadClients()`, where each client row's action buttons are built (`grep -n "toggleLock(" admin.html` shows the row template), add a button next to Lock:

```js
`<button class="btn-sm" onclick="openPortalPanel('${c.id}')">Portal${c.portal_on ? ' · on' : ''}</button>`
```

and in the dashboard header, next to the existing Spotify button, add:

```html
<button class="btn-sm" onclick="openTemplatePanel()">To-do template</button>
```

- [ ] **Step 3: The legacy "Send link" modal goes through `/api/send-link`.** In `sendLinkFromModal()`, replace the `for (const addr of allEmails) { ... signInWithOtp ... }` loop with:

```js
      const { data: { session } } = await sb.auth.getSession();
      const path = '/spotify-selections?name=' + encodeURIComponent(name) + '&date=' + encodeURIComponent(date);
      for (const addr of allEmails) {
        const res = await fetch('/api/send-link', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + (session?.access_token || '') },
          body: JSON.stringify({ email: addr, redirectPath: path }),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          errors.push(addr + ': ' + (body.error || res.status));
        }
      }
```

Change `BASE_URL` to `'https://clients.chiduly.com/spotify-selections'` (used by Copy link).

- [ ] **Step 4: Write `assets/admin/portal-admin.js`**

```js
// Admin panels for the client portal: members and invites, the portal switch,
// venue, the wedding's to-dos (including private ones), and the template.
// Every user-entered string is rendered with textContent.

const sb = window.__adminSb;
const dlg = () => document.getElementById("portal-dialog");

function el(tag, props = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "on") for (const [ev, fn] of Object.entries(v)) n.addEventListener(ev, fn);
    else if (k in n) n[k] = v; else n.setAttribute(k, v);
  }
  n.append(...children.filter((c) => c != null));
  return n;
}

function note(text, isError = false) {
  return el("p", { className: "modal-msg" + (isError ? " error" : ""), textContent: text });
}

async function token() {
  const { data: { session } } = await sb.auth.getSession();
  return session?.access_token || "";
}

async function sendInvite(member) {
  const res = await fetch("/api/send-link", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + (await token()) },
    body: JSON.stringify({ email: member.email, redirectPath: "/home" }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || "Send failed (" + res.status + ")");
  }
  await sb.from("client_members").update({ invited_at: new Date().toISOString() }).eq("id", member.id);
}

window.openPortalPanel = async function openPortalPanel(clientId) {
  const d = dlg();
  d.replaceChildren(el("p", { textContent: "Loading…" }));
  d.showModal();

  const [{ data: client, error: cErr }, { data: members }, { data: todos }] = await Promise.all([
    sb.from("clients").select("*").eq("id", clientId).single(),
    sb.from("client_members").select("*").eq("client_id", clientId).is("removed_at", null).order("created_at"),
    sb.from("todos").select("*").eq("client_id", clientId).order("sort"),
  ]);
  if (cErr) { d.replaceChildren(note("Couldn't load: " + cErr.message, true)); return; }
  const status = el("div");
  const refresh = () => window.openPortalPanel(clientId);

  // Header + switch
  const sw = el("button", {
    className: "btn-sm",
    textContent: client.portal_on ? "Switch portal OFF" : "Switch portal ON",
    on: { click: async () => {
      const text = client.portal_on
        ? `Switch the portal off for ${client.name}? Their old link will open without sign-in again.`
        : `Switch the portal on for ${client.name}? Their old link will ask for sign-in, and the template to-dos are added. No email is sent.`;
      if (!confirm(text)) return;
      const { error } = await sb.from("clients").update({ portal_on: !client.portal_on }).eq("id", clientId);
      if (error) return status.replaceChildren(note(error.message, true));
      refresh();
    } },
  });

  // Venue
  const venue = el("input", { type: "text", value: client.venue || "", placeholder: "Venue" });
  const saveVenue = el("button", { className: "btn-sm", textContent: "Save venue", on: { click: async () => {
    const { error } = await sb.from("clients").update({ venue: venue.value.trim() || null }).eq("id", clientId);
    status.replaceChildren(note(error ? error.message : "Venue saved", !!error));
  } } });

  // Members
  const memberRows = (members || []).map((m) => el("div", { className: "member-row" },
    el("span", { textContent: `${m.display_name} <${m.email}>` }),
    el("span", { textContent: m.invited_at ? `  invited ${new Date(m.invited_at).toLocaleDateString()}` : "  not invited" }),
    el("button", { className: "btn-sm", textContent: m.invited_at ? "Resend" : "Invite", disabled: !client.portal_on,
      title: client.portal_on ? "" : "Switch the portal on first",
      on: { click: async (e) => {
        if (!confirm(`Email a sign-in link to ${m.email} now?`)) return;
        e.target.disabled = true;
        try { await sendInvite(m); status.replaceChildren(note(`Sent to ${m.email}`)); refresh(); }
        catch (err) { status.replaceChildren(note(err.message, true)); e.target.disabled = false; }
      } } }),
    el("button", { className: "btn-sm", textContent: "Remove", on: { click: async () => {
      if (!confirm(`Remove ${m.email}? They lose access at once.`)) return;
      const { error } = await sb.from("client_members").update({ removed_at: new Date().toISOString() }).eq("id", m.id);
      if (error) return status.replaceChildren(note(error.message, true));
      refresh();
    } } }),
  ));
  const newName = el("input", { type: "text", placeholder: "Name (e.g. Ana)" });
  const newEmail = el("input", { type: "email", placeholder: "email@example.com" });
  const addMember = el("button", { className: "btn-sm", textContent: "Add person", on: { click: async () => {
    const email = newEmail.value.trim().toLowerCase();
    const name = newName.value.trim();
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return status.replaceChildren(note("Name and a valid email, please", true));
    const { error } = await sb.from("client_members").insert({ client_id: clientId, email, display_name: name });
    if (error) return status.replaceChildren(note(error.message, true));
    refresh();
  } } });

  // To-dos (all, including private)
  const todoRows = (todos || []).map((t) => el("div", { className: "todo-row" },
    el("input", { type: "checkbox", checked: !!t.done_at, on: { change: async (e) => {
      const { error } = await sb.rpc("admin_todo_set_done", { p_id: t.id, p_done: e.target.checked });
      if (error) status.replaceChildren(note(error.message, true));
      refresh();
    } } }),
    el("span", { textContent: ` [${t.owner === "chris" ? "Chris" : "Couple"}${t.private ? ", private" : ""}] ${t.body}${t.due_date ? " · " + t.due_date : ""}${t.done_by ? " · done by " + t.done_by : ""}` }),
    el("button", { className: "btn-sm", textContent: "Delete", on: { click: async () => {
      if (!confirm("Delete this to-do?")) return;
      const { error } = await sb.rpc("admin_todo_delete", { p_id: t.id });
      if (error) return status.replaceChildren(note(error.message, true));
      refresh();
    } } }),
  ));
  const tBody = el("input", { type: "text", placeholder: "New to-do" });
  const tOwner = el("select", {}, el("option", { value: "chris", textContent: "Chris" }), el("option", { value: "couple", textContent: "Couple" }));
  const tPrivate = el("input", { type: "checkbox" });
  const tDue = el("input", { type: "date" });
  const addTodo = el("button", { className: "btn-sm", textContent: "Add to-do", on: { click: async () => {
    if (!tBody.value.trim()) return;
    if (tPrivate.checked && tOwner.value !== "chris") return status.replaceChildren(note("Only Chris items can be private", true));
    const { error } = await sb.rpc("admin_todo_upsert", {
      p_id: null, p_client_id: clientId, p_owner: tOwner.value, p_body: tBody.value,
      p_due: tDue.value || null, p_private: tPrivate.checked });
    if (error) return status.replaceChildren(note(error.message, true));
    refresh();
  } } });

  d.replaceChildren(
    el("h2", { textContent: `${client.name} · portal ${client.portal_on ? "ON" : "off"}` }), sw,
    el("h3", { textContent: "Venue" }), venue, saveVenue,
    el("h3", { textContent: "People" }), ...memberRows, newName, newEmail, addMember,
    el("h3", { textContent: "To-dos" }), ...todoRows,
    el("div", {}, tBody, tOwner, el("label", {}, tPrivate, " private"), tDue, addTodo),
    status,
    el("p", {}, el("button", { className: "btn-sm", textContent: "Close", on: { click: () => d.close() } })),
  );
};

window.openTemplatePanel = async function openTemplatePanel() {
  const d = dlg();
  d.replaceChildren(el("p", { textContent: "Loading…" }));
  d.showModal();
  const { data: rows, error } = await sb.from("todo_template").select("*").order("sort");
  if (error) { d.replaceChildren(note(error.message, true)); return; }
  const status = el("div");
  const refresh = () => window.openTemplatePanel();

  const list = rows.map((r) => {
    const body = el("input", { type: "text", value: r.body, style: "width:55%" });
    const days = el("input", { type: "number", min: "0", value: r.days_before ?? "", style: "width:70px", title: "days before the wedding" });
    return el("div", {},
      el("span", { textContent: `[${r.owner === "chris" ? "Chris" : "Couple"}${r.private ? ", private" : ""}] ` }), body, days,
      el("button", { className: "btn-sm", textContent: "Save", on: { click: async () => {
        const { error } = await sb.from("todo_template").update({
          body: body.value.trim(), days_before: days.value === "" ? null : Number(days.value) }).eq("id", r.id);
        status.replaceChildren(note(error ? error.message : "Saved", !!error));
      } } }),
      el("button", { className: "btn-sm", textContent: "Delete", on: { click: async () => {
        if (!confirm("Delete this template item? Weddings already switched on keep theirs.")) return;
        const { error } = await sb.from("todo_template").delete().eq("id", r.id);
        if (error) return status.replaceChildren(note(error.message, true));
        refresh();
      } } }),
    );
  });
  const nBody = el("input", { type: "text", placeholder: "New template item" });
  const nOwner = el("select", {}, el("option", { value: "couple", textContent: "Couple" }), el("option", { value: "chris", textContent: "Chris" }));
  const nPrivate = el("input", { type: "checkbox" });
  const nDays = el("input", { type: "number", min: "0", placeholder: "days before", style: "width:110px" });
  const add = el("button", { className: "btn-sm", textContent: "Add", on: { click: async () => {
    if (!nBody.value.trim()) return;
    if (nPrivate.checked && nOwner.value !== "chris") return status.replaceChildren(note("Only Chris items can be private", true));
    const { error } = await sb.from("todo_template").insert({
      owner: nOwner.value, body: nBody.value.trim(), private: nPrivate.checked,
      days_before: nDays.value === "" ? null : Number(nDays.value),
      sort: (rows.at(-1)?.sort ?? 0) + 1 });
    if (error) return status.replaceChildren(note(error.message, true));
    refresh();
  } } });

  d.replaceChildren(
    el("h2", { textContent: "To-do template" }),
    el("p", { textContent: "Copied into a wedding's list the first time you switch its portal on." }),
    ...list, el("div", {}, nBody, nOwner, el("label", {}, nPrivate, " private"), nDays, add),
    status,
    el("p", {}, el("button", { className: "btn-sm", textContent: "Close", on: { click: () => d.close() } })),
  );
};
```

- [ ] **Step 5: Check by hand** on the Task 13 preview (admin signed in): open a dummy client's Portal panel; add a member; Invite is disabled while off; switch on (confirm text says no email is sent); template to-dos appear; add a private Chris item; tick and delete items; edit the template; switch off.

- [ ] **Step 6: Commit**

```bash
git add admin.html assets/admin/portal-admin.js
git commit -m "feat(admin): portal panel (people, invites, switch, venue, to-dos) and to-do template"
```

---

### Task 12: Email Chris when a couple changes a to-do

**Files:**
- Create: `supabase/functions/notify-todo/index.ts`, `supabase/functions/notify-todo/message.ts`, `supabase/functions/notify-todo/message_test.ts`, `supabase/functions/notify-todo/deno.json`
- Create: `supabase/migrations/20261211000500_portal_todo_notify.sql`

**Interfaces:**
- Produces: `buildTodoEmail(p: {event: 'added'|'done'|'reopened', couple: string, body: string, by: string | null}): { subject: string, html: string }`

- [ ] **Step 1: Write the failing test** `supabase/functions/notify-todo/message_test.ts`:

```ts
import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { buildTodoEmail } from "./message.ts";

Deno.test("done email", () => {
  const m = buildTodoEmail({ event: "done", couple: "Ana & Ben", body: "Send timeline", by: "Ana" });
  assertEquals(m.subject, "Ana & Ben checked off a to-do");
  assertStringIncludes(m.html, "Send timeline");
  assertStringIncludes(m.html, "Ana");
});

Deno.test("added email", () => {
  assertEquals(buildTodoEmail({ event: "added", couple: "Ana & Ben", body: "x", by: null }).subject,
    "Ana & Ben added a to-do");
});

Deno.test("html is escaped", () => {
  const m = buildTodoEmail({ event: "added", couple: "<b>", body: "<script>", by: null });
  assertEquals(m.html.includes("<script>"), false);
  assertStringIncludes(m.html, "&lt;script&gt;");
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `deno test supabase/functions/notify-todo/`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement**

`supabase/functions/notify-todo/message.ts`:

```ts
import { escapeHtml } from "../notify-dj/line.ts";

export type TodoEvent = { event: "added" | "done" | "reopened"; couple: string; body: string; by: string | null };

const VERB = { added: "added a to-do", done: "checked off a to-do", reopened: "un-checked a to-do" };

export function buildTodoEmail(p: TodoEvent): { subject: string; html: string } {
  const subject = `${p.couple} ${VERB[p.event]}`;
  const who = p.by ? ` (${escapeHtml(p.by)})` : "";
  const html = `<div style="font-family: Georgia, serif; color: #1a1218;">
  <p style="font-size: 15px;">${escapeHtml(p.couple)}${who} ${VERB[p.event]}:</p>
  <p style="font-size: 17px;"><strong>${escapeHtml(p.body)}</strong></p>
  <p><a href="https://clients.chiduly.com/admin" style="color: #a07840;">Open admin →</a></p>
</div>`;
  return { subject, html };
}
```

`supabase/functions/notify-todo/deno.json`:

```json
{ "imports": { "@supabase/functions-js": "jsr:@supabase/functions-js@^2" } }
```

`supabase/functions/notify-todo/index.ts`:

```ts
import "@supabase/functions-js/edge-runtime.d.ts";
import { buildTodoEmail, type TodoEvent } from "./message.ts";

// Called only by the database trigger (pg_net). Emails Chris; never a client.
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const DJ_EMAIL = Deno.env.get("DJ_NOTIFY_EMAIL") ?? "chris@chiduly.com";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method", { status: 405 });
  if (!RESEND_API_KEY) return new Response("RESEND_API_KEY not configured", { status: 500 });
  const p = (await req.json()) as TodoEvent;
  if (!p?.event || !p?.couple || !p?.body) return new Response("bad payload", { status: 400 });
  const { subject, html } = buildTodoEmail(p);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: "Chi Duly Portal <notifications@send.chiduly.com>", to: [DJ_EMAIL], subject, html }),
  });
  return new Response(res.ok ? "sent" : "send failed", { status: res.ok ? 200 : 502 });
});
```

Before deploying, check how `notify-dj` addresses Chris (`grep -n "to:" supabase/functions/notify-dj/index.ts`) and use the same recipient source instead of the default above if it differs.

`supabase/migrations/20261211000500_portal_todo_notify.sql`:

```sql
-- Email Chris when a couple adds, checks or un-checks a to-do.
-- Chris's own changes and template seeding send nothing.
create or replace function public.notify_chris_on_todo_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  _url constant text := 'https://lfnlftxqdelcrmbceiob.supabase.co/functions/v1/notify-todo';
  -- anon key (public, safe to commit), same as notify_dj_on_selection_change
  _key constant text := 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxmbmxmdHhxZGVsY3JtYmNlaW9iIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzI5Mzg5NDIsImV4cCI6MjA4ODUxNDk0Mn0._-XQuBtlKW0B87QDR6kF1wYU_0FQLjRnTPMJ7xIp59s';
  _event text;
  _couple text;
begin
  if public.is_admin() or (TG_OP = 'INSERT' and NEW.created_by = 'template') then
    return NEW;
  end if;
  if TG_OP = 'INSERT' then _event := 'added';
  elsif OLD.done_at is null and NEW.done_at is not null then _event := 'done';
  elsif OLD.done_at is not null and NEW.done_at is null then _event := 'reopened';
  else return NEW;
  end if;
  select name into _couple from public.clients where id = NEW.client_id;
  begin
    perform pg_net.http_post(
      url     := _url,
      body    := jsonb_build_object('event', _event, 'couple', _couple, 'body', NEW.body, 'by', NEW.done_by)::text,
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || _key)
    );
  exception when others then
    raise warning 'notify_chris_on_todo_change: pg_net call failed: %', sqlerrm;
  end;
  return NEW;
end $$;

drop trigger if exists notify_chris_on_todo_change on public.todos;
create trigger notify_chris_on_todo_change
  after insert or update of done_at on public.todos
  for each row execute function public.notify_chris_on_todo_change();
```

This matches `notify_dj_on_selection_change` (`pg_net.http_post`, text body). If the baseline dump shows that function now calls `net.http_post`, use that form here too.

- [ ] **Step 4: Run tests**

Run: `deno test supabase/functions/notify-todo/ && supabase db reset && supabase test db`
Expected: all pass. (The `040_todos` test now fires the trigger inside a rolled-back transaction, so nothing is sent; add `alter table public.todos disable trigger notify_chris_on_todo_change;` at the top of `040_todos.test.sql` and `enable` at the bottom anyway, as the other tests do.)

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/notify-todo supabase/migrations/20261211000500_portal_todo_notify.sql supabase/tests/database/040_todos.test.sql
git commit -m "feat(notify): email Chris when a couple adds or checks off a to-do"
```

---

### Task 13: Hosting cutover (clients.chiduly.com) and the github.io redirect

Steps marked **Chris** are account settings; ask before each one.

**Files:**
- Create: `legacy-redirect/index.html`, `legacy-redirect/404.html`, `legacy-redirect/spotify-selections.html`, `legacy-redirect/admin.html`, `.github/workflows/pages-redirect.yml`
- Modify: `supabase/functions/spotify-callback/index.ts`, `supabase/functions/notify-dj/index.ts`
- Delete: `netlify/`, `netlify.toml`

- [ ] **Step 1: Cloudflare Pages project.** **Chris** (or Claude in the browser with Chris watching): Cloudflare dashboard → Workers & Pages → Create → Pages → Connect to Git → `chidulyproductions/wedding-client-portal`. Project name `chiduly-clients`. Production branch `main`. Build command `bash scripts/build.sh`. Output directory `dist`. Environment variables (Production and Preview): `SUPABASE_URL` = `https://lfnlftxqdelcrmbceiob.supabase.co`, `SUPABASE_ANON_KEY` = the public anon key, `SITE_ORIGIN` = `https://clients.chiduly.com`. Secret: `SUPABASE_SERVICE_ROLE_KEY`; **Chris** pastes it from Supabase → Settings → API. Deploy.

- [ ] **Step 2: Custom domain.** Record the chiduly.com DNS records first: **Chris** exports the zone (Cloudflare → DNS → Records → Export) into `_backups/chiduly-dns-before-$(date +%Y%m%d).txt` (git-ignored). Then Pages project → Custom domains → `clients.chiduly.com`. Cloudflare adds one CNAME. Do not touch MX, TXT or any other record. Check: `dig +short clients.chiduly.com` returns Cloudflare addresses; `curl -sI https://clients.chiduly.com/` returns 200 and `x-robots-tag: noindex, nofollow`.

- [ ] **Step 3: Supabase auth settings.** **Chris**: Authentication → URL Configuration: Site URL `https://clients.chiduly.com`; Redirect URLs add `https://clients.chiduly.com/**` and keep `https://chidulyproductions.github.io/wedding-client-portal/**` (links already in inboxes still point there). Authentication → Sign In / Providers → Email: turn **off** "Allow new users to sign up" (invites still create accounts through the admin API). Authentication → Emails → Magic Link template: subject `Your Chi Duly wedding portal link`, body:

```html
<p>Hi,</p>
<p>Here's your sign-in link for your Chi Duly wedding portal:</p>
<p><a href="{{ .ConfirmationURL }}">Open my wedding portal</a></p>
<p>The link works once and expires soon. You can always ask for a new one at clients.chiduly.com.</p>
<p>Chris · Chi Duly Productions</p>
```

- [ ] **Step 4: First real sign-in (Chris only).** Create a dummy wedding in admin ("Test & Couple", a date next year). Add Chris's personal email as a member, switch on, Invite. Expected: email arrives from `send.chiduly.com`, link opens `/home` signed in, To-dos show the template, Music opens the brochure in portal mode. This is the test copy used again in Task 14.

- [ ] **Step 5: Point Edge Functions at the new admin URL.** In `supabase/functions/spotify-callback/index.ts`, change `ADMIN_URL` to `"https://clients.chiduly.com/admin"`. In `supabase/functions/notify-dj/index.ts`, change the "View their portal" link to `https://clients.chiduly.com/admin`. Deploy both: `supabase functions deploy spotify-callback --no-verify-jwt && supabase functions deploy notify-dj --no-verify-jwt && supabase functions deploy notify-todo --no-verify-jwt`.

- [ ] **Step 6: The github.io redirect.** `legacy-redirect/index.html`, and identical copies as `404.html`, `spotify-selections.html`, `admin.html`:

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="robots" content="noindex">
  <title>Moved to clients.chiduly.com</title>
  <script>
    // Keep the query (name/date) and the hash (sign-in tokens from old emails).
    var path = location.pathname.replace(/^\/wedding-client-portal/, '').replace(/\.html$/, '').replace(/\/index$/, '/');
    if (path === '' ) path = '/';
    location.replace('https://clients.chiduly.com' + path + location.search + location.hash);
  </script>
</head>
<body>
  <p>This page moved to <a href="https://clients.chiduly.com">clients.chiduly.com</a>.</p>
</body>
</html>
```

`.github/workflows/pages-redirect.yml`:

```yaml
name: GitHub Pages redirect stub
# GitHub Pages now serves only legacy-redirect/, which forwards every old
# github.io link to clients.chiduly.com. The real site deploys on Cloudflare.
on:
  push:
    branches: [main]
    paths: [legacy-redirect/**, .github/workflows/pages-redirect.yml]
  workflow_dispatch:
permissions:
  contents: read
  pages: write
  id-token: write
concurrency:
  group: pages
  cancel-in-progress: true
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/configure-pages@v5
      - uses: actions/upload-pages-artifact@v3
        with:
          path: legacy-redirect
      - id: deployment
        uses: actions/deploy-pages@v4
```

**Chris**: repo Settings → Pages → Source: "GitHub Actions". Then `gh workflow run pages-redirect.yml`. Check: `curl -s https://chidulyproductions.github.io/wedding-client-portal/spotify-selections.html?name=x | grep clients.chiduly.com` finds the redirect, and opening a real off wedding's old link in the browser lands on `https://clients.chiduly.com/spotify-selections?name=…&date=…` with the brochure working unchanged.

- [ ] **Step 7: Retire Netlify.** `git rm -r netlify netlify.toml`. **Chris** checks the Netlify dashboard for a site built from this repo and stops its builds (do not delete; same policy as chiduly.com). The Supabase Edge Functions `load-selections` and `save-selection` stay: legacy weddings still use them (removal is in `TODOS.md`).

- [ ] **Step 8: Commit**

```bash
git add legacy-redirect .github/workflows/pages-redirect.yml supabase/functions/spotify-callback/index.ts supabase/functions/notify-dj/index.ts
git commit -m "feat(hosting): clients.chiduly.com on Cloudflare Pages; github.io becomes a redirect; retire Netlify"
```

---

### Task 14: Verify, document, and hand over

- [ ] **Step 1: Full test run.** `scripts/test.sh`. Expected: all pass.
- [ ] **Step 2: `/review`** on the branch. Fix, re-test.
- [ ] **Step 3: Push and deploy** (merge to `main`; Cloudflare builds; `supabase db push` for any migration not yet pushed; deploy changed functions).
- [ ] **Step 4: `/qa` on https://clients.chiduly.com** (real browser), with the "Test & Couple" dummy wedding:
  1. Sign-in with an unknown email: neutral message, no email arrives.
  2. Expired link (use a link twice): "expired" message on the sign-in page.
  3. Member: Home shows names, date, venue, countdown, To-dos count, Music count.
  4. To-dos: add, edit own, delete own, check and un-check a Couple item ("Done by …"), Chris items read-only, private item absent. Chris gets an email for add and check.
  5. Music: brochure loads in portal mode, save a link, upload and remove audio, add and remove a custom moment, "← Home" works.
  6. Another couple's link (second dummy wedding, switched on, not a member): "not to this wedding".
  7. Old github.io link for an **off** wedding: forwards and works exactly as before (open, no sign-in).
  8. Old github.io link for the **on** dummy wedding: forwards to sign-in.
  9. Admin: delete-client, reply email and Spotify export still work for Chris; the same calls with a couple's session return 403 (check with the browser console `fetch` using the couple session token).
  10. Mobile viewport (375 wide): Home, To-dos and sign-in are usable.
- [ ] **Step 5: Update docs in this repo.**
  - `CLAUDE.md`: architecture is now Cloudflare Pages at clients.chiduly.com; RLS is **on** for `wedding_selections` with legacy access for weddings not switched on; `admins`, `client_members`, `todos`; `/api/send-link`; github.io is a redirect stub; Netlify retired; how to run tests (`scripts/test.sh`, needs `supabase start`).
  - `TODOS.md`: add "Retire `load-selections` and `save-selection` once every wedding is switched on" (P2, S), "Delete the `ws_legacy_all` policy and the legacy brochure branch once every wedding is on" (P2, S), "Music card shows 'N of M moments' (needs the brochure's section list as a shared module)" (P3, M), "Make the main repo private and move the redirect stub to its own public repo" (P3, S; Chris's call).
  - `docs/designs/client-portal.md`: status `PHASE 1 SHIPPED <date>`; note that the Music card shows "N moments picked" rather than "N of M" (deferred above).
- [ ] **Step 6: Switching on the three 2027 weddings is Chris's call, one at a time, later.** Nothing in this phase switches any real wedding on or emails any client.

---

## Self-review notes (for the executor)

- The design lists invite and other server actions as Cloudflare functions; phase 1 needs only `/api/send-link`. Everything else in phase 1 is enforced by RLS and security-definer functions, which are testable with pgTAP.
- The design's Home music card says "9 of 14 moments picked". The total depends on the brochure's built-in section list plus each wedding's custom and removed moments; computing it outside the brochure would duplicate that list. Phase 1 shows "N moments picked"; "of M" is logged in `TODOS.md` (Task 14).
- Stages (`quoted/booked/closed`), Estimates, Money and Contract are phases 2 and 3. `is_member` will gain the `closed` check in phase 2.
