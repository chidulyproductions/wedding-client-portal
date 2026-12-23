// The 2026 wedding performance contract, version 3 (Chris, 2026-12-22): every
// change and its reason is in docs/designs/contract-v3-review.md.
// A changed contract is a NEW file and version (wedding-2027-v1, …): an issued
// contract records the version it was rendered from. Never edit this text.
// Markup: "# " title, "## " heading, "• " bullet, blank line between paragraphs.
// A line starting {{?a,b}} is left out when those fields are all blank or N/A.
export const TEMPLATE_2026_V3 = {
  version: "wedding-2026-v3",
  terms: ["late_fee_pct", "timeline_due_days", "damage_due_days", "balance_due_days", "cancel_refund_days",
    "cancel_full_days", "cancel_mid_pct", "refund_due_days", "reschedule_months", "force_majeure_months", "artist_name"],
  text: `# Chi Duly Productions · PERFORMANCE CONTRACT: Wedding Event

This contract is herewith dated {{contract_date}} by and between {{artist}} (hereinafter referred to as the “Artist”), and {{purchaser}} (hereinafter referred to as the “Purchaser”). Purchaser hereby agrees to engage Artist to provide the agreed upon services. This is a binding agreement between both parties.

## Place of Engagement
{{place_1}}
{{place_2?}}
{{place_3?}}

## Date and Time of Show
Date: {{event_date}}
Time (performance window): {{performance_window}}

## Contacts and Guest Count
Purchaser email / phone: {{purchaser_contact}}
Day-of contact (planner or coordinator): {{day_of_contact}}
Approximate guest count: {{guest_count}}

## Performance Services Description
The Artist is contracted to perform entertainment services and will provide all sound equipment, equipment set up/tear down, sound check, and live DJ set for agreed upon set time. Services and equipment are as listed on Artist’s estimate or invoice no. {{wave_invoice_no}} (the “Invoice”). Artist uses wired microphones only.

## Compensation
Total fee: {{total_fee}}
{{?paid_to_date,balance_due}}Paid to date: {{paid_to_date}}. Balance due: {{balance_due}}.

## Travel/Additional Compensation
{{?travel_from,travel_to,travel_cap}}All transportation costs including roundtrip airfare from {{travel_from}} to {{travel_to}} will be paid by Purchaser, to be paid in full within 7 days of the airfare booking. Artist will be held responsible for any transportation costs exceeding {{travel_cap}}.
For events reached by driving, a $150 travel fee applies when the round trip is over one hour. Lodging (if needed): {{lodging}}

## Terms and Conditions
Plain-English terms. Each numbered section is part of the contract.

## 1. Services and Equipment
Artist provides the sound equipment, wired microphones (up to two mic locations), set up and tear down, sound check, and the live DJ set listed on the Invoice. Artist does not use wireless microphones. Anything not listed on the Invoice is not included unless both parties agree in writing. Artist may substitute equipment of equal or better quality for any model named on the Invoice.

## 2. Performance Window and Overtime
Artist performs during the window written above. If the window is not final at signing, the final timeline sets it. The fee covers the performance up to the stated end time, and never past midnight at the end of the event date. Any time after the stated end time or midnight, whichever comes first, is overtime, even on the same date. If neither this contract nor the final timeline states an end time, overtime starts at midnight. If there is more than one event date, this applies to each date separately.

Overtime is $250 per hour, billed in half-hour increments. Overtime starts only after Purchaser or Purchaser’s planner approves it. A text message is enough, for the extra time and for any different rate. Overtime is due the same night, at the end of the performance. Overtime is subject to Artist’s availability and venue rules.

If the final timeline runs past the end time written above, the extra time is overtime. Artist will let Purchaser or Purchaser’s planner know before the event, so they can approve it or shorten the timeline. Artist may choose to waive overtime. Waiving it once does not waive it for any other time.

## 3. Fee, Deposit and Payment
• Payment methods: Zelle, Venmo, Cash App, cash, ACH bank transfer, or card through the Invoice.
• Deposit: A 50% deposit secures the date. Upon receipt and clearance of the deposit, Artist confirms the booking and reserves the date. The deposit is non-refundable, except as stated in the Cancellation by Purchaser, Cancellation or Substitute by Artist, and Force Majeure sections.
• Expiration: If the deposit is not paid by the expiration date shown on the Invoice, this offer expires, Artist may release the date to another client, and neither party owes the other anything.
• Final balance: The rest of the total fee is due {{balance_due_days}} days before the event. If the event is fewer than {{balance_due_days}} days away at signing, the full fee is due at signing.
• Card fees: If Artist’s payment processor allows it, paying by credit card adds Artist’s actual processing cost, up to 3% of the payment. Artist tells Purchaser the amount before Purchaser pays. No fee is added for debit or prepaid cards, or for any other payment method.
• Late payment: Amounts unpaid after the due date accrue a late fee of {{late_fee_pct}} per month. Artist may withhold services if the balance is not paid in full before the performance window.

## 4. Travel, Lodging and Parking
Travel costs and the driving fee are as stated in the Travel/Additional Compensation section above. Purchaser provides or reimburses lodging only if that section says so. Otherwise, any lodging Artist needs is included in the fee. Purchaser makes sure Artist has vehicle access and parking near the setup area.

## 5. Bonus or Additional Events
A welcome party, after party, or any other extra event listed in this contract or the Invoice and marked complimentary is a bonus. It has no cash value, is not credited or refunded if it is cancelled or shortened, and follows these same terms. Cancelling a bonus event does not reduce the fee.

## 6. Power, Setup Area and Weather
Purchaser provides, at each setup area: (a) a level, dry space of about 6 ft by 6 ft; (b) at least two dedicated, grounded 15–20 amp circuits within 25 ft, not shared with other loads, or a quiet generator supplying at least 3,600 watts; and (c) for outdoor setups, overhead shelter and shade for Artist and equipment.

Artist will not stop the performance because of weather alone if the venue and Purchaser both agree it is safe to continue. The one exception is immediate danger to people or equipment, such as lightning, high wind, or water reaching electrical equipment. In that case Artist may pause, and will resume as soon as the danger has passed. The fee stays due if weather delays, pauses, or shortens the performance. If weather or a closure prevents the event from taking place at all, the Force Majeure section applies instead.

If Purchaser asks Artist to continue in weather that puts equipment at risk, Purchaser pays for any resulting weather damage to it.

Artist may delay, pause, or stop the performance if the power or setup area is unsafe for people or equipment. The fee stays due, and Artist will resume as soon as it is safe.

## 7. Venue Rules, Volume and Curfew
Artist follows venue sound limits and curfew. A volume limit or early end imposed by the venue or authorities is not a breach and does not reduce the fee. Purchaser agrees not to hold Artist responsible for noise violations or any other event-related violations. If a citation is issued to Artist for sound or other event-related activity, Purchaser pays all fees incurred.

## 8. Music, Requests and Licensing
• The final timeline is due {{timeline_due_days}} days before the event. Later changes are at Artist’s discretion.
• Artist follows Purchaser’s written music program and do-not-play list. Guest requests are played at Artist’s discretion.
• Music Purchaser supplies is due by {{supplied_music_due}}, must be lawfully obtained, and Artist is not responsible for poor quality or missing files.
• Purchaser or the venue is responsible for any public-performance licenses (such as ASCAP, BMI, SESAC) the location requires.
• Custom song edits and the rehearsal track are for Purchaser’s private use at this event. Artist keeps ownership.

## 9. Breaks and Vendor Meal
For events over 5 hours, Purchaser provides Artist a vendor meal and short breaks (about 5 minutes per hour). Recorded music continues during breaks.

## 10. Safety, Guest Conduct and Equipment
Artist may pause or end the performance if the setting is unsafe, if a guest harasses Artist or is too intoxicated to be safe, or if guests interfere with equipment. The fee stays due. Purchaser will have the venue or security address the issue. Weather is covered by the Power, Setup Area and Weather section instead.

Purchaser pays the repair or replacement cost of any Artist equipment damaged or stolen by Purchaser, guests, or other attendees, invited or otherwise. Payment is due within {{damage_due_days}} days of Artist’s invoice.

## 11. Cancellation by Purchaser
Purchaser must cancel in writing.
• Within {{cancel_refund_days}} days of signing this contract, if the event is still {{cancel_full_days}} or more days away when Purchaser cancels: Artist refunds all amounts paid, including the deposit, less any card processing fees Artist was charged on those payments and cannot recover.
• After that, {{cancel_full_days}} or more days before the event: Purchaser owes {{cancel_mid_pct}} of the total fee, with the deposit counted toward it.
• Fewer than {{cancel_full_days}} days before the event: Purchaser owes 100% of the total fee.
The parties agree these amounts are a reasonable estimate of Artist’s lost bookings and are not a penalty.

The {{cancel_refund_days}} days start when the first Purchaser signs. After a cancellation, any amount Purchaser still owes is due by the date the event was to take place. Artist refunds anything paid above the amount owed within {{refund_due_days}} days of the written cancellation.

## 12. Rescheduling
Purchaser may move the date once at no fee if Purchaser asks in writing at least {{cancel_full_days}} days before the event, Artist is available, and the new date is within {{reschedule_months}} months. The deposit moves with the date. Artist may agree to a later request but does not have to. Any other date change, except under the Force Majeure section, is handled as a cancellation under the Cancellation by Purchaser section.

## 13. Cancellation or Substitute by Artist
If Artist cannot perform for any reason not covered by the Force Majeure section, including illness or emergency, Artist will provide a qualified substitute DJ of equal or greater professional ability, experience, and reputation, who follows all terms of this contract and the music program. Artist will tell Purchaser as soon as possible. If no substitute performs, Artist refunds all fees paid, within {{refund_due_days}} days of the day Artist tells Purchaser that no substitute will perform, or of the event date if that comes first. That refund is Purchaser’s only remedy.

## 14. Force Majeure
Neither party is liable for failing to perform because of events beyond their control, such as government action, severe weather, wildfire or smoke, road closure, venue closure, power failure, or natural disaster. The affected party gives notice as soon as possible. The parties will move the event to a mutually agreed date within {{force_majeure_months}} months at no added fee, applying amounts paid to the new date. If no new date works, Artist refunds amounts paid less documented costs that cannot be recovered, within {{refund_due_days}} days of the day either party says in writing that no new date works. Artist illness is handled under the previous section, not this one.

## 15. Limit of Liability
Artist’s total liability under this contract is limited to the fees Purchaser has paid. Artist is not liable for lost enjoyment, indirect, or consequential damages.

## 16. Indemnification
Each party will cover the other for third-party claims caused by its own negligence. Purchaser is responsible for the conduct of its guests and invitees, and covers Artist for claims arising from that conduct.

## 17. Photo and Video
Artist may use photos and video from the event for promotion unless Purchaser opts out in writing before the event.

## 18. Governing Law and Disputes
Oregon law governs this contract. The parties will first try mediation. Any lawsuit must be filed in the courts of Multnomah County, Oregon. In any action to enforce this contract, the prevailing party recovers reasonable attorney fees and costs.

## 19. Entire Agreement and Changes
This contract, with the Invoice, is the entire agreement and replaces earlier discussions. If the two conflict, this contract controls. Except for overtime approvals, changes must be in writing and signed or confirmed by email by both parties. If any term is unenforceable, the rest stays in effect.

## 20. Electronic Signatures
The parties agree to sign and deliver this contract electronically. Electronic signatures and signed counterparts have the same effect as originals.

By signing below each party recognizes and agrees to perform all terms laid out above.`,
};
