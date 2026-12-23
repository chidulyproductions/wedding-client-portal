# Next steps and ways to pay on the Booking page

Status: approved and built 2026-12-23. Tier 1: it sits on the page where couples sign and pay.
No payment details in this file. The repo is public, so they live only in the database.

## Why

In the practice run, a couple who picked a package saw only "Your package." Nothing said a contract was coming.
Once they signed, a portal invoice's deposit said "Ask Chris how to pay."

## What the couple sees

### 1. Three steps, at the top, until the deposit is paid

| Step | Now | Done |
|---|---|---|
| Choose your package | "Compare the packages below." | "Pro" (the package's name) |
| Sign your contract | No contract yet: "Chris is getting it ready. It will show up on this page." Issued: "Read and sign it below." | "Signed Dec 23" |
| Pay your deposit | "$500.00 by Dec 31", linking to the ways to pay | The steps go away |

- Only the current step has a line of explanation. The others are just their names, so it reads as progress, not homework.
- Once the deposit is marked paid, the steps are replaced by one line: "You're booked. Chris has your deposit."
  If a portal invoice's contract is still waiting to be signed, that line is left out and the steps stay.
- No steps where they'd be wrong: a wedding booked without a pick, or a Wave deposit whose contract isn't in the portal.
- The page never promises an email. Chris sends everything.
- A planner sees the same steps, with "The couple signs the contract" for step 2.
- Home's Booking card follows the same order, so the two can't disagree. Today it says "pay your deposit" while the
  contract is still being prepared.

### 2. Ways to pay, under the deposit, then under the balance

- Each way shows its name, where to send it, a Copy button, and a link if it has one.
- Above them: the amount, the due date, and "Put CD-570605-P in the note so Chris can match it."
- Below them:
  - "Sending it in two parts is fine if your bank has a daily limit."
  - "Paying by card, bank transfer or cash? Ask Chris before you send anything."
  - "If someone sends you different payment details, check with Chris before paying."
- Hidden until the contract is signed, as the deposit's Pay on Wave link is today.
- Nothing is marked paid by the couple. Chris marks it when the money arrives.

### 3. After the expiration date

If the deposit is still unpaid, the current step becomes "This offer expired Jan 22, 2027. Check with Chris before
going ahead." and the ways to pay are hidden. Moving the deposit's due date opens them again. This settles the P3 in `TODOS.md`.

## What Chris sees

A **Ways to pay** button beside Price list in admin: add, edit, reorder, remove. Each has a name, where to send it, an
optional https link and an optional short note. A change shows on every couple's page at once. View Page shows it all, read-only.

## Which weddings

- **Portal invoices:** steps and ways to pay.
- **Wave invoices:** the steps until the deposit is paid, and Pay on Wave as it is now. No list of other ways: contract v2 doesn't name Zelle.
- All four real weddings have paid their deposits, so none of them changes until a new booking starts.

## Limits

- **No card payment on a portal invoice.** Contract v3 lists "card through the Invoice", and Stripe is parked. A couple who
  wants to pay by card needs their invoice in Wave *before* anything is paid, because a wedding uses one or the other.
- **No bank account numbers.** Bank transfers go through "Ask Chris".

## How it's built

- Table `payment_methods` (`name`, `send_to`, `link`, `note`, `sort`). Admin only.
- Couples and planners read it through `ways_to_pay(client)`: members of that switched-on, not closed wedding, and only
  once it has a portal invoice. Nobody signed out can read it.
- `bookingSteps()` in `booking-logic.js` works out the steps. The page and `bookingCardLine()` both use it.
- Links go through `safeHttpsUrl()`, and all text is drawn as text, never as markup.
- Backup and a rollback file before the migration.

## Tests

- Steps: every mix of picked, contract missing, issued, signed or uploaded, deposit unpaid, split, paid and expired, for
  couple, planner and Chris's preview.
- Database: signed-out visitors, another wedding's couple, a removed member and a closed wedding all get nothing.
- Live, on Test Jordan & Casey: enter the ways to pay, mark the deposit unpaid, check the page, mark it paid.

## Left out

- **An "I sent it" button.** Zelle, Venmo and Cash App already tell Chris. Easy to add later.
- **Amounts filled in for them in Venmo or Cash App.** A wrong amount is worse than typing it.
- **Automatic reminders.** Chris sends everything.
