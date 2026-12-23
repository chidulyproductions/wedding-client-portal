import { assertEquals, assertRejects, assertThrows, assert } from "jsr:@std/assert@1";
import {
  contractBlocks, contractFieldDefaults, CURRENT_TEMPLATE, FIELDS, MissingFieldsError, reissueFields, renderContract, sha256Hex, TEMPLATES, TERM_FIELDS,
  termFieldsFor, termsProblem,
} from "./render.js";

const terms = {
  late_fee_pct: 1.5, load_in_hours: 2, extra_labor_rate: 75, music_due_days: 30, timeline_due_days: 14,
  damage_due_days: 30, cancel_free_days: 180, cancel_full_days: 60, cancel_mid_pct: 50,
  reschedule_months: 12, force_majeure_months: 12, artist_name: "Chris D.",
};
const fields = {
  contract_date: "December 15, 2026", artist: "Chi Duly Productions", purchaser: "Ana Example & Ben Example",
  place_1: "Test Lodge", place_2: "", place_3: "Sisters, OR", event_date: "June 5, 2027",
  performance_window: "Per final timeline", purchaser_contact: "ana@test.invalid", day_of_contact: "Pat (planner)",
  guest_count: "120", wave_invoice_no: "123456", total_fee: "$4,000.00", travel_from: "N/A", travel_to: "N/A",
  travel_cap: "N/A", lodging: "N/A", supplied_music_due: "May 1, 2027",
};
// These first tests pin the 2026 v1 wording; v2 has its own below.
const T = TEMPLATES["wedding-2026-v1"];

Deno.test("every blank is filled", () => {
  const body = renderContract(T, fields, terms);
  assert(!body.includes("{{"), "no placeholder left");
  assert(!body.includes("____"), "no underscores left");
  assert(body.includes("Ana Example & Ben Example"));
  assert(body.includes("late fee of 1.5% per month"));
  assert(body.includes("billed at $75.00"));
  assert(body.includes("• 180 or more days before the event: nothing more."));
  assert(body.includes("• 60 to 179 days before the event: 50% of the total fee"));
  assert(body.includes("• Fewer than 60 days before the event: 100% of the total fee."));
});
Deno.test("all 20 sections are there", () => {
  const body = renderContract(T, fields, terms);
  for (let n = 1; n <= 20; n++) assert(body.includes(`\n## ${n}. `), `section ${n}`);
});
Deno.test("an optional blank may be empty, and its line goes away", () => {
  const body = renderContract(T, fields, terms);
  assert(body.includes("Test Lodge\nSisters, OR"));
});
Deno.test("a missing field or term is refused with every key named", () => {
  const e = assertThrows(() => renderContract(T, { ...fields, purchaser: " ", guest_count: "" }, { ...terms, late_fee_pct: null }), MissingFieldsError);
  assertEquals(e.keys.sort(), ["guest_count", "late_fee_pct", "purchaser"]);
});
Deno.test("FIELDS and TERM_FIELDS cover every placeholder", () => {
  const keys = new Set([...FIELDS.map((f) => f.key), ...TERM_FIELDS.map((f) => f.key), "cancel_mid_to"]);
  for (const m of T.text.matchAll(/\{\{(\w+)\??\}\}/g)) assert(keys.has(m[1]), m[1]);
});
Deno.test("defaults come from the wedding and the package", () => {
  const d = contractFieldDefaults({
    wedding: { name: "Ana & Ben", wedding_date: "2027-06-05", venue: "Test Lodge", email: "ana@test.invalid" },
    chosen: { total: 4000, wave_number: "123456" },
    planner: { display_name: "Pat", email: "pat@test.invalid" },
  });
  assertEquals(d.purchaser, "Ana & Ben");
  assertEquals(d.event_date, "June 5, 2027");
  assertEquals(d.total_fee, "$4,000.00");
  assertEquals(d.wave_invoice_no, "123456");
  assertEquals(contractFieldDefaults({ chosen: { total: 1, number: "CD-570605-P", wave_number: null } }).wave_invoice_no, "CD-570605-P");
  assertEquals(d.day_of_contact, "Pat, pat@test.invalid");
  assertEquals(d.place_1, "Test Lodge");
  assertEquals(d.travel_cap, "N/A");
  assertEquals(d.performance_window, "Per final timeline");
});
Deno.test("blocks for the page", () => {
  const b = contractBlocks("# Title\n\n## 1. Heading\nFirst line\nsecond line\n\n• a bullet");
  assertEquals(b, [
    { type: "title", text: "Title" },
    { type: "h", text: "1. Heading" },
    { type: "p", text: "First line\nsecond line" },
    { type: "li", text: "a bullet" },
  ]);
});
Deno.test("sha256Hex is stable", async () => {
  assertEquals(await sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

// ── wedding-2026-v2 (Chris, 2026-12-16): load-in, extra labor and music-due terms
// removed; cancellation is a refund window after signing, then a %, then 100%.
const V2 = TEMPLATES["wedding-2026-v2"];
const termsV2 = {
  late_fee_pct: 2, timeline_due_days: 7, damage_due_days: 60, cancel_refund_days: 14, cancel_full_days: 31,
  cancel_mid_pct: 50, reschedule_months: 12, force_majeure_months: 3, artist_name: "Chris D.",
  load_in_hours: null, extra_labor_rate: null, music_due_days: null, cancel_free_days: null,
};
Deno.test("v2 fills every blank from its own terms, without the removed ones", () => {
  const body = renderContract(V2, fields, termsV2);
  assert(!body.includes("{{"), "no placeholder left");
  assert(!body.includes("load-in starting"), "no load-in term");
  assert(!body.includes("Extra labor"), "no labor rate");
  assert(!body.includes("Music selections and do-not-play list are due"), "no music deadline");
  assert(body.includes("• The final timeline is due 7 days before the event. Later changes are at Artist’s discretion."));
  assert(body.includes("• Within 14 days of signing this contract, if the event is 31 or more days away: Artist refunds all amounts paid, including the deposit."));
  assert(body.includes("• After that, 31 or more days before the event: Purchaser owes 50% of the total fee, with the deposit counted toward it."));
  assert(body.includes("• Fewer than 31 days before the event: Purchaser owes 100% of the total fee."));
  assert(body.includes("The deposit is non-refundable, except as stated in the Cancellation by Purchaser section."));
  assert(body.includes("new date is within 12 months"));
  assert(!/load-in/i.test(body), "load-in is gone everywhere");
});
Deno.test("v2 asks only for its own terms", () => {
  assertEquals(termFieldsFor(V2).map((f) => f.key), ["late_fee_pct", "timeline_due_days", "damage_due_days", "cancel_refund_days",
    "cancel_full_days", "cancel_mid_pct", "reschedule_months", "force_majeure_months", "artist_name"]);
  const e = assertThrows(() => renderContract(V2, fields, { ...termsV2, cancel_refund_days: null }), MissingFieldsError);
  assertEquals(e.keys, ["cancel_refund_days"]);
});
Deno.test("v1 still asks for all twelve of its terms", () => {
  assertEquals(termFieldsFor(T).length, 12);
});
Deno.test("every template's placeholders are covered", () => {
  for (const tpl of Object.values(TEMPLATES)) {
    const keys = new Set([...FIELDS.map((f) => f.key), ...termFieldsFor(tpl).map((f) => f.key), "cancel_mid_to"]);
    for (const m of tpl.text.matchAll(/\{\{(\w+)\??\}\}/g)) assert(keys.has(m[1]), `${tpl.version}: ${m[1]}`);
  }
});
Deno.test("termsProblem explains a bad entry in plain words", () => {
  assertEquals(termsProblem(V2, termsV2), null);
  assert(termsProblem(V2, { ...termsV2, cancel_mid_pct: 150 })?.includes("between 0 and 100"));
  assert(termsProblem(V2, { ...termsV2, cancel_refund_days: 0 })?.includes("more than 0"));
  assert(termsProblem(V2, { ...termsV2, timeline_due_days: 2.5 })?.includes("whole number"));
  assert(termsProblem(V2, { ...termsV2, late_fee_pct: "" })?.includes("Fill in"));
  assert(termsProblem(V2, { ...termsV2, artist_name: "x".repeat(121) })?.includes("2 to 120"));
  // v1's rule that produced the raw database error Chris saw.
  const v1Terms = { ...terms, cancel_free_days: 30, cancel_full_days: 31 };
  assert(termsProblem(T, v1Terms)?.includes("smaller"));
});

// ── wedding-2026-v3 (Chris, 2026-12-22): docs/designs/contract-v3-review.md.
const V3 = TEMPLATES["wedding-2026-v3"];
const termsV3 = {
  late_fee_pct: 2, timeline_due_days: 30, damage_due_days: 60, cancel_refund_days: 7, cancel_full_days: 90, cancel_mid_pct: 50,
  balance_due_days: 30, refund_due_days: 60, reschedule_months: 12, force_majeure_months: 12, artist_name: "Chris D.",
};
Deno.test("v3 is the current template, and v1 and v2 are untouched", async () => {
  assertEquals(CURRENT_TEMPLATE, "wedding-2026-v3");
  // Issued contracts name the version they came from, so old text never changes.
  assertEquals(await sha256Hex(T.text), "0a64ec56b213d8dbb552ef14134952ad3267d81ab9b67afbea1fa2eb91130554");
  assertEquals(await sha256Hex(V2.text), "a646e112ddd4df0476333037dff0b19ae4442c4549d69c4a6a1b16faa1fcd69a");
});
Deno.test("v3 asks only for its own terms", () => {
  assertEquals(termFieldsFor(V3).map((f) => f.key), ["late_fee_pct", "timeline_due_days", "damage_due_days", "balance_due_days",
    "cancel_refund_days", "cancel_full_days", "cancel_mid_pct", "refund_due_days", "reschedule_months", "force_majeure_months", "artist_name"]);
  const e = assertThrows(() => renderContract(V3, fields, termsV2), MissingFieldsError);
  assertEquals(e.keys, ["balance_due_days", "refund_due_days"]);
  assertEquals(e.message, "Fill in: Balance due (days before the event), Refunds paid within (days)");
});
Deno.test("v3 says what was agreed", () => {
  const body = renderContract(V3, fields, termsV3);
  assert(!body.includes("{{"), "no placeholder left");
  for (let n = 1; n <= 20; n++) assert(body.includes(`\n## ${n}. `), `section ${n}`);
  for (const line of [
    "are as listed on Artist’s estimate or invoice no. 123456 (the “Invoice”).",
    "Artist may substitute equipment of equal or better quality for any model named on the Invoice.",
    "never past midnight at the end of the event date",
    "If the final timeline runs past the end time written above, the extra time is overtime.",
    "Overtime starts only after Purchaser or Purchaser’s planner approves it. A text message is enough",
    "Overtime is due the same night, at the end of the performance.",
    "• Payment methods: Zelle, Venmo, Cash App, cash, ACH bank transfer, or card through the Invoice.",
    "• Expiration: If the deposit is not paid by the expiration date shown on the Invoice, this offer expires,",
    "• Final balance: The rest of the total fee is due 30 days before the event. If the event is fewer than 30 days away at signing, the full fee is due at signing.",
    "No fee is added for debit or prepaid cards, or for any other payment method.",
    "Purchaser provides or reimburses lodging only if that section says so. Otherwise, any lodging Artist needs is included in the fee.",
    "or a quiet generator supplying at least 3,600 watts",
    "Artist will not stop the performance because of weather alone if the venue and Purchaser both agree it is safe to continue.",
    "Purchaser pays for any resulting weather damage to it.",
    "Artist may delay, pause, or stop the performance if the power or setup area is unsafe for people or equipment.",
    "Weather is covered by the Power, Setup Area and Weather section instead.",
    "• Within 7 days of signing this contract, if the event is still 90 or more days away when Purchaser cancels: Artist refunds all amounts paid, including the deposit, less any card processing fees Artist was charged on those payments and cannot recover.",
    "• After that, 90 or more days before the event: Purchaser owes 50% of the total fee, with the deposit counted toward it.",
    "• Fewer than 90 days before the event: Purchaser owes 100% of the total fee.",
    "The 7 days start when the first Purchaser signs. After a cancellation, any amount Purchaser still owes is due by the date the event was to take place. Artist refunds anything paid above the amount owed within 60 days of the written cancellation.",
    "Purchaser may move the date once at no fee if Purchaser asks in writing at least 90 days before the event, Artist is available, and the new date is within 12 months.",
    "within 60 days of the day Artist tells Purchaser that no substitute will perform, or of the event date if that comes first",
    "within 60 days of the day either party says in writing that no new date works",
    "within 12 months at no added fee",
    // Clauses that must not contradict each other.
    "Any time after the stated end time or midnight, whichever comes first, is overtime",
    "If neither this contract nor the final timeline states an end time, overtime starts at midnight.",
    "except as stated in the Cancellation by Purchaser, Cancellation or Substitute by Artist, and Force Majeure sections.",
    "for any reason not covered by the Force Majeure section, including illness",
    "Any other date change, except under the Force Majeure section, is handled as a cancellation",
    "Except for overtime approvals, changes must be in writing",
    "This contract, with the Invoice, is the entire agreement",
  ]) assert(body.includes(line), line);
  // Chris is leaving Wave, and the card-fee and on-site-terms lines are gone.
  for (const gone of [/wave/i, /2\.9%/, /other terms on site/]) assert(!gone.test(body), String(gone));
});
Deno.test("v3 leaves the airfare paragraph out when there is no flight", () => {
  const body = renderContract(V3, fields, termsV3);
  assert(!body.includes("airfare"), "no airfare");
  assert(body.includes("a $150 travel fee applies when the round trip is over one hour. Lodging (if needed): N/A"));
  const flown = renderContract(V3, { ...fields, travel_from: "PDX", travel_to: "BZN", travel_cap: "$600" }, termsV3);
  assert(flown.includes("roundtrip airfare from PDX to BZN will be paid by Purchaser"));
  assert(flown.includes("exceeding $600."));
  // Blank counts as none, but half an itinerary is refused.
  assert(!renderContract(V3, { ...fields, travel_from: "", travel_to: " ", travel_cap: "n/a" }, termsV3).includes("airfare"));
  const e = assertThrows(() => renderContract(V3, { ...fields, travel_from: "PDX" }, termsV3), MissingFieldsError);
  assertEquals(e.keys, ["travel_to", "travel_cap"]);
});
Deno.test("v3 shows what was already paid, only when something was", () => {
  assert(!renderContract(V3, fields, termsV3).includes("Paid to date"));
  const paid = renderContract(V3, { ...fields, paid_to_date: "$4,000.00, received December 10, 2026", balance_due: "$0.00" }, termsV3);
  assert(paid.includes("Total fee: $4,000.00\nPaid to date: $4,000.00, received December 10, 2026. Balance due: $0.00."));
  const e = assertThrows(() => renderContract(V3, { ...fields, paid_to_date: "$1.00" }, termsV3), MissingFieldsError);
  assertEquals(e.keys, ["balance_due"]);
});
Deno.test("v1 and v2 still require the airfare fields", () => {
  const e = assertThrows(() => renderContract(V2, { ...fields, travel_from: "" }, termsV2), MissingFieldsError);
  assertEquals(e.keys, ["travel_from"]);
});
Deno.test("the new terms are checked in plain words", () => {
  assertEquals(termsProblem(V3, termsV3), null);
  assert(termsProblem(V3, { ...termsV3, balance_due_days: 0 })?.includes("more than 0"));
  assert(termsProblem(V3, { ...termsV3, refund_due_days: "" })?.includes("Fill in"));
});
Deno.test("balance days stop at a year, like the database", () => {
  assert(termsProblem(V3, { ...termsV3, balance_due_days: 366 })?.includes("365 or fewer"));
});
Deno.test("a reissue takes today's fee and payments, and keeps what Chris typed", () => {
  const saved = { place_1: "The Barn", total_fee: "$1.00", wave_invoice_no: "1", paid_to_date: "typed", balance_due: "typed too" };
  assertEquals(reissueFields(saved, { place_1: "", total_fee: "$2.00", wave_invoice_no: "2", paid_to_date: "$1.00, received", balance_due: "$1.00" }),
    { place_1: "The Barn", total_fee: "$2.00", wave_invoice_no: "2", paid_to_date: "$1.00, received", balance_due: "$1.00" });
  assertEquals(reissueFields(saved, { total_fee: "", wave_invoice_no: "", paid_to_date: "", balance_due: "" }), saved);
  assertEquals(reissueFields(null, { place_1: "x" }), { place_1: "x" });
  assertEquals(reissueFields({}, { place_1: "x" }), { place_1: "x" });
});
