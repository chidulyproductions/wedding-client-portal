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
