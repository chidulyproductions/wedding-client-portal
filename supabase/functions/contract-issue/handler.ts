// contract-issue (admin only): issue a contract, rebuild a signed PDF, or
// attach a paper-signed PDF. Design: docs/designs/booking-page.md.
import { bearer } from "../_shared/admin.ts";
import { CURRENT_TEMPLATE, MissingFieldsError, renderContract, sha256Hex, TEMPLATES } from "../_shared/contract/render.js";
import { buildContractPdf } from "../_shared/contract/pdf.ts";
import { signedPdfBytes, type Store, type Terms } from "../_shared/contract/store.ts";

export type Deps = { isAdmin(token: string): Promise<boolean>; store: Store; now(): Date; uuid(): string };

export const cors = {
  "Access-Control-Allow-Origin": "https://clients.chiduly.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_PDF = 10 * 1024 * 1024;
const isPdf = (b: Uint8Array) => new TextDecoder().decode(b.slice(0, 5)) === "%PDF-";
const TERM_KEYS: (keyof Terms)[] = ["late_fee_pct", "load_in_hours", "extra_labor_rate", "music_due_days", "timeline_due_days",
  "damage_due_days", "cancel_free_days", "cancel_full_days", "cancel_mid_pct", "reschedule_months", "force_majeure_months", "artist_name"];

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const token = bearer(req);
  if (!token) return json({ error: "sign in first" }, 401);
  if (!(await deps.isAdmin(token))) return json({ error: "admin only" }, 403);

  if ((req.headers.get("Content-Type") ?? "").startsWith("multipart/form-data")) return attach(req, deps);
  const body = await req.json().catch(() => ({}));
  if (body?.action === "issue") return issue(body, deps);
  if (body?.action === "rebuild") return rebuild(body, deps);
  return json({ error: "unknown action" }, 400);
}

async function issue(body: { clientId?: string; fields?: Record<string, string> }, deps: Deps): Promise<Response> {
  if (!UUID.test(String(body.clientId))) return json({ error: "bad clientId" }, 400);
  const terms = await deps.store.latestTerms();
  if (!terms || TERM_KEYS.some((k) => terms[k] === null || terms[k] === undefined)) {
    return json({ error: "Save your contract terms first." }, 400);
  }
  if (!terms.artist_signature_path) return json({ error: "Draw your Artist signature in Contract terms first." }, 400);
  const date = deps.now().toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", month: "long", day: "numeric", year: "numeric" });
  // The contract date is the day of Issue, set here; the browser's value is ignored.
  const fields = { ...(body.fields ?? {}), contract_date: date };
  let text: string;
  try {
    text = renderContract(TEMPLATES[CURRENT_TEMPLATE], fields, terms);
  } catch (e) {
    if (e instanceof MissingFieldsError) return json({ error: e.message, missing: e.keys }, 400);
    throw e;
  }
  const sha = await sha256Hex(text);
  const png = await deps.store.download(terms.artist_signature_path);
  if (!png) return json({ error: "Your Artist signature file is missing. Draw it again in Contract terms." }, 400);
  const issuedAt = deps.now().toISOString();
  const pdf = await buildContractPdf({ body: text, sha256: sha, issuedAt, artist: { name: terms.artist_name, date, png }, signers: [] });
  const path = `${body.clientId}/contracts/${deps.uuid()}.pdf`;
  await deps.store.upload(path, pdf, "application/pdf");
  const r = await deps.store.rpc("admin_issue_contract", {
    p_client_id: body.clientId, p_template_version: CURRENT_TEMPLATE, p_terms_version: terms.version,
    p_fields: fields, p_body: text, p_sha: sha, p_pdf_path: path,
  });
  if (!r.ok) return json({ error: r.error || "Issue failed." }, 500);
  return json({ contractId: r.data });
}

async function rebuild(body: { contractId?: string }, deps: Deps): Promise<Response> {
  if (!UUID.test(String(body.contractId))) return json({ error: "bad contractId" }, 400);
  const contract = await deps.store.contractById(body.contractId!);
  if (!contract || contract.source !== "issued") return json({ error: "No issued contract to rebuild." }, 404);
  const sigs = await deps.store.signatures(contract.id);
  if (sigs.some((s) => s.method !== "portal")) return json({ error: "This contract was signed by upload; its PDF is the upload." }, 400);
  const pdf = await signedPdfBytes(deps.store, contract, sigs);
  const path = `${contract.client_id}/contracts/${deps.uuid()}.pdf`;
  await deps.store.upload(path, pdf, "application/pdf");
  await deps.store.setSignedPdf(contract.id, path);
  return json({ path });
}

async function attach(req: Request, deps: Deps): Promise<Response> {
  const fd = await req.formData().catch(() => null);
  const clientId = String(fd?.get("clientId") ?? "");
  const file = fd?.get("file");
  if (fd?.get("action") !== "attach" || !UUID.test(clientId)) return json({ error: "bad request" }, 400);
  if (!(file instanceof File) || file.size > MAX_PDF) return json({ error: "Choose a PDF under 10 MB." }, 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isPdf(bytes)) return json({ error: "That file isn't a PDF." }, 400);
  const path = `${clientId}/contracts/${deps.uuid()}.pdf`;
  await deps.store.upload(path, bytes, "application/pdf");
  const r = await deps.store.rpc("admin_attach_signed_contract", { p_client_id: clientId, p_pdf_path: path });
  if (!r.ok) return json({ error: r.error || "Attach failed." }, 500);
  return json({ contractId: r.data });
}
