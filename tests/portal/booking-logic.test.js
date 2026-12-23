import { assertEquals } from "jsr:@std/assert@1";
import {
  addonStatusLine, bookingCardLine, bookingPhase, bookingSteps, canSignContract, depositAllPaid, depositPaid, depositWaitsForContract, pacificDay, waysToPayState,
} from "../../assets/portal/booking-logic.js";

const today = new Date("2026-12-20T12:00:00");
const dep = (paid) => ({ kind: "deposit", label: "Deposit", amount: 1000, due_date: "2027-01-10", paid_on: paid ? "2026-12-01" : null, sort: 1 });
const bal = (paid) => ({ kind: "balance", label: "Balance", amount: null, due_date: "2027-06-01", paid_on: paid ? "2027-05-20" : null, sort: 2 });
const est = [{ id: "e1", label: "Basic", total: 2000 }, { id: "e2", label: "Pro", total: 4000 }];
const issued = { status: "issued", signers: [] };
const signed = { status: "signed", signers: [{ name: "Ana" }] };

Deno.test("depositPaid: the deposit line decides", () => {
  assertEquals(depositPaid([dep(false), bal(false)]), false);
  assertEquals(depositPaid([dep(true), bal(false)]), true);
});
Deno.test("depositPaid: no deposit line, a paid balance counts", () => {
  assertEquals(depositPaid([bal(true)]), true);
  assertEquals(depositPaid([bal(false)]), false);
  assertEquals(depositPaid([]), false);
  assertEquals(depositPaid(null), false);
});
Deno.test("bookingPhase follows the deposit", () => {
  assertEquals(bookingPhase([dep(false)]), "estimate");
  assertEquals(bookingPhase([dep(true)]), "invoice");
});
Deno.test("depositWaitsForContract only while issued and unsigned", () => {
  assertEquals(depositWaitsForContract(null), false);
  assertEquals(depositWaitsForContract(issued), true);
  assertEquals(depositWaitsForContract(signed), false);
});
Deno.test("card: quoted with no pick compares packages", () => {
  assertEquals(bookingCardLine({ stage: "quoted", estimates: est, chosenId: null, payments: [], contract: null, today }), "2 packages to compare");
});
Deno.test("card: contract waiting comes first", () => {
  assertEquals(bookingCardLine({ stage: "booked", estimates: est, chosenId: "e2", payments: [dep(false), bal(false)], contract: issued, today }), "Next: sign your contract");
  assertEquals(bookingCardLine({ stage: "booked", estimates: est, chosenId: "e2", payments: [dep(true), bal(false)], contract: issued, today }), "Next: sign your contract");
});
Deno.test("card: signed, deposit unpaid", () => {
  assertEquals(bookingCardLine({ stage: "booked", estimates: est, chosenId: "e2", payments: [dep(false), bal(false)], contract: signed, today }),
    "Next: pay your deposit ($1,000.00, due Jan 10, 2027)");
});
Deno.test("card: deposit paid, balance due", () => {
  assertEquals(bookingCardLine({ stage: "booked", estimates: est, chosenId: "e2", payments: [dep(true), bal(false)], contract: signed, today }),
    "Balance $3,000.00 due Jun 1, 2027");
});
Deno.test("card: all paid", () => {
  assertEquals(bookingCardLine({ stage: "booked", estimates: est, chosenId: "e2", payments: [dep(true), bal(true)], contract: signed, today }), "All paid · Contract signed");
  assertEquals(bookingCardLine({ stage: "booked", estimates: est, chosenId: "e2", payments: [dep(true), bal(true)], contract: null, today }), "All paid");
});
Deno.test("card: nothing to show", () => {
  assertEquals(bookingCardLine({ stage: "booked", estimates: [], chosenId: null, payments: [], contract: null, today }), null);
});
Deno.test("addonStatusLine", () => {
  assertEquals(addonStatusLine(null, today), "");
  assertEquals(addonStatusLine({ updated_at: "2026-12-02T18:00:00Z", updated_by: "Ana", handled_at: null }, today), "Last updated Dec 2 by Ana");
  assertEquals(addonStatusLine({ updated_at: "2026-12-02T18:00:00Z", updated_by: "Ana", handled_at: "2026-12-03T18:00:00Z" }, today),
    "Last updated Dec 2 by Ana · Chris has seen this");
  assertEquals(addonStatusLine({ updated_at: "2026-12-04T18:00:00Z", updated_by: null, handled_at: "2026-12-03T18:00:00Z" }, today), "Last updated Dec 4");
  // Regression: an evening note in Portland is already tomorrow in UTC.
  assertEquals(addonStatusLine({ updated_at: "2026-12-03T02:30:00Z", updated_by: null, handled_at: null }, today), "Last updated Dec 2");
});

// Regressions from the adversarial review (2026-12-16).
Deno.test("card: a quoted couple with no pick compares packages before the deposit", () => {
  assertEquals(bookingCardLine({ stage: "quoted", estimates: est, chosenId: null, payments: [dep(false), bal(false)], contract: null, today }),
    "2 packages to compare");
});
Deno.test("card: an undated unpaid balance still shows, with or without an amount", () => {
  const undated = { ...bal(false), due_date: null, amount: 500 };
  assertEquals(bookingCardLine({ stage: "booked", estimates: est, chosenId: "e2", payments: [dep(true), undated], contract: signed, today }),
    "Balance $500.00 to pay");
  assertEquals(bookingCardLine({ stage: "booked", estimates: [], chosenId: null, payments: [dep(true), bal(false)], contract: signed, today }),
    "Balance due Jun 1, 2027");
});
Deno.test("pacificDay gives the Portland calendar day", () => {
  assertEquals(pacificDay("2026-12-03T02:30:00Z"), "2026-12-02");
});

Deno.test("canSignContract: the couple signs, a planner reads", () => {
  assertEquals(canSignContract("couple"), true);
  assertEquals(canSignContract(undefined), true, "no role means couple (preview rows)");
  assertEquals(canSignContract("planner"), false);
  assertEquals(canSignContract("vendor"), false, "an unknown role never signs");
});

Deno.test("bookingCardLine: a planner is told the couple signs", () => {
  const issued = { status: "issued" };
  const est = [{ id: "e1", label: "Pro", total: 3000 }];
  assertEquals(bookingCardLine({ stage: "booked", estimates: est, chosenId: "e1", payments: [dep(false)], contract: issued, today, role: "planner" }),
    "Next: the couple signs the contract");
  assertEquals(bookingCardLine({ stage: "booked", estimates: est, chosenId: "e1", payments: [dep(false)], contract: issued, today, role: "couple" }),
    "Next: sign your contract");
});

// ── Next steps and ways to pay (docs/designs/next-steps-and-ways-to-pay.md) ──
const quote = { id: "e2", label: "Pro", total: 4000, deposit: 1000, number: "CD-570605-P", kind: "estimate" };
const invoice = { ...quote, kind: "invoice" };
const signedOn = { status: "signed", signed_at: "2026-12-19T20:00:00Z" };
const steps = (o) => bookingSteps({ stage: "quoted", estimates: [quote], chosenId: "e2", payments: [], contract: null, today, ...o });
const brief = (r) => r && r.steps.map((s) => `${s.state}: ${s.title}${s.detail ? ` (${s.detail})` : ""}`);

Deno.test("steps: nothing picked yet", () => {
  assertEquals(brief(steps({ chosenId: null })), ["now: Choose your package (Compare the packages below.)", "later: Sign your contract", "later: Pay your deposit"]);
});
Deno.test("steps: picked, and the contract isn't there yet", () => {
  assertEquals(brief(steps({})), ["done: Choose your package (Pro)", "now: Sign your contract (Chris is getting it ready. It will show up on this page.)", "later: Pay your deposit"]);
});
Deno.test("steps: a contract to sign, for the couple and for their planner", () => {
  const at = { estimates: [invoice], payments: [dep(false), bal(false)], contract: issued };
  assertEquals(brief(steps(at))[1], "now: Sign your contract (Read and sign it below.)");
  assertEquals(brief(steps({ ...at, role: "planner" }))[1], "now: The couple signs the contract (You can read it below.)");
});
Deno.test("steps: signed, so the deposit is next, with its amount and day", () => {
  assertEquals(brief(steps({ estimates: [invoice], payments: [dep(false), bal(false)], contract: signedOn })),
    ["done: Choose your package (Pro)", "done: Sign your contract (Signed Dec 19)", "now: Pay your deposit ($1,000.00 by Jan 10, 2027)"]);
  assertEquals(brief(steps({ contract: signedOn }))[2], "now: Pay your deposit (Chris is getting your invoice ready. It will show up on this page.)", "signed before it is an invoice");
});
Deno.test("steps: a split deposit asks for the first half; no deposit asks for it all", () => {
  const half = (due_date, paid_on = null) => ({ kind: "deposit", label: "Deposit", amount: 500, due_date, paid_on, sort: 1 });
  assertEquals(brief(steps({ estimates: [invoice], payments: [half("2027-01-20"), half("2027-01-05"), bal(false)], contract: signedOn }))[2], "now: Pay your deposit ($500.00 by Jan 5, 2027)");
  assertEquals(brief(steps({ estimates: [{ ...invoice, deposit: 0 }], payments: [bal(false)], contract: signedOn }))[2], "now: Pay in full ($4,000.00 by Jun 1, 2027)");
});
Deno.test("steps: gone once the deposit is paid, unless a portal contract still needs signing", () => {
  const paid = { estimates: [invoice], payments: [dep(true), bal(false)] };
  assertEquals(steps({ ...paid, contract: signedOn }), null);
  assertEquals(steps({ ...paid, contract: null }), null);
  assertEquals(brief(steps({ ...paid, contract: issued })), ["done: Choose your package (Pro)", "now: Sign your contract (Read and sign it below.)", "done: Pay your deposit (Paid)"]);
  assertEquals(steps({ stage: "booked", estimates: est, payments: [dep(true), bal(false)], contract: issued }), null, "a Wave wedding's page doesn't change");
});
Deno.test("steps: left out with no packages, booked without a pick, or a Wave deposit with no portal contract", () => {
  assertEquals(steps({ estimates: [] }), null);
  assertEquals(steps({ stage: "booked", chosenId: null }), null);
  assertEquals(steps({ estimates: est, payments: [{ ...dep(false), wave_url: "https://link.example/1" }] }), null);
});
Deno.test("steps: a past offer says so on the step they're at; the last day is still good", () => {
  const at = { estimates: [invoice], payments: [dep(false), bal(false)], contract: signedOn };
  assertEquals(brief(steps({ ...at, ends: "2026-12-19" }))[2], "now: Pay your deposit (This offer expired Dec 19. Check with Chris before going ahead.)");
  assertEquals(steps({ ...at, ends: "2026-12-20" }).expired, false);
  assertEquals(brief(steps({ ...at, contract: issued, ends: "2026-12-19" }))[1], "now: Sign your contract (This offer expired Dec 19. Check with Chris before going ahead.)");
});
Deno.test("waysToPayState: after signing, while money is owed on a portal invoice", () => {
  const at = { chosen: invoice, payments: [dep(false), bal(false)], contract: signedOn, today };
  assertEquals(waysToPayState(at), "show");
  assertEquals(waysToPayState({ ...at, contract: issued }), "contract");
  assertEquals(waysToPayState({ ...at, contract: null }), "contract");
  assertEquals(waysToPayState({ ...at, ends: "2026-12-19" }), "", "not on an expired offer");
  assertEquals(waysToPayState({ ...at, payments: [dep(true), bal(false)] }), "show", "then for the balance");
  assertEquals(waysToPayState({ ...at, payments: [dep(true), bal(false)], contract: null }), "show");
  assertEquals(waysToPayState({ ...at, payments: [dep(true), bal(false)], contract: issued }), "contract");
  assertEquals(waysToPayState({ ...at, payments: [dep(true), bal(true)] }), "", "all paid");
  assertEquals(waysToPayState({ ...at, chosen: est[1] }), "", "a Wave invoice is paid on Wave");
  assertEquals(waysToPayState({ ...at, chosen: quote }), "", "an estimate isn't a bill");
});
Deno.test("card: agrees with the steps", () => {
  const line = (o) => bookingCardLine({ stage: "quoted", estimates: [quote], chosenId: "e2", payments: [], contract: null, today, ...o });
  assertEquals(line({}), "Chris is getting your contract ready");
  assertEquals(line({ estimates: [invoice], payments: [dep(false), bal(false)] }), "Chris is getting your contract ready");
  assertEquals(line({ contract: signedOn }), "Chris is getting your invoice ready");
  assertEquals(line({ estimates: [invoice], payments: [dep(false), bal(false)], contract: signedOn, ends: "2026-12-19" }), "Offer expired Dec 19. Check with Chris.");
  assertEquals(line({ estimates: est, payments: [{ ...dep(false), wave_url: "https://link.example/1" }] }), "Next: pay your deposit ($1,000.00, due Jan 10, 2027)", "a Wave deposit reads as before");
  assertEquals(line({ estimates: [{ ...invoice, deposit: 0 }], payments: [bal(false)], contract: signedOn }), "Next: pay in full ($4,000.00, due Jun 1, 2027)", "no deposit");
  assertEquals(line({ estimates: [invoice], payments: [bal(false)], contract: signedOn }), "Next: pay in full ($4,000.00, due Jun 1, 2027)", "Chris deleted the deposit line");
});
Deno.test("a split deposit is only settled when every part is in", () => {
  const half = (due_date, paid_on = null) => ({ kind: "deposit", label: "Deposit", amount: 500, due_date, paid_on, sort: 1 });
  const part = [half("2027-01-05", "2026-12-20"), half("2027-01-20"), bal(false)];
  const all = [half("2027-01-05", "2026-12-20"), half("2027-01-20", "2026-12-20"), bal(false)];
  assertEquals([depositAllPaid(part), depositAllPaid(all), depositAllPaid([bal(true)]), depositAllPaid([])], [false, true, false, false]);
  const at = { estimates: [invoice], contract: signedOn };
  assertEquals(brief(steps({ ...at, payments: part }))[2], "now: Pay your deposit ($500.00 by Jan 20, 2027)");
  assertEquals(steps({ ...at, payments: all }), null);
  assertEquals(waysToPayState({ chosen: invoice, payments: part, contract: null, today }), "contract");
  assertEquals(steps({ estimates: est, payments: part, contract: signedOn }), null, "a Wave wedding's page doesn't change");
});
Deno.test("a Wave link on a portal invoice's line keeps the steps and the same contract and expiry rules", () => {
  const linked = [{ ...dep(false), wave_url: "https://link.example/1" }, bal(false)];
  assertEquals(steps({ estimates: [invoice], payments: linked }).now, "sign");
  const only = { chosen: { ...invoice, total: 1000 }, payments: linked, contract: signedOn, today };
  assertEquals(waysToPayState(only), "show");
  assertEquals(waysToPayState({ ...only, ends: "2026-12-19" }), "");
});
Deno.test("the card and the steps agree when a contract is issued before a pick", () => {
  assertEquals(bookingCardLine({ stage: "quoted", estimates: [quote], chosenId: null, payments: [], contract: issued, today }), "1 package to look at");
});
Deno.test("steps: a locked wedding isn't told to sign", () => {
  const at = { estimates: [invoice], payments: [dep(false), bal(false)], contract: issued, locked: true };
  assertEquals(brief(steps(at))[1], "now: Sign your contract (Your booking is locked. Ask Chris before signing.)");
  assertEquals(brief(steps({ ...at, role: "planner" }))[1], "now: The couple signs the contract (You can read it below.)");
});
// The pages work out `ends` themselves; without it an expired offer would show payment details again.
Deno.test("both pages pass the offer's last day along", async () => {
  const page = await Deno.readTextFile(new URL("../../booking.html", import.meta.url));
  for (const call of ["bookingSteps({", "waysToPayState({"]) assertEquals(/\bends\b/.test(page.split(call)[1]?.split("})")[0] ?? ""), true, call);
  const home = await Deno.readTextFile(new URL("../../home.html", import.meta.url));
  assertEquals(/ends: offerEnds\(/.test(home), true);
});
