// The estimate or invoice as a PDF, laid out like the ones Chris's couples get from Wave:
// items, quantity, price, amount, then the total, what is due when, and the notes.
import { PDFDocument, PDFFont, PDFPage, rgb, StandardFonts } from "npm:pdf-lib@1.17.1";
import { winAnsi, wrap } from "../contract/pdf.ts";
import { depositTerms, docNumber, docSubhead, docTitle, invoiceExpiration, invoiceMoney, isInvoice, lineItems, longDate, usd } from "./doc.js";

export type Wedding = { name: string; wedding_date: string | null; venue: string | null; balance_days: number };
export type Line = { kind: string; label: string; amount: number | null; due_date: string | null; paid_on: string | null };
// deno-lint-ignore no-explicit-any
export type Doc = Record<string, any>;

const W = 612, H = 792, M = 54, FLOOR = 60;
const INK = rgb(0.1, 0.1, 0.1), SOFT = rgb(0.42, 0.42, 0.42), RULE = rgb(0.8, 0.8, 0.8);
const RIGHT = W - M, QTY = 372, PRICE = 458, NAME_W = 250;  // right edges of the number columns

export async function buildEstimatePdf(e: Doc, wedding: Wedding, lines: Line[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const kind = isInvoice(e) ? "Invoice" : "Estimate";
  doc.setTitle(`Chi Duly Productions · ${kind} ${docNumber(e)}`);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const serif = await doc.embedFont(StandardFonts.TimesRoman);
  let page: PDFPage = doc.addPage([W, H]);
  let y = H - M;

  const room = (h: number) => {
    if (y - h >= FLOOR) return;
    page = doc.addPage([W, H]);
    y = H - M;
  };
  type Opts = { f?: PDFFont; size?: number; x?: number; width?: number; color?: typeof INK; gap?: number };
  const text = (s: string, { f = font, size = 10, x = M, width = RIGHT - x, color = INK, gap = 0 }: Opts = {}) => {
    for (const line of wrap(s.replace(/\r\n?/g, "\n"), f, size, width)) {
      room(size);
      page.drawText(line, { x, y: y - size, size, font: f, color });
      y -= size * 1.35;
    }
    y -= gap;
  };
  const right = (s: string, edge: number, { f = font, size = 10, color = INK }: Opts = {}) => {
    const t = winAnsi(s);
    page.drawText(t, { x: edge - f.widthOfTextAtSize(t, size), y: y - size, size, font: f, color });
  };
  const rule = (gap = 10) => {
    page.drawLine({ start: { x: M, y }, end: { x: RIGHT, y }, thickness: 0.6, color: RULE });
    y -= gap;
  };

  // Heading
  right(`${kind.toUpperCase()} ${docNumber(e)}`, RIGHT, { f: bold, size: 11 });
  text("Chi Duly Productions", { f: serif, size: 20, width: 260, gap: 2 });
  text("Portland, Oregon · chris@chiduly.com", { size: 9, color: SOFT, gap: 16 });
  text(docTitle(e), { f: bold, size: 14, gap: 2 });
  text(docSubhead(e, wedding), { color: SOFT, gap: 10 });
  text(`For: ${wedding.name}`);
  text(`Date: ${longDate(e.issued_on)}`);
  const expiration = isInvoice(e) ? invoiceExpiration(e, lines) : `Valid until: ${longDate(e.expires_on)}`;
  if (expiration) text(expiration);
  y -= 14;

  // Items
  const heads = () => {
    right("Quantity", QTY, { f: bold, size: 9 });
    right("Price", PRICE, { f: bold, size: 9 });
    right("Amount", RIGHT, { f: bold, size: 9 });
    text("Items", { f: bold, size: 9, width: NAME_W, gap: 4 });
    rule();
  };
  heads();
  const { items, discounts, subtotal } = lineItems(e);
  for (const i of items) {
    const before = page;
    room(28);  // an item's name never ends a page without its description
    if (page !== before) heads();
    right(String(i.qty), QTY);
    right(usd(i.unitPrice), PRICE);
    right(usd(i.amount), RIGHT);
    text(i.name, { f: bold, width: NAME_W, gap: i.description ? 1 : 0 });
    if (i.description) text(i.description, { size: 9, width: NAME_W, color: SOFT });
    y -= 7;
  }

  // Totals
  const sum = (label: string, amount: string, f = font) => {
    room(16);
    right(amount, RIGHT, { f });
    text(label, { f, x: 300, width: 190, gap: 3 });
  };
  room(60);
  rule();
  if (discounts.length) {
    sum("Subtotal", usd(subtotal));
    for (const d of discounts) sum(d.name, `-${usd(d.amount)}`);
  }
  sum("Total", usd(e.total), bold);
  if (isInvoice(e)) {
    const m = invoiceMoney(e.total, lines);
    if (m.added) sum("Added since", usd(m.added));
    for (const p of m.paid) sum(`${p.label}, paid ${longDate(p.date)}`, `-${usd(p.amount)}`);
    for (const d of m.due) sum(`${d.label}${d.date ? `, due ${longDate(d.date)}` : ", due"}`, usd(d.amount));
    sum("Amount left to pay", usd(m.left), bold);
  }

  // Terms and notes
  const terms = isInvoice(e) ? "" : depositTerms(e, wedding.balance_days);
  if (terms || e.memo) {
    y -= 12;
    room(40);
    text("Notes", { f: bold, size: 9, gap: 3 });
    if (terms) text(terms, { size: 9, gap: 4 });
    if (e.memo) text(e.memo, { size: 9 });
  }

  const pages = doc.getPages();
  pages.forEach((p, i) => p.drawText(winAnsi(`Chi Duly Productions · ${kind} ${docNumber(e)} · Page ${i + 1} of ${pages.length}`),
    { x: M, y: 30, size: 8, font, color: SOFT }));
  return await doc.save();
}
