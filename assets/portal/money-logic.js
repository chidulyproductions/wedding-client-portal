// Money page and card arithmetic. Pure, so it can be tested; the database
// holds the truth and Chris marks lines paid.

const KINDS = ["deposit", "balance", "extra"];

function num(v) {
  return v === null || v === undefined || v === "" ? null : Number(v);
}
function round2(n) {
  return Math.round(n * 100) / 100;
}

export function formatUSD(n) {
  const v = num(n);
  if (v === null || Number.isNaN(v)) return "";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(v);
}

// The year shows when it isn't this year, so a deposit paid last year doesn't
// read as later than a balance paid this year.
export function shortDate(iso, today = new Date()) {
  const d = new Date(iso + "T12:00:00");
  const opts = { month: "short", day: "numeric" };
  if (d.getFullYear() !== today.getFullYear()) opts.year = "numeric";
  return d.toLocaleDateString("en-US", opts);
}

// A package pulled from a Wave invoice is labelled "Your package" already.
export function packageLine(chosen) {
  if (!chosen) return "You haven't chosen a package yet.";
  const label = String(chosen.label ?? "").trim();
  const total = formatUSD(chosen.total);
  return !label || /^your package$/i.test(label) ? `Your package: ${total}` : `Your package: ${label}, ${total}`;
}

// Balance = package total minus every deposit line, paid or not, unless Chris
// typed an amount on the balance line. Extras are their own charges, so the
// lines always add up to what is owed (total + extras) whatever has been paid.
// Never below zero: an overpayment is Chris's to sort out, not a negative bill.
export function balanceAmount(lines, chosenTotal) {
  const bal = lines.find((l) => l.kind === "balance");
  if (bal && num(bal.amount) !== null) return num(bal.amount);
  if (num(chosenTotal) === null) return null;
  const deposits = lines.filter((l) => l.kind === "deposit").reduce((s, l) => s + num(l.amount), 0);
  return Math.max(0, round2(num(chosenTotal) - deposits));
}

// What "Mark paid" writes. A blank balance is frozen at the amount it showed,
// so a later change (a new deposit line, a re-picked package) can't rewrite a
// payment that already happened.
export function markPaidChanges(line, lines, chosenTotal, day) {
  if (line.kind === "balance" && num(line.amount) === null) {
    const amount = balanceAmount(lines, chosenTotal);
    if (amount !== null) return { paid_on: day, amount };
  }
  return { paid_on: day };
}

// A Wave pull notes a part payment on the unpaid line ("$500.00 paid so far"), not
// as an amount, so the payment lines can't say what is really owed.
export function hasPartialPayment(lines) {
  return lines.some((l) => l.kind !== "extra" && !l.paid_on && /paid so far/i.test(l.note || ""));
}
// What a contract says was paid before it was issued, for a couple who paid
// first. Extras are charged on their own, so they aren't part of the fee.
export function paidToDate(lines, chosenTotal) {
  if (hasPartialPayment(lines)) return { paid_to_date: "", balance_due: "" };
  const fee = lines.filter((l) => l.kind !== "extra");
  const paid = fee.filter((l) => l.paid_on && lineAmount(l, fee, chosenTotal) !== null)
    .sort((a, b) => a.paid_on.localeCompare(b.paid_on));
  if (num(chosenTotal) === null || !paid.length) return { paid_to_date: "", balance_due: "" };
  const day = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const sum = paid.reduce((s, l) => s + lineAmount(l, fee, chosenTotal), 0);
  return {
    paid_to_date: paid.map((l) => `${formatUSD(lineAmount(l, fee, chosenTotal))}, received ${day(l.paid_on)}`).join("; "),
    balance_due: formatUSD(Math.max(0, round2(num(chosenTotal) - sum))),
  };
}

export function lineAmount(line, lines, chosenTotal) {
  return line.kind === "balance" ? balanceAmount(lines, chosenTotal) : num(line.amount);
}

// The balance settles everything else, so it is always listed last; the rest
// go by due date (undated last), then by the order Chris added them.
export function orderLines(lines) {
  return [...lines].sort((a, b) =>
    (a.kind === "balance") - (b.kind === "balance") ||
    String(a.due_date || "9999").localeCompare(String(b.due_date || "9999")) ||
    (a.sort ?? 0) - (b.sort ?? 0));
}

export function nextDue(lines, chosenTotal) {
  const open = lines.filter((l) => !l.paid_on && l.due_date)
    .sort((a, b) => a.due_date.localeCompare(b.due_date));
  if (!open.length) return null;
  const l = open[0];
  return { label: l.label, amount: lineAmount(l, lines, chosenTotal), due_date: l.due_date };
}

export function moneyCardLine(lines, chosenTotal, today = new Date()) {
  if (!lines.length) return null;
  const next = nextDue(lines, chosenTotal);
  if (next) {
    const amount = formatUSD(next.amount);
    return `${next.label}${amount ? " " + amount : ""} due ${shortDate(next.due_date, today)}`;
  }
  if (lines.every((l) => l.paid_on)) {
    // Only a paid balance settles everything; otherwise name what was paid.
    if (lines.some((l) => l.kind === "balance")) return "Everything's paid";
    return `${orderLines(lines).at(-1).label} paid`;
  }
  return null;
}

export function safeHttpsUrl(u) {
  try {
    const url = new URL(String(u || ""));
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

// ── Payment records (admin only): the money that arrived, one row per payment ──

// Wave invoices with more marked paid here than Wave has recorded: a payment Chris
// marked paid before entering it in Wave, or an invoice not pulled since records
// began. More in Wave than here is just a part payment, and a refund is left out:
// the line was still paid.
export function recordGaps(lines, records, chosenTotal) {
  const marked = new Map(), recorded = new Map();
  const add = (map, key, n) => map.set(key, round2((map.get(key) || 0) + (num(n) || 0)));
  for (const l of lines) {
    if (l.wave_id && l.paid_on) add(marked, l.wave_id.split("#")[0], lineAmount(l, lines, chosenTotal));
  }
  for (const r of records) if (r.source === "wave" && !r.voided_at && num(r.amount) > 0) add(recorded, r.source_doc, r.amount);
  return [...marked].map(([doc, n]) => ({ doc, marked: n, recorded: recorded.get(doc) || 0 }))
    .filter((g) => g.marked > g.recorded);
}

// Totals per Wave invoice and for typed lines (doc null), when there is more than one:
// a typed line can be money Wave also has, and a replaced invoice's payments can be
// on the new one too. Only Chris can tell, so this never decides.
export function recordSources(records) {
  const totals = new Map();
  for (const r of records) {
    if (r.voided_at || r.source === "stripe") continue;
    const doc = r.source === "wave" ? r.source_doc : null;
    totals.set(doc, round2((totals.get(doc) || 0) + num(r.amount)));
  }
  return totals.size > 1 ? [...totals].map(([doc, total]) => ({ doc, total })) : [];
}

// A balance given a paid date through Edit can keep its blank (worked out) amount,
// and a payment with no amount can't be recorded.
export function paidWithoutAmount(lines) {
  return lines.filter((l) => !l.wave_id && l.paid_on && num(l.amount) === null);
}

const SOURCES = { manual: "Marked paid by you", wave: "Wave", stripe: "Stripe" };
export function recordLine(r) {
  const amount = num(r.amount);
  return [r.received_on, amount < 0 ? `Refund ${formatUSD(-amount)}` : formatUSD(amount), SOURCES[r.source] || r.source, r.note]
    .filter(Boolean).join(" · ") + (r.voided_at ? ` (crossed out: ${r.void_reason})` : "");
}

// Admin form -> payments row. Strings in, typed values out.
export function paymentPayload({ kind, label, amount, due, wave, paid, note }) {
  if (!KINDS.includes(kind)) return { ok: false, error: "Pick deposit, balance or extra." };
  const l = String(label || "").trim();
  if (!l || l.length > 80) return { ok: false, error: "A label needs 1 to 80 characters." };
  const a = String(amount ?? "").trim() === "" ? null : Number(amount);
  if (a === null && kind !== "balance") return { ok: false, error: "Only a balance line can leave the amount blank." };
  if (a !== null && (Number.isNaN(a) || a < 0)) return { ok: false, error: "The amount must be a number, 0 or more." };
  const w = String(wave || "").trim();
  if (w && !safeHttpsUrl(w)) return { ok: false, error: "The Wave link must start with https://" };
  const n = String(note || "").trim();
  if (n.length > 500) return { ok: false, error: "The note is too long (500 characters max)." };
  return { ok: true, row: {
    kind, label: l, amount: a === null ? null : round2(a),
    due_date: due || null, wave_url: w || null, paid_on: paid || null, note: n || null,
  } };
}
