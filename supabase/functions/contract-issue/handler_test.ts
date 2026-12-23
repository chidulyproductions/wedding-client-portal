import { assert, assertEquals } from "jsr:@std/assert@1";
import { handle, type Deps } from "./handler.ts";
import type { Store, Terms } from "../_shared/contract/store.ts";

const CLIENT = "00000000-0000-0000-0000-0000000000c1";
// A 1×1 PNG standing in for Chris's saved Artist signature.
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
const terms: Terms = {
  // v3 terms: the load-in, labor, music-due and free-days columns are left empty.
  version: 3, late_fee_pct: 1.5, load_in_hours: null, extra_labor_rate: null, music_due_days: null, timeline_due_days: 14,
  damage_due_days: 30, cancel_free_days: null, cancel_refund_days: 7, cancel_full_days: 90, balance_due_days: 30, refund_due_days: 60, cancel_mid_pct: 50, reschedule_months: 12,
  force_majeure_months: 12, artist_name: "Chris D.", artist_signature_path: "_artist/sig.png",
};
const fields = {
  artist: "Chi Duly Productions", purchaser: "Ana Example & Ben Example", place_1: "Test Lodge", event_date: "June 5, 2027",
  performance_window: "Per final timeline", purchaser_contact: "ana@test.invalid", day_of_contact: "Pat", guest_count: "120",
  wave_invoice_no: "123456", total_fee: "$4,000.00", travel_from: "N/A", travel_to: "N/A", travel_cap: "N/A", lodging: "N/A",
  supplied_music_due: "May 1, 2027",
};

function fake(over: Partial<Store> = {}) {
  const calls = { rpc: [] as [string, Record<string, unknown>][], uploads: [] as string[] };
  const store = {
    latestTerms: async () => terms,
    termsByVersion: async () => terms,
    contractById: async () => null,
    signatures: async () => [],
    rpc: async (fn: string, args: Record<string, unknown>) => { calls.rpc.push([fn, args]); return { ok: true, status: 200, data: "new-id", error: "" }; },
    userRpc: async () => ({ ok: false, data: null }),
    setSignedPdf: async () => {},
    upload: async (p: string) => { calls.uploads.push(p); },
    download: async () => PNG,
    remove: async () => {},
    ...over,
  } as Store;
  const deps: Deps = { isAdmin: async (t) => t === "admin", store, now: () => new Date("2026-12-15T20:00:00Z"), uuid: () => "u1" };
  return { deps, calls };
}
const post = (body: unknown, token = "admin") => new Request("https://x/contract-issue", {
  method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
});

Deno.test("non-admin is refused", async () => {
  const { deps, calls } = fake();
  assertEquals((await handle(post({ action: "issue", clientId: CLIENT, fields }, "couple"), deps)).status, 403);
  assertEquals(calls.rpc.length, 0);
});
Deno.test("issue: renders, stores the PDF, calls admin_issue_contract", async () => {
  const { deps, calls } = fake();
  const res = await handle(post({ action: "issue", clientId: CLIENT, fields }), deps);
  assertEquals(res.status, 200);
  assertEquals((await res.json()).contractId, "new-id");
  assertEquals(calls.uploads, [`${CLIENT}/contracts/u1.pdf`]);
  const [fn, args] = calls.rpc[0];
  assertEquals(fn, "admin_issue_contract");
  assertEquals(args.p_terms_version, 3);
  assertEquals(args.p_template_version, "wedding-2026-v3");
  assert(String(args.p_body).includes("Within 7 days of signing this contract, if the event is still 90 or more days away when Purchaser cancels"), "v3 cancellation wording");
  assert(String(args.p_body).includes("dated December 15, 2026 by and between"), "contract date set by the server");
  assertEquals(String(args.p_sha).length, 64);
});
Deno.test("issue: the browser's contract date is ignored", async () => {
  const { deps, calls } = fake();
  await handle(post({ action: "issue", clientId: CLIENT, fields: { ...fields, contract_date: "January 1, 1999" } }), deps);
  assert(!String(calls.rpc[0][1].p_body).includes("1999"));
});
Deno.test("issue: missing fields are named, nothing stored", async () => {
  const { deps, calls } = fake();
  const res = await handle(post({ action: "issue", clientId: CLIENT, fields: { ...fields, purchaser: "" } }), deps);
  assertEquals(res.status, 400);
  assertEquals((await res.json()).missing, ["purchaser"]);
  assertEquals(calls.uploads.length + calls.rpc.length, 0);
});
Deno.test("issue: terms saved before v3 are refused until the new ones are filled in", async () => {
  const { deps, calls } = fake({ latestTerms: async () => ({ ...terms, balance_due_days: null, refund_due_days: null }) });
  const res = await handle(post({ action: "issue", clientId: CLIENT, fields }), deps);
  assertEquals(res.status, 400);
  assertEquals(calls.uploads.length + calls.rpc.length, 0);
});
Deno.test("issue: no terms, no Artist signature, or its file is gone", async () => {
  assertEquals((await handle(post({ action: "issue", clientId: CLIENT, fields }), fake({ latestTerms: async () => null }).deps)).status, 400);
  // Terms saved before v2 have no refund window: Chris must save them again.
  const oldTerms = fake({ latestTerms: async () => ({ ...terms, cancel_refund_days: null }) });
  assertEquals((await handle(post({ action: "issue", clientId: CLIENT, fields }), oldTerms.deps)).status, 400);
  assertEquals(oldTerms.calls.uploads.length, 0);
  const noSig = fake({ latestTerms: async () => ({ ...terms, artist_signature_path: null }) });
  assertEquals((await handle(post({ action: "issue", clientId: CLIENT, fields }), noSig.deps)).status, 400);
  const gone = fake({ download: async () => null });
  assertEquals((await handle(post({ action: "issue", clientId: CLIENT, fields }), gone.deps)).status, 400);
  assertEquals(gone.calls.uploads.length + gone.calls.rpc.length, 0);
});
Deno.test("bad clientId: 400", async () => {
  const { deps } = fake();
  assertEquals((await handle(post({ action: "issue", clientId: "nope", fields }), deps)).status, 400);
});
Deno.test("attach: a PDF goes through admin_attach_signed_contract", async () => {
  const { deps, calls } = fake();
  const fd = new FormData();
  fd.set("action", "attach"); fd.set("clientId", CLIENT);
  fd.set("file", new File([new TextEncoder().encode("%PDF-1.4 test")], "signed.pdf", { type: "application/pdf" }));
  const res = await handle(new Request("https://x", { method: "POST", headers: { Authorization: "Bearer admin" }, body: fd }), deps);
  assertEquals(res.status, 200);
  assertEquals(calls.rpc[0][0], "admin_attach_signed_contract");
});
Deno.test("attach: not a PDF is refused", async () => {
  const { deps } = fake();
  const fd = new FormData();
  fd.set("action", "attach"); fd.set("clientId", CLIENT);
  fd.set("file", new File(["hello"], "x.pdf", { type: "application/pdf" }));
  assertEquals((await handle(new Request("https://x", { method: "POST", headers: { Authorization: "Bearer admin" }, body: fd }), deps)).status, 400);
});

const signedContract = {
  id: "00000000-0000-0000-0000-0000000000f1", client_id: CLIENT, source: "issued" as const, template_version: "wedding-2026-v1",
  terms_version: 3, body: "# T\n\nBody", body_sha256: "ab".repeat(32), status: "signed" as const, issued_at: "2026-12-15T20:00:00Z",
  signed_at: "2026-12-16T20:00:00Z", unsigned_pdf_path: null, signed_pdf_path: null,
};
const sig = (method: "portal" | "upload") => ({
  id: "s1", contract_id: signedContract.id, member_id: "m1", email: "ana@test.invalid", typed_name: "Ana Example", signature_path: null,
  uploaded_pdf_path: method === "upload" ? "x.pdf" : null, method, signed_at: "2026-12-16T20:00:00Z", ip: null, user_agent: null, text_sha256: null,
});

Deno.test("no token: 401", async () => {
  const { deps } = fake();
  const req = new Request("https://x", { method: "POST", body: JSON.stringify({ action: "issue" }) });
  assertEquals((await handle(req, deps)).status, 401);
});
Deno.test("rebuild: bad id, missing, uploaded, upload-signed", async () => {
  assertEquals((await handle(post({ action: "rebuild", contractId: "x" }), fake().deps)).status, 400);
  assertEquals((await handle(post({ action: "rebuild", contractId: signedContract.id }), fake().deps)).status, 404);
  const uploaded = fake({ contractById: async () => ({ ...signedContract, source: "uploaded" }) });
  assertEquals((await handle(post({ action: "rebuild", contractId: signedContract.id }), uploaded.deps)).status, 404);
  const byUpload = fake({ contractById: async () => signedContract, signatures: async () => [sig("upload")] });
  assertEquals((await handle(post({ action: "rebuild", contractId: signedContract.id }), byUpload.deps)).status, 400);
});
Deno.test("rebuild: builds and stores a new signed PDF", async () => {
  let saved = "";
  const { deps, calls } = fake({ contractById: async () => signedContract, signatures: async () => [sig("portal")],
    setSignedPdf: async (_id: string, path: string) => { saved = path; } });
  const res = await handle(post({ action: "rebuild", contractId: signedContract.id }), deps);
  assertEquals(res.status, 200);
  assertEquals(saved, `${CLIENT}/contracts/u1.pdf`);
  assertEquals(calls.uploads, [saved]);
});
Deno.test("issue or attach: a database failure is a 500", async () => {
  const failing = { rpc: async () => ({ ok: false, status: 500, data: null, error: "db down" }) };
  assertEquals((await handle(post({ action: "issue", clientId: CLIENT, fields }), fake(failing).deps)).status, 500);
  const fd = new FormData();
  fd.set("action", "attach"); fd.set("clientId", CLIENT);
  fd.set("file", new File([new TextEncoder().encode("%PDF-1.4 test")], "signed.pdf", { type: "application/pdf" }));
  assertEquals((await handle(new Request("https://x", { method: "POST", headers: { Authorization: "Bearer admin" }, body: fd }), fake(failing).deps)).status, 500);
});
Deno.test("attach: bad id or oversized file is refused before storing", async () => {
  for (const [id, size] of [["nope", 10], [CLIENT, 10 * 1024 * 1024 + 1]] as [string, number][]) {
    const { deps, calls } = fake();
    const bytes = new Uint8Array(size); bytes.set(new TextEncoder().encode("%PDF-"));
    const fd = new FormData();
    fd.set("action", "attach"); fd.set("clientId", id);
    fd.set("file", new File([bytes], "signed.pdf", { type: "application/pdf" }));
    assertEquals((await handle(new Request("https://x", { method: "POST", headers: { Authorization: "Bearer admin" }, body: fd }), deps)).status, 400);
    assertEquals(calls.uploads.length, 0);
  }
});
