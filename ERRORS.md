# ERRORS.md — Wedding Music Site

Logged failures + fixes. Check here before diagnosing a similar symptom.

## Can't log into admin/client portal — "Failed to fetch" on Sign In
**What didn't work / red herrings:** Assuming it was a frontend or GitHub Pages problem. It isn't — the static site loads fine; only the login fetch fails.
**Root cause:** Supabase free-tier project (ref `lfnlftxqdelcrmbceiob`) **auto-paused after ~7 days of inactivity**. When paused, its API subdomain returns **NXDOMAIN** (does not resolve) — not a "paused" HTTP page. So the browser shows "Failed to fetch" and the shell shows `curl` HTTP 000 / `nslookup` NXDOMAIN, while every other domain resolves normally.
**Diagnostic signature (fast confirm):**
- `nslookup lfnlftxqdelcrmbceiob.supabase.co` → NXDOMAIN  ⇒ project is paused/unreachable.
- After restore: subdomain resolves (Cloudflare IPs) and `curl .../auth/v1/health` → HTTP 401 (alive).
**What worked:** Chris logs into https://supabase.com/dashboard → Wedding Music Site project → **Restore**. Back within minutes. (Claude cannot do this — account login.)
**Note for next time:** A keep-alive GitHub Action pings the database (`.github/workflows/keepalive.yml`, #23). Every 3 days was NOT enough: the project paused again Sep 7 - Oct 5 and Oct 19 - Dec 11, 2026, while the scheduled runs failed silently in the Actions tab. Supabase counts "a few user requests to the database each day", so since 2026-12-13 it runs every 4 hours. Pro is the only guarantee. If it does, check the Actions tab first — a failing keep-alive run is the early warning. If the project is *not listed* in the dashboard (vs. just paused), STOP — that's deletion/data-recovery, not a simple restore.

## Wedding crate build drops tracks silently
**What didn't work:**
1. Trusting the crate track counts without reconciling against the playlist. Guest Seating built at 16/24 and Dance Floor at 52/58, and the shortfall looked like "tracks Chris doesn't own" when it was actually two bugs.
2. Re-running the builder to pick up newly sourced tracks — this made it *worse* (Guest Seating went 21 → 19), because sourcing detects downloads via a before/after directory diff and a file that already exists produces no new entry.
3. Repairing a crate by scanning the library for filenames resembling each playlist title. This attached a second file to tracks that were already matched and inflated Dance Floor to **94 paths for 65 tracks**. Loose-name reconciliation is never valid.

**What worked:** Two fixes in `_chiduly-tools/build_playlist_crate_reference.py` (branch `fix/crate-builder-sourcing-gaps`):
- Feed **artist-gated rejections** into the sourcing queue. When a playlist wants a cover (BAWK "Blinding Lights", Chloe Welch "Titanium") and the library holds only the original by a different artist, the gate refuses the substitution but a title match exists — so the track was classified neither matched nor missing and vanished.
- Resolve files **already on disk** by exact normalized `artists - title` before downloading. Serato hasn't ingested fresh downloads into `database V2`, so the matcher can't see them and the dir-diff finds nothing.

Result: Guest Seating 24/24, Cocktail Hour 21/21, Dance Floor 63/65.

**Note for next time:** Always reconcile crate track count against the source playlist count and account for every difference before moving crates into `Subcrates/`. Stage to `~/Downloads/` first, back up `Subcrates/` before any move, and confirm Serato is quit.

## Wrong song in a crate — a Christmas duet in wedding cocktail hour
**What didn't work:** Assuming a relaxed-tier substitution was "close enough" and not auditing what each match was actually based on. The crate looked complete (21/21) while containing the wrong song and missing the right one.

**Root cause — two bugs compounding:**
1. **Tier-3 accepted function-word-only overlaps.** Spotify's "Stuck with U (with Justin Bieber)" matched library "All I Want For Christmas Is You (SuperFestive!) Duet with Mariah Carey" on `{with, you}` alone — 2 of Spotify's 3 tokens = 67%, clearing the 50% gate. The artist gate scored 95 because Bieber genuinely is on both, so a **true artist match rescued a false title match**.
2. **Ranking ignored match tier.** Candidates sorted by play count only, so the Christmas song (2 plays) beat the correct "Stuck with U" (0 plays) — which was in the library the entire time.

Same audit found Martin Garrix "Wherever You Are" and John Summit "Where You Are" cross-assigned to each other on `{are, you}`.

**What worked:** `_WEAK_TOKENS` gating tier-3 only (NOT added to `_STOPWORDS` — that would loosen the tier-2 subset test), plus sort key `(tier, -playcount, -artist_score, simplicity)`. Commit `fc97e5d` in the `00_Serato Stuff` repo.

**Note for next time:** After any crate build, audit for matches whose token overlap is entirely function words — that pattern is the signature. A high play count is not evidence of correctness; here it was actively *causing* the wrong pick. Also: `john summit I got this feeling.mp3` has a correct ID3 tag but a misleading filename — verify matches by tag, not filename, or you will report a correct match as missing.

## Custom moments exported as the literal string "Custom Moment"
**Root cause:** The client page builds a custom-moment id as `'custom-' + Date.now()`, then stores the definition row as `'custom-def-' + id` → `custom-def-custom-<ts>`. `selectExportSections` re-added the prefix, producing `custom-custom-<ts>`, which never matched the song row `custom-<ts>`.
**Why it escaped tests:** the existing test used `custom-def-1` → `custom-1`, a shape the app never generates.
**What worked:** slice off `custom-def-` and only re-add the prefix if it isn't already there. PR #26, deployed.
**Note for next time:** when a test passes but production is broken, check whether the fixture matches what the app actually writes — query Supabase for a real row rather than inventing one.

## spotdl "YT-DLP download error" — sometimes transient, sometimes terminal
**What didn't work:** Treating the first failure as final. The Stringspace bride-walk track failed once and succeeded on a plain retry with no changes.
**What worked:** Retry before reporting failure. But cap it — ISOxo "FUCK THE SPEAKERZ UP" failed 4 spotdl attempts on the same YouTube Music video ID, then 3 alternate YouTube uploads (one age-gated needing cookies, two blocked by YouTube's SABR streaming). That one is genuinely unavailable and needs a **DMS Wishlist** add.
**Note for next time:** Retry once or twice. If every attempt fails on the *same* source ID, it's terminal — fall through the source chain rather than looping. Never keep a sub-320 YouTube file to close the gap.

## Dumping the production database (supabase db dump) under Colima
**What didn't work:** `supabase db dump --linked` failed with "Network is unreachable": pg_dump runs in a Docker container, and Colima's VM has no IPv6, so it can't reach the direct DB host. Two runs then failed with "password authentication failed for user postgres" because the database password (separate from the Supabase account login and the admin page login) wasn't known.
**What worked:** reset the database password in the dashboard (Project Settings → Database), then run `_backups/run-dumps.sh`, which reads the password hidden in the terminal and dumps through the IPv4 session pooler (`aws-1-us-east-2.pooler.supabase.com:5432`, user `postgres.<project-ref>`).
**Note for next time:** three different passwords exist: Supabase account, admin page (a Supabase Auth user), database. Only direct DB tools need the database one. Also, under Colima start the local stack with `supabase start -x vector`.

## pgTAP: deleting from storage.objects in a test
**What didn't work:** a plain `delete from storage.objects` in `100_batch_fixes.test.sql` aborted the whole file with "Direct deletion from storage tables is not allowed" (trigger `storage.protect_delete`), so RLS was never reached.
**What worked:** `select set_config('storage.allow_delete_query', 'true', true);` before the delete, which is what the Storage API itself does. RLS then applies as in production.
**Note for next time:** under Colima, start the stack with `supabase start -x vector` (the vector container can't mount Colima's docker.sock).
To free the disk afterwards: `supabase stop --no-backup` then `colima delete -f --data`. Plain `colima delete` keeps a ~10 GB data disk at `~/.colima/_lima/_disks`.

## Capping total Supabase Storage usage with an RLS insert policy (2026-12-14)
**What didn't work:** an insert policy on `storage.objects` that sums existing sizes stops one-at-a-time uploads, but 8 parallel uploads all passed. Adding `pg_advisory_xact_lock` in a volatile check function didn't help either.
**Why:** storage-api's `canUpload` runs the policy as a dry-run `testPermission` insert with no size, before the upload. The real row (with `metadata.size`) is written later by `completeUpload` as a superuser, which skips RLS. So the policy only ever sees finished uploads, and nothing it does can serialize them.
**What worked:** kept the simple stable policy check for ordinary use, documented the gap, and left the daily storage-watch run as the backstop.
**Note for next time:** a hard cap would need a BEFORE INSERT trigger on `storage.objects` (it fires on the superuser write, with the size) or a server-side upload proxy. Check first whether hosted Supabase lets migrations add triggers to the storage schema.

## Storage read policy that checks the folder against `clients` (2026-12-14)
**What didn't work:** `exists (select 1 from public.clients c where c.id::text = split_part(name, '/', 1) and is_member_of_client(c.id))` in a `storage.objects` policy. Two separate faults: the bare `name` bound to `clients.name` (the couple's name), not the object's name; and once qualified as `objects.name`, the subquery still returned nothing for a couple, because it runs under the couple's own RLS and `clients` is admin-only.
**What worked:** call the security-definer check on the folder id directly, with a guarded cast: `is_member_of_client(case when split_part(objects.name,'/',1) ~* '<uuid regex>' then split_part(objects.name,'/',1)::uuid end)`.
**Note for next time:** inside a policy, qualify the table's own columns, and don't query RLS-protected tables from it; put the lookup in a security-definer function. pgTAP test 160 caught both.

## Portal emails failing: Resend says send.chiduly.com "not verified" (2026-12-16)
**What didn't work:** the Supabase logs API (`analytics/endpoints/logs`) answers "Table function_logs does not exist", so the CLI can't read function output. I first blamed the DKIM record: `resend._domainkey.chiduly.com` did have literal `\" \"` in the key, which I fixed in Cloudflare (old value in `_backups/resend-dkim-before-20261216.txt`). Sends were still refused afterwards.
**What worked:** the dashboard's function Logs tab showed the 403. Resend's Domains page showed the real cause: the verified domain is `chiduly.com`, and `send.chiduly.com` is only its bounce subdomain (MX + SPF), not a sending domain. Changing the sender to `notifications@chiduly.com` in `_shared/email.ts`, `send-reply-email` and `notify-pick` fixed it. A test add-on email reached chris@chiduly.com's inbox. `_shared/email_test.ts` guards the sender.
**Note for next time:** when an email "didn't arrive", read the function's Logs tab in the dashboard, then compare the `from` domain with Resend → Domains before touching DNS. Resend's Emails list was empty for the last 15 days, but the portal hadn't been in use with clients for months (Chris, 2026-12-16), so no client email was lost; the fault just went unnoticed.
