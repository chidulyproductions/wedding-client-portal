import { assert, assertEquals } from "jsr:@std/assert@1";
import { PDFDocument } from "npm:pdf-lib@1.17.1";
import { buildContractPdf, winAnsi } from "./pdf.ts";

// A 1×1 transparent PNG.
const PNG = Uint8Array.from(atob(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
const body = "# Chi Duly Productions · PERFORMANCE CONTRACT: Wedding Event\n\n## 1. Services\n" +
  "Long paragraph ".repeat(400) + "\n\n• bullet “quoted” — 15–20 amp";

Deno.test("winAnsi keeps what Helvetica can draw and replaces the rest", () => {
  assertEquals(winAnsi("“Ana” – 15—20 • é"), "“Ana” – 15—20 • é");
  assertEquals(winAnsi("a − b ≥ c 李"), "a - b >= c ?");
  assertEquals(winAnsi("tab\there"), "tab here");
});

Deno.test("builds an unsigned contract", async () => {
  const bytes = await buildContractPdf({ body, sha256: "ab".repeat(32), issuedAt: "2026-12-15T18:00:00Z",
    artist: { name: "Chris D.", date: "December 15, 2026", png: PNG }, signers: [] });
  assertEquals(new TextDecoder().decode(bytes.slice(0, 5)), "%PDF-");
  const doc = await PDFDocument.load(bytes);
  assert(doc.getPageCount() >= 2, "long text wraps onto a second page");
});

Deno.test("adds the signing record page", async () => {
  const signer = { name: "Ana Example 李", email: "ana@test.invalid", method: "portal" as const, signedAt: "2026-12-16T01:02:03Z",
    ip: "203.0.113.9", userAgent: "UA", sha256: "ab".repeat(32), png: PNG };
  const unsigned = await PDFDocument.load(await buildContractPdf({ body, sha256: "ab".repeat(32), issuedAt: "2026-12-15T18:00:00Z",
    artist: { name: "Chris D.", date: "December 15, 2026", png: PNG }, signers: [] }));
  const signed = await PDFDocument.load(await buildContractPdf({ body, sha256: "ab".repeat(32), issuedAt: "2026-12-15T18:00:00Z",
    artist: { name: "Chris D.", date: "December 15, 2026", png: PNG }, signers: [signer, { ...signer, name: "Ben", email: "ben@test.invalid" }] }));
  // The signing record starts on its own page, so a signed copy is always longer.
  assert(signed.getPageCount() > unsigned.getPageCount());
});
