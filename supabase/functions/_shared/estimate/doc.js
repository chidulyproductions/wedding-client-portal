// What an estimate or invoice says, worked out from its database row. Pure and shared:
// the Booking page, the admin maker and the estimate-pdf function all import this file,
// so they show the same words and amounts. scripts/build.sh copies it into the site's
// assets, under estimate/.

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : Number.isFinite(Number(v)) && v !== "" && v !== null ? Number(v) : null);
// Half a cent rounds away from zero, as the database does. The nudge undoes floating
// point (1.005 * 100 is 100.49999999999999).
export const cents = (n) => (Math.sign(n) * Math.round(Math.abs(n) * 100 + 1e-7)) / 100;
export const usd = (n) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(n));
export const longDate = (iso) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
export const pacificToday = (now = new Date()) => now.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });

// A package's line items: each item's amount is qty × price (Wave's own line totals have
// any discount spread across them, which reads oddly), then the discounts on their own
// lines. Anything that isn't a sensible number is dropped, not shown as NaN.
export function lineItems(estimate) {
  const items = (Array.isArray(estimate?.items) ? estimate.items : [])
    .filter((i) => i && typeof i === "object" && num(i.qty) !== null && num(i.unitPrice) !== null)
    .map((i) => ({
      name: String(i.name || i.description || "").trim() || "Item",
      description: i.name ? String(i.description || "").trim() : "",
      qty: num(i.qty),
      unitPrice: num(i.unitPrice),
      amount: cents(num(i.qty) * num(i.unitPrice)),
    }));
  const subtotal = cents(items.reduce((s, i) => s + i.amount, 0));
  const discounts = (Array.isArray(estimate?.discounts) ? estimate.discounts : [])
    .filter((d) => d && typeof d === "object" && num(d.amount) !== null && num(d.amount) !== 0)
    .map((d) => ({ name: String(d.name ?? "").trim() || "Discount", amount: cents(num(d.amount)) }));
  return { items, discounts, subtotal };
}

// The number couples, contracts and payments refer to, wherever the package was made.
export const docNumber = (e) => e?.number ?? e?.wave_number ?? "";
export const isInvoice = (e) => (e?.kind ?? e?.wave_kind) === "invoice";
// Chris's preview reads drafts; the couple never does.
export const coupleSees = (e) => !e.number || !!e.published_at;
export const isExpired = (e, today = pacificToday()) => !!e?.number && !isInvoice(e) && e.expires_on < today;

export function docTitle(e) {
  return `Wedding Music ${isInvoice(e) ? "Invoice" : "Estimate"} (${String(e.label ?? "").toUpperCase()})`;
}
export function docSubhead(e, wedding) {
  if (e.subhead) return e.subhead;
  const day = wedding?.wedding_date && new Date(`${wedding.wedding_date}T12:00:00Z`)
    .toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" });
  return `Programming, sound rental and DJing${day ? ` for ${day}` : ""}${wedding?.venue ? ` at ${wedding.venue}` : ""}`;
}

export function depositTerms(e, balanceDays) {
  const total = Number(e.total), deposit = Number(e.deposit), rest = cents(total - deposit);
  if (deposit <= 0) return "";
  const share = cents(total / 2) === deposit ? "50% deposit" : "Deposit";
  const by = isInvoice(e) ? "" : `, if paid by ${longDate(e.expires_on)}`;
  if (rest <= 0) return `Payment in full (${usd(deposit)}) secures your date${by}.`;
  return `${share} (${usd(deposit)}) secures your date${by}. The remaining ${usd(rest)} is due ${balanceDays} days before the event.`;
}

// What an invoice shows under its total: charges added later, what has been paid, and
// what is left. The same sums as money-logic.js, which a test holds it to.
export function invoiceMoney(total, lines) {
  const fee = lines.filter((l) => l.kind !== "extra");
  const deposits = fee.filter((l) => l.kind === "deposit").reduce((s, l) => s + Number(l.amount), 0);
  const amount = (l) => (l.kind === "balance" && num(l.amount) === null ? Math.max(0, cents(Number(total) - deposits)) : num(l.amount) ?? 0);
  const row = (l) => ({ label: l.label, amount: amount(l), date: l.paid_on ?? l.due_date ?? null });
  const due = lines.filter((l) => !l.paid_on).map(row).filter((l) => l.amount > 0);
  return {
    extras: lines.filter((l) => l.kind === "extra").map(row),
    paid: lines.filter((l) => l.paid_on).map(row).sort((a, b) => a.date.localeCompare(b.date)),
    due,
    left: fee.length ? cents(due.reduce((s, l) => s + l.amount, 0)) : cents(Number(total) + due.reduce((s, l) => s + l.amount, 0)),
  };
}
