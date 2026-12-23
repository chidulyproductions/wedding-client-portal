import { assertEquals } from "jsr:@std/assert@1";
import { cents, coupleSees, depositTerms, docNumber, docSubhead, docTitle, invoiceExpiration, invoiceMoney, isExpired, lineItems, offerEnds } from "./doc.js";
import { lineAmount } from "../../../../assets/portal/money-logic.js";

const est = { number: "CD-570605-P", kind: "estimate", label: "Pro", total: 5000, deposit: 2500, expires_on: "2056-12-31", published_at: "x" };

Deno.test("cents: half a cent rounds as the database does", () => {
  assertEquals([cents(1.005), cents(-1.005), cents(0.1 + 0.2), cents(1.3 * 200), cents(0.25 * 16.74)], [1.01, -1.01, 0.3, 260, 4.19]);
});
Deno.test("lineItems: amounts are qty × price, discounts on their own lines", () => {
  const r = lineItems({
    items: [{ name: "PA Speaker", description: "Powered", qty: 7, unitPrice: 200 }, { name: "discount", description: "courtesy", qty: 1, unitPrice: -160 }],
    discounts: [{ name: "Early booking", percent: 10, amount: 124 }],
  });
  assertEquals(r.items.map((i) => i.amount), [1400, -160]);
  assertEquals([r.subtotal, r.discounts], [1240, [{ name: "Early booking", amount: 124 }]]);
});
Deno.test("lineItems: a typed estimate has none; junk rows are dropped", () => {
  assertEquals(lineItems({ label: "Pro" }), { items: [], discounts: [], subtotal: 0 });
  assertEquals(lineItems({ items: "nope", discounts: null }).items, []);
  const r = lineItems({ items: [null, { name: "x", qty: "y", unitPrice: 1 }, { description: "Only a description", qty: "2", unitPrice: "3.50" }], discounts: [{ amount: 0 }, { amount: "abc" }, { amount: 5 }] });
  assertEquals(r.items, [{ name: "Only a description", description: "", qty: 2, unitPrice: 3.5, amount: 7 }]);
  assertEquals(r.discounts, [{ name: "Discount", amount: 5 }]);
});
Deno.test("the number comes from wherever the package was made", () => {
  assertEquals([docNumber(est), docNumber({ wave_number: "271016_B" }), docNumber({}), docNumber(null)], ["CD-570605-P", "271016_B", "", ""]);
});
Deno.test("drafts are the only rows a couple doesn't see", () => {
  assertEquals([coupleSees(est), coupleSees({ ...est, published_at: null }), coupleSees({ label: "Typed" })], [true, false, true]);
});
Deno.test("isExpired: the day itself is still good; invoices, typed and Wave rows never expire", () => {
  assertEquals([isExpired(est, "2056-12-31"), isExpired(est, "2057-01-01"), isExpired({ ...est, kind: "invoice" }, "2057-01-01"), isExpired({ label: "Typed" }, "2057-01-01")],
    [false, true, false, false]);
});
Deno.test("title, subtitle and deposit sentence", () => {
  assertEquals([docTitle(est), docTitle({ ...est, kind: "invoice" })], ["Wedding Music Estimate (PRO)", "Wedding Music Invoice (PRO)"]);
  assertEquals(docSubhead(est, { wedding_date: "2057-06-05", venue: "The Barn" }), "Programming, sound rental and DJing for Tuesday, June 5, 2057 at The Barn");
  assertEquals(docSubhead({ ...est, subhead: "Mine" }, {}), "Mine");
  assertEquals(docSubhead(est, {}), "Programming, sound rental and DJing");
  assertEquals(depositTerms(est, 30), "50% deposit ($2,500.00) secures your date, if paid by December 31, 2056. The remaining $2,500.00 is due 30 days before the event.");
  assertEquals(depositTerms({ ...est, deposit: 1000 }, 7), "Deposit ($1,000.00) secures your date, if paid by December 31, 2056. The remaining $4,000.00 is due 7 days before the event.");
  assertEquals(depositTerms({ ...est, deposit: 5000 }, 7), "Payment in full ($5,000.00) secures your date, if paid by December 31, 2056.");
  assertEquals(depositTerms({ ...est, deposit: 0 }, 7), "");
});
Deno.test("invoiceMoney adds up exactly as the Booking page does", () => {
  const dep = { kind: "deposit", label: "Deposit", amount: 2500, due_date: "2056-12-31", paid_on: "2056-12-10" };
  const bal = { kind: "balance", label: "Balance", amount: null, due_date: "2057-05-06", paid_on: null };
  const extra = { kind: "extra", label: "Uplights", amount: 200, due_date: null, paid_on: null };
  for (const lines of [[], [dep, bal], [{ ...dep, paid_on: null }, bal, extra], [dep, { ...bal, amount: 2600 }, extra], [dep, { ...bal, amount: 2500, paid_on: "2057-05-01" }]]) {
    const page = lines.filter((l) => !l.paid_on).reduce((s, l) => s + lineAmount(l, lines, 5000), 0);
    assertEquals(invoiceMoney(5000, lines).left, lines.length ? page : 5000);
  }
  assertEquals(invoiceMoney(5000, [dep, bal, extra]), {
    added: 200, paid: [{ label: "Deposit", amount: 2500, date: "2056-12-10" }],
    due: [{ label: "Balance", amount: 2500, date: "2057-05-06" }, { label: "Uplights", amount: 200, date: null }], left: 2700 });
});
Deno.test("invoiceMoney: total + added - paid is what is left, however an add-on was entered", () => {
  const paid = [{ kind: "deposit", label: "Deposit", amount: 2000, paid_on: "2056-12-10" }, { kind: "balance", label: "Balance", amount: 2500, paid_on: "2057-05-01" }];
  const extra = { kind: "extra", label: "Uplights", amount: 500, due_date: null, paid_on: null };
  const sums = (total, lines) => { const m = invoiceMoney(total, lines); return [m.added, m.left]; };
  assertEquals(sums(5000, [...paid, extra]), [0, 500]);     // total raised, and a line for the difference
  assertEquals(sums(4500, [...paid, extra]), [500, 500]);   // only the line
  assertEquals(sums(5000, paid), [0, 500]);                 // only the total: still owed, on no line yet
  assertEquals(sums(4000, paid), [0, 0]);                   // lowered after it was paid
  assertEquals(sums(5000, [...paid, { ...extra, paid_on: "2057-05-02" }]), [0, 0]);
});

// Contract v3, section 3: the offer ends if the deposit isn't paid by "the expiration date
// shown on the Invoice", so an unpaid portal invoice has to show one.
Deno.test("invoiceExpiration: shown until the deposit is paid, and never at odds with its due date", () => {
  const inv = { ...est, kind: "invoice" };
  const dep = (due_date, paid_on = null) => ({ kind: "deposit", label: "Deposit", amount: 2500, due_date, paid_on });
  const balance = { kind: "balance", label: "Balance", amount: null, due_date: "2057-05-06", paid_on: null };
  const says = (day) => `Expiration date: ${day}, if the deposit isn't paid by then`;
  assertEquals(invoiceExpiration(inv, [balance, dep("2056-12-31")]), says("December 31, 2056"));
  // Chris gave them longer by moving the deposit's due date.
  assertEquals(invoiceExpiration(inv, [dep("2057-01-15"), balance]), says("January 15, 2057"));
  // No due date on the line: the package's own date.
  assertEquals(invoiceExpiration(inv, [dep(null)]), says("December 31, 2056"));
  // A deposit split in two: the day all of it is due.
  assertEquals(invoiceExpiration(inv, [dep("2057-01-05"), dep("2057-01-20")]), says("January 20, 2057"));
  // Paid (or part paid, which the Booking page also counts as past the deposit): the date is held.
  assertEquals(invoiceExpiration(inv, [dep("2056-12-31", "2056-12-10")]), "");
  assertEquals(invoiceExpiration(inv, [dep("2056-12-31", "2056-12-10"), dep("2057-01-20")]), "");
  // One half has no due date: the package's own date counts for it.
  assertEquals(invoiceExpiration(inv, [dep("2056-12-05"), dep(null)]), says("December 31, 2056"));
  // Chris deleted the deposit line: the deposit is still owed, until a balance is paid instead.
  assertEquals(invoiceExpiration(inv, [balance]), says("December 31, 2056"));
  assertEquals(invoiceExpiration(inv, [{ ...balance, paid_on: "2056-12-10" }]), "");
  // Nothing to pay up front, still an estimate, or a Wave invoice (Wave's own page is the invoice).
  assertEquals(invoiceExpiration({ ...inv, deposit: 0 }, [balance]), "");
  assertEquals(invoiceExpiration(est, [dep("2056-12-31")]), "");
  assertEquals(invoiceExpiration({ wave_kind: "invoice", wave_number: "12" }, [dep("2056-12-31")]), "");
});
Deno.test("offerEnds: an estimate's own date, an unpaid invoice's deposit date, nothing for Wave or once paid", () => {
  const inv = { ...est, kind: "invoice" }, dep = { kind: "deposit", due_date: "2057-01-15", paid_on: null };
  assertEquals([offerEnds(est, []), offerEnds(inv, [dep]), offerEnds(inv, [{ ...dep, paid_on: "2056-12-10" }]), offerEnds({ wave_kind: "invoice" }, [dep]), offerEnds(null, [])],
    ["2056-12-31", "2057-01-15", "", "", ""]);
});
