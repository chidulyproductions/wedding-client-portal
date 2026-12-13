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

## Client Portal: Lock Overlay Palette
**Priority:** P3 | **Effort:** S (CC: ~5 min)
**Depends on:** nothing

`#locked-overlay` uses inline pre-overhaul colours (`#a07840` gold, `#1a1218`, `#7a7275`, `#b06878`) on a cream `rgba(245,240,234,0.97)` backdrop. Its fonts were aligned with the overhaul (2026-11-03) but its colours were not. Swap them for the `:root` tokens (`--blush`, `--charcoal`, `--muted`) and check the result against the dark page behind it.

## Client Page: Find Brochure Lines by Id, Not Label
**Priority:** P2 | **Effort:** S (human: ~1 hr / CC: ~15 min)
**Depends on:** nothing

`updateProgram`, `clearSelection` and `initMakeSelectionLinks` in `spotify-selections.html` find a brochure line by its visible label. If a couple names a custom moment the same as a standard one (now more likely, since "The Kiss" was renamed "Recessional"), both lines show the same song, and clearing one clears both. Look lines up with `getElementById('brochure-' + sectionId)` instead. No live couple was affected when checked on 2026-12-11 (0 of 3 custom moments collide). Found in the /review of PRs #36 + #37.

## Client Page: Save-Pill and Progress Edge Cases
**Priority:** P3 | **Effort:** S
**Depends on:** nothing

From the /review of PRs #36 + #37 (2026-12-11). None was hitting live data when checked; deferred so the review could merge.
- Notes autosave and the song save share one `<id>-saved` pill, so a successful note save can hide a failed link save. Give notes their own pill, or don't let a "saved" state replace an error set by the other save.
- `saveSelection` sets `savedLinks[sid] = true` after its upsert without checking whether the moment was cleared in the meantime, so the progress count can run one high. Ignore stale save results.
- `loadSelections` puts any stored `audio_url` into `audioUrls`, including ones `renderAudio` refuses, so a junk URL counts as "selected". Only set it when `isTrustedAudioUrl` passes.
- A hung upsert leaves the "Saving…" pill pulsing forever. Race it against a ~15 s timeout that shows the error state.
- The retired Ceremony Exit section reappears only when it has a link or audio. A notes-only row would load into a hidden section (0 such rows on 2026-12-11).
- Custom-moment placement with `anchor_before` depends on row order when one custom moment anchors before another, or before a standard section that itself moves. Confirm `load-selections` returns `anchor_before`.

## Edge Functions: Redeploy for the "Recessional" Label
**Priority:** P2 | **Effort:** S
**Depends on:** client portal phase 1 Task 6 (it redeploys functions anyway)

`notify-dj` and `spotify-export` in the repo say "Recessional" for `the-kiss`, but the deployed versions (2026-08-11 and 2026-07-31) still say "The Kiss". DJ emails and Spotify exports keep the old name until they are redeployed. Check the deployed code against the repo before redeploying, in case they have drifted.

## Check `save-selection` for silent failures
**Priority:** P2 | **Effort:** S (human: ~1 hour / CC: ~15 min)
**Deferred because:** found 2026-10-08 while documenting the functions; out of scope for a docs change.

The deployed `save-selection` function posts to `wedding_selections` with
`Prefer: resolution=merge-duplicates` but no `?on_conflict=client_key,section_id`, and it never
checks the response before returning `{ success: true }`. `CLAUDE.md` already notes that a REST
upsert without `on_conflict` 409s on the unique constraint. If that applies here, re-saving an
existing custom-moment definition fails without the client page knowing. **Unverified:** test by
saving the same custom moment twice against a throwaway `client_key` and reading the row back.

## Decide whether this repo should stay public
**Priority:** P2 | **Effort:** S
**Deferred because:** found 2026-10-08; a policy call for Chris.

The repo is public and GitHub Pages serves every file, including `CLAUDE.md`, which documents
that RLS is off on `wedding_selections` and that anyone can upload to the `client-audio` bucket.
GitHub Pages on a private repo needs a paid plan; the alternative is moving hosting to Netlify
(already connected) and making the repo private.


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
**Depends on:** a decision from Chris (cost)
**Deferred because:** found 2026-12-11 while resuming client portal phase 1; it is a billing call.

The project paused for inactivity and stayed paused from about 2026-10-19 until Chris resumed it on 2026-12-11, taking the music pages and admin down. `.github/workflows/keepalive.yml` pinged `clients` every 3 days and still did not prevent it (its last success was 2026-10-16; every run since failed with curl exit 6, host not found). Supabase's docs say only the Pro plan guarantees no inactivity pause. Decide before the first couple is invited to the portal: upgrade to Pro, or change the keep-alive to do real reads that count as activity and alert loudly when it fails. **2026-12-13:** keep-alive moved to every 4 hours (an RPC query, Supabase asks for "a few user requests to the database each day"); it also paused Sep 7 - Oct 5. That lowers the risk but is not a guarantee, so the Pro decision still stands. Same day: a second pinger, Cloudflare Worker `chiduly-supabase-keepalive` (`keepalive-worker/`), also every 4 hours.

## Notifications: One Monthly Summary Email to Chris
**Priority:** P2 | **Effort:** M
**Depends on:** client portal phase 1 live (the `todos` table and the selections audit log)
**Deferred because:** Chris decided on 2026-12-11 that he wants one summary email a month, not one email per change, for both music picks and couple to-dos. Phase 1's per-change to-do email (plan Task 12) was built, reviewed and then reverted (commits a7e33ba and c5a3abc, reverted in ba725ae and ff95cb1).

Build a scheduled job (GitHub Actions cron or pg_cron) that calls one Edge Function once a month. The function reads the month's changes with the service role (`wedding_selections_audit` for music picks; `todos` rows added or ticked off by couples) and sends Chris a single email grouped by wedding. Nothing goes to clients. Lessons from the reverted per-change version, which the review found:
- pg_net's functions live in schema `net`, and `net.http_post` takes a jsonb body. The production trigger `notify_dj_on_selection_change` calls `pg_net.http_post` with a text body, so it always fails silently. Only 1 of 10 clients has `last_notified_at` set (2026-04-04). Drop or replace that trigger when the summary ships.
- Never let an anon-callable function email text taken from its request. Read the data from the database instead, and escape it in the email.
- Run `create extension if not exists pg_net with schema extensions;` if anything still calls pg_net in production.

## Client Page: Guard decodeURIComponent in audioPathFromUrl
**Priority:** P3 | **Effort:** S
**Deferred because:** found 2026-12-11 by the adversarial review of PR #38; pre-existing, not part of that change.

`audioPathFromUrl` in `spotify-selections.html` calls `decodeURIComponent` without a try/catch. A malformed `%` in a stored `audio_url` throws inside `deleteAudioObject`, which skips the "Save failed" message or the cleanup after it. `scripts/storage-watch.js` already guards the same call; do the same here.

## Client Portal Phase 1: Deferred Review Items
**Priority:** P2 (P1 where marked) | **Effort:** S each
**Deferred because:** found by the phase 1 task and final reviews (2026-12-12); none breaks a current couple, and each is outside the task that found it.

- `spotify-auth` / `spotify-callback` have no OAuth `state` check; anyone who completes Spotify consent overwrites the stored token.
- The public sign-in page can trigger sign-in emails to a known client's address (rate-limited, but it spends Google Workspace SMTP quota). Consider Turnstile.
- `signinOutcome` treats every 4xx except 429 as sent; 401/403 should say the link wasn't sent.
- `scripts/storage-watch.js` reads as anon: once a wedding is switched on it can't see that wedding's rows or folder, so it under-reports and has a stale header comment. Run it with a service key from the workflow secret, or count via an RPC.
- `wedding_status` combines `locked` across rows sharing a `client_key`, archived ones included (`client_key` is not unique; production had 0 duplicates on 2026-12-12). Make `client_key` unique or filter `locked` to active rows.
- SRI guard in `scripts/test.sh` would miss an extra unpinned `supabase-js@2/...` tag on a page that also has a pinned one.
- Edge Functions: `isAdminToken` can throw outside a try (bare 500); `/api/send-link` treats any 422 as "exists", echoes upstream 502 text to the admin, and a fetch throw gives a bare 500.
- Brochure sign-in: OTP throw leaves the button disabled; a CDN/SRI failure is silent; top-level `getSession` unguarded; the lock overlay is skipped if the dynamic import fails, and the lock is enforced only in the page (no RLS check on `locked`).
- To-dos page: edits aren't trimmed and can't change the due date; stale toggle/error state; overdue styling keyed on label text; countdown untested. Admin panel: `sendInvite` ignores the `invited_at` update error; panel shows empty lists on a query failure; `showModal()` on an open dialog (older Safari?).
- Database: seeded due dates are static; no seeding when a client is inserted with `portal_on = true`; `audio_object_client_key` and `member_display_name` grants; `limit 1` without order in `audio_object_client_key`; `is_admin()` not wrapped in `(select …)` in policies; pgTAP gaps (060 has no UPDATE path).
- Retire the Supabase `load-selections` / `save-selection` Edge Functions once no wedding uses the legacy path.

## Client Portal: Small Issues from the Live QA Pass
**Priority:** P3 | **Effort:** S each
**Deferred because:** found by `/qa` on 2026-12-12 after cutover; all low severity, none blocks a couple.

- The admin Portal panel (`<dialog>` in `admin.html`) renders unstyled in the top-left corner. It works; it just doesn't look like the rest of the admin page.
- Unknown paths (e.g. `/nope-404`) return 200 with the sign-in page, because Cloudflare Pages falls back to `index.html` when there's no `404.html`. Add a small `404.html` to `scripts/build.sh` if a real "not found" page is wanted.
- Submitting an unknown email on `/` logs a 422 in the browser console (Supabase refuses the OTP because sign-ups are off). The page correctly shows the neutral "If that email is on a wedding…" message, so this is console noise only.
- After a sign-in link lands, the address bar shows `/home#` (empty hash left behind). Clear it with `history.replaceState` once the session is set.

## Run the pgTAP Suite Once the Local Stack Is Back
**Priority:** P2 | **Effort:** S (human: ~20 min incl. ~12 GB download / CC: ~5 min)
**Deferred because:** the local Supabase stack was deleted 2026-12-12 to free disk; Chris chose live checks over re-downloading it.

`supabase/tests/database/080_rename_audio_admin_rows.test.sql` (rename keeps audio with its wedding; admin-only `admin-reply` / `dj-setup-link` rows) and `090_admin_rename_client.test.sql` (one-transaction rename) were written but have never run. The same behaviour was verified on production by hand when each shipped. Next time `colima start && supabase start` is run, run `bash scripts/test.sh` and fix the test file if it disagrees with the live result.


## Tell the Couple When a Custom Moment's Name Fails to Save
**Priority:** P3 | **Effort:** S
**Deferred because:** custom moments have no save pill; adding one is new UI, out of scope for the save-selection fix.

`saveCustomMomentDef` in `spotify-selections.html` only logs a failed save (both the signed-in and the old-link path). The moment shows on screen but vanishes on reload. Report it through `setSavePill(..., 'error', ...)` or a similar visible cue.

## Rename Follow-ups (from the atomic-rename review, 2026-12-13)
**Priority:** P3 | **Effort:** S each
**Deferred because:** older behaviour, not made worse by `admin_rename_client`.

- A couple with the brochure open during a rename keeps saving under the old key, which is open to anyone afterwards. Would need a key-alias table that `key_is_open` checks.
- Every moved row fires `notify_dj_trigger` (one email request per row) and the `entered_by` trigger rewrites each to `'admin'`. Both triggers could return early when only `client_key` changed.
- The old key now comes from the stored `clients.client_key` (Postgres `lower()`) rather than the JS `deriveClientKey`. They agree for ordinary names; for unusual letters (e.g. Turkish dotted İ) they might not, and a rename would move no rows. Check if such a name ever appears.

