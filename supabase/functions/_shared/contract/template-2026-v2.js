// The 2026 wedding performance contract, version 2 (Chris, 2026-12-16): v1 with
// the load-in, extra-labor and music-due terms removed, and cancellation as a
// full-refund window after signing, then a percentage, then 100%.
// A changed contract is a NEW file and version (wedding-2027-v1, …): an issued
// contract records the version it was rendered from. Never edit this text.
// Markup: "# " title, "## " heading, "• " bullet, blank line between paragraphs.
export const TEMPLATE_2026_V2 = {
  version: "wedding-2026-v2",
  terms: ["late_fee_pct", "timeline_due_days", "damage_due_days", "cancel_refund_days", "cancel_full_days",
    "cancel_mid_pct", "reschedule_months", "force_majeure_months", "artist_name"],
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
The Artist is contracted to perform entertainment services and will provide all sound equipment, equipment set up/tear down, sound check, and live DJ set for agreed upon set time. Services and equipment are as listed on Wave estimate / invoice no. {{wave_invoice_no}} (the “Wave Invoice”). Artist uses wired microphones only.

## Compensation
Total fee: {{total_fee}}

## Travel/Additional Compensation
All transportation costs including roundtrip airfare from {{travel_from}} to {{travel_to}} will be paid by Purchaser, to be paid in full within 7 days of the airfare booking. Artist will be held responsible for any transportation costs exceeding {{travel_cap}}. For events reached by driving, a $150 travel fee applies when the round trip is over one hour. Lodging (if needed): {{lodging}}

## Terms and Conditions
Plain-English terms. Each numbered section is part of the contract.

## 1. Services and Equipment
Artist provides the sound equipment, wired microphones (up to two mic locations), set up and tear down, sound check, and the live DJ set listed on the Wave Invoice. Artist does not use wireless microphones. Anything not listed on the Wave Invoice is not included unless both parties agree in writing.

## 2. Performance Window and Overtime
Artist performs during the window written above. If the window is not final at signing, the final timeline sets it. Time past the window is overtime. Overtime is $250 per hour, billed in half-hour increments, unless Artist and Purchaser agree to other terms on site. Overtime is subject to Artist’s availability and venue rules.

## 3. Fee, Deposit and Payment
• Payment methods: ACH bank transfer, Venmo, Cash App, or credit card through the Wave invoice.
• Deposit: A 50% deposit secures the date. Upon receipt and clearance of the deposit, Artist confirms the booking and reserves the date. The deposit is non-refundable, except as stated in the Cancellation by Purchaser section.
• Final balance: The remaining 50% is due 7 days before the event.
• Card fees: Card processing fees (2.9% + $0.60 for Visa, Mastercard and Discover; 3.4% + $0.60 for American Express, or Wave’s then-current rates) are not charged at checkout. Fees on any card payment, including the deposit, are added to the final balance invoice, which is due 7 days before the event.
• Late payment: Amounts unpaid after the due date accrue a late fee of {{late_fee_pct}} per month. Artist may withhold services if the balance is not paid in full before the performance window.

## 4. Travel, Lodging and Parking
Travel costs and the driving fee are as stated in the Travel section above. If an overnight stay is needed, Purchaser provides or reimburses lodging as written there. Purchaser makes sure Artist has vehicle access and parking near the setup area.

## 5. Bonus or Additional Events
A welcome party, after party, or any other extra event listed in this contract or the Wave Invoice and marked complimentary is a bonus. It has no cash value, is not credited or refunded if it is cancelled or shortened, and follows these same terms. Cancelling a bonus event does not reduce the fee.

## 6. Power, Setup Area and Weather
Purchaser provides: (a) a level, dry setup area of about 6 ft by 6 ft; (b) at least two dedicated, grounded 15–20 amp circuits within 25 ft of the setup area, not shared with other loads; and (c) for outdoor setups, overhead shelter and shade for Artist and equipment.

Artist may delay, pause, or stop the performance if weather, power, or the setup area is unsafe for people or equipment. The fee stays due. Artist will resume as soon as it is safe.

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
Artist may pause or end the performance if the setting is unsafe, if a guest harasses Artist or is too intoxicated to be safe, or if guests interfere with equipment. The fee stays due. Purchaser will have the venue or security address the issue.

Purchaser pays the repair or replacement cost of any Artist equipment damaged or stolen by Purchaser, guests, or other attendees, invited or otherwise. Payment is due within {{damage_due_days}} days of Artist’s invoice.

## 11. Cancellation by Purchaser
Purchaser must cancel in writing.
• Within {{cancel_refund_days}} days of signing this contract, if the event is {{cancel_full_days}} or more days away: Artist refunds all amounts paid, including the deposit.
• After that, {{cancel_full_days}} or more days before the event: Purchaser owes {{cancel_mid_pct}} of the total fee, with the deposit counted toward it.
• Fewer than {{cancel_full_days}} days before the event: Purchaser owes 100% of the total fee.
The parties agree these amounts are a reasonable estimate of Artist’s lost bookings and are not a penalty.

## 12. Rescheduling
Purchaser may move the date once, in writing, at no fee if Artist is available and the new date is within {{reschedule_months}} months. The deposit moves with the date. Any other date change is handled as a cancellation under the Cancellation by Purchaser section.

## 13. Cancellation or Substitute by Artist
If Artist cannot perform for any reason, including illness or emergency, Artist will provide a qualified substitute DJ of equal or greater professional ability, experience, and reputation, who follows all terms of this contract and the music program. Artist will tell Purchaser as soon as possible. If no substitute performs, Artist refunds all fees paid. That refund is Purchaser’s only remedy.

## 14. Force Majeure
Neither party is liable for failing to perform because of events beyond their control, such as government action, severe weather, wildfire or smoke, road closure, venue closure, power failure, or natural disaster. The affected party gives notice as soon as possible. The parties will move the event to a mutually agreed date within {{force_majeure_months}} months at no added fee, applying amounts paid to the new date. If no new date works, Artist refunds amounts paid less documented costs that cannot be recovered. Artist illness is handled under the previous section, not this one.

## 15. Limit of Liability
Artist’s total liability under this contract is limited to the fees Purchaser has paid. Artist is not liable for lost enjoyment, indirect, or consequential damages.

## 16. Indemnification
Each party will cover the other for third-party claims caused by its own negligence. Purchaser is responsible for the conduct of its guests and invitees, and covers Artist for claims arising from that conduct.

## 17. Photo and Video
Artist may use photos and video from the event for promotion unless Purchaser opts out in writing before the event.

## 18. Governing Law and Disputes
Oregon law governs this contract. The parties will first try mediation. Any lawsuit must be filed in the courts of Multnomah County, Oregon. In any action to enforce this contract, the prevailing party recovers reasonable attorney fees and costs.

## 19. Entire Agreement and Changes
This contract, with the Wave Invoice, is the entire agreement and replaces earlier discussions. If the two conflict, this contract controls. Changes must be in writing and signed or confirmed by email by both parties. If any term is unenforceable, the rest stays in effect.

## 20. Electronic Signatures
The parties agree to sign and deliver this contract electronically. Electronic signatures and signed counterparts have the same effect as originals.

By signing below each party recognizes and agrees to perform all terms laid out above.`,
};
