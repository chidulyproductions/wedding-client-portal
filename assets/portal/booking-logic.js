// Booking page and Home card logic. Pure, so it can be tested. The page leads
// with the estimate until the deposit is paid, then with the invoice
// (docs/designs/booking-page.md).

import { formatUSD, lineAmount, nextDue, orderLines, shortDate } from "./money-logic.js";
import { chosenEstimate } from "./estimates-logic.js";

// A wedding with no deposit line (paid in one go) counts as past the deposit
// once any deposit or balance line is paid.
export function depositPaid(payments) {
  const lines = payments || [];
  const deposits = lines.filter((l) => l.kind === "deposit");
  if (deposits.length) return deposits.some((l) => !!l.paid_on);
  return lines.some((l) => l.kind === "balance" && !!l.paid_on);
}

// Every part of the deposit is in: what "You're booked" needs. A split deposit has several lines.
export function depositAllPaid(payments) {
  const deposits = (payments || []).filter((l) => l.kind === "deposit");
  return deposits.length > 0 && deposits.every((l) => !!l.paid_on);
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

const isPortalInvoice = (e) => !!e?.number && e.kind === "invoice";
// Past the deposit: a portal invoice needs all of it (or, with no deposit line, the balance).
const pastDeposit = (chosen, lines) =>
  isPortalInvoice(chosen) && lines.some((l) => l.kind === "deposit") ? depositAllPaid(lines) : depositPaid(lines);

// The steps to a booked date: choose, sign, pay. null when they don't apply: nothing to
// choose yet, a deposit already paid, or a Wave deposit whose contract isn't in the portal
// (that page works as it did before the steps). `ends` is offerEnds() (estimate/doc.js).
// Exactly one step is "now"; only it and the finished ones explain themselves.
export function bookingSteps({ stage, estimates, chosenId, payments, contract, role, locked = false, ends = "", today = new Date() }) {
  const lines = payments || [], list = estimates || [];
  const chosen = chosenEstimate(list, chosenId);
  const signed = contract?.status === "signed";
  const paid = pastDeposit(chosen, lines);
  if (!list.length || (!chosen && stage !== "quoted")) return null;
  // Paid but never signed: only a portal invoice keeps the steps, to point at the contract.
  if (paid && (!isPortalInvoice(chosen) || contract?.status !== "issued")) return null;
  if (!contract && !isPortalInvoice(chosen) && lines.some((l) => l.wave_url || l.wave_id)) return null;

  const total = chosen ? Number(chosen.total) : null;
  // With no deposit line to pay, the last step is the whole balance.
  const due = paid ? null : orderLines(lines).find((l) => l.kind === "deposit" && !l.paid_on)
    ?? (isPortalInvoice(chosen) || !(Number(chosen?.deposit) > 0) ? lines.find((l) => l.kind === "balance" && !l.paid_on) : null);
  const amount = due ? lineAmount(due, lines, total) : null;
  const signer = canSignContract(role);
  const couple = signer ? "Sign your contract" : "The couple signs the contract";
  const steps = [
    { key: "choose", title: "Choose your package", done: !!chosen, detail: chosen ? String(chosen.label ?? "") : "Compare the packages below." },
    { key: "sign", title: couple, done: signed,
      detail: signed ? (contract.signed_at ? `Signed ${shortDate(pacificDay(contract.signed_at), today)}` : "Signed")
        : !contract ? "Chris is getting it ready. It will show up on this page."
        : !signer ? "You can read it below." : locked ? "Your booking is locked. Ask Chris before signing." : "Read and sign it below." },
    { key: "pay", title: due?.kind === "balance" ? "Pay in full" : "Pay your deposit", done: paid,
      detail: paid ? "Paid" : due ? [formatUSD(amount), due.due_date ? `by ${shortDate(due.due_date, today)}` : ""].filter(Boolean).join(" ")
        : "Chris is getting your invoice ready. It will show up on this page." },
  ];
  const now = steps.findIndex((s) => !s.done);
  const expired = !paid && !!chosen && !!ends && ends < pacificDay(today);
  return { expired, now: steps[now]?.key ?? null, due: due ?? null, steps: steps.map((s, i) => ({ key: s.key, title: s.title,
    state: s.done ? "done" : i === now ? "now" : "later",
    detail: i === now && expired ? `This offer expired ${shortDate(ends, today)}. Check with Chris before going ahead.`
      : s.done || i === now ? s.detail : "" })) };
}

// Where the ways to pay go: "show" them, say the contract comes first ("contract"), or
// neither (""): nothing owed, an expired offer, or a Wave invoice. The same answer decides
// whether a Wave link on one of a portal invoice's lines may show.
export function waysToPayState({ chosen, payments, contract, ends = "", today = new Date() }) {
  const lines = payments || [];
  if (!isPortalInvoice(chosen)) return "";
  const owed = lines.some((l) => !l.paid_on && lineAmount(l, lines, Number(chosen.total)) > 0);
  if (!owed) return "";
  const paid = pastDeposit(chosen, lines);
  if (!paid && ends && ends < pacificDay(today)) return "";
  // Before the deposit the contract has to be signed; after it, only not left waiting.
  return (paid ? !depositWaitsForContract(contract) : contract?.status === "signed") ? "show" : "contract";
}

export function bookingCardLine({ stage, estimates, chosenId, payments, contract, today = new Date(), role, ends = "" }) {
  const lines = payments || [];
  const list = estimates || [];
  const steps = bookingSteps({ stage, estimates, chosenId, payments, contract, role, ends, today });
  if (steps?.expired) return `Offer expired ${shortDate(ends, today)}. Check with Chris.`;
  if (steps?.now === "sign" && !contract) return "Chris is getting your contract ready";
  if (steps?.now === "pay" && !steps.due) return "Chris is getting your invoice ready";
  // With no pick yet, choosing comes first even if the contract is already there.
  if (steps?.now !== "choose" && depositWaitsForContract(contract)) return canSignContract(role) ? "Next: sign your contract" : "Next: the couple signs the contract";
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
    const d = steps?.due ?? lines.find((l) => l.kind === "deposit" && !l.paid_on);
    if (!d) return null;
    const a = lineAmount(d, lines, total);
    const parts = [a === null ? "" : formatUSD(a), d.due_date ? `due ${shortDate(d.due_date, today)}` : ""].filter(Boolean);
    return `Next: ${d.kind === "balance" ? "pay in full" : "pay your deposit"}${parts.length ? ` (${parts.join(", ")})` : ""}`;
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
