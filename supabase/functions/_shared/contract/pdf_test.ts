import { assert, assertEquals } from "jsr:@std/assert@1";
import { decodePDFRawStream, PDFArray, PDFDocument, PDFRawStream, StandardFonts } from "npm:pdf-lib@1.17.1";
import { buildContractPdf, pngSize, winAnsi, wrap } from "./pdf.ts";
import { CURRENT_TEMPLATE, renderContract, TEMPLATES } from "./render.js";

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

// The current contract with ordinary details filled in.
const currentBody: string = renderContract(TEMPLATES[CURRENT_TEMPLATE], {
  contract_date: "December 22, 2026", artist: "Chi Duly Productions", purchaser: "Jordan Example and Riley Sample",
  place_1: "Example Barn", place_2: "100 Sample Road", place_3: "Hood River, OR 97031", event_date: "Saturday, August 14, 2027",
  performance_window: "4:00 PM to 10:00 PM", purchaser_contact: "jordan@test.invalid / 555-0100", day_of_contact: "Pat Planner, pat@test.invalid",
  guest_count: "120", wave_invoice_no: "000000", total_fee: "$4,000.00", paid_to_date: "$2,000.00, received December 10, 2026",
  balance_due: "$2,000.00", travel_from: "N/A", travel_to: "N/A", travel_cap: "N/A", lodging: "N/A", supplied_music_due: "the final timeline due date",
}, { late_fee_pct: 2, timeline_due_days: 30, damage_due_days: 60, cancel_refund_days: 7, cancel_full_days: 90, balance_due_days: 30,
  refund_due_days: 60, cancel_mid_pct: 50, reschedule_months: 12, force_majeure_months: 12, artist_name: "Chris D." });
const pagesOf = async (signers: Parameters<typeof buildContractPdf>[0]["signers"], text = currentBody) =>
  (await PDFDocument.load(await buildContractPdf({ body: text, sha256: "ab".repeat(32), issuedAt: "2026-12-22T18:00:00Z",
    artist: { name: "Chris D.", date: "December 22, 2026", png: PNG }, signers }))).getPageCount();
const portalSigner = (name: string) => ({ name, email: "a@test.invalid", method: "portal" as const, signedAt: "2026-12-23T01:02:03Z",
  ip: null, userAgent: null, sha256: null, png: PNG });

Deno.test("an ordinary contract is four pages, signatures included", async () => {
  assertEquals(await pagesOf([]), 4);
});
Deno.test("both of a couple signing adds only the signing record page", async () => {
  assertEquals(await pagesOf([portalSigner("Jordan Example"), portalSigner("Riley Sample")]), 5);
});
Deno.test("more signatures than one page holds still builds", async () => {
  assert(await pagesOf(Array.from({ length: 12 }, (_, i) => portalSigner(`Signer ${i}`))) > 5);
});
Deno.test("two long names still leave the signatures on page four", async () => {
  assertEquals(await pagesOf([portalSigner("Alexandria Josephine Example-Hartwell"), portalSigner("Christopher Montgomery Sample-Whitfield")]), 5);
});

// A blank PNG of a given shape, so each person's picture can be told apart by its proportions.
async function pngOf(w: number, h: number): Promise<Uint8Array> {
  const crc = (b: Uint8Array) => {
    let c = ~0;
    for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; }
    return ~c >>> 0;
  };
  const chunk = (type: string, data: Uint8Array) => {
    const b = new Uint8Array(12 + data.length), v = new DataView(b.buffer);
    v.setUint32(0, data.length); b.set(new TextEncoder().encode(type), 4); b.set(data, 8);
    v.setUint32(8 + data.length, crc(b.slice(4, 8 + data.length)));
    return b;
  };
  const head = new Uint8Array(13), v = new DataView(head.buffer);
  v.setUint32(0, w); v.setUint32(4, h); head.set([8, 6, 0, 0, 0], 8);
  const raw = new Blob([new Uint8Array((w * 4 + 1) * h)]).stream().pipeThrough(new CompressionStream("deflate"));
  const data = new Uint8Array(await new Response(raw).arrayBuffer());
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk("IHDR", head), ...chunk("IDAT", data), ...chunk("IEND", new Uint8Array())]);
}
type Placed = { page: number; x: number; y: number; text?: string; ratio?: number };
// Reads back where every line of text and every picture landed.
async function placed(bytes: Uint8Array): Promise<Placed[]> {
  const doc = await PDFDocument.load(bytes), out: Placed[] = [];
  doc.getPages().forEach((p, page) => {
    const contents = p.node.Contents();
    const streams = contents instanceof PDFArray ? contents.asArray().map((r) => doc.context.lookup(r)) : [contents];
    const ops = streams.map((s) => new TextDecoder("latin1").decode(decodePDFRawStream(s as PDFRawStream).decode())).join("\n");
    for (const m of ops.matchAll(/1 0 0 1 ([\d.-]+) ([\d.-]+) Tm\s+<([0-9A-Fa-f]*)> Tj/g)) {
      const codes = Uint8Array.from(m[3].match(/../g) ?? [], (h) => parseInt(h, 16));
      out.push({ page, x: +m[1], y: +m[2], text: new TextDecoder("windows-1252").decode(codes) });
    }
    for (const block of ops.split(/^q$/m)) {
      if (!/ Do$/m.test(block)) continue;
      const at = /1 0 0 1 ([\d.-]+) ([\d.-]+) cm/.exec(block)!;
      const size = [...block.matchAll(/([\d.]+) 0 0 ([\d.]+) 0 0 cm/g)].find((m) => m[1] !== "1")!;  // skip the no-op scale
      out.push({ page, x: +at[1], y: +at[2], ratio: Math.round(+size[1] / +size[2]) });
    }
  });
  return out;
}
const build = async (names: string[], text = currentBody) => {
  // Artist's picture is 1:1; the signers' are 2:1, 3:1, 4:1 …
  const signers = await Promise.all(names.map(async (n, i) => ({ ...portalSigner(n), png: await pngOf(20 * (i + 2), 20) })));
  return placed(await buildContractPdf({ body: text, sha256: "ab".repeat(32), issuedAt: "2026-12-22T18:00:00Z",
    artist: { name: "Chris D.", date: "December 22, 2026", png: await pngOf(20, 20) }, signers }));
};
// The picture drawn just above a name, in the same column.
const pictureOver = (all: Placed[], name: string) => {
  const label = all.find((p) => p.text?.startsWith(name + " / "))!;
  return all.filter((p) => p.ratio !== undefined && p.page === label.page && p.x === label.x && p.y > label.y)
    .sort((a, b) => a.y - b.y)[0];
};

Deno.test("each signature sits over its own name: Artist on the left, Purchaser on the right", async () => {
  const all = await build(["Jordan Example", "Riley Sample"]);
  const find = (t: string) => all.find((p) => p.text?.startsWith(t))!;
  const artist = find("AGREED TO BY: “THE ARTIST”"), purchaser = find("AGREED TO BY: “PURCHASER”");
  assert(purchaser.x > artist.x + 200, "the columns are side by side");
  assertEquals([purchaser.page, purchaser.y], [artist.page, artist.y]);
  assertEquals(find("Chris D. / ").x, artist.x);
  assertEquals([find("Jordan Example / ").x, find("Riley Sample / ").x], [purchaser.x, purchaser.x]);
  assertEquals([pictureOver(all, "Chris D.").ratio, pictureOver(all, "Jordan Example").ratio, pictureOver(all, "Riley Sample").ratio], [1, 2, 3]);
  assertEquals(all.filter((p) => p.ratio !== undefined).length, 3);
});

// Pushing the text down a line at a time makes every page break land everywhere it can.
Deno.test("wherever the pages break, nothing reaches the footer, no heading ends a page and the signatures stay together", async () => {
  const headings = new Set(currentBody.split("\n").filter((l: string) => l.startsWith("## ")).map((l: string) => l.slice(3)));
  for (let extra = 0; extra < 55; extra++) {
    const all = await build(["Jordan Example", "Riley Sample"], currentBody.replace("## 1. ", "Filler line.\n".repeat(extra) + "\n## 1. "));
    const body = all.filter((p) => !p.text?.includes(" · Page "));
    assert(body.every((p) => p.y >= 50), `extra ${extra}: something is drawn into the footer`);
    const sig = ["AGREED TO BY: “THE ARTIST”", "AGREED TO BY: “PURCHASER”", "Chris D. / ", "Jordan Example / ", "Riley Sample / "]
      .map((t) => all.find((p) => p.text?.startsWith(t))!.page);
    assertEquals(new Set(sig).size, 1, `extra ${extra}: the signatures are split across pages`);
    for (let page = 0; page <= sig[0]; page++) {
      const last = body.filter((p) => p.page === page && p.text).sort((a, b) => a.y - b.y)[0];
      assert(!headings.has(last.text!), `extra ${extra}: page ${page + 1} ends with the heading ${last.text}`);
    }
  }
});
Deno.test("a dozen signers run onto more pages, each still over their own name", async () => {
  const names = Array.from({ length: 12 }, (_, i) => `Signer ${String.fromCharCode(65 + i)}`);
  const all = await build(names);
  assert(all.filter((p) => !p.text?.includes(" · Page ")).every((p) => p.y >= 50));
  assertEquals(names.map((n) => pictureOver(all, n).ratio), names.map((_, i) => i + 2));
});
