import { assert, assertEquals } from "jsr:@std/assert@1";
import { PDFDocument, StandardFonts } from "npm:pdf-lib@1.17.1";
import { buildContractPdf, pngSize, winAnsi, wrap } from "./pdf.ts";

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

Deno.test("winAnsi composes accents first, so a decomposed é survives", () => {
  assertEquals(winAnsi("José"), "José");
});
Deno.test("pngSize reads the header; a tiny-file, huge-picture PNG is caught", () => {
  assertEquals(pngSize(PNG), { width: 1, height: 1 });
  const huge = PNG.slice(); new DataView(huge.buffer).setUint32(16, 8000); new DataView(huge.buffer).setUint32(20, 8000);
  assertEquals(pngSize(huge), { width: 8000, height: 8000 });
  assertEquals(pngSize(new Uint8Array([1, 2, 3])), null);
});
Deno.test("a long unbroken word is split to fit the page", async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const lines = wrap("x".repeat(400), font, 10, 200);
  assert(lines.length > 1);
  for (const l of lines) assert(font.widthOfTextAtSize(l, 10) <= 200);
});
Deno.test("line breaks in the text stay line breaks, not question marks", async () => {
  const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
  assertEquals(wrap("The Barn\n1 Road\nHood River", font, 10, 500), ["The Barn", "1 Road", "Hood River"]);
});
