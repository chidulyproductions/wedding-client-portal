// Reading one invoice or estimate from Wave's GraphQL API, turned into the
// plain shape plan.ts works on. normalize() is pure so it can be tested
// against a recorded response.

export type WaveItem = { name: string; description: string; qty: number; unitPrice: number };
export type WaveDiscount = { name: string; amount: number };
export type WavePayment = { id: string; date: string; amount: number; method: string | null };
export type WaveDoc = {
  kind: "invoice" | "estimate";
  id: string;
  status: string;
  number: string;
  title: string;
  customer: string;
  dueDate: string | null;
  modifiedAt: string;
  total: number;
  subtotal: number;
  amountDue: number;
  depositTotal: number | null; // estimates only
  items: WaveItem[];
  discounts: WaveDiscount[];
  payments: WavePayment[];
  unsettled: string[]; // ids of payments Wave shows as anything but paid
  pdfUrl: string | null;
  viewUrl: string | null;
};

const FIELDS = `id status title modifiedAt dueDate customer { name } total { value } subtotal { value }
  amountDue { value } pdfUrl viewUrl
  items { product { name } description quantity unitPrice }
  payments { id paymentDate amount memo paymentMethod state transactionType }`;

export const INVOICE_QUERY = `query($b: ID!, $n: String) { business(id: $b) {
  invoices(page: 1, pageSize: 10, invoiceNumber: $n) { edges { node { invoiceNumber ${FIELDS}
    discounts { name ... on FixedInvoiceDiscount { amount } ... on PercentageInvoiceDiscount { percentage } } } } } } }`;

export const ESTIMATE_QUERY = `query($b: ID!, $n: String) { business(id: $b) {
  estimates(page: 1, pageSize: 10, estimateNumber: $n) { edges { node { estimateNumber depositTotal { value } ${FIELDS}
    discounts { name ... on FixedEstimateDiscount { amount } ... on PercentageEstimateDiscount { percentage } } } } } } }`;

// Wave writes money as "5,000.00" and quantities as "4".
export function money(v: unknown): number {
  const n = Number(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
}
const round2 = (n: number) => Math.round(n * 100) / 100;

// Wave labels a manual payment CASH whatever it was; Chris writes the real
// method in the memo ("Paid via venmo").
const MEMO_METHODS: [RegExp, string][] = [
  [/venmo/i, "Venmo"], [/zelle/i, "Zelle"], [/paypal/i, "PayPal"], [/cash ?app/i, "Cash App"],
  [/che(ck|que)/i, "check"], [/\bcash\b/i, "cash"],
];
const WAVE_METHODS: Record<string, string> = {
  BANK_TRANSFER: "bank transfer", CREDIT_CARD: "card", CASH: "cash", CHEQUE: "check", PAYPAL: "PayPal",
};
export function paymentMethod(method: unknown, memo: unknown): string | null {
  for (const [re, name] of MEMO_METHODS) if (re.test(String(memo ?? ""))) return name;
  return WAVE_METHODS[String(method ?? "")] ?? null;
}

// What storePdf accepts from Wave: a real PDF within the bucket's 10 MB.
export const MAX_PDF = 10 * 1024 * 1024;
export function checkPdf(bytes: Uint8Array, finalUrl: string): string | null {
  if (!finalUrl.startsWith("https://")) return "the PDF link left https";
  if (bytes.length > MAX_PDF) return "the PDF is over 10 MB";
  if (String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") return "Wave didn't send a PDF";
  return null;
}

// deno-lint-ignore no-explicit-any
export function normalize(node: any, kind: "invoice" | "estimate"): WaveDoc {
  // A missing total would otherwise be saved as $0 and shown to the couple.
  if (!/^[\d,]+(\.\d+)?$/.test(String(node?.total?.value ?? "").trim())) throw new Error("Wave sent no total for this document");
  const subtotal = money(node.subtotal?.value);
  // A missing list must not read as "every payment was removed".
  if (kind === "invoice" && !Array.isArray(node.payments)) throw new Error("Wave sent no payment list for this invoice");
  const payments: WavePayment[] = [];
  const unsettled: string[] = [];
  for (const p of node.payments ?? []) {
    if (!p) continue;
    if (p.state && p.state !== "PAID") { // pending or failed: not money in hand
      unsettled.push(String(p.id));
      continue;
    }
    // A refund takes money back however Wave signs it.
    const amount = /REFUND/i.test(String(p.transactionType ?? "")) ? -Math.abs(money(p.amount)) : money(p.amount);
    payments.push({ id: String(p.id), date: String(p.paymentDate).slice(0, 10), amount, method: paymentMethod(p.paymentMethod, p.memo) });
  }
  return {
    kind,
    id: String(node.id),
    status: String(node.status ?? ""),
    number: String(kind === "invoice" ? node.invoiceNumber : node.estimateNumber),
    title: String(node.title ?? ""),
    customer: String(node.customer?.name ?? ""),
    dueDate: node.dueDate ?? null,
    modifiedAt: String(node.modifiedAt),
    total: money(node.total?.value),
    subtotal,
    amountDue: money(node.amountDue?.value),
    depositTotal: kind === "estimate" ? money(node.depositTotal?.value) : null,
    items: (node.items ?? []).map((i: { product?: { name?: string }; description?: string; quantity?: unknown; unitPrice?: unknown }) => ({
      name: String(i.product?.name ?? "").trim(),
      description: String(i.description ?? "").trim(),
      qty: money(i.quantity),
      unitPrice: money(i.unitPrice),
    })),
    discounts: (node.discounts ?? []).map((d: { name?: string; amount?: unknown; percentage?: unknown }) => ({
      // Chris bolds discount names in Wave ("**bonus uplights**").
      name: String(d.name ?? "").replace(/\*/g, "").trim() || "Discount",
      amount: d.amount !== undefined ? money(d.amount) : round2(subtotal * money(d.percentage) / 100),
    })),
    payments: payments.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)),
    unsettled,
    pdfUrl: node.pdfUrl || null,
    viewUrl: node.viewUrl || null,
  };
}

// Finds a document by the number Chris typed: invoices first, then estimates.
// Wave's number filter may match loosely, so only an exact match counts.
export async function findDoc(
  number: string,
  env: { token: string; businessId: string },
  fetchImpl: typeof fetch = fetch,
): Promise<WaveDoc | null> {
  for (const [kind, query, key, numField] of [
    ["invoice", INVOICE_QUERY, "invoices", "invoiceNumber"],
    ["estimate", ESTIMATE_QUERY, "estimates", "estimateNumber"],
  ] as const) {
    const res = await fetchImpl("https://gql.waveapps.com/graphql/public", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables: { b: env.businessId, n: number } }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`Wave answered ${res.status}`);
    const body = await res.json();
    if (body.errors?.length) throw new Error("Wave: " + body.errors.map((e: { message: string }) => e.message).join("; "));
    const edges = body.data?.business?.[key]?.edges ?? [];
    // deno-lint-ignore no-explicit-any
    const hit = edges.map((e: any) => e.node).find((n: any) => String(n[numField]).trim() === number);
    if (hit) return normalize(hit, kind);
  }
  return null;
}
