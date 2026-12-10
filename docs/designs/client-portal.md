---
status: DRAFT
date: 2026-12-10
---
# Design: Wedding Client Portal

A private, signed-in home for each wedding client at **clients.chiduly.com**. One place for
the couple's estimates, deposit and balance, contract and signature, a shared to-do list, and
the music program (the existing brochure).

Written 2026-12-10 from a planning interview with Chris. Every decision below was made by
Chris in that interview unless it is listed under "Open items".

## Rules that do not bend

1. **DJ business only.** No shared code, data, hosting, Stripe setup or client records with
   Chi Duly Designs (the furniture Client Studio). That project was read as a reference for
   patterns and nothing more. The two repos happen to sit under the same GitHub account; that
   is all they share.
2. **The portal never emails a client on its own.** Invites are a button Chris presses, per
   person, when he chooses. The only other client emails are ones the client asks for (a
   sign-in link). Shipping a phase sends nothing to anyone.
3. **Nothing changes for a couple until Chris switches their wedding on.** Every wedding
   starts with the portal off and its old link working exactly as today.
4. **Not part of chiduly.com.** The public site's repo and deploys never carry client data,
   contracts or payment code.

## Decisions from the interview

| Topic | Decision |
|---|---|
| Build on | The existing Wedding Music Site repo and Supabase project (approach A). Rejected: a Next.js rebuild (re-creates months of brochure fixes, stalled once already); the furniture Studio's publish-only pattern (cannot take client writes or per-person logins). |
| Sign-in | Email magic link. Each partner has their own login to the same wedding. |
| Payments | Keep Wave. The portal shows amounts and status and links to the Wave invoice; Chris marks lines paid. |
| Contract | Signed in the portal: typed legal name + drawn signature + e-sign consent, recorded server-side, stamped into a signed PDF. |
| To-dos | One shared list per wedding; items belong to **Chris** or **Couple**; Chris can add private items only he sees; new weddings start from a template. |
| Address | clients.chiduly.com, its own Cloudflare Pages project. |
| Old links | Keep working until Chris switches that wedding on (per-wedding "portal on" switch). |
| When a couple gets a portal | From the quote stage, not only once booked. |
| Who signs | One partner's signature completes the contract (the template has one Purchaser block); the other partner may also sign. |

## What a couple sees

### Sign-in (`/`)
One email box and "Send me a sign-in link". Accounts exist only for people Chris has invited,
so an unknown address gets no email; the page says the same thing either way and never
reveals who is a client. Sessions last weeks on a device. An expired or reused link lands on
"This link expired, send a new one".

### Home
Names, date, venue, countdown. Then one card per section with its status:

- **Estimates**: "3 packages to compare" / "You chose Advanced"
- **Money**: next payment due, e.g. "Balance $1,450 due Apr 15"
- **Contract**: "Ready to sign" / "Signed Mar 3"
- **To-dos**: "3 open for you"
- **Music**: "9 of 14 moments picked"

A card appears only when it has something in it. No "coming soon" placeholders.

### Stages
Chris sets the stage in admin.

| Stage | Effect |
|---|---|
| **Quoted** | Music and To-dos are hidden. Estimates, Money and Contract show as soon as Chris adds them, so a couple can choose, sign and pay the deposit before booking. |
| **Booked** | Everything shows. |
| **Closed** | Lost lead or wedding done. Sign-in stops working for its members. Nothing is deleted; Chris can reopen. |

### Estimates
Chris uploads the Wave PDFs (Basic / Advanced / Pro) and for each types a name, a total and a
deposit (pre-filled at 50%). The couple sees them side by side with "View PDF" and
**Choose this package**. Choosing records who and when and emails Chris. Chris can swap a PDF,
and the couple can change their pick, until the wedding is marked Booked.

### Money
The chosen package, then payment lines:

- **Deposit**: amount, due date, **Due** with a **Pay on Wave** button (the Wave invoice link
  Chris pastes) or **Paid** with the date.
- **Balance**: package total plus extras minus what has been paid, with its own due date,
  Wave link and status. Chris can override the amount.
- **Extras**: any further line Chris adds (an add-on after booking).

Chris marks lines paid in admin. There is no Wave sync; Wave has no public API for it. The
card-fee note repeats the contract's own wording (section 3): card processing fees are not
charged at checkout and are added to the final balance invoice, due 7 days before the event.
No payment reminder is ever sent automatically.

### Contract
See "Contract signing" below.

### To-dos
Two groups, **Couple** and **Chris**.

- The couple can add items (optional due date), check off Couple items, and edit or delete
  items they added. Chris's items are read-only to them.
- Each check-off records who and when ("Done by Jordan, Mar 3").
- Chris's private items never reach the couple.
- Switching a wedding on seeds the list from the template. Template items carry a due date
  relative to the wedding date (e.g. "60 days before").

### Music
The existing brochure (`spotify-selections.html`), now behind sign-in, behaving as today.

## Admin additions (`/admin`)

- **Per wedding:** members (name, email, Invite, Resend, Remove); portal-on switch; stage;
  venue and contract details; estimates; payment lines; contract (fill, review, Issue,
  Reissue, upload a paper-signed PDF); the full to-do list including private items.
- **Once:** the to-do template; standard contract terms; Chris's saved Artist signature.
- **Alerts to Chris only:** the existing `notify-dj` trigger is extended to email Chris when a
  couple chooses a package, signs, or adds or finishes a to-do.

## Contract signing

The 2026 agreement (`DJAgreement_CHIDULY_Template 2026.pdf`, in the business folder) becomes
a versioned template file in this repo: `contracts/wedding-2026-v1.html`. Its blanks split
into:

- **Standard terms**, set once in admin: late fee %, cancellation day tiers and %, load-in
  hours, extra-labor rate, music and timeline due days, damage payment days, reschedule and
  force-majeure month windows.
- **Per-wedding fields**, pre-filled from the wedding record and chosen package: contract
  date, Purchaser name(s), place of engagement, date and performance window, purchaser
  email/phone, day-of contact, guest count, Wave invoice number, total fee, travel and lodging.

**Issue.** Chris reviews the filled contract and presses Issue. The server freezes the exact
rendered text, stores its SHA-256 fingerprint, applies Chris's saved Artist signature and
date, and shows it on the couple's Contract page.

**Sign.** The couple reads the full text. A signer types their full legal name, draws a
signature, and ticks "I agree to sign electronically" (the contract's section 20 already
provides for electronic signing). A Cloudflare function records: member and email, typed name,
signature image, server time, IP address, user agent, and the fingerprint of the text they
saw. Times and IPs never come from the browser. Each member can sign once.

**Signed PDF.** Built server-side: the contract, both signature blocks, and a final page with
the signing record. Downloadable in the portal by the couple and by Chris. Chris is emailed
when a contract is signed; the couple is not emailed (rule 2), and their copy is in the
portal.

**Changes.** An issued contract is never edited. Chris **Reissues**: an unsigned version is
replaced; a signed one is kept as superseded, never deleted.

**Paper.** Chris can upload a paper-signed PDF to mark a contract signed.

Chris is not a lawyer and neither is Claude. US law generally treats this kind of e-signature
as valid; an Oregon attorney is the way to be sure.

## Architecture

```
clients.chiduly.com (Cloudflare Pages, this repo)
├── static pages: sign-in, home, estimates, money, contract, to-dos, music, admin
│     └── Supabase JS with the public key; the database's row-level security decides access
└── /api/* Cloudflare Pages Functions (hold the Supabase service key as a secret)
      invite member · record signature · issue contract · build PDFs
      short-lived file links · mark paid · legacy brochure helpers

chidulyproductions.github.io/wedding-client-portal/  → redirect stub only
Supabase project lfnlftxqdelcrmbceiob                 → same project, new tables + RLS
```

- **One copy of the brochure code.** The github.io address becomes a redirect to
  clients.chiduly.com carrying the same query string. There, a wedding that is off loads the
  brochure in its legacy, no-sign-in mode; a wedding that is on goes to sign-in.
- **Retired:** Netlify `load-selections`. The Netlify Spotify/oEmbed helpers move to Pages
  Functions if still used.
- **DNS:** one new `clients` record on Cloudflare. MX/TXT records for Google Workspace are not
  touched. The zone's prior state is recorded before the change.
- **Email:** sign-in emails branded Chi Duly, sent from `send.chiduly.com` via Resend (see
  Open items).

## Data model

Existing `clients` gains:

| Column | Purpose |
|---|---|
| `client_key` | Stored copy of the key the brochure derives (`(name + '-' + date)` lowercased, non `[a-z0-9-]` → `-`), so security rules can join `wedding_selections` to a wedding. Backfilled with that exact rule. |
| `portal_on` | Default false. |
| `stage` | `quoted` / `booked` / `closed`, default `quoted`. |
| `venue`, contract fields | As needed by Home and the contract. |
| `chosen_estimate_id` | Set by the couple's choice. |

New tables:

| Table | Holds |
|---|---|
| `admins` | Chris's user id. The database knows the admin from this table, not from an email check in a page. |
| `client_members` | One row per person: client, email, display name, user id once they sign in, invited / removed timestamps. |
| `todos` | client, owner (`chris`/`couple`), text, due date, private flag, done at / by, created by, order. |
| `todo_template` | owner, text, days-before-wedding, order. |
| `estimates` | client, label, total, deposit, PDF path, order. |
| `payments` | client, kind (`deposit`/`balance`/`extra`), label, amount (balance computed unless overridden), due date, Wave URL, paid on, note. |
| `contract_terms` | The standard terms, versioned. |
| `contracts` | client, template version, fields, frozen text, SHA-256, issued at, status (`issued`/`signed`/`superseded`), signed PDF path. |
| `signatures` | contract, member, typed name, signature image path, server time, IP, user agent, fingerprint. |

Files live in a private storage bucket, `client-docs/<client id>/…`, handed out as short-lived
signed links.

## Access rules (row-level security)

Two database functions do all the deciding:

- `is_admin()`: the signed-in user is in `admins`.
- `is_member(client)`: the signed-in user is an un-removed member of that wedding, and the
  wedding is on, not closed, and not deleted.

| Data | Couple | Chris | Not signed in |
|---|---|---|---|
| Music selections | read/write own | all | only weddings that are **off** (legacy, as today) |
| To-dos | read non-private; add; check off Couple items; edit/delete own | all | none |
| Estimates | read; choose (through one database function) | all | none |
| Payments | read | all | none |
| Contracts | read | all | none |
| Signatures | read own wedding's; create only through the signing function | all | none |
| `client-audio` uploads | upload/delete under own wedding's folder | all | off weddings only; existing public audio links keep playing |
| `client-docs` files | read own via signed links | all | none |

Until every wedding is switched on, the legacy rows remain as exposed as they are today. Each
switch-on closes the gap for that wedding.

## Switching a wedding on

1. Chris adds the partners' emails in admin.
2. Chris checks the brochure on a test copy of that wedding.
3. Chris flips **portal on**: the template to-dos are seeded and legacy access for that
   wedding closes.
4. Chris presses **Invite** for each partner when he is ready.

## When things fail

- Every save shows success or a visible error with retry, using the brochure's existing saved
  pill pattern.
- A signature is stored before its PDF is built. A failed PDF shows "Signed, PDF being
  prepared" and is retried; a signature is never lost.
- Before row-level security is switched on for `wedding_selections`, a full export of that
  table and the `client-audio` object list is taken so the change can be rolled back.

## Testing

Tier 1: `/review` before every push, `/qa` after every deploy.

- **Database security tests** against a local Supabase (`supabase start`): couple A cannot
  read or write couple B; nobody signed out reaches an on wedding; private to-dos never reach a
  couple; a couple cannot mark a payment paid, edit an issued contract, or sign twice; a
  closed or deleted wedding locks its members out; legacy access works for off weddings only.
- **Unit tests:** contract filling and fingerprint, balance math, stage rules, client-key
  backfill matches the brochure's rule.
- **Function tests:** signing records server time and IP and refuses a mismatched
  fingerprint; invite refuses non-admins.
- **Before switching on a real couple:** a brochure run-through on a test copy of that wedding.
- **`/qa` after each deploy**, including failure paths: unknown email, expired link, another
  couple's address, failed signature.

## Build order

Each phase ships on its own, on feature branches with PRs. Weddings stay off until Chris flips
them, so shipping changes nothing for couples.

1. **Access and shell:** `admins`, `client_members`, the two access functions, RLS with legacy
   access for off weddings, sign-in, Home, To-dos and template, brochure behind sign-in, admin
   additions, Cloudflare Pages + clients.chiduly.com, github.io redirect, Netlify retirement.
2. **Stages, Estimates, Money.**
3. **Contract signing.**

## Open items (confirm before or during the plan)

1. **Who sends sign-in emails.** Not yet checked whether this Supabase project sends auth
   emails through Resend (custom SMTP) or Supabase's built-in mailer, which has a low hourly
   cap. First step of the phase 1 plan.
2. **Unmerged brochure work.** The branch `fix/brochure-redundancy-and-date` holds 9 commits
   not on `main` (as of 2026-12-10). It should land before phase 1 moves the brochure.
3. **This repo is public.** GitHub Pages on the free plan needs it to be. Once the brochure is
   served from Cloudflare (which deploys from private repos), the main repo can go private and
   the github.io redirect can live in a tiny separate public repo. Chris's call.
4. **Standard contract term values** (the blanks: late fee %, cancellation tiers, and so on).
   Chris fills these in admin; nothing ships with invented values.
5. **To-do template contents.** A starter list is drafted in the plan for Chris to edit.

## Not in this design

- Couples building their own quote (the undeployed `quote-page` in the business folder).
- Card payments off Wave (Stripe or Square).
- Planner access (would be a read-only member).
- Other client types beyond weddings.
