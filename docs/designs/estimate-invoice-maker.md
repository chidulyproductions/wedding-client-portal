# Estimate and invoice maker

Slice 2 of [leave-wave.md](../plans/leave-wave.md). Built 2026-12-22. Tier 1: couples read, choose and pay from it.

Chris asked for no planning questions: "how far can you sprint with this on your own using every process I already
have in waveapps". So each choice below copies what Chris's Wave estimates and invoices do, and the few that Wave
can't answer are marked **new**.

## What Wave shows, and what the portal does

| In Wave (June 2025 on: 44 estimates, 21 invoices) | In the portal |
|---|---|
| Packages named Basic, Advanced, Pro, usually sent together | Name picked from those three, or typed. Up to three at a time |
| Made by duplicating a TEMPLATE estimate or the previous package | Start from a saved template, or **Copy** a package |
| Numbered by event date and package: `271016_B`, `_A`, `_P` | `CD-271016-B`. The `CD-` keeps it from ever matching a Wave number (**new**) |
| Items picked from the product list, with the price and description changed on most of them | Price list in admin. Picking an item copies its name, description and price into the line, and all three can be edited |
| Courtesy discounts are their own minus line, right under the item | A **Discount** button under each line adds that line |
| Now and then one percentage discount on the whole estimate | Discounts on the total, in % or $ |
| No tax | No tax |
| Valid 30 days | Expires 30 days after its date, editable |
| 50% deposit | Deposit follows half the total until Chris types another |
| Subtitle "programming, sound rental, DJing for (date) at (venue)" | Written from the wedding's own date and venue, or typed |
| Notes: deposit, payment methods | The deposit and balance sentence is worked out. The notes box starts with the payment line |
| Convert to invoice | **Make this the invoice**: same package, same number |

The old "a 3% fee will apply for credit card payments" note is dropped: contract v3 (section 3) covers card fees.
The "locked price" note used on the two newest quotes is a promise, so it isn't added by default.

## How it works

1. **Draft.** Chris builds a package in the wedding's Portal panel. The couple can't see a draft, by any route.
2. **Show to couple.** It appears on their Booking page. Nothing is emailed. Edits after that are live at once.
3. **They choose**, as today, until it expires. An expired one stays readable, and Chris can extend it.
4. **Make this the invoice.** It becomes the wedding's one invoice, the package is set as chosen, and the deposit
   and balance lines are made. The deposit is due on the expiration date (contract v3, section 3), the balance on the
   contract's day. Until a deposit is paid, the invoice shows an expiration date, on the
   page and in the PDF, because the contract points to one: the day the deposit is due (`invoiceExpiration`, `doc.js`). The other packages can no longer be chosen.
5. **Add-ons.** Chris edits the invoice. An unpaid balance is always worked out from the total, so it follows. The deposit
   line moves only when the deposit or expiration date is edited, and never once it is paid or split in two. If the balance is already
   paid, Chris adds an extra line for the difference, and the panel says so.
6. **Back to estimate** undoes step 4 while nothing has been paid. Every unpaid deposit and balance line goes, typed ones too.

## Decisions

- **The database adds up the total**, from the lines and discounts, on every write. The page never sends one.
- **The number is given by the database**, once, and never changes, even if the package is renamed or the wedding moves.
  A number that is taken, was ever shown to a couple, or is written in a contract gets a digit: `CD-271016-B2`.
- **The PDF is made when it is opened** (`estimate-pdf`), from the rows the person opening it is allowed to read. There
  is no stored copy to go stale after an edit, a payment or a new wedding date, and no draft file for a couple to find.
- **One tool per wedding.** A portal invoice is refused where there is a Wave invoice, a Wave payment line or a Wave pay link, and pulling a
  Wave invoice is refused where there is a portal one. Old Wave weddings are untouched.
- **An invoice can't be deleted**, only turned back into an estimate, and only while nothing is paid. Deleting the whole
  wedding still works.
- **Two tabs:** saving over a newer version is refused.
- **Your cost isn't stored.** The price list has the client price only; the spreadsheet keeps the rental costs.
- **This repo is public**, so the price list and templates are entered in the live database, not in a migration.

## Data

- `estimates` gains `number`, `kind` (estimate or invoice), `subhead`, `memo`, `issued_on`, `expires_on`,
  `published_at`, `revision`. All empty on typed and Wave rows, which behave as before. A row has a `number` or a
  `wave_id`, never both.
- `price_list_items`, `package_templates`: admin only. `used_estimate_numbers`: numbers couples have seen, for the database only.
- `save_portal_estimate`, `publish_portal_estimate`, `make_portal_invoice`, `unmake_portal_invoice`: admin only.
- `choose_estimate` also refuses drafts, expired packages, a version older than the current one, and any change once there
  is a portal invoice. While there is one, nobody can change the chosen package (`keep_invoice_chosen`).

## Not in this slice

Paying on the page (slice 3). Until then a portal invoice has no Pay button: Chris takes the payment and presses Mark
paid. That is why real bookings wait for February 1.
