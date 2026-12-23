import { assertEquals } from "jsr:@std/assert@1";
import { balanceDue, labelFor, newDeposit, planSync, sameCouple, type EstimateRow, type PaymentRow } from "./plan.ts";
import type { WaveDoc } from "./wave.ts";

// Made-up couples and amounts (the repo is public).
const invoice = (over: Partial<WaveDoc> = {}): WaveDoc => ({
  kind: "invoice", id: "inv-1", status: "SENT", number: "270101", title: "Wedding Music Invoice", customer: "Ana Smith and Ben Jones",
  dueDate: "2027-05-01", modifiedAt: "2027-01-02T10:00:00.000Z", total: 3000, subtotal: 3100, amountDue: 3000,
  depositTotal: null, items: [{ name: "PA Speaker", description: "", qty: 2, unitPrice: 250 }],
  discounts: [{ name: "bonus uplights", amount: 100 }], payments: [], unsettled: [],
  pdfUrl: "https://wave/x.pdf", viewUrl: "https://wave/view", ...over,
});
const est = (over: Partial<EstimateRow> = {}): EstimateRow => ({
  id: "e1", label: "Pro", total: 2900, deposit: 1450, sort: 1, pdf_path: null,
  wave_id: null, wave_kind: null, wave_modified_at: null, ...over,
});
const pay = (over: Partial<PaymentRow> = {}): PaymentRow => ({
  id: "l1", kind: "deposit", label: "Deposit", amount: 1000, due_date: null, paid_on: null,
  note: null, wave_url: null, wave_id: null, sort: 1, ...over,
});
const P = (id: string, date: string, amount: number, method: string | null = null) => ({ id, date, amount, method });

Deno.test("labelFor", () => {
  assertEquals(labelFor(invoice()), "Your package");
  assertEquals(labelFor(invoice({ kind: "estimate", title: "Wedding Music Estimate (PRO)" })), "Pro");
  assertEquals(labelFor(invoice({ kind: "estimate", title: "Wedding Music Estimate (Basic+)" })), "Basic+");
  assertEquals(labelFor(invoice({ kind: "estimate", title: "Ceremony only" })), "Ceremony only");
  assertEquals(labelFor(invoice({ kind: "estimate", title: " " })), "Estimate 270101");
});

Deno.test("newDeposit: Wave's estimate deposit, else half", () => {
  assertEquals(newDeposit(invoice()), 1500);
  assertEquals(newDeposit(invoice({ kind: "estimate", depositTotal: 800 })), 800);
  assertEquals(newDeposit(invoice({ kind: "estimate", depositTotal: 0, total: 2521 })), 1260.5);
});

Deno.test("sameCouple: a first name in common is enough", () => {
  assertEquals(sameCouple("Ana & Ben", "Ana Smith and Ben Jones"), true);
  assertEquals(sameCouple("Lena & Omar", "Lena Fakename and Omar Testname"), true);
  assertEquals(sameCouple("José & Ana", "Jose Ruiz"), false); // accents are kept, not mangled
  assertEquals(sameCouple("José & Ana", "José Ruiz"), true);
  assertEquals(sameCouple("Smith Wedding", "Jones Wedding"), false); // filler words don't count
  assertEquals(sameCouple("Ana & Ben", "Cy Long and Di Park"), false);
  assertEquals(sameCouple("Al & Bo", "Al Bo"), false); // under 3 letters: no evidence either way
});

Deno.test("first pull of an invoice: new package, chosen, deposit + balance lines", () => {
  const p = planSync(invoice(), { chosenId: null, estimates: [], payments: [] });
  assertEquals(p.estimate.id, null);
  assertEquals(p.estimate.row.label, "Your package");
  assertEquals([p.estimate.row.total, p.estimate.row.deposit, p.estimate.row.sort], [3000, 1500, 1]);
  assertEquals(p.estimate.row.wave_kind, "invoice");
  assertEquals(p.choose, true);
  assertEquals(p.refreshPdf, true);
  assertEquals(p.lines.map((l) => [l.id, l.row.kind, l.row.amount, l.row.paid_on, l.row.wave_url, l.row.wave_id]), [
    [null, "deposit", 1500, null, "https://wave/view", "inv-1#deposit"],
    [null, "balance", null, null, "https://wave/view", "inv-1#balance"],
  ]);
  assertEquals(p.lines[1].row.due_date, "2027-05-01");
  assertEquals(p.warnings, []);
});

Deno.test("paid in full over two payments: dates, frozen balance, methods", () => {
  const doc = invoice({ amountDue: 0, payments: [P("a", "2026-04-27", 1500, "Venmo"), P("b", "2027-04-10", 1500, "bank transfer")] });
  const p = planSync(doc, { chosenId: null, estimates: [], payments: [] });
  assertEquals(p.lines.map((l) => [l.row.kind, l.row.amount, l.row.paid_on, l.row.note, l.row.wave_url]), [
    ["deposit", 1500, "2026-04-27", "Paid by Venmo", null],
    ["balance", 1500, "2027-04-10", "Paid by bank transfer", null],
  ]);
});

Deno.test("deposit reached over two payments; a part of the balance paid", () => {
  const doc = invoice({ amountDue: 1000, payments: [P("a", "2027-01-01", 1000, "Zelle"), P("b", "2027-01-03", 1000, "card")] });
  const p = planSync(doc, { chosenId: null, estimates: [], payments: [] });
  const [dep, bal] = p.lines.map((l) => l.row);
  assertEquals([dep.paid_on, dep.note], ["2027-01-03", "Paid by Zelle and card"]);
  assertEquals([bal.paid_on, bal.amount, bal.note, bal.wave_url], [null, null, "$500.00 paid so far", "https://wave/view"]);
});

Deno.test("one payment for everything settles both lines", () => {
  const p = planSync(invoice({ amountDue: 0, payments: [P("a", "2027-02-02", 3000, "check")] }), { chosenId: null, estimates: [], payments: [] });
  assertEquals(p.lines.map((l) => [l.row.paid_on, l.row.note]), [["2027-02-02", "Paid by check"], ["2027-02-02", "Paid by check"]]);
});

Deno.test("second pull updates the same rows and keeps Chris's label, deposit and due date", () => {
  const mine = est({ id: "e9", label: "Gold", deposit: 1000, wave_id: "inv-1", wave_kind: "invoice", wave_modified_at: "2027-01-02T10:00:00Z", pdf_path: "c/old.pdf" });
  const lines = [
    pay({ id: "d", wave_id: "inv-1#deposit", due_date: "2027-01-15", label: "Hold the date" }),
    pay({ id: "b", kind: "balance", amount: null, wave_id: "inv-1#balance", sort: 2 }),
  ];
  const p = planSync(invoice(), { chosenId: "e9", estimates: [mine], payments: lines });
  assertEquals(p.estimate.id, "e9");
  assertEquals("label" in p.estimate.row, false);
  assertEquals(p.estimate.row.deposit, 1000);
  assertEquals(p.choose, false);
  assertEquals(p.refreshPdf, false); // Wave unchanged and a PDF is stored
  assertEquals(p.lines.map((l) => [l.id, "label" in l.row, l.row.due_date]), [["d", false, "2027-01-15"], ["b", false, "2027-05-01"]]);
});

Deno.test("a changed Wave document refreshes the PDF and says which file to drop", () => {
  const mine = est({ wave_id: "inv-1", wave_kind: "invoice", wave_modified_at: "2026-12-01T00:00:00Z", pdf_path: "c/old.pdf" });
  const p = planSync(invoice(), { chosenId: "e1", estimates: [mine], payments: [] });
  assertEquals([p.refreshPdf, p.oldPdf], [true, "c/old.pdf"]);
});

Deno.test("an invoice takes over the chosen package and the lines Chris typed", () => {
  const chosen = est({ id: "e2", wave_id: "est-7", wave_kind: "estimate" });
  const typed = [pay({ id: "d1" }), pay({ id: "d2", sort: 5 }), pay({ id: "b1", kind: "balance", amount: null, sort: 3 })];
  const p = planSync(invoice(), { chosenId: "e2", estimates: [est(), chosen], payments: typed });
  assertEquals(p.estimate.id, "e2");
  assertEquals(p.estimate.row.wave_kind, "invoice");
  assertEquals(p.estimate.row.deposit, 1450); // the estimate's deposit stays
  assertEquals(p.lines.map((l) => l.id), ["d1", "b1"]); // the first typed deposit, by sort
});

Deno.test("a chosen package that is another invoice is left alone, and so are the payments", () => {
  const other = est({ id: "e3", wave_id: "inv-OTHER", wave_kind: "invoice" });
  const p = planSync(invoice(), { chosenId: "e3", estimates: [other], payments: [] });
  assertEquals(p.estimate.id, null);
  assertEquals(p.choose, false);
  assertEquals(p.lines, []);
  assertEquals(p.warnings.length, 1);
});

Deno.test("a balance line owned by another invoice is not touched", () => {
  const theirs = pay({ id: "b", kind: "balance", amount: null, wave_id: "inv-OTHER#balance" });
  const p = planSync(invoice(), { chosenId: null, estimates: [], payments: [theirs] });
  assertEquals(p.lines.map((l) => l.row.kind), ["deposit"]);
  assertEquals(p.warnings.length, 1);
});

Deno.test("estimates write no payment lines and are never chosen", () => {
  const p = planSync(invoice({ kind: "estimate", id: "est-1", title: "Estimate (PRO)", depositTotal: 1000, pdfUrl: null, payments: [P("a", "2027-01-01", 1000)] }),
    { chosenId: null, estimates: [est({ sort: 4 })], payments: [] });
  assertEquals([p.choose, p.lines.length, p.refreshPdf, p.estimate.row.sort, p.estimate.row.deposit], [false, 0, false, 5, 1000]);
  assertEquals(p.warnings.length, 2); // no PDF yet; payments on an estimate
});

Deno.test("overpaid, and a deposit above a lowered total", () => {
  const mine = est({ wave_id: "inv-1", wave_kind: "invoice", deposit: 2000 });
  const p = planSync(invoice({ total: 1500, amountDue: 0, payments: [P("a", "2027-01-01", 1600)] }), { chosenId: "e1", estimates: [mine], payments: [] });
  assertEquals(p.estimate.row.deposit, 1500);
  assertEquals(p.lines.map((l) => [l.row.kind, l.row.amount]), [["deposit", 1500], ["balance", 0]]);
  assertEquals(p.warnings.length, 2);
});

Deno.test("a zero-dollar invoice writes no lines", () => {
  const p = planSync(invoice({ total: 0, amountDue: 0 }), { chosenId: null, estimates: [], payments: [] });
  assertEquals(p.lines, []);
});

Deno.test("a line marked paid by hand stays paid when Wave doesn't show it", () => {
  const typed = [
    pay({ id: "d", paid_on: "2027-01-02", note: "Zelle", amount: 1500 }),
    pay({ id: "b", kind: "balance", amount: 1500, paid_on: "2027-03-01", note: "Zelle", sort: 2 }),
  ];
  const p = planSync(invoice(), { chosenId: null, estimates: [], payments: typed });
  assertEquals(p.lines.map((l) => [l.id, l.row.paid_on, l.row.amount, l.row.note, l.row.wave_url]), [
    ["d", "2027-01-02", 1500, "Zelle", null],
    ["b", "2027-03-01", 1500, "Zelle", null],
  ]);
  assertEquals(p.warnings.filter((w) => w.includes("left paid")).length, 2);
});

Deno.test("a typed balance amount stays until Wave shows it paid", () => {
  const typed = [pay({ id: "b", kind: "balance", amount: 1545, sort: 2 })];
  const p = planSync(invoice(), { chosenId: null, estimates: [], payments: typed });
  assertEquals(p.lines.find((l) => l.row.kind === "balance")?.row.amount, 1545);
});

Deno.test("a deposit line owned by another invoice is left alone", () => {
  const theirs = pay({ id: "d", wave_id: "inv-OTHER#deposit", label: "Old deposit" });
  const p = planSync(invoice(), { chosenId: null, estimates: [], payments: [theirs] });
  assertEquals(p.lines.map((l) => l.row.kind), ["balance"]);
  assertEquals(p.warnings.some((w) => w.includes("Old deposit")), true);
});

Deno.test("a refund after the deposit un-pays it; a part-paid deposit says so", () => {
  let p = planSync(invoice({ payments: [P("a", "2027-01-01", 1500), { ...P("r", "2027-01-09", -1500) }] }), { chosenId: null, estimates: [], payments: [] });
  assertEquals([p.lines[0].row.paid_on, p.lines[0].row.note], [null, null]);
  p = planSync(invoice({ payments: [P("a", "2027-01-01", 500, "Venmo")] }), { chosenId: null, estimates: [], payments: [] });
  assertEquals([p.lines[0].row.paid_on, p.lines[0].row.note, p.lines[0].row.wave_url], [null, "$500.00 paid so far", "https://wave/view"]);
});

Deno.test("taking over a typed package: warns on a new total, keeps its PDF file", () => {
  const typed = est({ id: "e1", total: 2900, pdf_path: "c/chris-upload.pdf" });
  const p = planSync(invoice(), { chosenId: "e1", estimates: [typed], payments: [] });
  assertEquals(p.refreshPdf, true);
  assertEquals(p.oldPdf, null); // Chris's upload exists nowhere else
  assertEquals(p.warnings.some((w) => w.includes("$2,900.00 to $3,000.00")), true);
});

Deno.test("leftover deposits, extras and drafts are pointed out", () => {
  const lines = [pay({ id: "d1" }), pay({ id: "d2", label: "Second deposit", sort: 5 }), pay({ id: "x", kind: "extra", label: "Uplights", amount: 200 })];
  const p = planSync(invoice({ status: "DRAFT" }), { chosenId: null, estimates: [], payments: lines });
  const w = p.warnings.join(" | ");
  assertEquals(w.includes("Second deposit"), true);
  assertEquals(w.includes("Uplights"), true);
  assertEquals(w.includes("draft"), true);
});

// The contract sets the balance date, whatever the Wave invoice says: 7 days
// before the event for weddings booked before contract v3, 30 since (Chris, 2026-12-22).
Deno.test("an unpaid balance is due 7 days before the wedding, not Wave's date", () => {
  const p = planSync(invoice({ dueDate: "2027-06-05" }), { chosenId: null, estimates: [], payments: [], weddingDate: "2027-06-05", balanceDays: 7, today: "2026-12-01" });
  assertEquals(p.lines.find((l) => l.row.kind === "balance")?.row.due_date, "2027-05-29");
  assertEquals(p.warnings, ["Wave's invoice is due June 5, 2027, but the contract makes the balance due May 29, 2027. Change the due date in Wave so the couple sees one date."]);
});
Deno.test("an old due date on the balance line is moved to 7 days before", () => {
  const cur = [pay({ id: "b", kind: "balance", amount: null, due_date: "2027-06-05", wave_id: "inv-1#balance", sort: 2 })];
  const p = planSync(invoice({ dueDate: "2027-05-29" }), { chosenId: null, estimates: [], payments: cur, weddingDate: "2027-06-05", balanceDays: 7, today: "2026-12-01" });
  assertEquals(p.lines.find((l) => l.row.kind === "balance")?.row.due_date, "2027-05-29");
  assertEquals(p.warnings, []); // Wave already agrees
});
Deno.test("the 7 days cross a month and a year end", () => {
  const p = planSync(invoice({ dueDate: null }), { chosenId: null, estimates: [], payments: [], weddingDate: "2027-01-03", balanceDays: 7, today: "2026-12-01" });
  assertEquals(p.lines.find((l) => l.row.kind === "balance")?.row.due_date, "2026-12-27");
});
Deno.test("a paid balance keeps the due date it had", () => {
  const cur = [pay({ id: "b", kind: "balance", amount: 1500, due_date: "2027-06-05", paid_on: "2027-03-01", wave_id: "inv-1#balance", sort: 2 })];
  const doc = invoice({ payments: [P("p1", "2027-01-05", 1500), P("p2", "2027-03-01", 1500)], amountDue: 0 });
  const p = planSync(doc, { chosenId: null, estimates: [], payments: cur, weddingDate: "2027-06-05", balanceDays: 7, today: "2026-12-01" });
  assertEquals(p.lines.find((l) => l.row.kind === "balance")?.row.due_date, "2027-06-05");
});
Deno.test("no wedding date: Wave's due date, as before", () => {
  const p = planSync(invoice(), { chosenId: null, estimates: [], payments: [], weddingDate: null });
  assertEquals(p.lines.find((l) => l.row.kind === "balance")?.row.due_date, "2027-05-01");
});
Deno.test("a balance marked paid by hand keeps its due date, and no Wave-date warning", () => {
  const cur = [pay({ id: "b", kind: "balance", amount: 1500, due_date: "2027-06-05", paid_on: "2027-03-01", note: "Zelle", wave_id: "inv-1#balance", sort: 2 })];
  const p = planSync(invoice({ dueDate: "2027-06-05" }), { chosenId: null, estimates: [], payments: cur, weddingDate: "2027-06-05", balanceDays: 7, today: "2026-12-01" });
  assertEquals(p.lines.find((l) => l.row.kind === "balance")?.row.due_date, "2027-06-05");
  assertEquals(p.warnings.some((w) => w.includes("contract makes the balance due")), false);
});
Deno.test("a wedding on contract v3 has its balance due 30 days before", () => {
  const p = planSync(invoice({ dueDate: "2027-05-29" }), { chosenId: null, estimates: [], payments: [], weddingDate: "2027-06-05", balanceDays: 30, today: "2026-12-01" });
  assertEquals(p.lines.find((l) => l.row.kind === "balance")?.row.due_date, "2027-05-06");
  assertEquals(p.warnings, ["Wave's invoice is due May 29, 2027, but the contract makes the balance due May 6, 2027. Change the due date in Wave so the couple sees one date."]);
});
Deno.test("close to the wedding the balance is due today, never in the past", () => {
  assertEquals(balanceDue("2057-06-20", 30, null, "2057-06-01"), "2057-06-01");
  assertEquals(balanceDue("2057-06-20", 30, "2057-04-01", "2057-06-01"), "2057-06-01");
  assertEquals(balanceDue("2057-06-20", 30, "2057-07-20", "2057-06-01"), "2057-06-01");
  assertEquals(balanceDue("2057-06-20", 30, "2057-01-01", "2057-02-01"), "2057-05-21");
  assertEquals(balanceDue("2057-01-20", 30, null, "2057-06-01"), "2057-01-20");
});
Deno.test("pulling again doesn't push an overdue balance's date forward", () => {
  const cur = [pay({ id: "b", kind: "balance", amount: null, due_date: "2027-05-06", wave_id: "inv-1#balance", sort: 2 })];
  const p = planSync(invoice({ dueDate: null }), { chosenId: null, estimates: [], payments: cur, weddingDate: "2027-06-05", balanceDays: 30, today: "2027-05-20" });
  assertEquals(p.lines.find((l) => l.row.kind === "balance")?.row.due_date, "2027-05-06");
});
