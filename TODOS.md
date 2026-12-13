# TODOS

## Client Portal: Admin Dashboard Redesign
**Priority:** P3 | **Effort:** L
**Depends on:** nothing (the client-portal aesthetic overhaul has landed)

Bring admin.html into the same aesthetic family as the redesigned client portal. Target audience: other wedding DJs if/when this becomes a product.

## Delete the Retired Netlify Site
**Priority:** P3 | **Effort:** S (human: ~5 min)
**Depends on:** Chris deciding the old deploy is no longer needed as a fallback

Done 2026-12-12: `netlify/` is deleted from the repo, the Netlify site `clinquant-starlight-9bcdfa` serves only a static "moved" page with no functions, its `SUPABASE_SECRET_KEY` is removed and builds are stopped. What's left is the site itself, kept so the old deploy (666e2e3) can be restored. Delete it in the Netlify dashboard once the Cloudflare site has run cleanly for a while.

## Admin: Per-Client Uploaded Audio Listing
**Priority:** P3 | **Effort:** S
**Depends on:** nothing (custom audio upload has shipped)

Add an "Uploaded audio" list to each client in admin.html — every section with an `audio_url`, labelled by moment, with download links — so every custom edit for one wedding can be pulled in one pass instead of scrolling the client portal. Deferred from the custom-audio-upload design (2026-08-05); portal-level download was enough to ship.

## Storage: Scope or Cap client-audio Uploads
**Priority:** P3 | **Effort:** S–M
**Depends on:** nothing

The `client-audio` bucket accepts anon uploads (the anon key is public). Each file is capped at 25 MB, but nothing caps the total against the **500 MB budget** (Chris's call, 2026-11-04). The daily `storage-watch` workflow (2026-11-05) now reports usage and unreferenced files, and fails at 400 MB, so overuse is noticed but not prevented. Remaining options, if abuse ever shows up in that report:
- scope uploads to a client-key-prefixed path, so abuse can be traced and rate-limited;
- a hard cap through a storage policy, which needs a migration.

## Decide whether this repo should stay public
**Priority:** P2 | **Effort:** S
**Deferred because:** found 2026-10-08; a policy call for Chris.

The repo is public, so anyone can read the code and `CLAUDE.md`, which documents the security
model (old links stay open until a wedding is switched on; anon uploads to a switched-off
wedding's folder). Hosting no longer depends on it: Cloudflare Pages serves only what
`scripts/build.sh` copies, and Cloudflare builds from a private repo for free. Making it private
would only need the legacy GitHub Pages redirect (`pages-redirect.yml`) retired or kept on a paid plan.

## Client Portal: Couples build their own quote
**Priority:** P3 | **Effort:** M
**Depends on:** Client portal phase 2 (Estimates)

Offer the undeployed quote page (`00_Wedding Auto-Invoice App/quote-page/` in the business folder) as an Estimates option inside the portal. Deferred from `docs/designs/client-portal.md` (2026-12-10): phase 2 shows Chris's Wave estimates only.

## Client Portal: Card payments off Wave
**Priority:** P3 | **Effort:** M
**Depends on:** Client portal phase 2 (Money)

Replace the "Pay on Wave" links with Stripe or Square checkout that marks payments paid automatically. Deferred 2026-12-10: Chris chose to keep Wave so bookkeeping does not change.

## Client Portal: Planner access
**Priority:** P4 | **Effort:** S
**Depends on:** Client portal phase 1

Let a wedding planner be a read-only member of a wedding. Deferred 2026-12-10 as not needed for v1.

## Client Portal: Other client types
**Priority:** P4 | **Effort:** L
**Depends on:** Client portal phases 1–3

Extend the portal beyond weddings (corporate, private events). Deferred 2026-12-10: weddings first.

## Supabase: Stop the Free-Tier Pause Before Couples Sign In
**Priority:** P1 | **Effort:** S
**Depends on:** nothing now. **Decided 2026-12-13:** no Pro upgrade; rely on the two keep-alives, and eventually self-host on Chris's home server.
**Deferred because:** found 2026-12-11 while resuming client portal phase 1.

The project paused for inactivity and stayed paused from about 2026-10-19 until Chris resumed it on 2026-12-11, taking the music pages and admin down. `.github/workflows/keepalive.yml` pinged `clients` every 3 days and still did not prevent it (its last success was 2026-10-16; every run since failed with curl exit 6, host not found). Supabase's docs say only the Pro plan guarantees no inactivity pause. Decide before the first couple is invited to the portal: upgrade to Pro, or change the keep-alive to do real reads that count as activity and alert loudly when it fails. **2026-12-13:** keep-alive moved to every 4 hours (an RPC query, Supabase asks for "a few user requests to the database each day"); it also paused Sep 7 - Oct 5. That lowers the risk but is not a guarantee, so the Pro decision still stands. Same day: a second pinger, Cloudflare Worker `chiduly-supabase-keepalive` (`keepalive-worker/`), also every 4 hours.

## Notifications: One Monthly Summary Email to Chris
**Priority:** P2 | **Effort:** M
**Depends on:** client portal phase 1 live (the `todos` table and the selections audit log)
**Deferred because:** Chris decided on 2026-12-11 that he wants one summary email a month, not one email per change, for both music picks and couple to-dos. Phase 1's per-change to-do email (plan Task 12) was built, reviewed and then reverted (commits a7e33ba and c5a3abc, reverted in ba725ae and ff95cb1).

Build a scheduled job (GitHub Actions cron or pg_cron) that calls one Edge Function once a month. The function reads the month's changes with the service role (`wedding_selections_audit` for music picks; `todos` rows added or ticked off by couples) and sends Chris a single email grouped by wedding. Nothing goes to clients. Lessons from the reverted per-change version, which the review found:
- pg_net's functions live in schema `net`, and `net.http_post` takes a jsonb body. The production trigger `notify_dj_on_selection_change` calls `pg_net.http_post` with a text body, so it always fails silently. Only 1 of 10 clients has `last_notified_at` set (2026-04-04). Drop or replace that trigger when the summary ships.
- Never let an anon-callable function email text taken from its request. Read the data from the database instead, and escape it in the email.
- Run `create extension if not exists pg_net with schema extensions;` if anything still calls pg_net in production.

## Client Portal Phase 1: Deferred Review Items
**Priority:** P2 | **Effort:** S each
**Deferred because:** found by the phase 1 reviews (2026-12-12). The rest of this list was fixed in the 2026-12-13 batch.

- The public sign-in page can trigger sign-in emails to a known client's address (rate-limited, but it spends Google Workspace SMTP quota). Consider Turnstile. **Chris's call.**
- SRI guard in `scripts/test.sh` would miss an extra unpinned `supabase-js@2/...` tag on a page that also has a pinned one.
- To-dos page: an edit can't change the due date (feature).
- Database: seeded due dates are static; no seeding when a client is inserted with `portal_on = true`; `member_display_name` grants; `is_admin()` not wrapped in `(select …)` in policies (performance only); pgTAP gaps (060 has no UPDATE path); `client_key` is not unique.
- Retire the Supabase `load-selections` / `save-selection` Edge Functions once no wedding uses the legacy path.

## Run the pgTAP Suite Once the Local Stack Is Back
**Priority:** P2 | **Effort:** S (human: ~20 min incl. ~12 GB download / CC: ~5 min)
**Deferred because:** the local Supabase stack was deleted 2026-12-12 to free disk; Chris chose live checks over re-downloading it.

`supabase/tests/database/080_rename_audio_admin_rows.test.sql` (rename keeps audio with its wedding; admin-only `admin-reply` / `dj-setup-link` rows) `090_admin_rename_client.test.sql` (one-transaction rename) and `100_batch_fixes.test.sql` (lock enforced in the database, rename keeps entered_by, storage totals) were written but have never run. The same behaviour was verified on production by hand when each shipped. Next time `colima start && supabase start` is run, run `bash scripts/test.sh` and fix the test file if it disagrees with the live result.

## Rename Follow-ups (from the atomic-rename review, 2026-12-13)
**Priority:** P3 | **Effort:** S each
**Deferred because:** older behaviour, not made worse by `admin_rename_client`.

- A couple with the brochure open during a rename keeps saving under the old key, which is open to anyone afterwards. Would need a key-alias table that `key_is_open` checks.
- The old key now comes from the stored `clients.client_key` (Postgres `lower()`) rather than the JS `deriveClientKey`. They agree for ordinary names; for unusual letters (e.g. Turkish dotted İ) they might not, and a rename would move no rows. Check if such a name ever appears.

## Spotify Connect: Harden the OAuth State
**Priority:** P3 | **Effort:** S
**Deferred because:** found by the 2026-12-13 batch review; low risk now that only the admin can start the flow and the state is signed and expires in 10 minutes.

- The state is not single-use and not tied to the browser, so a leaked consent link could be replayed within its 10 minutes. Store a nonce, or set a cookie on start and check it in `spotify-callback`.
- The state is signed with the service-role key. A dedicated `SPOTIFY_STATE_SECRET` would be cleaner (rotating the service key today only voids pending states).
