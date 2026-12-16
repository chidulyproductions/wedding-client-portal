import { assertEquals } from "jsr:@std/assert@1";
import {
  addonStatusLine, bookingCardLine, bookingPhase, depositPaid, depositWaitsForContract,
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
