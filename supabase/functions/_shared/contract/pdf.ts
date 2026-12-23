// Builds the contract PDF: the text, the Artist and Purchaser signature blocks
// and, once anyone has signed, a signing record page. pdf-lib's standard fonts
// only draw WinAnsi (Windows-1252), so every string passes through winAnsi().
import { PDFDocument, PDFFont, PDFPage, rgb, StandardFonts } from "npm:pdf-lib@1.17.1";
import { contractBlocks } from "./render.js";

export type PdfSigner = {
  name: string; email: string | null; method: "portal" | "upload" | "admin_upload";
  signedAt: string; ip: string | null; userAgent: string | null; sha256: string | null; png: Uint8Array | null;
};

// Windows-1252's extra characters above 0x7F (0x80–0x9F block).
const CP1252 = new Set([..."€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ"].map((c) => c.codePointAt(0)!));
const SWAP: Record<string, string> = { "−": "-", "‐": "-", "‑": "-", "≥": ">=", "≤": "<=", "\t": " ", " ": " " };

// Width and height from a PNG's IHDR header, or null if it isn't a PNG. A small
// file can still be a huge picture, and decoding one can exhaust the function's memory.
export function pngSize(b: Uint8Array): { width: number; height: number } | null {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length < 24 || !sig.every((x, i) => b[i] === x)) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { width: v.getUint32(16), height: v.getUint32(20) };
}

// Standard fonts draw Windows-1252 only. NFC first, so an accent typed as a
// separate mark joins its letter; anything still outside becomes "?". The
// stored contract text and fingerprint are unaffected: this is the PDF copy.
export function winAnsi(s: string): string {
  let out = "";
  for (const ch of s.normalize("NFC")) {
    if (SWAP[ch] !== undefined) { out += SWAP[ch]; continue; }
    const cp = ch.codePointAt(0)!;
    out += (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff) || CP1252.has(cp) ? ch : "?";
  }
  return out;
}

const W = 612, H = 792, M = 54, SIZE = 10, LINE = 1.3;
const FLOOR = M + 6;  // text stops here, clear of the footer at 30
// The two signature columns: Artist on the left, Purchaser on the right.
const COL = 240, COL_X = [M, W - M - COL];
const FOOTER = "Chi Duly Productions · Wedding Performance Contract";

type Ctx = { doc: PDFDocument; page: PDFPage; y: number; font: PDFFont; bold: PDFFont };

function newPage(c: Ctx) {
  c.page = c.doc.addPage([W, H]);
  c.y = H - M;
}
export function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  const fits = (t: string) => font.widthOfTextAtSize(t, size) <= width;
  // Split before winAnsi: it turns every control character, a line break included, into "?".
  for (const raw of text.split("\n")) {
    let line = "";
    for (let word of winAnsi(raw).split(" ")) {
      // A word wider than the line (a long email, a run of letters) is split by character.
      while (!fits(word)) {
        let cut = 1;
        while (cut < word.length && fits(word.slice(0, cut + 1))) cut++;
        if (line) { out.push(line); line = ""; }
        out.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      const next = line ? `${line} ${word}` : word;
      if (!fits(next) && line) { out.push(line); line = word; }
      else line = next;
    }
    out.push(line);
  }
  return out;
}

function write(c: Ctx, text: string, opts: { font?: PDFFont; size?: number; indent?: number; gap?: number; width?: number } = {}) {
  const font = opts.font ?? c.font, size = opts.size ?? SIZE, indent = opts.indent ?? 0;
  for (const line of wrap(text, font, size, opts.width ?? W - 2 * M - indent)) {
    if (c.y < FLOOR) newPage(c);
    c.page.drawText(line, { x: M + indent, y: c.y, size, font, color: rgb(0, 0, 0) });
    c.y -= size * LINE;
  }
  c.y -= opts.gap ?? 4;
}
type SignatureLine = { png: Uint8Array | null; label: string };
const SIG_H = 60;  // picture up to 44, the line, then room for the name
// One column's height: the heading, then each signature with its name, then the caption.
function columnHeight(c: Ctx, sigs: SignatureLine[]) {
  const lines = sigs.reduce((n, s) => n + wrap(s.label, c.font, SIZE, COL).length, 0);
  return SIZE * LINE + 4 + sigs.length * (SIG_H + 4) + lines * SIZE * LINE + 8 * LINE;
}
async function drawColumn(c: Ctx, x: number, heading: string, sigs: SignatureLine[]) {
  const at = { indent: x - M, width: COL };
  write(c, heading, { ...at, font: c.bold });
  for (const s of sigs) {
    if (c.y - SIG_H - SIZE * LINE < FLOOR) newPage(c);
    if (s.png) {
      const img = await c.doc.embedPng(s.png);
      const scale = Math.min(180 / img.width, 44 / img.height);
      c.page.drawImage(img, { x, y: c.y - 44, width: img.width * scale, height: img.height * scale });
    }
    c.page.drawLine({ start: { x, y: c.y - 48 }, end: { x: x + 220, y: c.y - 48 }, thickness: 0.6 });
    c.y -= SIG_H;
    write(c, s.label, at);
  }
  write(c, "(an authorized signatory)", { ...at, size: 8, gap: 0 });
}
const pacific = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: "America/Los_Angeles", dateStyle: "long", timeStyle: "long" });
const dateOnly = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", month: "long", day: "numeric", year: "numeric" });

export async function buildContractPdf(o: {
  body: string; sha256: string; issuedAt: string;
  artist: { name: string; date: string; png: Uint8Array | null };
  signers: PdfSigner[];
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle("Chi Duly Productions · Wedding Performance Contract");
  const c: Ctx = { doc, page: doc.addPage([W, H]), y: H - M, font: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold) };

  for (const b of contractBlocks(o.body)) {
    if (b.type === "title") write(c, b.text, { font: c.bold, size: 14, gap: 10 });
    else if (b.type === "h") {
      c.y -= 3;
      if (c.y - 11 * LINE - 2 - SIZE * LINE < FLOOR) newPage(c);  // a heading never ends a page
      write(c, b.text, { font: c.bold, size: 11, gap: 2 });
    }
    else if (b.type === "li") write(c, "• " + b.text, { indent: 10, gap: 3 });
    else write(c, b.text, { gap: 5 });
  }

  // Signature blocks, side by side and kept on one page together when they fit on one.
  const portal = o.signers.filter((s) => s.method === "portal");
  const artist = [{ png: o.artist.png, label: `${o.artist.name} / ${o.artist.date}` }];
  const purchaser = portal.length
    ? portal.map((s) => ({ png: s.png, label: `${s.name} / ${dateOnly(s.signedAt)}` }))
    : [{ png: null, label: "Printed Name / Date" }];
  c.y -= 8;
  const tallest = Math.max(columnHeight(c, artist), columnHeight(c, purchaser));
  if (c.y - tallest < FLOOR) newPage(c);
  const top = c.y;
  await drawColumn(c, COL_X[0], "AGREED TO BY: “THE ARTIST”", artist);
  c.y = top;
  await drawColumn(c, COL_X[1], "AGREED TO BY: “PURCHASER”", purchaser);

  // Signing record
  if (o.signers.length) {
    newPage(c);
    write(c, "Signing record", { font: c.bold, size: 13, gap: 8 });
    write(c, `Contract issued: ${pacific(o.issuedAt)}`);
    write(c, `Fingerprint of the contract text (SHA-256): ${o.sha256}`, { size: 8, gap: 12 });
    for (const s of o.signers) {
      write(c, s.name, { font: c.bold });
      const how = s.method === "portal" ? "Signed electronically in the client portal (typed name, drawn signature, e-sign consent)"
        : s.method === "upload" ? "Uploaded a signed copy in the client portal" : "Signed copy attached by Chi Duly Productions";
      for (const line of [
        how,
        s.email ? `Email: ${s.email}` : "",
        `Time: ${pacific(s.signedAt)} (${s.signedAt} UTC)`,
        s.ip ? `IP address: ${s.ip}` : "",
        s.userAgent ? `Browser: ${s.userAgent}` : "",
        s.sha256 ? `Text fingerprint seen when signing: ${s.sha256}` : "",
      ].filter(Boolean)) write(c, line, { size: 9, indent: 10, gap: 1 });
      c.y -= 10;
    }
  }

  const pages = doc.getPages();
  pages.forEach((p, i) => p.drawText(winAnsi(`${FOOTER} · Page ${i + 1} of ${pages.length}`),
    { x: M, y: 30, size: 8, font: c.font, color: rgb(0.4, 0.4, 0.4) }));
  return await doc.save();
}
