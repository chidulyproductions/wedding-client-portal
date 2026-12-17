# Pull from Wave (wave-sync)

Agreed with Chris 2026-12-15. Tier 1: it writes a couple's estimate and payment lines.

## Why

Filling a wedding's Estimates and Payments pages by hand meant retyping what Wave already
holds, and looking up payment dates there. Chris: "we are creating a process here. i dont
want to have to sign in and tell you things like a date". Wave's public GraphQL API has
everything: line items, discounts, the PDF, and each payment's date and method.

## What

- The admin page's portal panel has a **Wave invoice or estimate #** box and **Pull from Wave**.
  Each estimate that came from Wave gets **Pull again**.
- Edge Function `wave-sync` (admin-only) finds the document (invoices first, exact number),
  checks the Wave customer shares a name with the wedding (a typo'd number would show another
  couple's prices; a mismatch asks Chris first), then writes:
  - **the estimate**: total, line items, discounts and the Wave ids; the label, deposit and any
    due date Chris set are kept on later pulls. New rows: label from the title's parenthesis
    ("Wedding Music Estimate (PRO)" → "Pro"), "Your package" for an invoice; deposit from the
    Wave estimate's deposit, else half the total.
  - **the PDF**: copied from Wave into `client-docs` when the document changed or none is stored.
  - **the pick**: an invoice becomes the chosen package when nothing is chosen (as Chris's pick, so
    no email). An invoice with no row of its own takes over the chosen package unless that is
    another invoice's.
  - **payment lines (invoices only, chosen package only)**: a Deposit line paid on the day the
    payments first reach the deposit, and a Balance line paid on the last payment's day once
    Wave shows nothing due (amount then frozen). Notes say how it was paid ("Paid by Venmo":
    Chris writes the real method in the memo of a manual payment). Unpaid lines carry the
    Wave link for paying. Lines Chris typed are taken over, not duplicated.
    An unpaid Balance line is due 7 days before the wedding (contract section 3; Chris, 2026-12-17),
    whatever Wave's due date says, and a pull warns when Wave's date differs. A paid one keeps its date.
- Guard rails (from review): a line already marked paid is never made unpaid (Wave may not know
  about a Zelle Chris marked by hand); a typed balance amount stays until Wave shows it paid; a
  deposit or balance line owned by another invoice is left alone; leftover deposit lines, extra
  lines, a draft invoice and an invoice that changes the chosen package's total are all called out
  as warnings; one Wave document backs one wedding; "Pull again" refuses if the number now means a
  different Wave document; a PDF Chris uploaded is kept when an invoice takes its package over.
- A pull is safe to repeat: every row is matched on its Wave id (`estimates.wave_id`,
  `payments.wave_id` = `<id>#deposit` / `#balance`), so a failure part-way is finished by
  pulling again.
- The Estimates page lists the items as text: amount = qty × price (Wave spreads a discount
  across its own line totals, which reads oddly), then subtotal and each discount, then the
  total. "View PDF" stays.

## Trade-off accepted

The function needs `WAVE_TOKEN`, Chris's full-access Wave personal token, as a Supabase secret.
The alternative (a script only run from Chris's Mac) keeps it off the server but needs Claude
or Chris to run it. Chris chose the button.

## Later

- Pull every wedding's invoice nightly (TODOS.md).
