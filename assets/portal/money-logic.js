// Money page and card arithmetic. Pure, so it can be tested; the database
// holds the truth and Chris marks lines paid.

export const CARD_FEE_NOTE =
  "Card processing fees aren't charged at checkout. They're added to the final balance invoice, due 7 days before the event.";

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

export function shortDate(iso) {
  return new Date(iso + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

// Balance = package total + extras - every paid deposit and extra line,
// unless Chris typed an amount on the balance line.
export function balanceAmount(lines, chosenTotal) {
  const bal = lines.find((l) => l.kind === "balance");
  if (bal && num(bal.amount) !== null) return num(bal.amount);
  if (num(chosenTotal) === null) return null;
  const extras = lines.filter((l) => l.kind === "extra").reduce((s, l) => s + num(l.amount), 0);
  const paid = lines.filter((l) => l.kind !== "balance" && l.paid_on).reduce((s, l) => s + num(l.amount), 0);
  return round2(num(chosenTotal) + extras - paid);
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

export function moneyCardLine(lines, chosenTotal) {
  if (!lines.length) return null;
  const next = nextDue(lines, chosenTotal);
  if (next) {
    const amount = formatUSD(next.amount);
    return `${next.label}${amount ? " " + amount : ""} due ${shortDate(next.due_date)}`;
  }
  if (lines.every((l) => l.paid_on)) return "Everything's paid";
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
