# Design: Booking page (estimates, contract, payments in one place)

**Status:** outline agreed with Chris 2026-12-15; this spec awaits his review.
**Tier 1:** it handles signatures, client files and payment links.
**Replaces:** the Estimates and Payments pages (`estimates.html`, `money.html`). This is phase 3 of
`docs/designs/client-portal.md`, whose "Contract signing" section it carries forward with the
changes listed below.

## Why

Chris needs to send real 2027 couples their contracts to sign. Today a couple has two tabs,
Estimates and Payments, and nowhere to sign. Chris: "consolidate estimates and payments to one
page, that includes the contract review, signature and upload". The page should follow the
couple's actual order of business: choose a package, sign, pay the deposit, then live with the
invoice until the balance is paid.

## What the couple sees: `/booking`

One page, Booking, in the menu in place of Estimates and Payments
(Home · Booking · To-dos · Music · Setup). Its layout switches on one thing: **has the deposit been
paid?**

### Before the deposit is paid: the estimate leads

1. **Estimate** (the big card).
   - While quoted with no pick: the packages side by side, exactly as the Estimates page shows them
     today (line items, total, deposit, View PDF, Choose this package).
   - Once a package is chosen: only that package, with its line items and PDF. While still quoted,
     a quiet "Change package" link shows the others again.
2. **Contract**, once Chris has issued one (see "Signing" below). Before that: "Chris will add your
   contract here."
3. **Deposit**: the deposit line with **Pay on Wave**. While an issued contract is unsigned, the pay
   link is replaced by "Sign your contract first, then pay your deposit here." With no contract
   issued, the deposit shows as it does today. (This is a nudge, not a lock: Wave's own invoice
   email still lets anyone pay.)

### After the deposit is paid: the invoice leads

1. **Invoice** (the big card): the chosen package shown as the invoice. "Invoice #NNNNNN",
   line items, total, paid so far, balance due and its due date, **Pay balance on Wave**, View PDF.
   The other packages are gone from the page entirely.
   - The line items and invoice PDF come from Pull from Wave (`estimates.wave_kind = 'invoice'`).
     A package typed by hand, with no Wave invoice behind it, shows its label and total only.
2. **Payments**: every line, as the Payments page lists them today (paid with date, or due with
   pay link), plus the card-fee note.
3. **Contract**: "Signed Mar 3 by Alyssa · Download" or, if not signed yet, the signing block.

"Deposit paid" means: the wedding's deposit line has a paid date, or there is no deposit line and
any deposit or balance line is paid (one 2027 wedding has only a paid balance line).

### Suggest an add-on (both layouts)

Right under the big card (estimate or invoice), a box titled **"Want to add something?"** with the
hint "Uplights, a second ceremony speaker, more hours… tell Chris what you'd like added and he'll
update your package." The couple types and presses **Send to Chris**.

- One running note per wedding (up to 1,000 characters), not a message thread. Either partner can
  edit it; the box shows the current text with "Last updated May 2 by Alyssa".
- Saving goes through the database function `save_addon_request(p_client_id, p_body)`: couple
  members of a switched-on, not closed, not locked wedding only. Planners can't write it.
- Chris is emailed when the text changes (Edge Function `notify-addon`, built like `notify-pick`:
  it reads the note with the couple's own session and sends only when the note is newer than the
  last email, so repeat presses send one email). A failed email never loses the note.
- Chris sees the note in the wedding's admin panel, above the Contract box. He answers by changing
  the estimate or invoice in Wave and pulling it again, and can press **Mark handled**, which shows
  the couple "Chris has seen this" until they edit the note again. Nothing is ever emailed to the
  couple.
- Shown in both layouts, since couples often add things after booking. Hidden in Chris's read-only
  preview, like the other writes.

### Home

The Estimates and Payments cards become one **Booking** card, whose line is the next step:

| State | Card line |
|---|---|
| Quoted, no pick | "3 packages to compare" |
| Contract issued, unsigned | "Next: sign your contract" |
| Signed, deposit unpaid | "Next: pay your deposit ($X, due Jan 10)" |
| Deposit paid, balance due | "Balance $X due Jul 12" |
| Everything paid | "All paid" (plus "Contract signed" if signed) |

### Old addresses

`/estimates` and `/money` (with any `?w=`) forward to `/booking`, so old links and bookmarks keep
working. Check during the build whether Cloudflare's `_redirects` keeps the query string; if not,
each old page becomes a stub that forwards with `location.search`.

## Signing

### The contract text

The 2026 agreement (`DJAgreement_CHIDULY_Template 2026.pdf`, 4 pages, 20 sections) becomes a
versioned template module in this repo: `contracts/wedding-2026-v1.js`. It holds the text with
named blanks, and one pure function `renderContract(template, fields, terms)` turns it into plain
text. That same function drives Chris's preview, the couple's page and the PDF, so all three show
the same words. The blank template is not sensitive and can live in this public repo; a **filled**
contract never touches git (it lives only in the database).

Its blanks split into two groups:

- **Standard terms, set once by Chris in admin** (table `contract_terms`, versioned so an issued
  contract keeps the terms it was issued with): late fee % per month; load-in hours before the
  window; extra-labor rate for restricted access; music selections due (days before); final timeline
  due (days before); damage payment due (days); cancellation tiers (the two day thresholds and the
  middle tier's %); reschedule window (months); force-majeure window (months). **No defaults are
  invented:** Issue is refused until Chris has filled every one.
  *Changed 2026-12-16 (template `wedding-2026-v2`, Chris's call):* the load-in, extra-labor and
  music-due terms are dropped, and cancellation is a full-refund window after signing (days), then the
  middle %, then 100% inside the day threshold. v1 rows keep their columns, now nullable.
- **Per-wedding fields, pre-filled in admin and editable before Issue:**

| Field | Pre-filled from |
|---|---|
| Contract date | the day of Issue (set by the server) |
| Artist | "Chi Duly Productions" |
| Purchaser (legal names) | the wedding name. **Chris must check:** legal names are needed (full first and last names, not just the first names the wedding is listed under) |
| Place of engagement (3 lines) | `clients.venue` |
| Date | the wedding date |
| Performance window | "Per final timeline" |
| Purchaser email / phone | the wedding's email |
| Day-of contact | the planner member's name and email, if there is one |
| Approximate guest count | blank |
| Wave invoice no. | the chosen package's `wave_number` |
| Total fee | the chosen package's total |
| Travel from / to / cap, lodging | "N/A" |
| Purchaser-supplied music due | blank |

### Issue (Chris, in admin)

The wedding's portal panel gets a **Contract** box: the fields form, **Preview** (the rendered
contract in a dialog), and **Issue**. The Edge Function `contract-issue` (admin only):

1. Renders the text from the template, fields and current terms, on the server.
2. Stores it frozen in `contracts.body`, with its SHA-256 (`body_sha256`), the template version and
   the terms version.
3. Applies Chris's saved Artist signature (an image he draws once in admin, kept in `client-docs`
   under `_artist/`) and his printed name and the date to the Artist block.
4. Sets the status to `issued`. It sends nothing: Chris tells the couple himself, and inviting or
   switching a wedding on stays a separate press (rule: no client emails without Chris's OK).

**Reissue:** an issued, unsigned contract becomes `superseded` and a new one is issued. A signed
contract can also be reissued (for a change both parties agreed to); the signed one is kept as
`superseded`, never deleted, and stays downloadable in admin.

### Sign on the page (the couple's main path)

The Contract block shows the full text in a scrolling box, then:

- **Full legal name** (typed);
- **Signature** (drawn with a finger or mouse; Clear button);
- **"I agree to sign this contract electronically"** (section 20 of the contract already provides
  for this);
- **Sign**.

The Edge Function `contract-sign`:

1. Checks the caller is a couple member of the wedding (`is_member_of_client`), that the contract is
   that wedding's current `issued` or `signed` one, and that this member hasn't signed it yet.
2. Checks the SHA-256 the page sends matches `body_sha256`, so a couple can't sign text Chris has
   since replaced. A mismatch says "Your contract was updated. Refresh to read the new version."
3. Records a `contract_signatures` row: member, email, typed name, the signature image (PNG, stored
   in `client-docs/<client id>/contracts/`), **server** time, IP address, user agent, and the
   fingerprint. Nothing time- or IP-related is taken from the page. Which header carries the
   signer's IP on Supabase Edge Functions (`x-forwarded-for` is expected) is to be confirmed
   during the build.
4. Builds the signed PDF (below) and sets the contract `signed` on the first signature.
5. Emails Chris (Resend, as `notify-pick` does): who signed and when. The couple is not emailed;
   their copy is on the page.

One partner's signature completes the contract (it has one Purchaser block). The other partner may
sign too; their signature is added and the PDF is rebuilt.

### Or upload a signed copy (the fallback)

Under the signing block: "Prefer paper? Download the contract, sign it, and upload it here." The
download is the issued PDF with Chris's signature. The upload (PDF only, 10 MB) also goes through
`contract-sign`, which stores it with the service key (so `client-docs` storage rules stay
admin-only for writes), records a signature row with `method = 'upload'`, marks the contract
signed and emails Chris to check it. Chris can reissue if the upload is wrong.

Chris can also **upload a signed PDF in admin** (`method = 'admin_upload'`), for a contract signed
outside the portal. Hilary & Sam's existing contract is one: it was written on the older template,
so Chris decides whether to upload that copy or issue them the 2026 one.

### The signed PDF

Built server-side with a PDF library that runs in Deno (pdf-lib is the likely pick; confirm with
its current docs during planning): the contract text, the Artist block with Chris's signature, the
Purchaser block with each signer's drawn signature, typed name and date, and a final **signing
record** page listing, per signer: name, email, method, server time (UTC and Pacific), IP, user
agent and the text's SHA-256. Stored in `client-docs/<client id>/contracts/`, downloadable by the
couple and Chris through 10-minute signed links, like the estimate PDFs.

Chris is not a lawyer and neither is Claude. US law (the federal E-SIGN Act and Oregon's adoption of
UETA) generally treats this kind of e-signature as valid; an Oregon attorney is the way to be sure.

## Data

| Table | Holds | Couple | Chris |
|---|---|---|---|
| `addon_requests` | client (one row per wedding), body (≤ 1,000 chars), updated at, updated by (display name), notified at, handled at | read own wedding's; write only through `save_addon_request()` | all |
| `contract_terms` | version, each standard term, Artist signature path, updated at | none | all |
| `contracts` | client, template version, terms version, fields (jsonb), body, body_sha256, status (`issued` / `signed` / `superseded`), issued at, unsigned PDF path, signed PDF path | read own wedding's, not `superseded` | all |
| `contract_signatures` | contract, member, email, typed name, signature path, method (`portal` / `upload` / `admin_upload`), uploaded PDF path, signed at, IP, user agent, text SHA-256 | through `my_contract()` only: names, dates and methods, never IP or user agent | all |

- Every write goes through the two Edge Functions; no insert/update/delete policies for members.
- A partial unique index allows one non-superseded contract per wedding, and one signature per
  member per contract.
- Locked weddings (`clients.locked`) and closed weddings refuse signing, like every other write.
- Chris's read-only preview (`/booking?w=…` from admin) shows the page with signing and upload
  hidden, as the other preview pages do.

## Code layout

- `booking.html` (new), using `assets/portal/booking-logic.js` (pure, tested): `bookingPhase()`
  (estimate or invoice), `depositPaid()`, `nextStep()` for the Home card, and the block order.
  Existing helpers in `estimates-logic.js` and `money-logic.js` are reused, not copied.
- `assets/portal/signature-pad.js`: the drawing canvas (pointer events, works on phones).
- `contracts/wedding-2026-v1.js` + `assets/portal/contract-render.js` (`renderContract`, shared by
  page, admin and the Edge Functions).
- `assets/admin/contract-admin.js`: the Contract box and the standard-terms form, mounted in the
  Portal panel like `money-admin.js`.
- Edge Function `notify-addon`; `assets/admin/addon-admin.js` (the note and Mark handled).
- Edge Functions `contract-issue`, `contract-sign` (each `index.ts` + a pure, tested `handler.ts`,
  as `wave-sync` is split).
- `nav.js`: one `booking` section (couple: quoted and booked) replacing `estimates` and `money`.
- `home.html`: one Booking card. `scripts/build.sh`: ship `booking.html` and `contracts/`, drop the
  two old pages (or ship the forwarding stubs).

## Failure handling

- A failed sign or upload shows the reason inline and keeps the typed name and drawing, so nothing
  has to be redone.
- The Chris email failing never undoes a signature (logged only, as `notify-pick` does).
- A failed PDF build leaves the signature recorded and the contract `signed`; the page offers the
  text, and admin shows **Rebuild PDF**.
- If the deposit state can't be worked out (payments failed to load), the page says so rather than
  guessing which layout to show.

## Testing

- **pgTAP:** `save_addon_request` (couple member, other wedding, planner, anon, locked, closed, too long, empty clears it); read rules on the four new tables (own wedding, another wedding, anon, planner, closed,
  locked, switched off); `my_contract()` never returns IP or user agent; uniqueness rules; grants.
- **Deno:** `renderContract` (every blank filled; a missing standard term refused);
  `booking-logic` (each phase and Home line, including the paid-balance-only case);
  `contract-sign` handler (non-member, planner, wrong fingerprint, superseded contract, second
  signature by the same member, second partner, upload too large or not a PDF, locked wedding);
  `contract-issue` handler (non-admin, missing terms, reissue keeps the signed copy).
- **Browser, on the Madison & Mitchell test wedding only:** issue, preview as the couple, sign on a
  phone-sized window, download the signed PDF and read its signing record; upload path; reissue;
  the invoice layout after marking the deposit paid; the add-on box saves, emails Chris once, shows "Chris has seen this" after Mark handled; Home card lines; old `/estimates` and `/money`
  links forward. Never on a real couple.
- `/review` before pushing; `/qa` after deploying (Tier 1).

## Rollout

1. Build on a branch; migration with a backup and rollback script first.
2. Chris fills the standard terms and draws his Artist signature once.
3. For each 2027 couple (Alyssa & Justin, Mike & Clare, Hilary & Sam): Pull their Wave invoice so
   the invoice card has line items and the PDF, check the contract fields (legal names), Issue.
4. Switching each wedding on and inviting the couple is Chris's own press, when he's ready.

## Open questions for Chris (none block writing the plan)

- **Balance due date.** Section 3 says the balance is due 7 days before the event; the Wave
  invoices (and so the portal) carry the wedding date as the balance due date. Which should the
  invoice card show?
- **Hilary & Sam.** Upload their existing (older-template) contract, or issue the 2026 one?

## Not in this spec

Automatic stage change on signing or deposit; nightly Wave pulls (TODOS.md); reminders to couples;
couples editing contract fields; counter-signing by Chris after the couple (he signs at Issue).
