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
deleted, so a correction leaves a trace. The admin can cross one out (`cross_out_payment_record`) but not
edit or add one.

## Decisions

- **A line on a Wave invoice that Chris marks paid gets no record until Wave has the payment** (Chris,
  2026-12-22). The couple sees it paid at once; the admin page shows a warning until Wave has it and the
  invoice is pulled again. Recording both would count the payment twice.
- **Deleting a wedding for good deletes its records** (Chris, 2026-12-22, over a recommendation to block
  it). Archiving keeps them. Weddings with a contract still can't be deleted.
- **A typed line taken over by a Wave invoice** has its record crossed out; Wave's payment is the record.
- **Wave is followed.** A changed payment changes its record; one removed from Wave is crossed out. A
  refund is its own negative row on its own date. A payment Wave stops showing as plainly paid keeps its
  record and the pull warns. A pull that read Wave before a newer one saved is ignored.
- **The same money in two places is flagged, not guessed.** A second typed deposit, an extra also on the Wave
  invoice, or an invoice deleted in Wave and made again can each repeat a payment under a different ID. The
  admin page notes when records come from more than one place, and Chris crosses out the repeat.
- **Payments are recorded even when the invoice isn't the couple's chosen package.** It is still money received.
- **The warning only fires when more is marked paid here than Wave has.** More in Wave is a part payment.

## Left for later slices

- Added card fee, processor fee and the refund's link to its payment: with the Stripe payment page, the
  first thing that would fill them.
- Neutral invoice number and source fields: with the invoice maker.
- The yearly export.

## Putting it live

The migration, then `wave-sync` straight away, then the page (merge). No pulls in between: the old function
would drop a taken-over line's record without adding Wave's.

## Known limits

- Invoices pulled before this shipped have no Wave records until they are pulled again. The admin page
  warns on each one that has a paid line.
- Every payment in Wave on 2026-12-22 was a plain paid one, refunds entered by hand as negatives. No card
  refund made through Wave has been seen, so check the records after the first one.
