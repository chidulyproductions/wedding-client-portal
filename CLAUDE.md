# Wedding Music Site — Chi Duly Productions

## Architecture

Static pages served by **Cloudflare Pages** (project `chiduly-clients`) at
**https://clients.chiduly.com**, built from `main` by `scripts/build.sh` into `dist/`. One
Cloudflare Pages Function, `/api/send-link`, sends invite sign-in links. The backend is
**Supabase**: Postgres, Auth, Storage, and Edge Functions.

Since 2026-12-12 the old GitHub Pages address (`chidulyproductions.github.io/wedding-client-portal/`)
only forwards: `.github/workflows/pages-redirect.yml` publishes `legacy-redirect/`, which sends every
old link (query string kept) to clients.chiduly.com. Netlify is retired (site stopped, no functions).

### Key Files

- `index.html` — sign-in page: email box, "Send me a sign-in link". `404.html` is the not-found page (Cloudflare serves it for unknown paths).
- `home.html` (`/home`) and `todos.html` (`/todos`) — a signed-in couple's portal home and shared to-do list. Shared code in `assets/portal/` (`session.js`, `config.js`, `todos-logic.js`, `brochure-mode.js`, `moments.js`, `nav.js`). Every signed-in page (and the music brochure in portal mode) carries the same menu from `nav.js`/`nav.css`: Home, Booking, and once booked Music and Setup. To-dos is hidden from everyone since 2026-12-22 (`SECTIONS` in `nav.js`; Chris: it reads as homework): no menu link or Home card, and `/todos` goes Home. Its data, functions and admin side are untouched, and switched-on weddings still get the template. A planner gets the couple's menu, plus Setup while quoted (since 2026-12-18, `docs/designs/planner-access.md`). Links follow the stage and role (`sectionAllowed`), not what a page holds; an unknown stage or role gets Home only, and pages outside someone's menu send them Home (`guardSection`).
- `setup.html` (`/setup`) — the Setup Plan (`docs/designs/setup-plan.md`): named floorplans (PDF/PNG/JPG; a PDF page is rendered to a picture in the browser by the vendored `assets/vendor/pdfjs-6.5.438/`) with draggable markers (DJ table, speaker, sub, uplight, mic, power, other) stored as 0–1 fractions, and up to 60 venue photos per wedding, shrunk in the browser (2,000 px plus a 480 px thumbnail) before upload. At most 10 floorplans a wedding. pdf.js is the legacy build, with its `wasm/`, `standard_fonts/`, `cmaps/` and `iccs/` folders (scanned PDFs need `wasm/`); `scripts/check-dist.js` checks they ship. Chris and the wedding's planner edit; the couple views once booked. Logic in `assets/portal/setup-logic.js`, styles in `setup.css`.
- `booking.html` (`/booking`) — the Booking page (`docs/designs/booking-page.md`). Until the deposit is paid it leads with the estimate (packages side by side while quoted, then only the pick); after, with the invoice (line items, paid so far, balance due, Pay balance on Wave). Both layouts have the add-on box ("Want to add something?"), the contract (read, sign with a typed name and drawn signature, or upload a signed copy) and the payment lines. While an issued contract is unsigned, the deposit's pay link is replaced by "Sign your contract first" (a nudge, not a lock). Three steps at the top (choose, sign, pay: `bookingSteps`) show until the deposit is paid; Home's Booking card uses the same function. Logic in `assets/portal/booking-logic.js` (`bookingPhase`, `depositPaid`, `bookingCardLine`), plus `estimates-logic.js`, `money-logic.js` and `signature-pad.js`; styles in `booking.css`. `estimates.html` and `money.html` are forwarding stubs to `/booking` (query kept), so old links still work. The admin side is `assets/admin/money-admin.js`, `estimate-maker.js` (the package form and the Price list panel; its defaults are in `estimate-maker-logic.js`) and `contract-admin.js` (standard terms and Chris's Artist signature, contract fields with preview, Issue/Reissue, Rebuild PDF, attach a paper-signed copy, add-on note with Mark handled), both mounted in the Portal panel.
- `supabase/functions/_shared/contract/` — the contract templates (`template-2026-v1.js`, the 2026 agreement word for word; `template-2026-v2.js`, 2026-12-16 to 2026-12-22; `template-2026-v3.js`, current since 2026-12-22, reasons in `docs/designs/contract-v3-review.md`. A changed contract is a new file and version, never an edit; each template lists the `terms` it needs, and the admin form shows only those; a line starting `{{?a,b}}` is left out when those fields are blank or N/A), the renderer (`render.js`, pure, shared: `scripts/build.sh` copies both into the site's `assets/contract/` so the page and admin preview show the same words as the PDF), the PDF builder (`pdf.ts`, pdf-lib; every string goes through `winAnsi()` because the standard fonts only draw Windows-1252) and `store.ts` (service-role calls).
- `supabase/functions/_shared/estimate/` — what a portal-made estimate or invoice says: `doc.js` (pure; `scripts/build.sh` copies it to `assets/estimate/`, so the page, the maker and the PDF agree) and `pdf.ts`. Design: `docs/designs/estimate-invoice-maker.md`.
- `spotify-selections.html` (also at `/music`, see `_redirects`) — the music brochure. Clients paste Spotify/YouTube/SoundCloud links for each wedding moment. Has brochure (live program preview), per-section notes, additional notes + admin reply display.
- `admin.html` — Admin dashboard. Manage clients, send magic links, edit name/date/email, toggle lock, delete clients, view client notes and send replies (with email notification), export to Spotify. Its **View Page** opens every active wedding's `/home?w=<client id>` as a read-only admin preview, portal on or off (archived weddings still open the music page). The music page shows the signed-in admin the same menu, also on a switched-off wedding; a couple on an old open link never sees one (`showsMenu`, `brochure-mode.js`). In a switched-off wedding's preview Music is always there, whatever the stage (`open_music`), because their open link is. The preview is decided in `requireWedding()` (`session.js`): an admin who is not a member of the `?w=` wedding gets it from `clients`, with a "Back to admin" banner in place of Sign out and every write control hidden. The database backs this up: `choose_estimate` and the `todo_*` functions refuse non-members.
- `functions/api/send-link.js` → `lib/send-link.js` — Cloudflare Pages Function the admin page calls to create a member's auth user and email their sign-in link. Admin-only (`lib/admin-check.js`).
- `_headers`, `_redirects` — Cloudflare Pages headers (noindex, no framing) and the `/music` route.
- `supabase/functions/` — every Edge Function, one folder each (table below).
- `supabase/migrations/` — schema, policies, triggers and database functions.
- `.github/workflows/keepalive.yml` — runs a real database query every 4 hours so the free-tier project is not paused (every 3 days was not enough; see `ERRORS.md`). Only Supabase Pro guarantees no pause.
- `keepalive-worker/` — second, independent keep-alive: Cloudflare Worker `chiduly-supabase-keepalive`, cron `37 */4 * * *`, same `keepalive` RPC. Not part of the Pages build. Deploy by hand: `cd keepalive-worker && npx wrangler@4 deploy`. A failed run shows under the Worker's Cron Events in the Cloudflare dashboard.
- `legacy-redirect/` — the only thing GitHub Pages serves now: forwarding pages for old links.

### Edge Functions (all deployed on Supabase)

| Function | Called from | Does |
|---|---|---|
| `load-selections` | client page, on load | Returns every row for a `client_key`, oldest first. Uses the service-role key; refuses (403) a key owned by a switched-on wedding. |
| `save-selection` | client page, `saveCustomMomentDef` only | Writes a custom-moment definition row. Uses the service-role key, so it refuses anything but `custom-def-…` rows (`allowed.ts`). |
| `spotify` | client page | Looks up track / playlist / album metadata for a Spotify URL. |
| `send-reply-email` | admin page | Emails the client via Resend when the admin replies to a note. |
| `admin-delete-client` | admin page | Deletes a client. |
| `spotify-auth`, `spotify-callback` | admin page | OAuth connect for the DJ's Spotify account. `spotify-auth` is admin-only (POST with the admin's session) and returns the consent URL with a one-time, 10-minute `state` kept in `spotify_oauth_states` (`_shared/oauth_state.ts`); the callback uses it up and refuses any other, so nobody else's consent can replace the stored token and a leaked link can't be replayed. A failed connect just needs Connect Spotify pressed again. |
| `spotify-export` | admin page | Builds Spotify playlists from a client's program. |
| `wave-sync` | admin page, Pull from Wave | Fills a wedding's estimate (line items, discounts, PDF) and deposit/balance lines from a Wave invoice or estimate, matched on Wave ids so pulls repeat safely, and an invoice's payments into `payment_records`. Admin-only. Secrets `WAVE_TOKEN`, `WAVE_BUSINESS_ID`. Design: `docs/designs/wave-sync.md`. |
| `estimate-pdf` | admin page and Booking page (`assets/portal/estimate-pdf.js`) | Builds a portal-made estimate or invoice as a PDF each time it is opened; nothing is stored. Reads the row with the caller's own session, so the database decides who may see it. |
| `notify-pick` | Booking page, after a pick | Emails Chris once per package pick. Reads the pick with the couple's own session through `claim_pick_notice()`, which returns it only once. Never emails the couple. |
| `contract-issue` | admin page | Admin-only. Issues a contract (renders the text on the server with the latest `contract_terms`, sets the contract date, adds Chris's saved Artist signature, stores the unsigned PDF; sends nothing), rebuilds a signed PDF, or attaches a paper-signed PDF. Reissue marks the old one superseded; signed ones are kept. |
| `contract-sign` | Booking page | A couple member signs (typed name, drawn PNG, e-sign consent) or uploads a signed PDF. Membership is checked with their own token (`contract_for_signing`); the write is `record_contract_signature` (service role, one transaction). Records server time, IP (`x-forwarded-for`), user agent and the SHA-256 of the text they saw; refuses a stale text with 409. Builds the signed PDF and emails Chris. |
| `notify-addon` | Booking page, after an add-on note is saved | Emails Chris once per change to the couple's add-on note, through `claim_addon_notice()`. Never emails the couple. |

`load-selections` and `save-selection` were deployed in March 2026 and their source was never
committed. It was downloaded from Supabase into this repo on 2026-10-08, unchanged.

### Data Flow

- **Load**: the client page fetches `…supabase.co/functions/v1/load-selections?clientKey=…`.
- **Save**: the client page upserts into `wedding_selections` directly with the Supabase JS client (`sb`) and the public anon key. The one exception is a custom-moment definition, which goes through the `save-selection` function.
- **Client key**: Derived from URL params `name` + `date`, lowercased, non-alphanumeric replaced with `-`. Example: `madison---mitchell-2026-05-09`. The database derives the same key (`derive_client_key`, trigger on `clients`), byte-for-byte with the JS.
- **Portal on/off**: each wedding has `clients.portal_on`. Off (the default): its old `?name&date` link works for anyone, exactly as before. On: only signed-in members (and the admin) can read or write its rows; the old link shows a sign-in prompt. The brochure asks `wedding_status`, `is_member` and `is_admin` (RPCs) which mode it is in.
- **Sign-in**: magic link only. Supabase sign-ups are OFF; accounts exist only for members Chris invites from the admin page. Email goes through Supabase's custom SMTP (Google Workspace, sent as chris@chiduly.com).

### Supabase Tables

RLS is ON for every table. Schema lives in `supabase/migrations/` (baseline + portal migrations,
pgTAP tests in `supabase/tests/database/`); `supabase/migrations-applied/` is the older hand-run history.

- `clients` — id, name, wedding_date, email, locked, client_key, portal_on, deleted_at, stage, chosen_estimate_id, chosen_at, chosen_by, pick_notified_at. `stage` is `quoted` (new weddings: Home shows only Estimates and Payments), `booked` (everything; existing weddings were backfilled to it) or `closed` (members lose access; nothing is deleted). `locked` is enforced in the database (`key_is_locked`, restrictive policies `ws_locked_*`): a locked wedding's rows are read-only to everyone but the admin. The active row's lock wins over an archived duplicate's. Admin only; couples read their wedding through `my_weddings()`. A daily cron (`archive-past-weddings`, 10:00 UTC) archives weddings 30 days past. `client_key` is unique among active (not archived) weddings. Switching a wedding on (or creating it switched on) seeds its to-dos from `todo_template`; re-dating it moves the open template to-dos by the same number of days, and its unpaid balance line to `balance_days` before the new date (the contract's balance due date; `wave-sync` sets the same). `balance_days` is 7 for weddings from before contract v3 and 30 for new ones; issuing a contract sets it from the contract's terms.
- `client_members` — who may sign in to a wedding (email, display_name, role, invited_at, removed_at). Admin only. `role` is `couple` (default) or `planner`. `is_member()` / `is_member_of_client()` count both roles, so a planner reads and does everything the couple can (Booking, Music, To-dos, package pick, add-on note) except sign the contract: `contract_for_signing` joins couple members only, and the Booking page shows a planner the contract read-only. `is_planner_of_client()` adds Setup editing and Setup while quoted. `my_weddings()` returns both, with the role.
- `setup_plans`, `setup_markers`, `venue_photos` — the Setup Plan. Read: `can_view_setup()` (admin, the wedding's planner, the couple once booked). Write: `can_edit_setup()` (admin or that planner), straight to the tables under RLS. Triggers stamp `updated_by` ("Chris" or the member's display name), keep a row's wedding and stamps fixed on edits, and cap photos at 60 and floorplans at 10.
- `admins` — user ids allowed into the admin page (`is_admin()`).
- `wedding_selections` — client_key, section_id, spotify_url, audio_url, audio_name, song_title, artist, notes, updated_at, user_id, entered_by. Unique on `(client_key, section_id)`. Policies: admin; member of a switched-on wedding; anyone for a key no switched-on wedding owns (`key_is_open`, the legacy path).
- `todos`, `todo_template` — shared to-do list per wedding; couples change it only through the `todo_*` RPCs, the admin through `admin_todo_*`. Chris's private items never reach the couple.
- `estimates`, `payments` — a wedding's packages (label, total, deposit, PDF path, line `items` and `discounts`) and payment lines (deposit, balance or extra; a balance with no amount is worked out from the chosen total, extras and paid lines). Admin writes; members read their own. The couple picks through `choose_estimate()`, only while quoted. A row with a `number` (`CD-YYMMDD-P`) was made in the portal: a trigger works out its total from its lines, it is a draft the couple can't read until `published_at` is set, it can't be chosen after `expires_on`, and `kind = 'invoice'` makes it the wedding's one invoice, with its deposit and balance lines kept in step. Write these only through `save_portal_estimate`, `publish_portal_estimate`, `make_portal_invoice` and `unmake_portal_invoice` (admin). A wedding is invoiced in the portal or in Wave, never both.
- `price_list_items`, `package_templates` — what the maker picks from. Admin only. Entered in the live database, never in a migration (this repo is public).
- `payment_methods` — the ways to pay (Zelle, Venmo…) couples see on their Booking page, edited under **Ways to pay** in admin (`assets/admin/ways-to-pay.js`). Admin only; the details live in the live database, never in a migration or this repo. Couples and planners read them through `ways_to_pay(client)`: members of that switched-on, not closed wedding, only once it has a portal invoice. The page also waits for the signed contract and hides them on an expired offer (`waysToPayState`). Never store a bank account number there. Design: `docs/designs/next-steps-and-ways-to-pay.md`.
- `payment_records` — the money that arrived: one row per payment or refund (`source` manual, wave or stripe, plus that source's own payment id, unique while it stands). Admin read-only; couples never see it. Written only by a trigger on `payments` (lines Chris types) `sync_wave_records()` (called by `wave-sync`, service role) and `cross_out_payment_record()` (admin). A line on a Wave invoice gets no manual record: the admin page warns until Wave has the payment. Crossed out (`voided_at`), never deleted, except with its wedding. Design: `docs/designs/payment-records.md`.
- `addon_requests` — one add-on note per wedding (body up to 1,000 characters, updated at/by, notified at, handled at). Couples write only through `save_addon_request()` (couple members of a switched-on, not closed, not locked wedding); an edit clears Mark handled. Admin all; members read their own.
- `contract_terms` — Chris's standard contract terms, versioned (a save adds a row; the newest is current). Admin only. Issue is refused until every term and his Artist signature are saved.
- `contracts`, `contract_signatures` — admin-only tables. `contracts.client_id` is ON DELETE RESTRICT, so a wedding with a contract can't be hard-deleted (`admin-delete-client` refuses to purge it; keep it archived). One non-superseded contract per wedding (partial unique index); one signature per member per contract. Couples read through `my_contract()`, which never returns IP or user agent. All writes go through the service-role-only `admin_issue_contract`, `admin_attach_signed_contract` and `record_contract_signature`. An uploaded signed copy settles the contract; a portal signature after it is refused.
- `spotify_tokens`, `spotify_playlists` — service role / admin only.

### Supabase Storage

- `client-audio` — public bucket for uploaded custom audio. New objects are named `<client_key>/<random UUID>.<original extension>` (one folder per wedding, so storage rules can scope uploads to a wedding); older uploads sit at the bucket root as `<UUID>.<ext>`. A file's owner is worked out by `audio_object_client_key`: a switched-on folder wins, then a switched-on wedding with a row pointing at the file, else the folder name, else the row. That is why a renamed wedding keeps its old-folder files without moving them. URLs are public but unguessable. The bucket itself enforces a 25 MB file size limit and an audio-only MIME allowlist. Uploads and deletes must go into a wedding folder: anon may write only to a real, switched-off wedding's folder; a switched-on wedding's folder takes members and the admin only. Listing the bucket is closed to anon.
- **Known exposure:** because the anon key is public and old links stay open until a wedding is switched on, anyone who knows a switched-off wedding's key can upload to its folder. **Budget: 500 MB** (~20 max-size files; Chris's call, 2026-11-04), deliberately under the free-tier storage quota. Since 2026-12-14 the database enforces it: `audio_upload_room()` refuses a new upload once its wedding's folder holds 150 MB or the bucket holds 475 MB (the admin is exempt), and the brochure asks it first so the couple sees "Upload space is full — contact Chris". It only counts finished uploads (Storage checks the policy with a size-less dry run, then writes the row as a superuser), so a burst of parallel uploads can get past it. `.github/workflows/storage-watch.yml` also checks it daily (`scripts/storage-watch.js`, read-only; totals from the `client_audio_usage()` database function, which counts every file). The run fails at 400 MB, so GitHub emails a warning, and the job summary lists any files no row points at. If uploads ever look wrong, list the bucket and cross-check every object against an `audio_url` in `wedding_selections` — anything unreferenced is junk.
- `setup-files` — private bucket for floorplans (picture + original PDF) and venue photos, at `<client id>/<uuid>.<ext>`, PDF/JPEG/PNG/WebP, 15 MB. Read by `can_view_setup`, written by `can_edit_setup` on the folder id (`object_folder_id`). Uploads stop at 100 MB a wedding or 400 MB for the bucket (`setup_upload_room()`, admin exempt), which with `client-audio`'s 475 MB stays inside the free plan's 1 GB; `storage-watch` reports this bucket too (`setup_files_usage()`). 10-minute signed links, re-signed after 8 minutes.
- `client-docs` — private bucket for estimate PDFs (`<client id>/<uuid>.pdf`), contracts and signature images (`<client id>/contracts/…`) and Chris's Artist signature (`_artist/…`, admin and service role only). PDF or PNG, 10 MB. Members read their own wedding's folder through 10-minute signed links; only the admin uploads or deletes.

### Special section_id Conventions

- `{section}-notes` — Per-section notes (stored in `notes` column)
- `additional-notes` — Client's general note from the bottom textarea
- `admin-reply` — Admin's reply (shown on client page, triggers email). Admin-only to write, like `dj-setup-link` (restrictive RLS policies `ws_admin_rows_*`); everyone may read both.
- `custom-def-{id}` — Custom moment definitions (`song_title = '__custom_def__'`, label in `notes`)
- `announcement` — Client announcement text
- Null `spotify_url` **and** null `audio_url`, with no `__custom_def__` = tombstone (section was deleted/removed). `spotify_url` alone is no longer sufficient — see Gotchas.

## Deployment

- **Frontend**: push to `main` → Cloudflare Pages builds (`bash scripts/build.sh`, output `dist/`)
  and publishes https://clients.chiduly.com. Branches get preview URLs. Clients use this site, so
  work on a branch and merge when it is ready. **A new top-level file is not served until it is
  listed in `scripts/build.sh`** (`scripts/check-dist.js` catches a page loading a missing file).
- **Scripts and styles are served from `/v/<content hash>/`.** The chiduly.com zone gives every `.js`
  file a 4-hour browser cache that `_headers` can't shorten, so with fixed URLs a returning visitor
  got an old module next to a new one after a deploy. `scripts/version-assets.js` (run by `build.sh`)
  moves `assets/` (all but `vendor/`) and `portal-helpers.js` into `dist/v/<hash>/` and rewrites every
  `"/assets/…"` reference in pages and our own modules; `check-dist.js`, run at the end of the build,
  fails it on any reference it missed. `assets/vendor/` stays put (its folders carry their version,
  and pdf.js reloads its worker and wasm for every PDF), so a new library version needs a new folder. In source,
  keep writing `/assets/…` right after a quote, backtick or `(`, or `./x.js` (relative): both end up
  versioned. An unquoted attribute, a `srcset` entry or a path put together from pieces is not
  rewritten (`check-dist.js` catches the first two). Each deploy drops the old folder, so a tab left
  open across a deploy gets a 404 on its next lazy `import()` of our own code (the music page's imports
  run seconds after load, so only a deploy in that gap hits it).
- **Cloudflare variables** (Production + Preview): `SUPABASE_URL`, `SUPABASE_ANON_KEY`,
  `SUPABASE_SERVICE_ROLE_KEY` (secret), `SITE_ORIGIN`. Used only by `/api/send-link`.
- **Edge Functions**: not deployed by a push. Deploy each by hand:
  `supabase functions deploy <name> --project-ref lfnlftxqdelcrmbceiob --no-verify-jwt --use-api`
  (`send-reply-email` is the exception: `config.toml` sets `verify_jwt = true` for it.)
  See what is live with `supabase functions list --project-ref lfnlftxqdelcrmbceiob`.
- **Supabase secrets**: `supabase secrets set KEY=VALUE`
- **Migrations**: `supabase db push` after a backup. Supabase Auth settings (Site URL
  https://clients.chiduly.com, redirect `https://clients.chiduly.com/**`, sign-ups off) are set in
  the dashboard, not in the repo.

## Tests

```bash
bash scripts/test.sh   # everything: SRI pin guard, build + dist check, pgTAP, deno, node
```

`scripts/test.sh` needs `colima start` then `supabase start` for the pgTAP step. The Colima VM is deleted when not in use (last 2026-12-13) to free disk, so the first start re-downloads the Supabase images (~12 GB). Start with `supabase start -x vector`; free the space with `colima delete -f --data` (see `ERRORS.md`). The pieces alone:
`node --test tests/*.test.js`, `deno test --allow-read tests/portal/ supabase/functions/`,
`supabase test db`.

The HTML pages themselves have no automated tests; their pure logic is in `portal-helpers.js` and `assets/portal/`, covered above. When a function test passes but production is
wrong, compare the fixture with a real row from Supabase (see `ERRORS.md`).

## Environment

- Supabase project ref: `lfnlftxqdelcrmbceiob`
- Resend domain: `chiduly.com` (email from `notifications@chiduly.com`; `send.chiduly.com` holds only its bounce MX and SPF records, and sending from it is refused with 403) — used by `send-reply-email`, `notify-pick`, `notify-addon` and `contract-sign`. Sign-in links use Supabase custom SMTP instead (chris@chiduly.com).
- RLS is **on** for `wedding_selections`, but switched-off weddings stay open to the public anon key (see Portal on/off).
- Auth: couples and planners sign in by magic link on `/`; the admin can too, or with email and password on `/admin`. One browser holds one portal sign-in, so opening a planner or couple link replaces the admin's; `/admin` then names the account and asks for the admin one (`adminGate`, `portal-helpers.js`). The admin page invites members through `/api/send-link`; it never emails a couple unless Chris presses the button.

## Gotchas

- The saved pill has three states, all set through `setSavePill(pill, state, detail)`: `saving` (muted, dashed, breathing), `saved` (rose outline), and `error` (filled brick red, deliberately not rose gold). Error text is a client-friendly "Connection error — not saved" / "Offline — not saved" / "Save failed — try again" from `saveErrorMessage`; the raw error is in the pill's `title` tooltip and the console. Check this if saves seem broken. Selections, notes, custom-moment names and the announcement all report through it — never set the pill's `textContent` directly, or a stale `is-error` class outlives the failure. A moment's song, notes and name share one pill, so those callers pass a `source` ('link', 'notes', 'def'): a 'saving'/'saved' from one never replaces another's error. Every pill-reporting save is wrapped in `withTimeout` (15 s), so a hung request shows the error instead of "Saving…" forever.
- The brochure's progress line ("7 of 18 moments selected") is painted by `refreshProgress()`, which recounts from state every time: moments in `sectionProgramMap` whose section is not `.removed`, selected when `savedLinks[id]` (a link that reached the database) or `audioUrls[id]` is set. Anything new that adds, removes, saves or clears a moment must call it. It stays hidden until `loadSelections()` returns `true`, so a failed load never shows "0 of 18".
- **Escape everything read from `wedding_selections` before it reaches markup.** Switched-off weddings are writable with the public anon key, so notes, replies, titles and links in that table can be written by anyone who knows the key. `admin.html`'s client table runs every value through `esc()` (HTML text and attributes) or `jsArg()` (string arguments in inline `onclick` handlers). Links go through `safeHttpUrl()` before becoming an `href` or reaching `window.open`. `spotify-selections.html` does the same for brochure titles, custom-moment ids and labels, and the `name` URL parameter, and builds the manual-title input with DOM methods. Before this was in place, a planted client note ran script inside the signed-in admin session, and a planted title, custom-moment label or crafted `?name=` link ran script on a couple's page. All three helpers are in `portal-helpers.js`, which both pages load. The one remaining markup insert, `setEmbed`, takes only iframes built from regex-checked ids and SoundCloud's own oEmbed HTML.
- Pure client-page logic lives in `portal-helpers.js` (a plain script loaded before the inline one — no build step) so it can be tested: `node --test tests/*.test.js`.
- Playlist sections (guest-seating, cocktail, dinner, dance-floor) use the same `embedSpotify` flow as single tracks — the embed height adjusts based on `extracted.type`.
- `fetchSongInfo` calls oEmbed APIs. If oEmbed fails, the title stays null but the URL still saves.
- The brochure (program card at top of client page) updates live via `updateProgram()` and is driven by `sectionProgramMap`.
- Delete uses a tombstone pattern (upsert with null spotify_url), not actual DELETE, so the section stays hidden on reload.
- `clearSelection` does an actual DELETE from the table (different from remove/undo which uses tombstones).

### Custom audio

- A moment can carry an uploaded file (`audio_url`) **alongside** its `spotify_url`. When it does, the section renders **only** the audio player: `embedSpotify` writes through a `setEmbed` closure that is a no-op while `audioUrls[sectionId]` is set. The link is deliberately kept so the Spotify export still carries the original unedited version as a backup — that is the whole point of the feature, so never let an audio write clear `spotify_url`.
- `spotify_url IS NULL` used to be a reliable tombstone marker. It is not any more: an audio-only moment has a null `spotify_url`. Anything testing for a deleted section must check `audio_url` too — `loadSelections` does. `spotify-export` is unaffected because it only exports `open.spotify.com/track/` URLs anyway.
- Deleting audio (remove edit, clear selection, or remove section) deletes the storage object as well. Undo after removing a section restores the section **without** its audio, on purpose — an upload is never the only copy.
- `undoRemove` must leave the database consistent, not just the DOM. With a link it re-saves non-silently (`embedSpotify(id, false)`); with nothing to save it DELETEs the row, because an empty row is indistinguishable from a tombstone and would re-hide the section on reload.
- Audio URLs read back from the database are untrusted (switched-off weddings are writable with the public anon key). `isTrustedAudioUrl` gates anything reaching an `<audio>` src or a download href, and the audio UI is built with DOM methods rather than markup strings. Keep it that way.
- When a section has audio it gets the `has-edit` class, which re-sequences `.section-body` with flex `order`: player first, then the attach control, then the Spotify link under a "Spotify backup link" heading. Ordering is CSS-only — no nodes move — so every existing element keeps its handlers. The header badge flips `SONG LINK` → `CUSTOM EDIT`.
- **Serato caches metadata in memory.** A rename in Serato reaches neither the file's ID3 tag nor `database V2` until Serato is quit (or the write otherwise commits). If an upload shows a stale title, check `pgrep -i serato` and the mtime of `~/Music/_Serato_/database V2` before suspecting the site. `~/Music/_Serato_/tools/db_song_titles.py` reads the `tsng` values Serato's song column displays.
- **Serato is the truth source for a custom edit's display title.** `audio_name` is read from the uploaded file's **ID3 title tag** (`readId3Title`, a hand-rolled ID3v2 parser — no dependency, this repo has no build step), which is the string Serato's "song" column shows. It is self-contained, so the player label displays it verbatim and is **not** composed with `song_title`. Filename parsing (`editNameFromFileName`) is a fallback for files with no tags.
- **Upload the Serato-library copy, not the event-folder copy.** They are different files with the same name — verified 2026-08-11 on Brian & Stephanie's edits, different md5, and the event-folder copies of two of them carried no ID3 tags at all.
- The label was briefly two composed spans (song title + name). Don't rebuild that: `song_title` is rewritten asynchronously when the oEmbed lookup resolves, so anything that parses a name back out of a combined string will eventually swallow the whole label.
- **The edit's title wins everywhere, brochure included** (Chris's call, 2026-08-12). An upload writes the tag into `song_title` as well as `audio_name`, so the program summary names the edit rather than Spotify's version of the song. The artist is preserved via the `songArtists` map — check any new `updateProgram` call passes it, or the brochure silently loses the artist prefix.
- Because `song_title` is overwritten, the Spotify title is *gone* — so `removeAudio` calls `embedSpotify(id, false)` **non-silently** to re-fetch it. Silent mode would repaint the embed and leave the edit's name in the brochure forever.
- The oEmbed callback in `embedSpotify` skips saving its title while `audioUrls[sectionId]` is set (`titledByEdit`), or re-submitting the backup link would quietly restore Spotify's title over the one from Serato.
- **`updateProgram` pins the title itself** when the moment has an edit — it ignores whatever title the caller passed and uses `audioNames[sectionId]`. Guarding call sites was not enough: `fetchSongInfo` calls `updateProgram` *internally* and repaints asynchronously after load, so the brochure would revert to Spotify's title seconds after showing the right one. Enforce invariants at the paint point, not at the callers.
- Downloads use Supabase's `?download=<filename>` parameter, not the HTML `download` attribute — the attribute is ignored cross-origin, and the page and the file are on different origins.
- `saveAudioUrl` writes only `audio_url`; PostgREST leaves omitted columns alone. Any hand-written REST upsert must pass `?on_conflict=client_key,section_id` in the query string or it 409s on the unique constraint.

## Tracking

- Deferred work: `TODOS.md`. Failed approaches and their fixes: `ERRORS.md`.
- This repo is **public**, and stays public (Chris's call, 2026-12-13). Cloudflare serves only what
  `scripts/build.sh` copies, but anyone can read the repo, this file included. Music picks and the
  blank contract template are not sensitive. **Never commit** secrets, filled contracts, payment
  details (amounts per couple, Wave invoice links) or signatures: those live only in the database
  behind sign-in. Production dumps go in `_backups/`, which git ignores.
