// The request handling for wave-sync, with every outside call passed in so
// each path is tested without Wave, a database or storage.
import { bearer } from "../_shared/admin.ts";
import { planSync, sameCouple, type Existing } from "./plan.ts";
import type { WaveDoc, WavePayment } from "./wave.ts";

export type ClientRow = { id: string; name: string; chosen_estimate_id: string | null; wedding_date?: string | null; balance_days?: number };
export type Deps = {
  isAdmin: (token: string) => Promise<boolean>;
  getClient: (clientId: string) => Promise<ClientRow | null>;
  findDoc: (number: string) => Promise<WaveDoc | null>;
  load: (clientId: string) => Promise<Omit<Existing, "chosenId">>;
  // Whether another wedding's estimate is already backed by this Wave document.
  usedElsewhere: (waveId: string, clientId: string) => Promise<boolean>;
  storePdf: (clientId: string, url: string) => Promise<string>; // returns the storage path
  removePdf: (path: string) => Promise<void>;
  saveEstimate: (clientId: string, id: string | null, row: Record<string, unknown>) => Promise<string>;
  choose: (clientId: string, estimateId: string) => Promise<boolean>; // false: someone picked meanwhile
  saveLine: (clientId: string, id: string | null, row: Record<string, unknown>) => Promise<void>;
  // Every payment on the invoice now; ones it no longer has are crossed out.
  // Returns how many recorded payments Wave no longer shows as plainly paid.
  saveRecords: (clientId: string, docId: string, payments: (WavePayment | { id: string; held: true })[], readAt: string) => Promise<number>;
};

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  if (!(await deps.isAdmin(bearer(req)))) return json({ error: "admins only" }, 403);

  const body = await req.json().catch(() => ({}));
  const number = String(body?.number ?? "").trim();
  if (!UUID.test(String(body?.clientId ?? ""))) return json({ error: "bad clientId" }, 400);
  if (!number || number.length > 40) return json({ error: "Type the Wave invoice or estimate number." }, 400);

  const waveId = body?.waveId == null ? null : String(body.waveId);
  let client: ClientRow | null;
  try {
    client = await deps.getClient(body.clientId);
  } catch (e) {
    console.error("wave-sync: client read failed:", e);
    return json({ error: `Couldn't read the wedding (${msg(e)}). Nothing was changed.` }, 500);
  }
  if (!client) return json({ error: "No such wedding." }, 404);

  const readAt = new Date().toISOString();
  let doc: WaveDoc | null;
  try {
    doc = await deps.findDoc(number);
  } catch (e) {
    console.error("wave-sync: Wave lookup failed:", e);
    return json({ error: `Couldn't reach Wave (${msg(e)}). Nothing was changed.` }, 502);
  }
  // Nothing can be pulled from a deleted invoice, so its recorded payments stay until crossed out by hand.
  const deleted = " If you deleted the old one in Wave, cross out its payments under Payment records.";
  if (!doc) return json({ error: `Wave has no invoice or estimate numbered ${number}.${waveId ? deleted : ""}` }, 404);
  // "Pull again" sends the id it pulled last time: a number renumbered or
  // reused in Wave must not quietly swap in a different document.
  if (waveId && doc.id !== waveId) {
    return json({ error: `Wave #${number} is now a different document than the one pulled before. Nothing was changed.${deleted}` }, 409);
  }
  if (!sameCouple(client.name, doc.customer) && body?.confirm !== true) {
    return json({ needsConfirm: true, error: `Wave #${number} is for ${doc.customer}, not ${client.name}.` }, 409);
  }

  let existing: Omit<Existing, "chosenId">;
  try {
    // One Wave document belongs to one wedding.
    if (await deps.usedElsewhere(doc.id, client.id)) {
      return json({ error: `Wave #${number} is already pulled into another wedding. Nothing was changed.` }, 409);
    }
    existing = await deps.load(client.id);
  } catch (e) {
    console.error("wave-sync: load failed:", e);
    return json({ error: `Couldn't read the wedding's estimates (${msg(e)}). Nothing was changed.` }, 500);
  }
  // One invoice lives in one tool for life (docs/plans/leave-wave.md).
  if (doc.kind === "invoice" && existing.estimates.some((e) => e.kind === "invoice")) {
    return json({ error: "This wedding's invoice was made in the portal, so a Wave invoice can't be added. Nothing was changed." }, 409);
  }
  const plan = planSync(doc, { ...existing, chosenId: client.chosen_estimate_id, weddingDate: client.wedding_date ?? null, balanceDays: client.balance_days });
  const warnings = [...plan.warnings];
  const row = { ...plan.estimate.row };

  // The PDF first, so the estimate row is written once with its path. A PDF
  // that won't download leaves the old one in place.
  let newPdf: string | null = null;
  if (plan.refreshPdf && doc.pdfUrl) {
    try {
      newPdf = await deps.storePdf(client.id, doc.pdfUrl);
      row.pdf_path = newPdf;
    } catch (e) {
      console.error("wave-sync: PDF copy failed:", e);
      warnings.push("The PDF couldn't be copied from Wave, so the old one (if any) stays. Pull again to retry.");
      // Keep the old modified time, so the next pull sees a change and retries.
      delete row.wave_modified_at;
    }
  }

  let estimateId: string;
  try {
    estimateId = await deps.saveEstimate(client.id, plan.estimate.id, row);
  } catch (e) {
    console.error("wave-sync: estimate save failed:", e);
    if (newPdf) await deps.removePdf(newPdf).catch(() => {});
    return json({ error: `Couldn't save the estimate (${msg(e)}). Nothing was changed.` }, 500);
  }
  if (newPdf && plan.oldPdf) {
    await deps.removePdf(plan.oldPdf).catch((e) => {
      console.error("wave-sync: old PDF removal failed:", e);
      warnings.push(`The old PDF (${plan.oldPdf}) couldn't be removed; delete it from client-docs by hand.`);
    });
  }

  // From here a failure leaves the estimate saved; pulling again finishes the
  // job, because every write matches on its Wave id.
  let lines = plan.lines;
  try {
    // If the couple picked another package between the read and now, the
    // payment lines belong to their pick, not this invoice.
    if (plan.choose && !(await deps.choose(client.id, estimateId))) {
      lines = [];
      warnings.push("The couple picked a package while this ran, so no payment lines were written. Pull again.");
    }
    for (const l of lines) await deps.saveLine(client.id, l.id, l.row);
  } catch (e) {
    console.error("wave-sync: payment lines failed:", e);
    return json({ error: `The estimate was saved, but the payment lines weren't (${msg(e)}). Pull again.` }, 500);
  }

  // The money that arrived, whichever package is chosen. After the lines: a typed
  // line this invoice took over has dropped its own record by now, so a failure
  // here leaves a payment missing (the admin page says so), never counted twice.
  if (doc.kind === "invoice") {
    try {
      const held = await deps.saveRecords(client.id, doc.id, [
        ...doc.payments.filter((p) => p.amount !== 0),
        ...doc.unsettled.map((id) => ({ id, held: true as const })),
      ], readAt);
      if (held) warnings.push(`Wave no longer shows ${held === 1 ? "a recorded payment" : `${held} recorded payments`} as paid. The payment records were left as they were: check ${held === 1 ? "it" : "them"} in Wave, and cross out anything you didn't keep.`);
    } catch (e) {
      console.error("wave-sync: payment records failed:", e);
      return json({ error: `The estimate and payment lines were saved, but the payment records weren't (${msg(e)}). Pull again.` }, 500);
    }
  }

  return json({
    ok: true, kind: doc.kind, number: doc.number, estimateId, label: row.label ?? null,
    total: doc.total, lines: lines.length, chosen: plan.choose && lines === plan.lines, warnings,
  });
}
