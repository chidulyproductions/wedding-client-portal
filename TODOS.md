# TODOS

## Supabase: Move to the Home Server
**Priority:** P2 | **Effort:** L
**Depends on:** Chris's home server being ready to host it
**Decided 2026-12-13:** no Supabase Pro. Self-host on the home server long term; until then, rely on the two keep-alives.
**Not before spring 2027:** Chris will trial the home server on less important projects for a few months first (said 2026-12-13). The portal stays on free-tier Supabase until that trial goes well.

Why: the free-tier project pauses after inactivity. It was down Sep 7 - Oct 5 and again about Oct 19 - Dec 11 (2026), taking the music pages and admin with it. Only Pro guarantees no pause. Two pingers now run every 4 hours, each doing a real `keepalive` RPC query: `.github/workflows/keepalive.yml` and the Cloudflare Worker `chiduly-supabase-keepalive` (`keepalive-worker/`). That lowers the risk but doesn't remove it, so check the project is up before inviting a couple.

The move would cover Postgres plus the schema in `supabase/migrations/`, Auth (magic links over the Google Workspace SMTP), Storage (`client-audio`), and the Edge Functions. It also means updating the Supabase URL and keys in the pages, Cloudflare variables and GitHub secrets.

## Retire the Legacy load-selections / save-selection Functions
**Priority:** P3 | **Effort:** S
**Depends on:** every wedding being switched on (or past), so nothing uses the old `?name&date` path

Retire the Supabase `load-selections` / `save-selection` Edge Functions once no wedding uses the legacy path. The rest of the phase 1 deferred review list was done or closed on 2026-12-13 (Turnstile and the `is_admin()` policy speed-up closed by Chris: no real risk or gain at this size).

## Rename Follow-ups (from the atomic-rename review, 2026-12-13)
**Priority:** P3 | **Effort:** S each
**Deferred because:** older behaviour, not made worse by `admin_rename_client`.

- A couple with the brochure open during a rename keeps saving under the old key, which is open to anyone afterwards. Would need a key-alias table that `key_is_open` checks.
- The old key now comes from the stored `clients.client_key` (Postgres `lower()`) rather than the JS `deriveClientKey`. They agree for ordinary names; for unusual letters (e.g. Turkish dotted İ) they might not, and a rename would move no rows. Check if such a name ever appears.

## Storage: Hard Cap Against Parallel Upload Bursts
**Priority:** P4 | **Effort:** M
**Deferred because:** only deliberate abuse hits it, and the daily storage-watch run warns at 400 MB.

The 150 MB / 475 MB upload limit (2026-12-14) only counts finished uploads, so many uploads fired at once can pass it (see `ERRORS.md`). A hard cap needs a BEFORE INSERT trigger on `storage.objects` (check that hosted Supabase allows it) or uploads through an Edge Function.

## Phase 2 Review Leftovers (2026-12-14)
**Priority:** P4 | **Effort:** S each
**Deferred because:** each needs an invited couple acting oddly, or only costs storage; none shows a couple wrong data.

- **Purged clients keep their estimate PDFs.** `admin-delete-client` (purge) deletes the client row but not `client-docs/<client id>/`. No couple can reach the folder afterwards, so it only uses storage. Remove the folder in the purge step.
- **A lost pick email isn't resent.** `claim_pick_notice` marks the pick noticed before Resend is called; if the send fails, Chris gets no email for that pick (he still sees it in the admin panel). Fix: undo the mark when the send fails.
- **Flip-flopping picks send one email each.** A quoted couple switching back and forth between two packages emails Chris every time. A cooldown would hide a real last-minute change, so none was added.
- **"Quoted" hides Music and To-dos on the page only.** By design (spec, 2026-12-14): a quoted couple can still open `/music` by its own link. New clients start quoted, so set the stage to Booked when adding a couple who has already booked.

## Brochure Follow-ups (from the portal-menu review, 2026-12-14)
**Priority:** P3 | **Effort:** S each
**Deferred because:** older behaviour, not made worse by the menu (the Home card already linked to the same music address).

- `applyPersonalization()` in `spotify-selections.html` runs `decodeURIComponent` on a name `URLSearchParams` already decoded. A wedding name with `%` in it (e.g. "100% Us") throws in the startup handler, so mode, lock and loading never run. Fix: drop the extra decode and add a test.
- The brochure ignores stage: a quoted couple who opens `/music?name=…&date=…` by hand gets the full editable brochure (the menu only hides the link), and `wedding_selections` rules aren't stage-gated. Decide whether quoted weddings see it read-only or not at all.
- The menu strip on the music page appears once the portal-mode checks finish, so the page shifts down ~45px a moment after loading. Only matters if a couple taps very fast; a reserved placeholder from first paint would fix it.

## Admin Preview Follow-ups (from the preview review, 2026-12-14)

- **Preview copy speaks as the couple.** Home's To-dos card says "N open for you"; Estimates and Payments say "Your package" / "You haven't chosen a package yet". Harmless, but reads oddly to Chris. Reword when `preview` is set. P3, S. Deferred: cosmetic.
- **Pay on Wave stays live in the preview.** Not checked whether Wave marks an invoice "Viewed" when the owner opens the customer link. If it does, a preview click gives a false "client viewed it" signal. Check Wave's docs/behaviour; hide the link in preview if so. P3, S. Deferred: unverified.
- ~~**pgTAP `170_admin_preview_readonly` has not been run.**~~ Ran and passed 2026-12-15 with the Setup Plan branch.

## Asset caching (found by live QA of the Setup Plan, 2026-12-15)

- **Returning visitors can get a broken page for up to 4 hours after a deploy.** The chiduly.com Cloudflare zone's Browser Cache TTL serves every `.js` file with `max-age=14400` (the same file on chiduly-clients.pages.dev is `max-age=0`), and the portal's module URLs are not versioned. After the Setup Plan deploy, Chrome kept an old `nav.js` next to the new `setup-logic.js`: a `does not provide an export named 'sectionAllowed'` error, and Home and Setup stuck on "Loading…" until a hard reload. A `_headers` rule can't fix it, because the zone setting overrides any shorter origin value. Fix: a Cloudflare Cache Rule on `clients.chiduly.com` setting Browser TTL to "Respect origin" (dashboard, one rule), or `?v=<build hash>` on every script and module URL in `scripts/build.sh`. P1, S. Not fixed in the Setup Plan PR: found after merge, and the Cache Rule is a dashboard change for Chris.

## Setup Plan Follow-ups (from the Setup Plan build, 2026-12-15)

- **Email Chris when a planner changes a setup plan.** Today he only sees "Updated by …" on the page. Same once-per-change pattern as `notify-pick`. P2, M. Deferred: agreed out of the first round.
- **Planners seeing the music program.** Planners are shut out of music entirely. A read-only program view could help them run the timeline. P3, M. Deferred: agreed out of the first round.
- **Pin a venue photo to a marker**, so tapping "Power: east wall" shows the outlet. P3, M. Deferred: agreed out of the first round.
- **Deleting a wedding leaves its `setup-files`** (as it already leaves `client-docs`). `admin-delete-client` should empty both folders. `storage-watch` now reports them as unreferenced. P3, S.
- **One membership check instead of three.** `is_member`, `is_member_of_client` and `is_planner_of_client` repeat the same sign-in conditions with a different role. A shared `member_role_of_client()` would mean one place to change. P3, S. Deferred: it rewrites the functions every policy depends on, which is better as its own change than folded into the review fixes.
