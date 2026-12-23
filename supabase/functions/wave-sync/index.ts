// wave-sync: the admin page's "Pull from Wave". Reads one invoice or estimate
// from Wave and writes the wedding's estimate, PDF and payment lines with the
// service role. Admin-only. Design: docs/designs/wave-sync.md.
//
// Secrets: WAVE_TOKEN (Chris's Wave personal access token) and
// WAVE_BUSINESS_ID (the "Chris Dudley att: Chi Duly Productions" business).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { isAdminToken, serviceEnv } from "../_shared/admin.ts";
import { handle } from "./handler.ts";
import { checkPdf, findDoc, MAX_PDF } from "./wave.ts";

const env = serviceEnv();
const WAVE = { token: Deno.env.get("WAVE_TOKEN") ?? "", businessId: Deno.env.get("WAVE_BUSINESS_ID") ?? "" };

const headers = (extra: Record<string, string> = {}) => ({
  apikey: env.serviceKey, Authorization: `Bearer ${env.serviceKey}`, ...extra,
});
async function rest(path: string, init: RequestInit = {}) {
  const res = await fetch(`${env.url}/rest/v1/${path}`, {
    ...init,
    headers: headers({ "Content-Type": "application/json", Prefer: "return=representation", ...(init.headers as Record<string, string> ?? {}) }),
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return res.status === 204 ? [] : await res.json();
}
const eq = (v: string) => `eq.${encodeURIComponent(v)}`;

Deno.serve((req) => handle(req, {
  isAdmin: (token) => isAdminToken(token, env),

  async getClient(id) {
    const rows = await rest(`clients?select=id,name,wedding_date,balance_days,chosen_estimate_id&id=${eq(id)}`);
    return rows[0] ?? null;
  },

  findDoc(number) {
    if (!WAVE.token || !WAVE.businessId) throw new Error("the Wave token isn't set up on the server");
    return findDoc(number, WAVE);
  },

  async load(clientId) {
    const [estimates, payments] = await Promise.all([
      rest(`estimates?select=id,label,total,deposit,sort,pdf_path,wave_id,wave_kind,wave_modified_at,number,kind&client_id=${eq(clientId)}`),
      rest(`payments?select=id,kind,label,amount,due_date,paid_on,note,wave_url,wave_id,sort&client_id=${eq(clientId)}`),
    ]);
    return { estimates, payments };
  },

  async usedElsewhere(waveId, clientId) {
    const rows = await rest(`estimates?select=id&wave_id=${eq(waveId)}&client_id=neq.${encodeURIComponent(clientId)}&limit=1`);
    return rows.length > 0;
  },

  async storePdf(clientId, url) {
    if (!url.startsWith("https://")) throw new Error("not an https PDF link");
    const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`Wave PDF answered ${res.status}`);
    if (Number(res.headers.get("content-length") ?? 0) > MAX_PDF) throw new Error("the PDF is over 10 MB");
    const bytes = new Uint8Array(await res.arrayBuffer());
    const bad = checkPdf(bytes, res.url || url); // the bytes decide, not the header
    if (bad) throw new Error(bad);
    const path = `${clientId}/${crypto.randomUUID()}.pdf`;
    const up = await fetch(`${env.url}/storage/v1/object/client-docs/${path}`, {
      method: "POST", headers: headers({ "Content-Type": "application/pdf", "x-upsert": "false" }), body: bytes,
    });
    if (!up.ok) throw new Error(`storage answered ${up.status} ${await up.text()}`);
    return path;
  },

  async removePdf(path) {
    const res = await fetch(`${env.url}/storage/v1/object/client-docs`, {
      method: "DELETE", headers: headers({ "Content-Type": "application/json" }), body: JSON.stringify({ prefixes: [path] }),
    });
    if (!res.ok) throw new Error(`storage answered ${res.status}`);
  },

  async saveEstimate(clientId, id, row) {
    const rows = id
      ? await rest(`estimates?id=${eq(id)}&client_id=${eq(clientId)}`, { method: "PATCH", body: JSON.stringify(row) })
      : await rest("estimates", { method: "POST", body: JSON.stringify({ ...row, client_id: clientId }) });
    if (!rows[0]?.id) throw new Error("the estimate row wasn't found");
    return rows[0].id;
  },

  async choose(clientId, estimateId) {
    // Like the admin page's "Set as chosen": Chris's pick, so no email to Chris.
    // Only while nothing is chosen, so a pick made meanwhile isn't overwritten.
    const now = new Date().toISOString();
    const rows = await rest(`clients?id=${eq(clientId)}&chosen_estimate_id=is.null`, {
      method: "PATCH",
      body: JSON.stringify({ chosen_estimate_id: estimateId, chosen_at: now, chosen_by: "Chris", pick_notified_at: now }),
    });
    return rows.length > 0;
  },

  async saveLine(clientId, id, row) {
    const rows = id
      ? await rest(`payments?id=${eq(id)}&client_id=${eq(clientId)}`, { method: "PATCH", body: JSON.stringify(row) })
      : await rest("payments", { method: "POST", body: JSON.stringify({ ...row, client_id: clientId }) });
    if (!rows.length) throw new Error("a payment line was deleted while this ran");
  },

  async saveRecords(clientId, docId, payments, readAt) {
    return await rest("rpc/sync_wave_records", {
      method: "POST", body: JSON.stringify({ p_client_id: clientId, p_doc_id: docId, p_rows: payments, p_read_at: readAt }),
    });
  },
}));
