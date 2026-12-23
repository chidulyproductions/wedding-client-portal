# Leaving Wave

**Parked 2026-12-23 (Chris):** the Stripe step waits until the portal is finished. The February 1 date below no longer
holds; pick a new one when this restarts. Until then, invoices that need online payment stay in Wave.

**Status:** approved by Chris 2026-12-22: the portal plus Stripe, with new bookings from February 1, 2027. Slice 1
(payment records, `docs/designs/payment-records.md`) and slice 2 (the estimate and invoice maker,
`docs/designs/estimate-invoice-maker.md`) are built; nothing has changed in Wave or any payment account.

This is planning, not legal or tax advice. This repo is public, so there are no client names, client
amounts or income totals here.

## Recommendation

| | |
|---|---|
| **Tool** | Your own portal makes the estimates and invoices. Stripe takes the card and bank payments on the Booking page. |
| **Monthly cost** | $0. You pay only when a couple pays. |
| **Cutover** | **February 1, 2027** for new bookings, if the checks in "Before the switch" pass. Otherwise the 1st of the next month. |
| **Books line** | January 1, 2027. Export 2026 from Wave in the first week of January. |
| **Existing Wave invoices** | Stay in Wave until paid. Nothing is moved or re-created. |
| **Card fee** | Starts after the main switch, no sooner than 30 days after Visa's notice is given. |

What Chris asked for (2026-12-22): invoices and payments only (the tax spreadsheet stays the books), $0 a
month, nobody else signing in, and estimates and invoices made in the portal.

**Why Stripe:** of the three compared, it is the only one that documents a credit-only fee on a payment page
you own. Square's fee can't be set through its online payments API, and Helcim's online fee also hits debit
cards.

**Why not January 1 for everything:**

- New bookings need contract v3 first. v1 and v2 name the "Wave Invoice" and Wave's card rates.
- Visa wants 30 days' notice before a card fee starts.
- Taxes don't need it. On cash basis a payment counts in the year it arrives, whichever tool sent the
  invoice, so a February switch does no harm.

## What the tools offer

Read on 2026-12-22 from each company's own pages unless marked. Prices are US list prices.

| | Stripe | Square (Free plan) | Helcim | Wave today |
|---|---|---|---|---|
| Monthly cost | $0 | $0 | $0 (a) | $0 on Starter |
| Online card rate | 2.9% + $0.30 | 3.3% + $0.30 on invoices; 2.9% + $0.30 through the API | Varies by card; not checked | 2.9% + $0.60; Amex 3.4% + $0.60 |
| Debit rate | Same as credit | Same as credit | Varies by card; not checked | Same as credit (b) |
| Bank payment (ACH) | 0.8%, at most $5 | 1%, $1 minimum; $5 cap through the API, no cap listed for invoices | 0.5% + $0.50, at most $8, from 2027-01-01 | Not checked |
| Fee on a $2,000 card payment | $58.30 | $66.30 invoice, $58.30 API | Not checked | $58.60 |
| Fee on a $2,000 bank payment | $5 | $20 invoice, $5 API | $8 | Not checked |
| Credit card fee allowed? | Yes: US, credit only, 3% at most. Public preview. **Not on Stripe's own invoices**, only on a page you build | Yes, open beta, credit only, 3% at most. **Not with partial payments or payment schedules** | Yes, 3% online (3.5% Amex), but **online it also charges debit cards** | No (a) |
| Shows debit or credit? | Yes, before the payment goes through | Applies the fee to credit only; what the API shows online wasn't checked | In person only, for the fee | No (b) |
| API for estimates | Yes, called quotes. Not needed here | **No** | None found in the invoice guide | Yes, in use today |
| API for invoices, line items, payments | Yes | Yes | Yes | Yes, in use today |
| Estimate expiration date | Yes; an expired quote can't be accepted | Not checked | Not checked | Yes |
| Deposit, then balance | Yes; the portal sets each amount | Yes, but not with the card fee | Yes | Yes |
| Refunds: is the fee returned? | **No** | **No** | **No** | Yes, pro rata (a) |
| Data export | CSV reports and the API | Dashboard reports; formats not checked | Not checked | CSV or XLS data export (a), and the API |

(a) From search excerpts of the company's own pages, which block automated reading. (b) From Wave's help
chat, as Chris reported it.

**Left out:** PayPal. Search excerpts of its US user agreement bar sellers from adding a surcharge for
accepting PayPal. Its page blocks automated reading, so this wasn't confirmed at the source.

**The runner-up is Square**, if you decide you'd rather not own a payment page. You would give up estimates
through the API, and each wedding would need separate deposit and balance invoices to use the card fee.

### Three things that change with Stripe

1. **Refunds have a cost.** Wave gives its fee back on a refund; Stripe, Square and Helcim keep it. On a $2,000
   card payment through Stripe that is $58.30. Chris decided on 2026-12-22 that contract v3 holds it back in one
   case: a couple who cancels within 7 days of signing, with the event 90 or more days away, gets back all
   amounts paid "less any card processing fees Artist was charged on those payments and can't recover". In every
   other refund, such as when Artist cancels, you absorb it. It covers card fees only, so you also absorb the fee
   on a bank payment ($5 at most).
2. **An added card fee has to go back.** If the couple paid one, Stripe's guide says card rules require returning all
   of it on a full refund and a matching share on a partial one. Holding back Stripe's fee on that same payment
   could amount to keeping the card fee, so Stripe has to answer that before both are used together.
3. **Bank payments aren't instant.** Stripe's take up to 4 business days to settle and can fail or be disputed after
   that. The portal has to show "on its way" and mark the line paid only when the money clears.

### Rules for the card fee

- Credit cards only, never debit or prepaid, even if the couple picks "credit" (Visa).
- At most 3%, and never more than your real cost (Visa). Stripe charges its rate on the fee as well, so the
  true cost of a $2,000 payment is just over 3%. The fee would be $60, not a cent more.
- Tell your processor at least 30 days ahead (Visa). Ask Stripe support how it wants that done and whether
  Mastercard needs anything; Stripe's own guides disagree.
- Show the fee as its own line before the couple pays, and let them switch to another method.
- Oregon: no law found that bans it. SB 430 (2025, chapter 311) makes online prices include every required
  fee, but allows one that depends on the buyer's choices if it is shown prominently before they agree. A
  fee they can avoid by paying another way looks like it fits. SB 425, which would have limited card fees, is
  listed as still in committee from the 2025 session. Later sessions weren't checked. One for the lawyer.

## How a wedding across two years is handled

**One invoice lives in one tool for its whole life.** The deposit, balance, refunds and Zelle payments for a
Wave invoice are all recorded in Wave, even in 2027. A new booking never touches Wave.

Example with made-up numbers: a $4,000 wedding on a Wave invoice, $2,000 deposit paid in September 2026 and
$2,000 balance paid in May 2027.

| | Where it's recorded | Year it counts |
|---|---|---|
| Deposit, September 2026 | Wave | 2026: $2,000 |
| Balance, May 2027 | Wave, on the same invoice | 2027: $2,000 |
| Stripe and portal invoices | Nothing | $0 |

Rules that stop double counting:

1. **Count payments, not invoices.** Each row in the tax spreadsheet is one payment, with the date it arrived,
   the full amount the couple paid, the processor's fee as a separate expense, and its source and payment ID
   (`wave:…`, `stripe:…` or `manual:…`). The same ID can't be entered twice.
2. **Bank payouts aren't income.** A Stripe or Wave payout is money already counted when the couple paid.
3. **The card fee is part of the payment received.** Stripe's charge is the matching expense.
4. **A refund is its own negative row**, on the day it is sent.
5. **Don't add up tax forms.** Wave and Stripe may each send a 1099-K for 2027. Each covers its own card payments.
   Match them to the rows; don't add them on top.
6. **Leave out the known bad 2026 invoice.** Wave can't delete it and still shows it as unpaid. Nobody owes it.

At the time of writing, two booked weddings have a 2026 deposit and a 2027 balance on Wave, one more invoice
is sent and unpaid, and the fourth open one is the bad invoice above. The last real due date is in July 2027.

**For the tax preparer to confirm:** cash basis, deposits counted when received, and which day counts for a
card payment made on December 31 and paid out in January. Use the same answer every year.

## Steps

### Now to January 8

1. Done 2026-12-22: Chris approved the portal plus Stripe and the February 1 start.
2. Record any 2026 Zelle, Venmo or cash payments in Wave, so the export is complete.
3. After January 1, export 2026: Wave's own data export, plus every invoice, estimate, payment and PDF through
   the API. Community posts say Wave's export has sometimes missed invoice items and payments, so check the
   two against each other. Store them with the tax records, never in this repo.
4. Chris opens the Stripe account and enters the bank and identity details. Turn on cards and bank payments only.
5. Chris asks Stripe support: is the credit card fee preview open to this account, how is Visa's 30-day notice
   given, and does Mastercard need one? The 30 days start only when notice is given. Also ask: **may the processing
   fee be held back from a refund if the signed contract says so**, on debit as well as credit cards, and when the
   couple also paid an added card fee?

### January

6. Finish contract v3 (tracked in `docs/designs/contract-v3-review.md`): "Invoice" instead of "Wave Invoice", the
   expiration date on the estimate, the processor-neutral card line, and the 7-day refund wording once Stripe has answered.
7. Build slices 1 to 3 below, in Stripe's test mode.

### Before the switch

All of these, or the date moves to the 1st of the next month:

- [ ] Contract v3 is live.
- [ ] Stripe has approved the account and connected the bank.
- [ ] On the test wedding: deposit by card, balance by bank, a declined card, a failed bank payment, a refund, and the
      same Stripe message arriving twice.
- [ ] One small real payment, made by Chris, reaches the bank and shows on the right line. Refund it.
- [ ] `/review` before the push and `/qa` after it (Tier 1).

### February 1

8. New bookings get a portal estimate, contract v3 and Stripe payment.
9. An estimate already sent from Wave: if the couple accepts it, it stays in Wave through the final balance, on the
   current contract. If it expires, any new one is made in the portal.
10. Turn on the card fee (slice 4) once the 30 days are up and it passes the same tests.

If something goes wrong, turn off the Pay button for portal invoices. The portal estimate still stands, and the
couple can pay by Zelle or Venmo, marked paid by hand. Don't make a second invoice in Wave.

### After the last Wave balance (about July 2027)

11. Take a final export, and keep the free Wave account to look things up. Wave only refunds recent card payments in
    the app (its two guides say 90 and 120 days); older ones go through its support.
12. Once that window has passed, remove Pull from Wave, delete its secrets from Supabase and revoke the Wave token.

## Where the portal depends on Wave today

| Place | What it does | What happens to it |
|---|---|---|
| `supabase/functions/wave-sync/` | Reads a Wave document; writes the package, PDF and payment lines | Stays for old invoices, then removed |
| Supabase secrets `WAVE_TOKEN`, `WAVE_BUSINESS_ID` | Its access to Wave | Deleted at the end |
| `estimates.wave_id`, `wave_kind`, `wave_number`, `wave_modified_at` | Link a package to its Wave document | Kept as history; new ones get neutral fields |
| `estimates.items`, `discounts`, `pdf_path` | Filled by the pull | Reused as they are; the portal fills them |
| `payments.wave_id`, `wave_url` | Match a line to Wave and hold the pay link | Kept for old lines |
| `booking.html` | Two "Pay on Wave" buttons; "Invoice #" shown only for Wave invoices | Portal invoices get a Pay button; old ones keep the link |
| `assets/portal/money-logic.js` | The Wave link check, and `CARD_FEE_NOTE` | See the note below |
| `assets/admin/money-admin.js` | Pull from Wave, Pull again, the Wave link box | Gains an estimate maker; the pull stays for old invoices |
| `assets/admin/portal-admin.js` | Passes the pull's messages on | Goes with the pull |
| `assets/admin/contract-admin.js`, `_shared/contract/render.js` | Fill `wave_invoice_no` from the package's Wave number | v3 uses a neutral invoice number |
| `template-2026-v1.js`, `template-2026-v2.js` | Name the "Wave Invoice" and Wave's rates | Never edited; v3 replaces them for new contracts |
| `supabase/functions/notify-addon/` | Tells Chris to update the package in Wave and pull it | Wording depends on where the invoice lives |
| Tests: `wave-sync/*_test.ts`, `190_wave_sync.test.sql`, `150_estimates_payments.test.sql`, `money-logic.test.js`, `estimates-logic.test.js`, contract tests | Cover the above | Kept until the pull is removed |
| `CLAUDE.md`, `docs/designs/wave-sync.md`, `docs/designs/booking-page.md` | Describe it | Updated with each slice |

**Outside the portal:** the weekly receivables check, the Wave Sync spreadsheet, the payment lines on calendar
events, and the quote helper app that writes Wave steps. The receivables check must read both Wave and the
portal from February 1, or it will miss new invoices.

**Already out of step:** the Booking page tells couples that card fees "are added to the final balance invoice"
(`CARD_FEE_NOTE`), and v2 says the same. Wave doesn't permit that, and the v3 draft says no card fee is charged
while payments run through Wave. Fix the page's wording with v3, or sooner.

## Portal work

All of it touches payments, so it is all Tier 1. Rough size: about a day of Claude's working time in total, spread
over five or six sittings. Stripe's approval, the 30-day notice and Chris's own checks set the calendar, not the
building.

| Slice | What it adds | Size |
|---|---|---|
| 1. Payment records (built 2026-12-22) | A `payment_records` table: one row per payment or refund, with its source, unique payment ID, date, amount and method, kept in step with the lines Chris marks paid and with Wave. | M |
| 2. Estimate and invoice maker | Neutral invoice number and source fields. In admin: line items from your price list, discounts, deposit, expiration date, up to three packages, and a PDF made like the contract's. A booked estimate becomes the invoice, under its own number series so it can't clash with a Wave number. | L |
| 3. Pay on the Booking page | Card fee and processor fee on the payment records. Card or bank payment on the page. The server works out the amount and checks who is paying. Stripe's signed message, not the browser, marks the line paid. Failed, pending, refunded and disputed payments each show correctly. | L |
| 4. Credit card fee | Checks the card type, shows the fee, and lets the couple confirm or switch. Off until the notice period ends. | M |
| 5. Refunds and yearly export | Works out how much to refund: any added card fee or its share goes back, and Stripe's fee is held back only in the 7-day case; Chris sends the refund in Stripe. One CSV of a year's payments for the tax spreadsheet, old Wave payments included. | M |
| 6. Retire Wave | Remove the pull, its secrets and its buttons. | S |

Build notes:

- Use Stripe's PaymentIntents on our own page, not Stripe Invoicing. The card fee isn't available on Stripe's
  invoices, and Invoicing adds 0.4% to 0.5% per paid invoice.
- Read the card type from a confirmation token before charging, then check the fee against the
  `surcharge.maximum_amount` Stripe returns. Its fee feature needs a preview API version, so pin that version.
- Start with cards and bank payments only. Apple Pay and Google Pay can come later, once their card type is
  confirmed to show.
- Stripe's script loads from Stripe and can't be pinned like our other library, so `scripts/check-sri.js` needs a
  narrow exception for that one address on the Booking page.
- Use a restricted Stripe key, kept only in Supabase secrets with the webhook secret. Never in this repo.
- Refuse a deposit once the estimate has expired or while the contract is unsigned. Unlike today's nudge, an
  automatic payment could otherwise take money for a date you've released. Chris can extend the date in admin.
- Stripe can email receipts to couples. Leave that off until Chris says yes.
- Slice 1 records partial payments and second invoices, but only for Chris. The two older TODOs about showing them
  to the couple are still open; do them with slice 3.

## Still unverified

- Whether Stripe opens the card fee preview to this account, and how it takes Visa's notice. **If it says no, the
  switch still works; there is just no card fee.**
- Whether Stripe and the card networks allow the processing fee to be held back from a refund, even when the contract
  says so. **If not, the 7-day wording has to change before v3 is used with Stripe.**
- The real `maximum_amount` for a US credit card. Stripe's example shows 2.4%, but its table says 3%. Test mode
  will show it.
- Whether v3's "actual processing cost, up to 3%" is enough wording for the fee, and how SB 430 applies (lawyer).
- Wave's own US payment terms on surcharges. The copy read here had no mention of them, so this rests on Wave's
  help article and chat.
- Which Wave plan Chris is on now. If it's a paid one, downgrade when the last invoice is paid.
- Whether the free Wave plan keeps old records open for good. That's why the exports matter.
- Helcim's card rates, and PayPal's terms at the source.
- All prices, on the day the account is opened.

## Decisions for Chris

1. Can a planner pay from the Booking page? **Recommended: yes**, as today.

**Decided 2026-12-22:**

- The portal plus Stripe replaces Wave, with new bookings from February 1, 2027.
- The 7-day refund holds back card processing fees Artist can't recover (contract v3, section 11, in
  `docs/designs/contract-v3-review.md`).

## Sources

Read 2026-12-22.

- Stripe: [pricing](https://stripe.com/pricing), [Invoicing pricing](https://stripe.com/invoicing/pricing),
  [surcharges](https://docs.stripe.com/payments/cards/surcharge),
  [automatic surcharge](https://docs.stripe.com/payments/checkout/surcharge/automatic-surcharge) (private preview, not used here),
  [quotes](https://docs.stripe.com/quotes), [refunds](https://docs.stripe.com/refunds),
  [ACH](https://docs.stripe.com/payments/ach-direct-debit),
  [confirmation tokens](https://docs.stripe.com/api/confirmation_tokens/object),
  [service terms](https://stripe.com/legal/ssa-service-terms), [reports](https://docs.stripe.com/reports/options)
- Square: [fees](https://squareup.com/help/us/en/article/5068-what-are-square-s-fees),
  [surcharges](https://squareup.com/help/us/en/article/8596-set-up-and-manage-card-surcharges),
  [surcharges in the API](https://developer.squareup.com/docs/payments-api/take-payments/card-payments/card-surcharges),
  [Invoices API](https://developer.squareup.com/docs/invoices-api/overview),
  [refunds](https://squareup.com/help/us/en/article/6116-process-refunds)
- Helcim: [Fee Saver](https://learn.helcim.com/docs/what-is-helcim-fee-saver) (updated 2026-12-16),
  [refunds](https://learn.helcim.com/docs/what-are-refunds-voids),
  [invoice API](https://devdocs.helcim.com/docs/invoice-api), [pricing](https://www.helcim.com/pricing/) (excerpt only)
- PayPal: [user agreement](https://www.paypal.com/us/legalhub/paypal/useragreement-full) (excerpt only)
- Wave: [pricing](https://www.waveapps.com/pricing),
  [card fees](https://support.waveapps.com/hc/en-us/articles/115000423946-Can-I-pass-credit-card-fees-onto-my-customer) (excerpt only),
  [refunds](https://support.waveapps.com/hc/en-us/articles/115004056523-Refund-a-customer-payment) (excerpt only),
  [data export](https://support.waveapps.com/hc/en-us/articles/4411360860692-Download-your-account-data) (excerpt only)
- Rules: [Visa surcharge Q&A](https://usa.visa.com/content/dam/VCOM/global/support-legal/documents/merchant-surcharging-qa-for-web.pdf),
  [Oregon SB 430](https://olis.oregonlegislature.gov/liz/2025R1/Measures/Overview/SB430),
  [Oregon SB 425](https://olis.oregonlegislature.gov/liz/2025R1/Measures/Overview/SB425),
  [IRS Publication 334](https://www.irs.gov/publications/p334) (excerpt only)
