# Contract review: changes for the next version (v3)

**Status:** agreed with Chris and built as `wedding-2026-v3`, 2026-12-22. v1 and v2 stay as they are. This file is
the record of what changed and why; the exact wording is `supabase/functions/_shared/contract/template-2026-v3.js`.
None of this is legal advice; the questions for a lawyer are at the end. If a lawyer changes anything after a couple
has been issued v3, that is a v4.

## Agreed

### Weather (section 6, replaces the paragraph starting "Artist may delay, pause, or stop")

Chris won't override a venue and client who agree it's safe to continue, but keeps a narrow exception
for immediate danger. Agreed 2026-12-22, including the damage line.

> Artist will not stop the performance because of weather alone if the venue and Purchaser both agree it
> is safe to continue. The one exception is immediate danger to people or equipment, such as lightning,
> high wind, or water reaching electrical equipment. In that case Artist may pause, and will resume as
> soon as the danger has passed. The fee stays due if weather delays, pauses, or shortens the
> performance. If weather or a closure prevents the event from taking place at all, the Force Majeure
> section applies instead.
>
> If Purchaser asks Artist to continue in weather that puts equipment at risk, Purchaser pays for any
> resulting weather damage to it.

The replaced v2 paragraph also let Artist stop for unsafe **power or setup area**. The new text covers
only weather, so v3 must keep that right:

> Artist may delay, pause, or stop the performance if the power or setup area is unsafe for people or
> equipment. The fee stays due, and Artist will resume as soon as it is safe.

### Included time and overtime (section 2)

Chris's rule, 2026-12-22: included time never runs past the end of the event date, and time after a
stated end (say 10pm) is overtime even on the same date:

> Artist performs during the window written above. If the window is not final at signing, the final
> timeline sets it. The fee covers the performance up to the stated end time, and never past midnight at
> the end of the event date. Any time after the stated end time is overtime, even on the same date. If no
> end time is stated, overtime starts at midnight. If there is more than one event date, this applies to
> each date separately. Overtime is $250 per hour, billed in half-hour increments.
> Overtime is subject to Artist's availability and venue rules.

**When the timeline runs longer than the contract.** Chris, 2026-12-22: the extra time is overtime, but Chris
wants to give a courtesy heads-up first (a planner may have extended it without knowing, or had it wrong), and
will often waive it. Wording written from that rule:

> If the final timeline runs past the end time written above, the extra time is overtime. Artist will let
> Purchaser or Purchaser's planner know before the event, so they can approve it or shorten the timeline.
> Artist may choose to waive overtime. Waiving it once does not waive it for any other time.

This works only when the contract states an end time. With "Per final timeline" in that box, the timeline sets
the end time and nothing counts as extra, so type an end time before issuing.

**When overtime is paid.** Chris, 2026-12-22: that night. Added after the rate:

> Overtime is due the same night, at the end of the performance.

Unpaid overtime then picks up the existing late fee (section 3), with no extra wording.

**Who approves overtime.** Chris, 2026-12-22: the couple or their planner. This replaces "unless Artist and
Purchaser agree to other terms on site", which conflicts with section 19 (changes in writing):

> Overtime starts only after Purchaser or Purchaser's planner approves it. A text message is enough, for
> the extra time and for any different rate.

### Expiration (new line in section 3)

Chris, 2026-12-22: the date itself stays on Wave, and the contract says it expires per the invoice. If
the couple hasn't paid by then, Chris releases the date to other inquiries. The Booking page won't check
the date.

> If the deposit is not paid by the expiration date shown on the Invoice, this offer expires, Artist may
> release the date to another client, and neither party owes the other anything.

- "Neither party owes" covers a couple who signed but never paid: without it, section 11 could be read as
  charging them a cancellation fee.
- "May release" lets Artist still accept a late payment if the date is open.
- Wave estimates show an expiration date; Wave invoices show only a due date. When a contract points at an
  invoice, the expiration date has to be written in the invoice's notes.

### Force majeure window (section 14)

Chris, 2026-12-22: 12 months instead of 3, matching rescheduling. This is a saved term, so it needs no
new template: Chris changes it in admin under Contract terms, and it applies to contracts issued after
that. **Not changed in admin yet.**

### Equipment (added to section 1)

Agreed 2026-12-22, since invoices name specific models:

> Artist may substitute equipment of equal or better quality for any model named on the Invoice.

### Full-refund window (section 11)

Chris, 2026-12-22: a full refund within 7 days of signing if the event is 90 or more days away (was 14 days and 31 or
more), and 100% owed inside 90 days (was 31). The 50% stays. The refund window, the 100% cutoff and the date-change
notice (section 12) are all 90 days, so they share one saved term.

> • Within 7 days of signing this contract, if the event is still 90 or more days away when Purchaser
> cancels: Artist refunds all
> amounts paid, including the deposit, less any card processing fees Artist was charged on those payments
> and can't recover.
> • After that, 90 or more days before the event: Purchaser owes 50% of the total fee, with the deposit
> counted toward it.
> • Fewer than 90 days before the event: Purchaser owes 100% of the total fee.

Some wedding DJs charge the full fee inside 90 days and others inside 30 (two searches, 2026-12-22, summaries only).
A couple who books inside 90 days has no refund window and owes 100% from signing.

**Left out:** a line crediting a replacement booking against the 100%. Chris, 2026-12-22: too unlikely to be worth the
words. Artist can still offer it case by case.

The card-fee deduction is Chris's, confirmed 2026-12-22. It applies only to this window, not when Artist cancels.
Wave's help chat says Wave returns its fee pro rata on a refund, so there is nothing to deduct there. Stripe,
Square and Helcim keep theirs, per `docs/plans/leave-wave.md` ($58.30 on a $2,000 card payment with Stripe).
**To check with Stripe:** whether holding the fee back from a refund is allowed.

### Cancellation timing (added to the end of section 11)

Chris, 2026-12-22: fees are due by the original event date; refunds go out within 60 days.

> The {{cancel_refund_days}} days start when the first Purchaser signs. Any amount Purchaser still owes is
> due by the original event date. Artist refunds anything paid above the amount owed within 60 days of the
> written cancellation.

The 60 days also covers refunds under sections 13 (Artist can't perform) and 14 (force majeure, no new date).

### Lodging (section 4)

Chris, 2026-12-22: when the lodging line says N/A, Chris covers it. Replaces "If an overnight stay is needed,
Purchaser provides or reimburses lodging as written there":

> Purchaser provides or reimburses lodging only if the Travel section says so. Otherwise, any lodging
> Artist needs is included in the fee.

If a couple should pay for a room, it has to be typed in the lodging box before the contract is issued.

### Power (section 6)

Chris, 2026-12-22: a quiet generator is fine.

> Purchaser provides, at each setup area: (a) a level, dry space of about 6 ft by 6 ft; (b) at least two
> dedicated, grounded 15–20 amp circuits within 25 ft, not shared with other loads, or a quiet generator
> supplying at least 3,600 watts; and (c) for outdoor setups, overhead shelter and shade for Artist and
> equipment.

This applies to every setup area, small ceremony setups included. 3,600 watts is two 15 amp circuits at 120
volts, not a measurement of the gear.

### Payment methods and card fees (section 3, replaces both v2 lines)

Chris, 2026-12-22: keep a credit card fee, worded so it doesn't depend on Wave. Not built into the rate, since
couples have fee-free ways to pay.

> Payment methods: Zelle, Venmo, Cash App, cash, ACH bank transfer, or card through the Invoice.
>
> Card fees: If Artist's payment processor allows it, paying by credit card adds Artist's actual processing
> cost, up to 3% of the payment. Artist tells Purchaser the amount before Purchaser pays. No fee is added for
> debit or prepaid cards, or for any other payment method.

While payments run through Wave, no card fee is charged. Wave's help chat (asked by Chris, 2026-12-22) says its
guidance doesn't permit surcharging, and that Wave doesn't show whether a card was debit or credit. Its terms,
as the chat quoted them, bar a surcharge "except in compliance with Operating Regulations and applicable law";
nobody has read the terms themselves here. Card network rules bar surcharges on debit and prepaid cards, and Visa
wants 30 days' notice to the processor first.

### Airfare (Travel section)

The airfare paragraph is left out when there's no flight. The $150 driving fee stays.

### Invoice name (everywhere)

"Invoice" (Artist's estimate or invoice no. X) replaces "Wave Invoice", since Chris plans to leave Wave.

### Rescheduling (section 12, replaces the whole section)

Chris, 2026-12-22: a free date change needs 90 days' notice. v2 had no deadline, so a couple 10 days out could move
the date for free instead of owing 100%, then cancel later and owe 50%.

> Purchaser may move the date once at no fee if Purchaser asks in writing at least 90 days before the event,
> Artist is available, and the new date is within {{reschedule_months}} months. The deposit moves with the date.
> Artist may agree to a later request but does not have to. Any other date change is handled as a cancellation
> under the Cancellation by Purchaser section.

### Balance due date (section 3)

Chris, 2026-12-22: 30 days before the event instead of 7 (the 2026-12-17 choice). New contracts only: weddings already
booked keep 7 days, until a v3 contract is issued to them.

> Final balance: The remaining 50% is due 30 days before the event.

In the portal, `clients.balance_days` holds each wedding's number: 7 for weddings that were already there, 30 for new
ones. Issuing a contract sets it from the contract's terms and moves the unpaid balance line. `wave-sync` and the
re-date trigger read it. New Wave invoices need the 30-day due date too.

### Paid to date (Compensation)

Agreed 2026-12-22, for couples who paid before signing. An optional line under the total fee, left out when empty:

> Paid to date: {{paid_to_date}}. Balance due: {{balance_due}}.

The admin form fills both from the wedding's payment lines, for Chris to check before issuing.

### Four gaps closed before the build

Chris, 2026-12-22:

1. **Expiration** depends on the deposit alone, so a couple who paid but hasn't signed can't read as expired.
2. **A booking inside 30 days** owes the full fee at signing.
3. **Section 10** no longer covers weather, so it can't undercut section 6.
4. **The 60-day refund clock** starts, under section 13, the day Artist tells Purchaser no substitute will perform (or
   the event date if that comes first), and under section 14, the day either party says in writing that no new date works.

### Contradictions fixed in proofreading

2026-12-22, after Chris approved the wording. No number changes:

- **Section 2:** overtime starts at the stated end time or midnight, whichever comes first, and an end time in the
  final timeline counts as stated.
- **Section 3:** the deposit is also refundable where sections 13 and 14 say so. "The remaining 50%" became "the rest of
  the total fee", because a couple may have paid more or less than half.
- **Section 11:** "the original event date" became "the date the event was to take place".
- **Sections 12 and 13:** neither one catches what section 14 (Force Majeure) covers. So if a road closure stops only
  Artist, section 14 applies (a new date, or a refund less costs), as its last sentence already implied.
- **Section 19:** overtime approvals by text are an exception to the signed-or-emailed rule.

Then Chris decided (2026-12-22) that the 90 days in the refund window count from the day the couple cancels, not the day
they sign: a couple who signs 93 days out and cancels at 88 days owes 100%. Changed in v3 itself, because no v3 contract
had been issued.

### "Am I being too generous?" (2026-12-22, from Chris's second Gemini review)

Gemini's eight points compare v2 with harsh contracts, without sources. Tightened with Chris:
rescheduling (section 12), the 100% cutoff (section 11) and the balance due date (section 3), all above.

Keep: the 7-day refund window, substitute or full refund, mutual indemnity, force majeure refund, photo opt-out,
two-way attorney fees.

## Saved terms for v3

| Term | Now | v3 |
|---|---|---|
| Full-refund window after signing | 14 days | 7 days |
| 100% owed when fewer than this many days out; also the refund window's minimum and the date-change notice | 31 days | 90 days |
| Balance due before the event | 7 days, fixed in the text | 30 days |
| Refunds paid within | none | 60 days (new term) |
| Force majeure window | 3 months | 12 months |

Force majeure can change in admin now. Leave the 14 and 31 days alone until v3 is live, because v2 reads the same terms.
Everything else stays as saved.

## For an Oregon lawyer

- Whether playing on after the venue and client agree protects Artist if someone is hurt.
- How the weather rule (section 6) and force majeure (section 14) work together.
- Whether the 50% and 100% cancellation amounts (100% inside 90 days) stand as an estimate, not a penalty.
- Whether the liability cap (section 15) limits the negligence cover in section 16.
- Whether one partner's signature binds both.
- How the Artist should be named (business name or legal entity).
