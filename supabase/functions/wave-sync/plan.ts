// What a pull writes, worked out from a Wave document and the wedding's
// current rows. Pure: no network, no database, so every rule is tested.
//
// Rules (docs/designs/wave-sync.md):
// - A Wave document backs one estimate row (matched on wave_id). An invoice
//   with no row of its own takes over the wedding's chosen package if that
//   package isn't already another invoice's, since an invoice is the booked
//   version of the package the couple picked.
// - The label, deposit and any due date Chris set by hand are kept (except an
//   unpaid balance's, below). Total, line items and discounts always follow Wave.
// - Only an invoice writes payment lines, and only for the chosen package: one
//   deposit line and one balance line, matched on wave_id ("<id>#deposit").
//   Lines Chris typed in are taken over the first time, never duplicated.
// - An unpaid balance is due the wedding's own balance_days before it (contract
//   section 3: 7 for weddings booked before contract v3, 30 since), whatever
//   Wave's due date says; a pull warns when Wave disagrees. A paid balance (by Wave or by hand) keeps its date. The
//   database moves it too when the wedding is re-dated.
import type { WaveDoc } from "./wave.ts";

export type EstimateRow = {
  id: string; label: string; total: number; deposit: number; sort: number | null;
  pdf_path: string | null; wave_id: string | null; wave_kind: string | null; wave_modified_at: string | null;
  number?: string | null; kind?: string | null;  // set on packages made in the portal, which a pull never touches
};
export type PaymentRow = {
  id: string; kind: string; label: string; amount: number | null; due_date: string | null;
  paid_on: string | null; note: string | null; wave_url: string | null; wave_id: string | null; sort: number | null;
};
export type Existing = { chosenId: string | null; estimates: EstimateRow[]; payments: PaymentRow[]; weddingDate?: string | null; balanceDays?: number; today?: string };
export type LinePlan = { id: string | null; row: Record<string, unknown> };
export type Plan = {
  estimate: { id: string | null; row: Record<string, unknown> };
  choose: boolean;
  refreshPdf: boolean;
  oldPdf: string | null;
  lines: LinePlan[];
  warnings: string[];
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const usd = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);
const EPS = 0.005;
export const BALANCE_DAYS_BEFORE = 30; // the database default for a new wedding

// ("2027-06-05", 7) -> "2027-05-29". Inside that window no such day is left: a date
// already set for the window stays (overdue stays overdue), else it is due today.
// The database has the same rule (balance_due_on).
export function balanceDue(weddingDate: string, days = BALANCE_DAYS_BEFORE, current: string | null = null, today = pacificToday()): string {
  const d = new Date(`${weddingDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  const due = d.toISOString().slice(0, 10);
  if (due >= today) return due;
  if (current && current >= due && current <= weddingDate) return current;
  const capped = today < weddingDate ? today : weddingDate;
  return capped > due ? capped : due;
}
const pacificToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
const longDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });

// "Wedding Music Estimate (PRO)" -> "Pro"; an invoice is the booked package.
export function labelFor(doc: WaveDoc): string {
  const paren = doc.title.match(/\(([^)]+)\)\s*$/)?.[1]?.trim();
  if (paren) return (paren === paren.toUpperCase() ? paren[0] + paren.slice(1).toLowerCase() : paren).slice(0, 80);
  if (doc.kind === "invoice") return "Your package";
  return (doc.title.trim() || `Estimate ${doc.number}`).slice(0, 80);
}

export function newDeposit(doc: WaveDoc): number {
  if (doc.kind === "estimate" && doc.depositTotal && doc.depositTotal > 0) return round2(Math.min(doc.depositTotal, doc.total));
  return round2(doc.total / 2); // Chris's standard: 50% to hold the date
}

function joinMethods(methods: (string | null)[]): string | null {
  const m = [...new Set(methods.filter(Boolean))] as string[];
  return m.length ? `Paid by ${m.join(" and ")}` : null;
}

// A typo'd number would put another couple's prices in front of this one, so
// the Wave customer has to share a name with the wedding (a first name is enough).
// Words that say nothing about who the couple is don't count.
const NOT_NAMES = new Set(["and", "the", "wedding", "family", "party", "event", "mr", "mrs", "ms", "dr"]);
export function sameCouple(weddingName: string, customer: string): boolean {
  const words = (s: string) =>
    new Set(s.toLowerCase().normalize("NFC").match(/\p{L}{3,}/gu)?.filter((w) => !NOT_NAMES.has(w)) ?? []);
  const c = words(customer);
  return [...words(weddingName)].some((w) => c.has(w));
}

// A line already marked paid is never made unpaid by a pull: Wave may simply
// not know about a payment (a Zelle Chris marked by hand). Its paid date,
// amount and note stay; the rest follows Wave.
function keepPaid(cur: PaymentRow | null, row: Record<string, unknown>, what: string, warnings: string[]) {
  if (!cur?.paid_on || row.paid_on) return row;
  warnings.push(`Wave doesn't show the ${what} paid, but it's marked paid here, so it was left paid.`);
  return { ...row, paid_on: cur.paid_on, amount: cur.amount ?? row.amount, note: cur.note, wave_url: null };
}

export function planSync(doc: WaveDoc, ex: Existing): Plan {
  const warnings: string[] = [];
  let mine = ex.estimates.find((e) => e.wave_id === doc.id) ?? null;
  if (!mine && doc.kind === "invoice") {
    const chosen = ex.estimates.find((e) => e.id === ex.chosenId);
    if (chosen && chosen.wave_kind !== "invoice" && !chosen.number) mine = chosen;
  }

  if (mine && mine.wave_id !== doc.id && Math.abs(Number(mine.total) - doc.total) > EPS) {
    warnings.push(`This invoice took over the ${mine.label} package: its total went from ${usd(Number(mine.total))} to ${usd(doc.total)}. Check that's the right invoice.`);
  }
  if (doc.kind === "invoice" && doc.status === "DRAFT") warnings.push("This invoice is still a draft in Wave, so its Pay link may not work yet.");

  const deposit = mine ? Math.min(Number(mine.deposit), doc.total) : newDeposit(doc);
  if (mine && Number(mine.deposit) > doc.total) warnings.push(`The deposit was more than the new total, so it's now ${usd(doc.total)}.`);
  const row: Record<string, unknown> = {
    total: round2(doc.total),
    deposit: round2(deposit),
    items: doc.items,
    discounts: doc.discounts,
    wave_id: doc.id,
    wave_kind: doc.kind,
    wave_number: doc.number.slice(0, 40),
    wave_modified_at: doc.modifiedAt,
  };
  if (!mine) {
    row.label = labelFor(doc);
    row.sort = ex.estimates.reduce((m, e) => Math.max(m, e.sort ?? 0), 0) + 1;
  }
  // A row Chris typed keeps its PDF file when an invoice takes it over (his
  // upload exists nowhere else); a PDF that came from Wave can be fetched again.
  const typedRow = mine !== null && mine.wave_id === null;
  const changed = !mine?.wave_modified_at || new Date(mine.wave_modified_at).getTime() !== new Date(doc.modifiedAt).getTime();
  const refreshPdf = !!doc.pdfUrl && (!mine?.pdf_path || changed);
  if (!doc.pdfUrl && !mine?.pdf_path) warnings.push("Wave has no PDF for this yet (a draft estimate has none).");

  const isChosen = mine !== null && mine.id === ex.chosenId;
  const choose = doc.kind === "invoice" && ex.chosenId === null;
  const lines: LinePlan[] = [];

  if (doc.kind === "estimate") {
    if (doc.payments.length) warnings.push("Wave shows payments on this estimate. Pull its invoice to show them as payment lines.");
  } else if (!isChosen && !choose) {
    warnings.push("Another package is the couple's pick, so this invoice's payments weren't added. Set it as chosen, then pull again.");
  } else {
    const paid = round2(doc.payments.reduce((s, p) => s + p.amount, 0));
    const fullyPaid = doc.total > 0 && doc.amountDue <= EPS;
    if (paid > doc.total + EPS) warnings.push(`Wave shows ${usd(paid)} paid on a ${usd(doc.total)} invoice. The extra isn't shown.`);

    // The deposit is paid on the day the payments first add up to it.
    let run = 0, depositOn: string | null = null, depositIdx = -1;
    const depositMethods: (string | null)[] = [];
    for (const [i, p] of doc.payments.entries()) {
      run = round2(run + p.amount);
      depositMethods.push(p.method);
      if (run >= deposit - EPS) { depositOn = p.date; depositIdx = i; break; }
    }
    // A refund after the deposit can take it back below the deposit.
    if (depositOn && paid < deposit - EPS) { depositOn = null; depositIdx = -1; }
    const lastOn = doc.payments.at(-1)?.date ?? null;
    const towardBalance = round2(Math.max(0, paid - deposit));

    const takeOver = (kind: string, suffix: string) => {
      const waveId = `${doc.id}#${suffix}`;
      return ex.payments.find((p) => p.wave_id === waveId) ??
        [...ex.payments].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0)).find((p) => p.kind === kind && p.wave_id === null) ??
        null;
    };
    let sort = ex.payments.reduce((m, p) => Math.max(m, p.sort ?? 0), 0);

    const otherDeposit = ex.payments.find((p) => p.kind === "deposit" && p.wave_id !== null && p.wave_id !== `${doc.id}#deposit`);
    if (otherDeposit) {
      warnings.push(`The ${otherDeposit.label} line belongs to another Wave invoice, so no deposit line was added for this one.`);
    } else if (deposit > 0) {
      const cur = takeOver("deposit", "deposit");
      const row: Record<string, unknown> = {
        kind: "deposit",
        ...(cur ? {} : { label: "Deposit", sort: ++sort }),
        amount: round2(deposit),
        due_date: cur?.due_date ?? null,
        paid_on: depositOn,
        note: depositOn ? joinMethods(depositMethods) : paid > EPS ? `${usd(paid)} paid so far` : null,
        wave_url: depositOn ? null : doc.viewUrl,
        wave_id: `${doc.id}#deposit`,
      };
      lines.push({ id: cur?.id ?? null, row: keepPaid(cur, row, "deposit", warnings) });
    }

    const balanceId = `${doc.id}#balance`;
    const otherBalance = ex.payments.find((p) => p.kind === "balance" && p.wave_id !== null && p.wave_id !== balanceId);
    if (otherBalance) {
      warnings.push("The balance line belongs to another Wave invoice, so it wasn't changed.");
    } else if (round2(doc.total - deposit) > 0 || fullyPaid) {
      const cur = takeOver("balance", "balance");
      // The payments after the one that completed the deposit; one payment for
      // everything counts for both lines.
      const afterDeposit = doc.payments.slice(depositIdx + 1).map((p) => p.method);
      const contractDue = ex.weddingDate ? balanceDue(ex.weddingDate, ex.balanceDays, cur?.due_date ?? null, ex.today) : null;
      const paidHere = fullyPaid || !!cur?.paid_on; // by Wave, or marked paid by hand
      if (!paidHere && contractDue && doc.dueDate && doc.dueDate !== contractDue) {
        warnings.push(`Wave's invoice is due ${longDate(doc.dueDate)}, but the contract makes the balance due ${longDate(contractDue)}. Change the due date in Wave so the couple sees one date.`);
      }
      lines.push({ id: cur?.id ?? null, row: keepPaid(cur, {
        kind: "balance",
        ...(cur ? {} : { label: "Balance", sort: ++sort }),
        // Frozen once paid, like "Mark paid" does; blank until then, so the
        // page works it out from the package and the deposits.
        // A balance amount Chris typed (a card fee, say) stays until Wave shows it paid.
        amount: fullyPaid ? round2(doc.total - deposit) : cur?.amount ?? null,
        due_date: paidHere ? cur?.due_date ?? doc.dueDate ?? null : contractDue ?? cur?.due_date ?? doc.dueDate ?? null,
        paid_on: fullyPaid ? lastOn : null,
        note: fullyPaid
          ? joinMethods(afterDeposit.length ? afterDeposit : [doc.payments.at(-1)?.method ?? null])
          : towardBalance > 0 ? `${usd(towardBalance)} paid so far` : null,
        wave_url: fullyPaid ? null : doc.viewUrl,
        wave_id: balanceId,
      }, "balance", warnings) });
    }

    const extras = ex.payments.filter((p) => p.kind === "extra");
    if (extras.length) warnings.push(`This wedding has extra lines (${extras.map((p) => p.label).join(", ")}). If the Wave invoice already includes them, delete them or they're charged twice.`);

    // Any other deposit line still counts against the balance on the Money page.
    const kept = new Set(lines.map((l) => l.id).filter(Boolean));
    const strays = ex.payments.filter((p) => p.kind === "deposit" && !kept.has(p.id) && p.wave_id === null);
    if (strays.length) {
      warnings.push(`${strays.length === 1 ? "Another deposit line is" : `${strays.length} other deposit lines are`} still on this wedding (${strays.map((p) => p.label).join(", ")}). The balance subtracts ${strays.length === 1 ? "it" : "them"}; delete ${strays.length === 1 ? "it" : "them"} if Wave's deposit covers it.`);
    }
  }

  return {
    estimate: { id: mine?.id ?? null, row },
    choose,
    refreshPdf,
    oldPdf: refreshPdf && !typedRow ? mine?.pdf_path ?? null : null,
    lines,
    warnings,
  };
}
