// What the estimate maker fills in for Chris, copied from the way he works in Wave
// (docs/designs/estimate-invoice-maker.md). Pure, so it can be tested.

export const PACKAGES = ["Basic", "Advanced", "Pro"];
export const VALID_DAYS = 30;
// Keep in step with the contract's "Payment methods" and "Card fees" lines and the
// Booking page's "How to pay". The saved templates hold their own copies.
export const DEFAULT_MEMO = "Zelle, Venmo and Cash App have no added fee. To pay by cash, bank transfer or card, please ask me first. Credit cards may add a processing cost of up to 3%.";

export function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// The next of Basic, Advanced, Pro that this wedding doesn't have yet.
export function nextPackage(labels) {
  const have = new Set(labels.map((l) => String(l).trim().toLowerCase()));
  return PACKAGES.find((p) => !have.has(p.toLowerCase())) ?? "";
}

export function newDoc(labels, today) {
  return { label: nextPackage(labels), items: [], discounts: [], deposit: null, subhead: "", memo: DEFAULT_MEMO, issued_on: today, expires_on: addDays(today, VALID_DAYS) };
}
// A copy is a new package: next name, today's dates, and half the total as its deposit
// unless the one copied had its own.
export function copyDoc(e, labels, today) {
  return { ...newDoc(labels, today), items: structuredClone(e.items), discounts: structuredClone(e.discounts), subhead: e.subhead ?? "",
    memo: e.memo ?? "", deposit: isHalf(e.deposit, e.total) ? null : Number(e.deposit) };
}
export function editDoc(e) {
  return { label: e.label, items: structuredClone(e.items), discounts: structuredClone(e.discounts), subhead: e.subhead ?? "", memo: e.memo ?? "",
    issued_on: e.issued_on, expires_on: e.expires_on, deposit: isHalf(e.deposit, e.total) ? null : Number(e.deposit) };
}
const isHalf = (deposit, total) => Math.abs(Number(deposit) - Number(total) / 2) < 0.006;

// Chris's courtesy discount: a minus line for the same amount, right under the item.
// amount: what that line comes to on the package, so the two always cancel out.
export function courtesyLine(item, amount) {
  return { name: "discount", description: `${item.name || "Item"} (complimentary)`, qty: 1, unitPrice: amount ? -amount : 0 };
}

// "" and junk become null, which the database refuses by name, rather than a silent 0.
export const formNumber = (v) => (String(v ?? "").trim() === "" || !Number.isFinite(Number(v)) ? null : Number(v));

// Where a portal package stands, for its line in the Portal panel.
export function packageState(e, today) {
  if (e.kind === "invoice") return "their invoice";
  if (!e.published_at) return "draft, not shown yet";
  return e.expires_on < today ? `EXPIRED ${e.expires_on}` : `shown, good until ${e.expires_on}`;
}

// What to tell Chris after an invoice's total changed. contractFee is the fee written
// in the current contract, if there is one.
export function afterSaveNotes({ before, after, payments, contractFee, usd }) {
  const notes = [];
  const paidBalance = payments.some((l) => l.kind === "balance" && l.paid_on);
  const change = before ? Math.round((Number(after.total) - Number(before.total)) * 100) / 100 : 0;
  if (after.kind === "invoice" && paidBalance && change > 0) {
    notes.push(`The balance is already paid, so the extra ${usd(change)} isn't on any line. Add an extra payment line for it below.`);
  } else if (after.kind === "invoice" && paidBalance && change < 0) {
    notes.push(`The balance is already paid, so they have paid ${usd(-change)} more than the new total.`);
  }
  if (contractFee && contractFee !== usd(after.total)) {
    notes.push(`Their contract says ${contractFee}, and this now says ${usd(after.total)}. Reissue the contract if the fee changed.`);
  }
  return notes;
}
