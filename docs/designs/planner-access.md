# Planner access

Decided with Chris, 2026-12-18. Replaces the Setup Plan rule that a planner sees only Home and Setup.

## Why

Couples often hand the planner the card to finalize purchases, so the planner needs the estimates, the invoice
and the payment lines. Chris also wants planners to see the rest of the couple's portal and give feedback.

## What a planner can do

| Page | Couple | Planner |
|---|---|---|
| Booking: estimates, invoice, payments, Pay on Wave | yes | yes |
| Booking: pick a package (while quoted) | yes | yes (same email to Chris) |
| Booking: add-on note | yes | yes (same email to Chris; records who wrote it) |
| Booking: contract | read and sign | read only |
| Music | yes | yes |
| To-dos | yes | yes (Chris's private items stay hidden) |
| Setup | view once booked | view and edit, quoted or booked |

## How

- `is_member()` / `is_member_of_client()` no longer test the role (migration `20261218100000_planner_access.sql`).
  Every member-facing policy and function calls one of them, so planners get in everywhere at once.
- `my_weddings()` returns the pick (`chosen_*`) to planners too.
- Signing stays couple-only in the database: `contract_for_signing` joins couple members only, and
  `contract-sign` refuses anyone it returns no row for. The Booking page hides Sign and Upload for a planner
  (`canSignContract`) and says only the couple can sign.
- The menu (`nav.js`) gives planners the couple's sections, plus Setup while quoted.
- The couple's drawn signature images (`<client id>/contracts/sig-*.png` in `client-docs`) stay readable only by
  the couple and Chris (`is_couple_of_client`). A planner reads the contract PDFs, which show the signatures.

## Not changed

Setup editing (admin or planner), the couple's view of Setup (once booked), closed weddings (nobody gets in),
switched-off weddings (members can't sign in).
