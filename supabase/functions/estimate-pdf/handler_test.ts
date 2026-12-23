import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { decodePDFRawStream, PDFDocument, PDFRawStream } from "npm:pdf-lib@1.17.1";
import { type Deps, handle } from "./handler.ts";

const ID = "00000000-0000-0000-0000-0000000000e1";
const doc = {
  id: ID, number: "CD-570605-P", kind: "estimate", label: "Pro", total: 1240, deposit: 620, issued_on: "2056-12-01", expires_on: "2056-12-31",
  subhead: null, memo: "Thanks — “see you” 🎉\r\nsoon", discounts: [{ name: "Early", amount: 0 }],
  items: [{ name: "PA Speaker", description: "Powered\r\nloud", qty: 7, unitPrice: 200 }, { name: "discount", description: "", qty: 1, unitPrice: -160 }],
};
const wedding = { name: "Ana & Ben", wedding_date: "2057-06-05", venue: null, balance_days: 30 };
const deps = (found: unknown, seen: string[] = []): Deps => ({ load: (t, i) => { seen.push(t, i); return Promise.resolve(found as never); } });
// The words drawn on the pages, one drawn line per line. pdf-lib writes them as hex strings.
async function drawnText(bytes: Uint8Array) {
  const pdf = await PDFDocument.load(bytes);
  const streams = pdf.context.enumerateIndirectObjects().map(([, o]) => o)
    .filter((o): o is PDFRawStream => o instanceof PDFRawStream).map((o) => new TextDecoder("latin1").decode(decodePDFRawStream(o).decode()));
  return streams.flatMap((t) => [...t.matchAll(/<([0-9A-Fa-f]+)> Tj/g)])
    .map(([, hex]) => hex.replace(/../g, (h) => String.fromCharCode(parseInt(h, 16)))).join("\n");
}
const post = (body: unknown, token = "tok") => new Request("https://x/", { method: "POST", body: JSON.stringify(body), headers: token ? { Authorization: `Bearer ${token}` } : {} });

Deno.test("the caller's own session reads the row, and a PDF comes back", async () => {
  const seen: string[] = [];
  const res = await handle(post({ id: ID }), deps({ doc, lines: [], wedding }, seen));
  assertEquals([res.status, res.headers.get("Content-Type"), res.headers.get("Cache-Control"), seen], [200, "application/pdf", "no-store", ["tok", ID]]);
  assertEquals((await PDFDocument.load(await res.arrayBuffer())).getPageCount(), 1);
});
Deno.test("a long invoice runs onto more pages", async () => {
  const items = Array.from({ length: 60 }, (_, i) => ({ name: `Item ${i}`, description: "Something said about it", qty: 1, unitPrice: 10 }));
  const lines = [{ kind: "deposit", label: "Deposit", amount: 300, due_date: null, paid_on: "2056-12-10" }, { kind: "balance", label: "Balance", amount: null, due_date: "2057-05-06", paid_on: null }];
  const res = await handle(post({ id: ID }), deps({ doc: { ...doc, kind: "invoice", items, total: 600 }, lines, wedding }));
  assertEquals((await PDFDocument.load(await res.arrayBuffer())).getPageCount() > 1, true);
});
Deno.test("an unpaid invoice shows its expiration date, and a paid one doesn't", async () => {
  const pdfText = async (paid_on: string | null) => {
    const lines = [{ kind: "deposit", label: "Deposit", amount: 620, due_date: "2057-01-15", paid_on }];
    const res = await handle(post({ id: ID }), deps({ doc: { ...doc, kind: "invoice" }, lines, wedding }));
    return await drawnText(new Uint8Array(await res.arrayBuffer()));
  };
  assertStringIncludes(await pdfText(null), "Expiration date: January 15, 2057, if the deposit isn");
  assertEquals((await pdfText("2056-12-10")).includes("Expiration date"), false);
});
Deno.test("refusals: no sign-in, a bad id, a row they can't see, a typed or Wave package", async () => {
  assertEquals((await handle(post({ id: ID }, ""), deps(null))).status, 401);
  assertEquals((await handle(post({ id: "1&select=*" }), deps(null))).status, 400);
  assertEquals((await handle(post({ id: ID }), deps(null))).status, 404);
  assertEquals((await handle(post({ id: ID }), deps({ doc: { ...doc, number: null }, lines: [], wedding }))).status, 404);
  assertEquals((await handle(new Request("https://x/"), deps(null))).status, 405);
});
