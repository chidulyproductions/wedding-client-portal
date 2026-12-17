import { assertEquals, assertRejects, assertThrows, assert } from "jsr:@std/assert@1";
import {
  contractBlocks, contractFieldDefaults, CURRENT_TEMPLATE, FIELDS, MissingFieldsError, renderContract, sha256Hex, TEMPLATES, TERM_FIELDS,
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
Deno.test("v2 is the current template", () => {
  assertEquals(CURRENT_TEMPLATE, "wedding-2026-v2");
});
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
