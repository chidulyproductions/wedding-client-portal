// Booking page and Home card logic. Pure, so it can be tested. The page leads
// with the estimate until the deposit is paid, then with the invoice
// (docs/designs/booking-page.md).

import { formatUSD, lineAmount, nextDue, shortDate } from "./money-logic.js";
import { chosenEstimate } from "./estimates-logic.js";

// A wedding with no deposit line (paid in one go) counts as past the deposit
// once any deposit or balance line is paid.
export function depositPaid(payments) {
  const lines = payments || [];
  const deposits = lines.filter((l) => l.kind === "deposit");
  if (deposits.length) return deposits.some((l) => !!l.paid_on);
  return lines.some((l) => l.kind === "balance" && !!l.paid_on);
}

export function bookingPhase(payments) {
  return depositPaid(payments) ? "invoice" : "estimate";
}

// A nudge, not a lock: Wave's own invoice email still lets anyone pay.
export function depositWaitsForContract(contract) {
  return !!contract && contract.status === "issued";
}

// Only the couple signs (they are the Purchaser). A planner reads the contract
// but can't sign it; the database refuses them too (contract_for_signing).
// A row without a role is Chris's preview, which shows the couple's view.
export function canSignContract(role) {
  return role === undefined || role === null || role === "couple";
}

export function bookingCardLine({ stage, estimates, chosenId, payments, contract, today = new Date(), role }) {
  const lines = payments || [];
  const list = estimates || [];
  if (depositWaitsForContract(contract)) return canSignContract(role) ? "Next: sign your contract" : "Next: the couple signs the contract";
  const chosen = chosenEstimate(list, chosenId);
  const total = chosen ? Number(chosen.total) : null;
  // Choosing comes before paying: a quoted couple without a pick compares first.
  if (stage === "quoted" && !chosen && list.length) {
    return list.length === 1 ? "1 package to look at" : `${list.length} packages to compare`;
  }
  const amountText = (l) => {
    const a = lineAmount(l, lines, total);
    return a === null ? "" : ` ${formatUSD(a)}`;
  };
  if (!depositPaid(lines)) {
    const d = lines.find((l) => l.kind === "deposit" && !l.paid_on);
    if (!d) return null;
    const a = lineAmount(d, lines, total);
    const parts = [a === null ? "" : formatUSD(a), d.due_date ? `due ${shortDate(d.due_date, today)}` : ""].filter(Boolean);
    return `Next: pay your deposit${parts.length ? ` (${parts.join(", ")})` : ""}`;
  }
  const next = nextDue(lines, total);
  if (next) {
    const amount = next.amount === null ? "" : ` ${formatUSD(next.amount)}`;
    return `${next.label}${amount} due ${shortDate(next.due_date, today)}`;
  }
  // An unpaid line with no due date still needs paying: never drop the card.
  const undated = lines.find((l) => !l.paid_on);
  if (undated) return `${undated.label}${amountText(undated)} to pay`;
  if (lines.length) return contract && contract.status === "signed" ? "All paid · Contract signed" : "All paid";
  return null;
}

// The Portland calendar day (YYYY-MM-DD) of a timestamp, for dates shown to couples.
export const pacificDay = (iso) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });

export function addonStatusLine(row, today = new Date()) {
  if (!row || !row.updated_at) return "";
  // The day in Portland, not UTC: a note saved at 6:30pm Pacific is already
  // the next day in UTC.
  const day = shortDate(pacificDay(row.updated_at), today);
  const who = row.updated_by ? ` by ${row.updated_by}` : "";
  const seen = row.handled_at && row.handled_at >= row.updated_at ? " · Chris has seen this" : "";
  return `Last updated ${day}${who}${seen}`;
}
