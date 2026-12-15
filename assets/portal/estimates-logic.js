// Estimates page and card logic. Pure, so it can be tested.

import { formatUSD } from "./money-logic.js";

export function orderEstimates(list) {
  return [...list].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || String(a.label).localeCompare(String(b.label)));
}

export function canChoose(stage) {
  return stage === "quoted";
}

// While quoted the couple compares every package; after that, only the pick.
export function visibleEstimates(list, stage, chosenId) {
  const ordered = orderEstimates(list);
  return canChoose(stage) ? ordered : ordered.filter((e) => e.id === chosenId);
}

export function chosenEstimate(list, chosenId) {
  return list.find((e) => e.id === chosenId) || null;
}

export function estimatesCardLine(list, chosenId, stage) {
  if (!list.length) return null;
  const chosen = chosenEstimate(list, chosenId);
  if (chosen) {
    // A package pulled from a Wave invoice is labelled "Your package" already.
    const label = String(chosen.label ?? "").trim();
    return !label || /^your package$/i.test(label) ? `Package chosen: ${formatUSD(chosen.total)}` : `You chose ${label}`;
  }
  if (!canChoose(stage)) return null;
  return list.length === 1 ? "1 package to look at" : `${list.length} packages to compare`;
}

export function defaultDeposit(total) {
  return Math.round((Number(total) / 2) * 100) / 100;
}

export function estimatePayload({ label, total, deposit }) {
  const l = String(label || "").trim();
  if (!l || l.length > 80) return { ok: false, error: "A name needs 1 to 80 characters." };
  const t = Number(total), d = Number(deposit);
  if (String(total ?? "").trim() === "" || Number.isNaN(t) || t < 0) return { ok: false, error: "The total must be a number, 0 or more." };
  if (String(deposit ?? "").trim() === "" || Number.isNaN(d) || d < 0) return { ok: false, error: "The deposit must be a number, 0 or more." };
  if (d > t) return { ok: false, error: "The deposit can't be more than the total." };
  return { ok: true, row: { label: l, total: t, deposit: d } };
}

// A package's line items as the page shows them: each item's amount is qty ×
// price (Wave's own line totals have any discount spread across them, which
// reads oddly), then the discounts on their own lines. The rows come from the
// database, so anything that isn't a sensible number is dropped, not shown as NaN.
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : Number.isFinite(Number(v)) && v !== "" && v !== null ? Number(v) : null);
const cents = (n) => Math.round(n * 100) / 100;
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
  const discounts = (Array.isArray(estimate?.discounts) ? estimate.discounts : [])
    .filter((d) => d && typeof d === "object" && num(d.amount) !== null && num(d.amount) !== 0)
    .map((d) => ({ name: String(d.name ?? "").trim() || "Discount", amount: cents(num(d.amount)) }));
  const subtotal = cents(items.reduce((s, i) => s + i.amount, 0));
  return { items, discounts, subtotal };
}
