# Payment records

**Status:** built 2026-12-22 (Chris approved the design that day). Slice 1 of `docs/plans/leave-wave.md`.

`payments` holds the lines a couple sees: a deposit, a balance, extras. `payment_records` holds the money
that actually arrived, one row per payment or refund, so a year can be added up while Wave and Stripe are
both in use without counting anything twice. Only the admin can see it. Nothing changes for couples.

## What fills it

| Source | Row's own ID | Written by |
|---|---|---|
| `manual` | the typed line's ID | a database trigger on `payments`: Mark paid, Mark unpaid, Edit, Add and Delete |
| `wave` | Wave's payment ID | Pull from Wave, through `sync_wave_records()` |
| `stripe` | Stripe's payment ID | a later slice |

A payment can stand only once (unique on source and ID). Records are crossed out with a reason, never
deleted, so a correction leaves a trace. Even the admin can't edit them by hand.

## Decisions

- **A line on a Wave invoice that Chris marks paid gets no record until Wave has the payment** (Chris,
  2026-12-22). The couple sees it paid at once; the admin page shows a warning until Wave has it and the
  invoice is pulled again. Recording both would count the payment twice.
- **Deleting a wedding for good deletes its records** (Chris, 2026-12-22, over a recommendation to block
  it). Archiving keeps them. Weddings with a contract still can't be deleted.
- **A typed line taken over by a Wave invoice** has its record crossed out; Wave's payment is the record.
- **Wave is followed.** A changed payment changes its record; one removed from Wave is crossed out. A
  refund is its own negative row on its own date.
- **Payments are recorded even when the invoice isn't the couple's chosen package.** It is still money received.
- **The warning only fires when more is marked paid here than Wave has.** More in Wave is a part payment.

## Left for later slices

- Added card fee, processor fee and the refund's link to its payment: with the Stripe payment page, the
  first thing that would fill them.
- Neutral invoice number and source fields: with the invoice maker.
- The yearly export.

## Known limits

- Invoices pulled before this shipped have no Wave records until they are pulled again. The admin page
  warns on each one that has a paid line.
- Every payment in Wave on 2026-12-22 was a plain paid one, refunds entered by hand as negatives. No card
  refund made through Wave has been seen, so check the records after the first one.
