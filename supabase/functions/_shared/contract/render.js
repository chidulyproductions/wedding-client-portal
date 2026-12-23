// Renders a contract template into its final plain text. Pure and shared:
// the Booking page, the admin preview and the Edge Functions all import this
// file, so every copy shows the same words. scripts/build.sh copies it into the
// site's assets, under contract/.
import { TEMPLATE_2026_V1 } from "./template-2026-v1.js";
import { TEMPLATE_2026_V2 } from "./template-2026-v2.js";
import { TEMPLATE_2026_V3 } from "./template-2026-v3.js";

export const TEMPLATES = Object.fromEntries([TEMPLATE_2026_V1, TEMPLATE_2026_V2, TEMPLATE_2026_V3].map((t) => [t.version, t]));
export const CURRENT_TEMPLATE = TEMPLATE_2026_V3.version;

export const FIELDS = [
  { key: "contract_date", label: "Contract date (set on Issue)" },
  { key: "artist", label: "Artist" },
  { key: "purchaser", label: "Purchaser (full legal names)" },
  { key: "place_1", label: "Place of engagement, line 1" },
  { key: "place_2", label: "Place, line 2", optional: true },
  { key: "place_3", label: "Place, line 3", optional: true },
  { key: "event_date", label: "Date" },
  { key: "performance_window", label: "Performance window (include an end time)" },
  { key: "purchaser_contact", label: "Purchaser email / phone" },
  { key: "day_of_contact", label: "Day-of contact" },
  { key: "guest_count", label: "Approximate guest count" },
  { key: "wave_invoice_no", label: "Estimate / invoice no." },
  { key: "total_fee", label: "Total fee" },
  { key: "paid_to_date", label: "Paid to date", optional: true },
  { key: "balance_due", label: "Balance due, with Paid to date", optional: true },
  { key: "travel_from", label: "Airfare from" },
  { key: "travel_to", label: "Airfare to" },
  { key: "travel_cap", label: "Transportation cap" },
  { key: "lodging", label: "Lodging" },
  { key: "supplied_music_due", label: "Purchaser-supplied music due by" },
];

export const TERM_FIELDS = [
  { key: "late_fee_pct", label: "Late fee (% per month)", kind: "pct" },
  { key: "load_in_hours", label: "Load-in starts (hours before)", kind: "num" },
  { key: "extra_labor_rate", label: "Extra labor rate ($)", kind: "money" },
  { key: "music_due_days", label: "Music selections due (days before)", kind: "int" },
  { key: "timeline_due_days", label: "Final timeline due (days before)", kind: "int" },
  { key: "damage_due_days", label: "Damage payment due (days after invoice)", kind: "int" },
  { key: "balance_due_days", label: "Balance due (days before the event)", kind: "int" },
  { key: "cancel_free_days", label: "Cancel: nothing more owed at this many days or more", kind: "int" },
  { key: "cancel_refund_days", label: "Cancel: full refund within this many days of signing", kind: "int" },
  { key: "cancel_full_days", label: "Cancel: 100% owed at fewer than this many days before the event (also the cutoff for a full refund and a free date change)", kind: "int" },
  { key: "cancel_mid_pct", label: "Cancel: % owed in between", kind: "pct" },
  { key: "refund_due_days", label: "Refunds paid within (days)", kind: "int" },
  { key: "reschedule_months", label: "Reschedule window (months)", kind: "int" },
  { key: "force_majeure_months", label: "Force majeure window (months)", kind: "int" },
  { key: "artist_name", label: "Your printed name (Artist block)", kind: "text" },
];

// v1 named no list of its own: it uses the original twelve.
const V1_TERMS = ["late_fee_pct", "load_in_hours", "extra_labor_rate", "music_due_days", "timeline_due_days", "damage_due_days",
  "cancel_free_days", "cancel_full_days", "cancel_mid_pct", "reschedule_months", "force_majeure_months", "artist_name"];

// The terms a template uses, in the order the admin form shows them.
export function termFieldsFor(template) {
  const keys = template?.terms ?? V1_TERMS;
  return keys.map((k) => TERM_FIELDS.find((f) => f.key === k));
}

// A plain-words reason a set of terms can't be saved, or null when it's fine.
// Mirrors the database checks so Chris never sees a raw constraint name.
export function termsProblem(template, terms) {
  for (const f of termFieldsFor(template)) {
    const v = terms?.[f.key];
    if (v === null || v === undefined || String(v).trim() === "") return `Fill in: ${f.label}`;
    if (f.kind === "text") {
      const len = String(v).trim().length;
      if (len < 2 || len > 120) return `${f.label}: 2 to 120 characters.`;
      continue;
    }
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return `${f.label}: enter a number, 0 or more.`;
    if (f.kind === "int" && !Number.isInteger(n)) return `${f.label}: a whole number, please.`;
    if (f.kind === "pct" && n > 100) return `${f.label}: between 0 and 100.`;
    if (f.key === "balance_due_days" && n > 365) return `${f.label}: 365 or fewer.`;
    if (["cancel_refund_days", "cancel_full_days", "cancel_free_days", "damage_due_days", "balance_due_days", "refund_due_days", "reschedule_months", "force_majeure_months"].includes(f.key) && n === 0) {
      return `${f.label}: more than 0.`;
    }
  }
  if (termFieldsFor(template).some((f) => f.key === "cancel_free_days") && Number(terms.cancel_full_days) >= Number(terms.cancel_free_days)) {
    return "The 100%-owed number must be smaller than the nothing-more-owed number.";
  }
  return null;
}

export class MissingFieldsError extends Error {
  constructor(keys) {
    // The admin page shows this message, so it names fields the way the form does.
    super(`Fill in: ${keys.map((k) => [...FIELDS, ...TERM_FIELDS].find((f) => f.key === k)?.label ?? k).join(", ")}`);
    this.name = "MissingFieldsError";
    this.keys = keys;
  }
}

const money = (n) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(n));
const blank = (v) => v === null || v === undefined || String(v).trim() === "";
const none = (v) => blank(v) || /^n\/?a$/i.test(String(v).trim());
// A template line starting {{?a,b}} is optional: it goes away when every field
// it names is blank or N/A, and needs all of them when any is filled in.
const OPTIONAL_LINE = /^\{\{\?([\w,]+)\}\}/;

function termText(f, v) {
  if (f.kind === "pct") return `${Number(v)}%`;
  if (f.kind === "money") return money(v);
  return String(v).trim();
}

export function renderContract(template, fields, terms) {
  const values = {};
  const missing = [];
  const source = template.text.split("\n");
  const groups = source.map((l) => OPTIONAL_LINE.exec(l)?.[1].split(",")).filter(Boolean);
  const grouped = new Set(groups.flat());
  for (const f of FIELDS) {
    const v = fields?.[f.key];
    if (blank(v)) { if (!f.optional && !grouped.has(f.key)) missing.push(f.key); values[f.key] = ""; }
    else values[f.key] = String(v).trim();
  }
  for (const g of groups) {
    if (!g.every((k) => none(values[k]))) missing.push(...g.filter((k) => none(values[k])));
  }
  for (const f of termFieldsFor(template)) {
    const v = terms?.[f.key];
    if (blank(v)) missing.push(f.key);
    else values[f.key] = termText(f, v);
  }
  if (!blank(terms?.cancel_free_days)) values.cancel_mid_to = String(Number(terms.cancel_free_days) - 1);
  if (missing.length) throw new MissingFieldsError(missing);
  const lines = source.flatMap((raw) => {
    const group = OPTIONAL_LINE.exec(raw);
    if (group && group[1].split(",").every((k) => none(values[k]))) return [];
    const line = raw.replace(OPTIONAL_LINE, "");
    const optional = /^\{\{(\w+)\?\}\}$/.exec(line.trim());
    if (optional) return values[optional[1]] ? [values[optional[1]]] : [];  // an empty optional line goes away
    return [line.replace(/\{\{(\w+)\??\}\}/g, (_, k) => values[k] ?? "")];
  });
  return lines.join("\n");
}

const longDate = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

// What the form shows when a contract is reissued: the last contract's fields, but the
// fee, what's paid and the invoice number come from the wedding as it is now. A blank
// one never replaces what Chris typed.
export function reissueFields(saved, defaults) {
  if (!saved || !Object.keys(saved).length) return defaults;
  const now = {};
  if (!blank(defaults.total_fee)) now.total_fee = defaults.total_fee;
  if (!blank(defaults.wave_invoice_no)) now.wave_invoice_no = defaults.wave_invoice_no;
  if (!blank(defaults.paid_to_date)) Object.assign(now, { paid_to_date: defaults.paid_to_date, balance_due: defaults.balance_due });
  return { ...saved, ...now };
}
export function contractFieldDefaults({ wedding, chosen, planner }) {
  return {
    contract_date: "",
    artist: "Chi Duly Productions",
    purchaser: wedding?.name ?? "",
    place_1: wedding?.venue ?? "",
    place_2: "",
    place_3: "",
    event_date: wedding?.wedding_date ? longDate(wedding.wedding_date) : "",
    performance_window: "Per final timeline",
    purchaser_contact: wedding?.email ?? "",
    day_of_contact: planner ? [planner.display_name, planner.email].filter(Boolean).join(", ") : "",
    guest_count: "",
    wave_invoice_no: chosen?.number ?? chosen?.wave_number ?? "",
    total_fee: chosen && chosen.total !== null && chosen.total !== undefined ? money(chosen.total) : "",
    travel_from: "N/A",
    travel_to: "N/A",
    travel_cap: "N/A",
    lodging: "N/A",
    supplied_music_due: "",
  };
}

// The body as blocks for the page (built with textContent there).
export function contractBlocks(body) {
  const out = [];
  for (const chunk of String(body).split(/\n\s*\n/)) {
    let para = [];
    const flush = () => { if (para.length) { out.push({ type: "p", text: para.join("\n") }); para = []; } };
    for (const line of chunk.split("\n")) {
      if (line.startsWith("# ")) { flush(); out.push({ type: "title", text: line.slice(2) }); }
      else if (line.startsWith("## ")) { flush(); out.push({ type: "h", text: line.slice(3) }); }
      else if (line.startsWith("• ")) { flush(); out.push({ type: "li", text: line.slice(2) }); }
      else if (line.trim()) para.push(line);
    }
    flush();
  }
  return out;
}

export async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
