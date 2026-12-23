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
- ~~**View Page skips Home for switched-off weddings; their music page has no menu for the admin.**~~ Fixed 2026-12-21: View Page opens Home for every active wedding, and the music page shows the admin the menu on switched-off weddings too.
- **The admin's note on a locked wedding's music page is wrong** (P3, S). The strip says "Admin view: changes here are saved" while the lock screen covers the page. Say it is locked instead. Deferred: found in the 2026-12-21 View Page review, was already there for switched-on weddings.
- ~~**pgTAP `170_admin_preview_readonly` has not been run.**~~ Ran and passed 2026-12-15 with the Setup Plan branch.

## Setup Plan Follow-ups (from the Setup Plan build, 2026-12-15)

- **Email Chris when a planner changes a setup plan.** Today he only sees "Updated by …" on the page. Same once-per-change pattern as `notify-pick`. P2, M. Deferred: agreed out of the first round.
- **Planners seeing the music program.** Planners are shut out of music entirely. A read-only program view could help them run the timeline. P3, M. Deferred: agreed out of the first round.
- **Pin a venue photo to a marker**, so tapping "Power: east wall" shows the outlet. P3, M. Deferred: agreed out of the first round.
- **Deleting a wedding leaves its `setup-files`** (as it already leaves `client-docs`). `admin-delete-client` should empty both folders. `storage-watch` now reports them as unreferenced. P3, S.
- **One membership check instead of three.** `is_member`, `is_member_of_client` and `is_planner_of_client` repeat the same sign-in conditions with a different role. A shared `member_role_of_client()` would mean one place to change. P3, S. Deferred: it rewrites the functions every policy depends on, which is better as its own change than folded into the review fixes.

## Contract v3 Follow-ups
**Priority:** P1 | **Effort:** S
**Depends on:** Chris

- **Save the new contract terms** (admin, a wedding's Portal panel, Contract terms). Nothing can be issued until then.
  The values are in the table in `docs/designs/contract-v3-review.md`.
- **No admin control for a wedding's balance days** (P3, S): `clients.balance_days` is set by issuing a contract. Attaching a
  paper contract that says 7 days leaves a new wedding at 30, and editing the balance line's date lasts only until the next
  Wave pull. Deferred: every new contract is v3. Same review, smaller: a Wave pull running while Issue is pressed can put
  the old date back until the next pull; and an admin tab left open across a deploy previews the old template but issues
  the new one (send the previewed version and refuse a mismatch).
- **Lawyer:** Chris may have an Oregon lawyer read v3 (said 2026-12-22). The questions are at the end of that file.
- **Decide about couples holding an unsigned v2 contract:** reissue on v3 or leave it. Needs Chris's yes per wedding.

## Move Invoicing Off Wave (Stripe parked)
**Priority:** P3 | **Effort:** L
**Depends on:** Chris's Stripe account (slice 3)
**Deferred because:** it came up during the contract review (2026-12-22) and is its own project.

Chris wants to leave Wave. The portal relies on it: `wave-sync` fills estimates, payment lines and PDFs, the
Booking page's pay links go to Wave, and contracts v1 and v2 name the "Wave Invoice". Chris approved
the direction the same day: invoices made in the portal with Stripe for cards, for new bookings from February 1,
2027. Open Wave invoices are paid off where they are, and Wave stays as a read-only record. Built so far: payment
records and the estimate and invoice maker (slices 1 and 2 of `docs/plans/leave-wave.md`). Next is slice 3, the Stripe
pay page, which needs Chris's Stripe account. Until it exists a portal invoice has no Pay button.

**Parked by Chris 2026-12-23:** slice 3 (Stripe) waits until the portal is finished, so the February 1 switch is off and
has no new date. Until then, invoices that need online payment stay in Wave.

## Wave Sync Follow-ups (from the Pull from Wave build, 2026-12-15)

- **P2 · ~1 h · Pull every booked wedding's invoice nightly.** Today a pull happens when Chris presses the button, so a payment made in Wave shows on the Money page only after the next pull. A Supabase cron calling `wave-sync` for each estimate with `wave_kind = 'invoice'` would keep it current. Deferred: the button had to prove itself first.
- **P3 · ~30 min · Show partial balance payments as their own lines.** A payment between the deposit and the full balance shows only as a "$X paid so far" note on the Balance line, because the money model has no "payment toward the balance" line kind. Rare for Chris (deposit, then balance).
- **P3 · ~1 h · A deposit changed in Wave after the first pull doesn't reach the portal.** The row's deposit always wins on later pulls, because a hand-set deposit and one copied from Wave look the same. Store the copied Wave deposit (`wave_deposit`) and keep the row's only when it differs. From the adversarial review, 2026-12-15.
- **P3 · ~30 min · A second invoice for one wedding shows as a pickable package while quoted**, and its payments never show (the money model has one deposit and one balance). Rare; hide invoice rows that aren't the pick while quoted. From the adversarial review.
- **P3 · ~30 min · Pulling an estimate again after its invoice took the row over adds a duplicate package.** The invoice overwrote the row's `wave_id`. Keep the original estimate id in its own column and match either. From the adversarial review.
- **P3 · ~30 min · Two pulls of a changed document at the same moment can leave one copied PDF with nothing pointing to it.** The admin button now blocks a double press; a server-side guard (PATCH only if `pdf_path` is unchanged, else delete the new file) would close it fully. `storage-watch` lists such files. From the adversarial review.

## Booking Page Follow-ups (from the Booking page build, 2026-12-16)
**Priority:** P1 | **Effort:** S each
**Deferred because:** Chris's decisions, not code.

- **Balance due date on new Wave invoices** (P3, S): decided 2026-12-17, the balance was due 7 days before the event; since contract v3 (2026-12-22) it is 30 days for new bookings. The two open invoices were changed in Wave the same day; set new invoices' due date that way too (a pull warns when it isn't).
- **Hilary & Sam:** they signed the older contract template. Attach their signed copy as a paper upload, or issue the 2026 contract?
- **Non-Latin names in the PDF** (P2, S): the PDF uses the built-in Helvetica, which can't draw letters outside Western European (e.g. Vietnamese "ễ", Polish "Ł"); they print as "?". The stored contract text and its fingerprint keep the real letters. Fix: embed a Unicode font (e.g. Noto Sans) through `@pdf-lib/fontkit`. Needs a font file added to the repo, so deferred until a couple needs it.
- **Uploaded signed copies are trusted as-is** (P3, S): a PDF uploaded through "Prefer paper?" counts as signed whatever it contains; Chris's email is the only prompt to check it. If that becomes a problem, add a "needs review" state shown in admin until Chris confirms it.
- **Finish /qa of contract signing** (P2, S): issue, sign on a phone, the signed PDF with its signing record, the stored IP, mark paid and Booked all passed on the live site 2026-12-23 (made-up wedding "Test Jordan & Casey", contract v3). Not tried live yet: reissue with a stale tab open (expect "refresh") and uploading a paper-signed copy. Each needs Chris's explicit OK to issue again.

## Portal To-dos Tab: Bring Back or Remove
**Priority:** P4 | **Effort:** S to bring back, M to remove
**Deferred because:** Chris hid it from everyone on 2026-12-22 ("could be read as homework vibes"); empty song choices on the Music page are the cue instead.

Hidden by the empty role lists for `todos` in `assets/portal/nav.js`. If it returns, reword the template first: "Pick your ceremony songs" and the like put the couple in charge of the music, which is Chris's job. If it never does, remove `todos.html`, the `todo_*` functions and the seeding trigger, but keep Chris's private items in the Portal panel.

## Practice Run Findings (made-up wedding "Test Jordan & Casey", started 2026-12-23)
**Priority:** P4 | **Effort:** S
**Deferred because:** cosmetic, admin only; collected here so the run isn't interrupted.

- The "Wave invoice link" box in the Portal panel's payment form is an unstyled white box: the `#portal-dialog` input rule in `admin.html` leaves out `input[type="url"]`.
- ~~**The invoice shows no expiration date, but contract v3 points to one.**~~ Fixed 2026-12-23 for portal invoices. A Wave invoice still needs it typed in its notes (`docs/designs/contract-v3-review.md`).
- **P3, S · A past expiration date on an unpaid invoice still reads as open.** The Booking page keeps saying "Expiration date: …, if the deposit isn't paid by then" and still offers to sign and pay; an estimate says "Expired". Deferred: Chris decides whether late deposits are still welcome.
- **P2, M · After picking, the Booking page doesn't say what happens next.** It only says "Your package.", and once signed a portal invoice's deposit says "Ask Chris how to pay." Idea: three steps that update (contract coming, sign, pay the deposit by its due date) plus ways to pay, kept in the database. Needs Chris's OK and payment details. The pick email to Chris was reworded 2026-12-23. Design: `docs/designs/next-steps-and-ways-to-pay.md`.
- **P3, S · A page opened in the seconds after a deploy can load half its scripts.** Seen 2026-12-23: `/admin` got 404s for two files of the new `/v/<hash>/` folder while the deploy was still spreading, so the Portal button did nothing until a reload. The 404s are `no-store`, so a reload fixes it. Idea: reload once by itself when one of our scripts fails to load. Until then, deploy when couples are unlikely to be on.
- When the run is finished, archive the wedding. It can't be deleted once it has a contract.
