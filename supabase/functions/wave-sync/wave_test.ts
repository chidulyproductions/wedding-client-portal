import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import { checkPdf, findDoc, MAX_PDF, money, normalize, paymentMethod } from "./wave.ts";

import { INVOICE_NODE } from "./fixtures.ts";

Deno.test("money reads Wave's comma amounts", () => {
  assertEquals(money("5,000.00"), 5000);
  assertEquals(money("4"), 4);
  assertEquals(money(null), 0);
  assertEquals(money("abc"), 0);
});

Deno.test("paymentMethod: the memo wins over Wave's CASH", () => {
  assertEquals(paymentMethod("CASH", "Paid via venmo"), "Venmo");
  assertEquals(paymentMethod("CASH", "zelle 7/2"), "Zelle");
  assertEquals(paymentMethod("BANK_TRANSFER", ""), "bank transfer");
  assertEquals(paymentMethod("CREDIT_CARD", null), "card");
  assertEquals(paymentMethod("SOMETHING_NEW", ""), null);
});

Deno.test("normalize an invoice", () => {
  const d = normalize(INVOICE_NODE, "invoice");
  assertEquals(d.number, "270101");
  assertEquals([d.total, d.subtotal, d.amountDue, d.depositTotal], [3000, 3100, 1500, null]);
  assertEquals(d.items[0], { name: "PA Speaker", description: "Powered speaker", qty: 2, unitPrice: 250 });
  assertEquals(d.items[1].unitPrice, 2600);
  assertEquals(d.discounts, [{ name: "bonus uplights", amount: 100 }]);
  // Oldest first; a failed payment is not money in hand.
  assertEquals(d.payments.map((p) => [p.id, p.date, p.amount, p.method]), [
    ["p1", "2027-01-01", 1000, "Venmo"],
    ["p2", "2027-01-05", 500, "bank transfer"],
  ]);
});

Deno.test("normalize: percentage discount, refund, estimate deposit", () => {
  const d = normalize({
    ...INVOICE_NODE, estimateNumber: "E-9", depositTotal: { value: "750.00" },
    discounts: [{ name: "", percentage: "10" }],
    payments: [{ id: "r", paymentDate: "2027-02-01", amount: "200", state: "PAID", transactionType: "REFUND" }],
  }, "estimate");
  assertEquals(d.number, "E-9");
  assertEquals(d.depositTotal, 750);
  assertEquals(d.discounts, [{ name: "Discount", amount: 310 }]);
  assertEquals(d.payments[0].amount, -200);
});

Deno.test("findDoc: exact number only, invoices before estimates", async () => {
  const calls: string[] = [];
  const fake = (answers: Record<string, unknown[]>) => (async (_u: string, init?: RequestInit) => {
    const q = JSON.parse(String(init?.body)).query as string;
    const key = q.includes("invoices(") ? "invoices" : "estimates";
    calls.push(key);
    return new Response(JSON.stringify({ data: { business: { [key]: { edges: answers[key].map((node) => ({ node })) } } } }));
  }) as typeof fetch;
  const env = { token: "t", businessId: "b" };

  // A loose match from Wave ("2701010") is not the invoice Chris asked for.
  let doc = await findDoc("270101", env, fake({ invoices: [{ ...INVOICE_NODE, invoiceNumber: "2701010" }], estimates: [] }));
  assertEquals(doc, null);
  assertEquals(calls, ["invoices", "estimates"]);

  doc = await findDoc("270101", env, fake({ invoices: [INVOICE_NODE], estimates: [] }));
  assertEquals(doc?.kind, "invoice");

  doc = await findDoc("E-9", env, fake({ invoices: [], estimates: [{ ...INVOICE_NODE, estimateNumber: "E-9", depositTotal: { value: "0" } }] }));
  assertEquals(doc?.kind, "estimate");
});

Deno.test("findDoc: Wave errors surface", async () => {
  const f = (async () => new Response(JSON.stringify({ errors: [{ message: "bad token" }] }))) as typeof fetch;
  let msg = "";
  try { await findDoc("1", { token: "t", businessId: "b" }, f); } catch (e) { msg = (e as Error).message; }
  assertEquals(msg, "Wave: bad token");
});

Deno.test("normalize refuses a document with no total", () => {
  let msg = "";
  try { normalize({ ...INVOICE_NODE, total: null }, "invoice"); } catch (e) { msg = (e as Error).message; }
  assertEquals(msg, "Wave sent no total for this document");
});

Deno.test("a refund counts as money back however Wave signs it; dates are plain days", () => {
  const d = normalize({ ...INVOICE_NODE, payments: [
    { id: "r1", paymentDate: "2027-02-01T08:00:00Z", amount: "-200", state: "PAID", transactionType: "REFUND" },
  ] }, "invoice");
  assertEquals([d.payments[0].amount, d.payments[0].date], [-200, "2027-02-01"]);
  assertEquals(d.status, "SENT");
});

Deno.test("checkPdf", () => {
  const pdf = new TextEncoder().encode("%PDF-1.7 ...");
  assertEquals(checkPdf(pdf, "https://s3.amazonaws.com/x.pdf"), null);
  assertEquals(checkPdf(pdf, "http://evil/x.pdf"), "the PDF link left https");
  assertEquals(checkPdf(new TextEncoder().encode("<html>"), "https://x"), "Wave didn't send a PDF");
  assertEquals(checkPdf(new Uint8Array(MAX_PDF + 1), "https://x"), "the PDF is over 10 MB");
});

Deno.test("payments Wave doesn't show as paid are listed apart, and a missing list is an error", () => {
  const doc = normalize(INVOICE_NODE, "invoice");
  assertEquals([doc.payments.map((p) => p.id), doc.unsettled], [["p1", "p2"], ["p3"]]);
  assertThrows(() => normalize({ ...INVOICE_NODE, payments: null }, "invoice"), Error, "no payment list");
});
