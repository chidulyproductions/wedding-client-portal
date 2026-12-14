# Design: Client Portal Phase 2 (Stages, Estimates, Money)

**Status:** agreed with Chris 2026-12-14. Builds on `docs/designs/client-portal.md` (the
December design) and phase 1 as shipped. Contract signing stays in phase 3.

## Why now

Chris wants the 2027 couples to see their estimates, invoices and payment status in the
portal. Phase 1 shipped only Home, To-dos and the music brochure, so this phase comes first,
then each 2027 wedding's real numbers are loaded.

## Changes from the December design

- **A package pick emails Chris** (kept, Chris's call 2026-12-14). One email per pick, built
  from database values, never from text the page sends.
- **No `/api/*` Pages Functions for files.** Supabase Storage signs short-lived PDF links
  from the page itself, gated by storage rules. The pick email is a Supabase Edge Function,
  like the other emails.
- **Existing weddings start Booked**, so nothing they show today disappears. New weddings
  start Quoted.

## Rules that still hold

- Nothing emails a couple. Shipping this phase sends nothing to anyone, and switching a
  wedding on stays Chris's button.
- Payment amounts and Wave links live only in the database behind sign-in. Nothing per-couple
  is committed to this public repo.
- Every value read from the database is rendered with `textContent`; links go through an
  `https`-only check before becoming an `href`.

## Stages

`clients.stage`: `quoted` / `booked` / `closed`.

| Stage | Couple sees | Pick |
|---|---|---|
| Quoted | Home, Estimates, Money. Music and To-dos are hidden: their Home cards don't show and the to-dos page says it opens once booked. The brochure stays reachable by its own link, as today. | Can choose and change |
| Booked | Everything | Read-only: the chosen package only |
| Closed | Nothing: sign-in finds no wedding (`is_member`, `is_member_of_client` and `my_weddings` exclude closed) | — |

Hiding Music and To-dos while Quoted is a page decision, not a security rule: those rows
aren't secret from the couple. Closed is enforced in the database.

Backfill: the column is added with default `booked` (so every existing row becomes Booked),
then the default changes to `quoted`.

## Estimates

Table `estimates`: `id`, `client_id`, `label` (e.g. "Pro"), `total`, `deposit`, `pdf_path`,
`sort`, `created_at`. Money columns are `numeric(10,2)`.

- **Admin** uploads a Wave estimate PDF into the private bucket `client-docs` at
  `<client id>/<random uuid>.pdf`, then saves label, total and deposit (deposit pre-filled at
  50% of the total). Admin can replace the PDF, edit, or delete an estimate.
- **Couple** sees the packages side by side: label, total, deposit, **View PDF** (a signed
  link, 10 minutes) and **Choose this package**. Once Booked, only the chosen package shows,
  without the button.
- **Choosing** calls `choose_estimate(p_estimate_id)` (security definer). It checks that the
  caller is a member of that estimate's wedding and that the stage is Quoted, then sets
  `clients.chosen_estimate_id`, `chosen_at` and `chosen_by` (the member's display name).
  Admin can set or clear the pick too.
- **Pick email:** after a successful choose, the page calls the Edge Function `notify-pick`
  with the couple's session. The function reads the pick through the couple's own access
  (`my_weddings` and `estimates`), and sends one email to chris@chiduly.com: names, date,
  package label and total, who chose and when. It sends only when the pick is newer than
  `clients.pick_notified_at`, then records that time with the service key, so repeat calls
  send nothing. A failed email never undoes the pick.

## Money

Table `payments`: `id`, `client_id`, `kind` (`deposit` / `balance` / `extra`), `label`,
`amount` (null on a balance line means "work it out"), `due_date`, `wave_url`, `paid_on`,
`note`, `sort`.

- **Couple** sees the chosen package (label and total), then each line: label, amount, due
  date, and either **Pay on Wave** (the pasted link) or **Paid** with the date. No package
  chosen yet: the page says so and shows any lines Chris has added.
- **Balance**, when its amount is blank: chosen package total − every deposit line, paid or
  not (never below zero). Extras are their own charges, so the lines always add up to total +
  extras whatever has been paid. (Changed in review, 2026-12-14: the first rule subtracted
  only *paid* lines, which double-counted anything still owed.) When Chris types an amount,
  that wins; marking a blank balance paid freezes the amount it showed. One balance line per
  wedding. No chosen package and no override: the line shows "Amount to come".
- The card-fee note repeats the contract's wording: card processing fees are not charged at
  checkout and are added to the final balance invoice, due 7 days before the event.
- **Admin** adds, edits and deletes lines and marks them paid (a date). Nothing syncs with
  Wave and no reminder is ever sent.

The money arithmetic lives in `assets/portal/money-logic.js` (pure, tested).

## Home

Two new cards, each shown only when it has something in it:

- **Estimates**: "3 packages to compare", or "You chose Pro".
- **Money**: the next unpaid line with a due date ("Deposit $1,260.50 due Jan 10"), else
  "Everything's paid", else nothing.

While Quoted, the To-dos and Music cards don't show.

## Admin (`/admin`, the Portal panel)

New sections under the existing members and to-dos: **Stage** (select), **Estimates** (list,
upload, edit, delete, chosen marker), **Payments** (list, add, edit, mark paid, delete).
Same `el()` / `textContent` pattern as the rest of `portal-admin.js`.

## Access rules

| Data | Couple (member of a switched-on, not closed wedding) | Chris | Not signed in |
|---|---|---|---|
| `estimates` | read own wedding's | all | none |
| `payments` | read own wedding's | all | none |
| pick (`clients.chosen_*`) | through `choose_estimate` and `my_weddings` only | all | none |
| `client-docs` files | read own wedding's folder (signed links) | all | none |

`client-docs` is a private bucket: 10 MB limit, `application/pdf` only. Storage rules let a
member select objects under their own wedding's `<client id>/` folder; insert, update and
delete are admin only.

`my_weddings()` gains `stage`, `chosen_estimate_id`, `chosen_at` and `chosen_by`.

## Failure handling

- Saves in admin show success or the database's error inline.
- A failed PDF link shows "Couldn't open the PDF, try again".
- The pick shows saving / saved / error like the brochure's pill. A failed email is logged
  only; the couple still sees their pick.

## Testing

- **pgTAP:** stage default and backfill; closed hides the wedding; estimates and payments
  read rules (own, another couple's, anon, a closed wedding, a switched-off wedding);
  `choose_estimate` (member, non-member, Booked refused, another wedding's estimate);
  `client-docs` storage rules; grants on every new function.
- **Deno:** `money-logic.js` (balance, override, next due, formatting); `notify-pick`'s pure
  parts (who to send to, when to skip, HTML escaping).
- **Browser, locally:** admin uploads an estimate, adds payment lines, marks one paid; the
  couple sees Estimates, opens a PDF, chooses; Money and Home show the right lines; Quoted
  hides Music and To-dos; Closed signs out.
- `/review` before push; live check after deploy (on a test wedding, never a real couple).

## After this ships

Load each 2027 wedding whose deposit is secured: estimates PDFs, chosen package, payment
lines. Which weddings count is Chris's answer (pending: Alyssa & Justin, Mike & Clare).

## Not in this phase

Contract signing (phase 3); card payments off Wave; couples building their own quote.
