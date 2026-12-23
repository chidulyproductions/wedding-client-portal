import { assertEquals } from "jsr:@std/assert@1";
import {
  balanceAmount, formatUSD, hasPartialPayment, lineAmount, markPaidChanges, moneyCardLine as cardLine, nextDue, orderLines,
  packageLine, paidToDate, paymentPayload, recordGaps, recordLine, safeHttpsUrl, shortDate,
  paidWithoutAmount, recordSources,
} from "../../assets/portal/money-logic.js";

const lines = [
  { id: "d", kind: "deposit", label: "Deposit", amount: 2500, due_date: "2027-01-10", paid_on: "2026-12-20", sort: 1 },
  { id: "x", kind: "extra", label: "Uplights", amount: 200, due_date: "2027-03-01", paid_on: null, sort: 2 },
  { id: "b", kind: "balance", label: "Balance", amount: null, due_date: "2027-09-28", paid_on: null, sort: 3 },
];

Deno.test("formatUSD", () => {
  assertEquals(formatUSD(1260.5), "$1,260.50");
  assertEquals(formatUSD("2500"), "$2,500.00");
  assertEquals(formatUSD(null), "");
});

Deno.test("shortDate: the year shows only when it isn't this year", () => {
  const today = new Date("2027-06-01T12:00:00");
  assertEquals(shortDate("2027-01-10", today), "Jan 10");
  // A 2026 deposit next to a 2027 balance must not read as the later payment.
  assertEquals(shortDate("2026-04-27", today), "Apr 27, 2026");
});

Deno.test("packageLine doesn't repeat a label that already says 'Your package'", () => {
  assertEquals(packageLine({ label: "Pro", total: 5650 }), "Your package: Pro, $5,650.00");
  assertEquals(packageLine({ label: "Your package", total: 5000 }), "Your package: $5,000.00");
  assertEquals(packageLine(null), "You haven't chosen a package yet.");
});

Deno.test("balance: package total minus deposits, paid or not; extras are their own charges", () => {
  assertEquals(balanceAmount(lines, 5000), 2500);
  const unpaid = lines.map((l) => ({ ...l, paid_on: null }));
  assertEquals(balanceAmount(unpaid, 5000), 2500); // never $7,500 owed on a $5,000 package
  // the lines always add up to what is owed: total + extras
  const sum = lines.reduce((s, l) => s + lineAmount(l, lines, 5000), 0);
  assertEquals(sum, 5200);
});

Deno.test("balance never shows below zero", () => {
  const big = [{ kind: "deposit", amount: 6000, paid_on: "2027-01-01" }, { kind: "balance", amount: null }];
  assertEquals(balanceAmount(big, 5000), 0);
});

Deno.test("balance: override wins, no package and no override is null", () => {
  const over = lines.map((l) => l.kind === "balance" ? { ...l, amount: 1999 } : l);
  assertEquals(balanceAmount(over, 5000), 1999);
  assertEquals(balanceAmount(lines, null), null);
});

Deno.test("lineAmount uses the balance rule only for balance lines", () => {
  assertEquals(lineAmount(lines[0], lines, 5000), 2500);
  assertEquals(lineAmount(lines[2], lines, 5000), 2500);
});

Deno.test("orderLines: by due date, the balance always last", () => {
  const shuffled = [lines[2], lines[0], lines[1]];
  assertEquals(orderLines(shuffled).map((l) => l.id), ["d", "x", "b"]);
  // an extra added after the balance, due before it, still comes before it
  const late = [lines[0], { ...lines[2], sort: 2 }, { ...lines[1], sort: 3 }];
  assertEquals(orderLines(late).map((l) => l.id), ["d", "x", "b"]);
  // undated lines after dated ones, then by sort
  const undated = [{ id: "u", kind: "extra", due_date: null, sort: 0 }, lines[0]];
  assertEquals(orderLines(undated).map((l) => l.id), ["d", "u"]);
});

Deno.test("nextDue is the earliest unpaid line with a date", () => {
  assertEquals(nextDue(lines, 5000), { label: "Uplights", amount: 200, due_date: "2027-03-01" });
  const allPaid = lines.map((l) => ({ ...l, paid_on: "2027-01-01" }));
  assertEquals(nextDue(allPaid, 5000), null);
});

Deno.test("moneyCardLine", () => {
  const today = new Date("2027-06-01T12:00:00"); // the dates below are this year
  const moneyCardLine = (l, t) => cardLine(l, t, today);
  assertEquals(moneyCardLine([], 5000), null);
  assertEquals(moneyCardLine(lines, 5000), "Uplights $200.00 due Mar 1");
  assertEquals(moneyCardLine(lines.map((l) => ({ ...l, paid_on: "2027-01-01" })), 5000), "Everything's paid");
  // a paid deposit with no balance line yet is not "everything"
  assertEquals(moneyCardLine([lines[0]], 5000), "Deposit paid");
  const noDates = [{ kind: "extra", label: "Tip", amount: 50, due_date: null, paid_on: null, sort: 0 }];
  assertEquals(moneyCardLine(noDates, 5000), null);
  const balanceUnknown = [{ kind: "balance", label: "Balance", amount: null, due_date: "2027-09-28", paid_on: null, sort: 0 }];
  assertEquals(moneyCardLine(balanceUnknown, null), "Balance due Sep 28");
});

Deno.test("safeHttpsUrl", () => {
  assertEquals(safeHttpsUrl("https://link.waveapps.com/abc"), "https://link.waveapps.com/abc");
  assertEquals(safeHttpsUrl("javascript:alert(1)"), null);
  assertEquals(safeHttpsUrl("http://example.com"), null);
  assertEquals(safeHttpsUrl(""), null);
});

Deno.test("paymentPayload", () => {
  assertEquals(paymentPayload({ kind: "deposit", label: " Deposit ", amount: "1260.50", due: "2027-01-10", wave: "", paid: "", note: "" }),
    { ok: true, row: { kind: "deposit", label: "Deposit", amount: 1260.5, due_date: "2027-01-10", wave_url: null, paid_on: null, note: null } });
  assertEquals(paymentPayload({ kind: "balance", label: "Balance", amount: "", due: "", wave: "", paid: "", note: "" }).row.amount, null);
  assertEquals(paymentPayload({ kind: "deposit", label: "Deposit", amount: "", due: "", wave: "", paid: "", note: "" }).ok, false);
  assertEquals(paymentPayload({ kind: "extra", label: "", amount: "5", due: "", wave: "", paid: "", note: "" }).ok, false);
  assertEquals(paymentPayload({ kind: "extra", label: "x", amount: "5", due: "", wave: "http://x", paid: "", note: "" }).ok, false);
  assertEquals(paymentPayload({ kind: "extra", label: "x", amount: "-5", due: "", wave: "", paid: "", note: "" }).ok, false);
});

Deno.test("marking a blank balance paid freezes the amount it showed", () => {
  assertEquals(markPaidChanges(lines[2], lines, 5000, "2027-09-20"), { paid_on: "2027-09-20", amount: 2500 });
  assertEquals(markPaidChanges(lines[0], lines, 5000, "2027-01-02"), { paid_on: "2027-01-02" });
  // no package chosen: nothing to freeze, so the amount stays blank
  assertEquals(markPaidChanges(lines[2], lines, null, "2027-09-20"), { paid_on: "2027-09-20" });
});

Deno.test("paidToDate: what a contract says was already paid", () => {
  assertEquals(paidToDate(lines, 5000), { paid_to_date: "$2,500.00, received December 20, 2026", balance_due: "$2,500.00" });
  const full = [{ kind: "balance", label: "Paid in full", amount: 5000, paid_on: "2026-12-10" }];
  assertEquals(paidToDate(full, 5000), { paid_to_date: "$5,000.00, received December 10, 2026", balance_due: "$0.00" });
  // Several payments are listed oldest first; a paid extra isn't part of the contract's fee.
  const two = [{ ...lines[0] }, { ...lines[1], paid_on: "2027-03-01" }, { kind: "deposit", amount: 500, paid_on: "2026-11-01" }];
  assertEquals(paidToDate(two, 5000), {
    paid_to_date: "$500.00, received November 1, 2026; $2,500.00, received December 20, 2026", balance_due: "$2,000.00" });
});
Deno.test("paidToDate is empty when nothing is paid or no package is picked", () => {
  const none = { paid_to_date: "", balance_due: "" };
  assertEquals(paidToDate(lines.map((l) => ({ ...l, paid_on: null })), 5000), none);
  assertEquals(paidToDate([], 5000), none);
  assertEquals(paidToDate(lines, null), none);
});
Deno.test("a part payment leaves the paid line for Chris to type, never a wrong balance", () => {
  const part = [lines[0], { ...lines[2], note: "$1,000.00 paid so far" }];
  assertEquals(hasPartialPayment(part), true);
  assertEquals(paidToDate(part, 5000), { paid_to_date: "", balance_due: "" });
  assertEquals(hasPartialPayment(lines), false);
  assertEquals(hasPartialPayment([{ ...lines[0], note: "$1,000.00 paid so far" }]), false); // paid since
});

// ── Payment records (admin only) ──
const waveLine = (over) => ({ id: "w", kind: "deposit", label: "Deposit", amount: 1000, paid_on: "2027-01-01", wave_id: "inv-1#deposit", ...over });
const waveRec = (over) => ({ source: "wave", source_doc: "inv-1", amount: 1000, received_on: "2027-01-01", note: "card", voided_at: null, ...over });

Deno.test("recordGaps: a Wave line marked paid here but missing in Wave", () => {
  assertEquals(recordGaps([waveLine()], [], 3000), [{ doc: "inv-1", marked: 1000, recorded: 0 }]);
  assertEquals(recordGaps([waveLine()], [waveRec()], 3000), []);
  assertEquals(recordGaps([waveLine()], [waveRec({ voided_at: "2027-02-01T00:00:00Z" })], 3000), [{ doc: "inv-1", marked: 1000, recorded: 0 }]);
});

Deno.test("recordGaps: adds up all of an invoice's lines and payments; a refund is not a missing payment", () => {
  const both = [waveLine(), waveLine({ id: "b", kind: "balance", amount: 2000, wave_id: "inv-1#balance" })];
  assertEquals(recordGaps(both, [waveRec({ amount: "3000.00" })], 3000), []);
  assertEquals(recordGaps(both, [waveRec({ amount: 3000 }), waveRec({ amount: -300 })], 3000), []);
});

Deno.test("recordGaps: a part payment, a typed line, and another invoice's money are not gaps", () => {
  assertEquals(recordGaps([waveLine({ paid_on: null })], [waveRec({ amount: 400 })], 3000), []);
  assertEquals(recordGaps([waveLine({ wave_id: null })], [], 3000), []);
  assertEquals(recordGaps([waveLine()], [waveRec({ source_doc: "inv-2" })], 3000), [{ doc: "inv-1", marked: 1000, recorded: 0 }]);
  assertEquals(recordGaps([waveLine({ amount: 0.1 }), waveLine({ id: "2", amount: 0.2 })], [waveRec({ amount: 0.3 })], 3000), []);
});

Deno.test("recordSources: money recorded from more than one place", () => {
  const typed = waveRec({ source: "manual", source_doc: null, amount: 200 });
  assertEquals(recordSources([waveRec(), waveRec({ amount: 500 })]), []);
  assertEquals(recordSources([typed, typed]), []);
  assertEquals(recordSources([waveRec(), typed]), [{ doc: "inv-1", total: 1000 }, { doc: null, total: 200 }]);
  assertEquals(recordSources([waveRec(), waveRec({ source_doc: "inv-2", amount: 700 })]), [{ doc: "inv-1", total: 1000 }, { doc: "inv-2", total: 700 }]);
  assertEquals(recordSources([waveRec(), { ...typed, voided_at: "x" }]), []);
});

Deno.test("paidWithoutAmount: a typed line marked paid with a blank amount can't be recorded", () => {
  const blank = { id: "b", kind: "balance", label: "Balance", amount: null, paid_on: "2027-01-01", wave_id: null };
  assertEquals(paidWithoutAmount([blank, { ...blank, paid_on: null }, { ...blank, amount: 0 }, { ...blank, amount: "5.00" }, { ...blank, wave_id: "inv-1#balance" }]), [blank]);
});

Deno.test("recordLine: payments, refunds and crossed-out rows read differently", () => {
  assertEquals(recordLine(waveRec()), "2027-01-01 · $1,000.00 · Wave · card");
  assertEquals(recordLine(waveRec({ amount: -300, note: null })), "2027-01-01 · Refund $300.00 · Wave");
  assertEquals(recordLine(waveRec({ source: "manual", note: null, voided_at: "x", void_reason: "marked unpaid" })),
    "2027-01-01 · $1,000.00 · Marked paid by you (crossed out: marked unpaid)");
});
