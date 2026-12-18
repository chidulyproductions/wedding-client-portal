import { assert, assertEquals } from "jsr:@std/assert@1";
import { clientIp, handle, type Deps, type Signable } from "./handler.ts";
import type { Store } from "../_shared/contract/store.ts";

const CID = "00000000-0000-0000-0000-0000000000f1";
const SHA = "ab".repeat(32);
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
const row: Signable = {
  contract_id: CID, client_id: "00000000-0000-0000-0000-0000000000c1", client_name: "Ana & Ben", wedding_date: "2027-06-05",
  body_sha256: SHA, status: "issued", member_id: "m1", member_email: "ana@test.invalid", member_name: "Ana",
  already_signed: false, has_upload: false, any_signed: false,
};

function fake(over: { signable?: Signable | null; rpc?: Store["rpc"] } = {}) {
  const calls = { rpc: [] as [string, Record<string, unknown>][], uploads: [] as string[], removed: [] as string[], emails: 0, signedPdf: 0 };
  const store = {
    latestTerms: async () => null, termsByVersion: async () => null,
    contractById: async () => ({ id: CID, client_id: row.client_id, source: "issued", template_version: "wedding-2026-v1", terms_version: 1,
      body: "# T\n\nBody", body_sha256: SHA, status: "signed", issued_at: "2026-12-15T20:00:00Z", signed_at: null, unsigned_pdf_path: null, signed_pdf_path: null }),
    signatures: async () => [],
    rpc: over.rpc ?? (async (fn: string, args: Record<string, unknown>) => { calls.rpc.push([fn, args]); return { ok: true, status: 200, data: "sig-id", error: "" }; }),
    userRpc: async () => ({ ok: true, data: over.signable === null ? [] : [over.signable ?? row] }),
    setSignedPdf: async () => { calls.signedPdf++; },
    upload: async (p: string) => { calls.uploads.push(p); },
    remove: async (p: string) => { calls.removed.push(p); },
    download: async () => null,
  } as unknown as Store;
  const deps: Deps = { store, uuid: () => "u1", sendChris: async () => { calls.emails++; return true; } };
  return { deps, calls };
}
function form(fields: Record<string, string | File>, headers: Record<string, string> = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return new Request("https://x/contract-sign", { method: "POST", headers: { Authorization: "Bearer tok", ...headers }, body: fd });
}
const draw = (extra: Record<string, string | File> = {}) => ({
  mode: "draw", contractId: CID, sha256: SHA, typedName: "Ana Example", consent: "yes",
  signature: new File([PNG], "sig.png", { type: "image/png" }), ...extra,
});

Deno.test("no token: 401", async () => {
  const { deps } = fake();
  const fd = new FormData(); fd.set("mode", "draw");
  assertEquals((await handle(new Request("https://x", { method: "POST", body: fd }), deps)).status, 401);
});
Deno.test("not this wedding's member: 403, nothing stored", async () => {
  const { deps, calls } = fake({ signable: null });
  assertEquals((await handle(form(draw()), deps)).status, 403);
  assertEquals(calls.uploads.length + calls.rpc.length, 0);
});
Deno.test("draw: stores the PNG, records with server IP and UA, emails Chris", async () => {
  const { deps, calls } = fake();
  const res = await handle(form(draw(), { "x-forwarded-for": "203.0.113.9, 10.0.0.1", "user-agent": "TestUA" }), deps);
  assertEquals(res.status, 200);
  assertEquals(calls.uploads[0], `${row.client_id}/contracts/sig-u1.png`);
  const [fn, args] = calls.rpc[0];
  assertEquals(fn, "record_contract_signature");
  assertEquals(args.p_method, "portal");
  assertEquals(args.p_ip, "203.0.113.9");
  assertEquals(args.p_user_agent, "TestUA");
  assertEquals(args.p_typed_name, "Ana Example");
  assertEquals(args.p_member_id, "m1");
  assertEquals(calls.emails, 1);
});
Deno.test("draw: consent, name and signature are required", async () => {
  const bads: Record<string, string | File>[] = [{ consent: "" }, { typedName: " A " }, { signature: new File(["nope"], "s.png", { type: "image/png" }) }];
  for (const bad of bads) {
    const { deps, calls } = fake();
    assertEquals((await handle(form(draw(bad)), deps)).status, 400);
    assertEquals(calls.rpc.length, 0);
  }
});
Deno.test("changed text: 409 stale before anything is stored", async () => {
  const { deps, calls } = fake();
  const res = await handle(form(draw({ sha256: "cd".repeat(32) })), deps);
  assertEquals(res.status, 409);
  assert((await res.json()).stale);
  assertEquals(calls.uploads.length, 0);
});
Deno.test("already signed by this member: 409", async () => {
  const { deps } = fake({ signable: { ...row, already_signed: true } });
  assertEquals((await handle(form(draw()), deps)).status, 409);
});
Deno.test("database says stale (reissued meanwhile): 409 stale", async () => {
  const { deps } = fake({ rpc: async () => ({ ok: false, status: 400, data: null, error: "stale" }) });
  const res = await handle(form(draw()), deps);
  assertEquals(res.status, 409);
  assert((await res.json()).stale);
});
Deno.test("upload: a PDF is recorded as an upload", async () => {
  const { deps, calls } = fake();
  const res = await handle(form({ mode: "upload", contractId: CID, sha256: SHA,
    file: new File([new TextEncoder().encode("%PDF-1.4 x")], "s.pdf", { type: "application/pdf" }) }), deps);
  assertEquals(res.status, 200);
  assertEquals(calls.rpc[0][1].p_method, "upload");
  assertEquals(calls.signedPdf, 0, "the upload is the signed PDF; nothing rebuilt");
});
Deno.test("upload onto a signed contract: 409", async () => {
  const { deps } = fake({ signable: { ...row, any_signed: true, status: "signed" } });
  const res = await handle(form({ mode: "upload", contractId: CID, sha256: SHA,
    file: new File([new TextEncoder().encode("%PDF-1.4 x")], "s.pdf", { type: "application/pdf" }) }), deps);
  assertEquals(res.status, 409);
});
Deno.test("clientIp prefers Cloudflare's own header, which a caller can't set", () => {
  // Regression: a caller-supplied X-Forwarded-For used to be stored as the signer's IP.
  assertEquals(clientIp(new Request("https://x", { headers: { "cf-connecting-ip": "198.51.100.3", "x-forwarded-for": "1.2.3.4, 198.51.100.3" } })), "198.51.100.3");
  assertEquals(clientIp(new Request("https://x", { headers: { "x-forwarded-for": "198.51.100.1, 10.0.0.2" } })), "198.51.100.1");
  assertEquals(clientIp(new Request("https://x")), null);
});
Deno.test("a refused signature removes the file it uploaded", async () => {
  const { deps, calls } = fake({ rpc: async () => ({ ok: false, status: 400, data: null, error: "closed" }) });
  assertEquals((await handle(form(draw()), deps)).status, 409);
  assertEquals(calls.removed, calls.uploads);
  const up = fake({ rpc: async () => ({ ok: false, status: 409, data: null, error: "duplicate key value (23505)" }) });
  await handle(form({ mode: "upload", contractId: CID, sha256: SHA,
    file: new File([new TextEncoder().encode("%PDF-1.4 x")], "s.pdf", { type: "application/pdf" }) }), up.deps);
  assertEquals(up.calls.removed.length, 1);
});

const pdfFile = (bytes = new TextEncoder().encode("%PDF-1.4 x")) => new File([bytes], "s.pdf", { type: "application/pdf" });

Deno.test("record refusals map to the right answer, and nothing is emailed", async () => {
  const cases: [string, number, number][] = [["closed", 400, 409], ["duplicate key value violates unique constraint", 409, 409], ["boom", 500, 500]];
  for (const [error, status, want] of cases) {
    const { deps, calls } = fake({ rpc: async () => ({ ok: false, status, data: null, error }) });
    assertEquals((await handle(form(draw()), deps)).status, want, error);
    assertEquals(calls.emails, 0, error);
  }
});
Deno.test("guards refuse before anything is stored", async () => {
  const big = new Uint8Array(10 * 1024 * 1024 + 1); big.set(new TextEncoder().encode("%PDF-"));
  const bigPng = new Uint8Array(300 * 1024 + 1); bigPng.set(PNG);
  const cases: [Record<string, string | File>, number][] = [
    [{ mode: "upload", contractId: CID, sha256: SHA, file: pdfFile(new TextEncoder().encode("hello")) }, 400],
    [{ mode: "upload", contractId: CID, sha256: SHA, file: pdfFile(big) }, 400],
    [draw({ signature: new File([bigPng], "s.png", { type: "image/png" }) }), 400],
    [draw({ mode: "fax" }), 400],
    [draw({ contractId: "nope" }), 400],
    [draw({ sha256: "short" }), 400],
  ];
  for (const [fields, want] of cases) {
    const { deps, calls } = fake();
    assertEquals((await handle(form(fields), deps)).status, want);
    assertEquals(calls.uploads.length + calls.rpc.length, 0);
  }
  const { deps } = fake();
  assertEquals((await handle(new Request("https://x", { method: "GET", headers: { Authorization: "Bearer tok" } }), deps)).status, 405);
});
Deno.test("a contract settled by upload can't be signed on the page", async () => {
  const { deps, calls } = fake({ signable: { ...row, has_upload: true, any_signed: true, status: "signed" } });
  assertEquals((await handle(form(draw()), deps)).status, 409);
  assertEquals(calls.uploads.length, 0);
});
Deno.test("a recorded signature stands even if the PDF or the email fails", async () => {
  const { deps } = fake();
  deps.store.setSignedPdf = async () => { throw new Error("storage down"); };
  deps.sendChris = async () => { throw new Error("resend down"); };
  const res = await handle(form(draw()), deps);
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { signed: true, pdf: false });
});

Deno.test("a huge-picture PNG under the byte limit is refused", async () => {
  const huge = PNG.slice(); new DataView(huge.buffer).setUint32(16, 8000); new DataView(huge.buffer).setUint32(20, 8000);
  const { deps, calls } = fake();
  assertEquals((await handle(form(draw({ signature: new File([huge], "s.png", { type: "image/png" }) })), deps)).status, 400);
  assertEquals(calls.uploads.length, 0);
});
Deno.test("an oversized request is refused before its body is read", async () => {
  const { deps } = fake();
  const req = new Request("https://x", { method: "POST", headers: { Authorization: "Bearer tok", "content-length": String(12 * 1024 * 1024) }, body: "x" });
  assertEquals((await handle(req, deps)).status, 413);
});
Deno.test("signing an old (reissued) contract says refresh", async () => {
  const { deps } = fake({ signable: { ...row, status: "superseded" } });
  const res = await handle(form(draw()), deps);
  assertEquals(res.status, 409);
  assert((await res.json()).stale);
});
Deno.test("if the partner signed meanwhile, the PDF is rebuilt with both", async () => {
  const { deps, calls } = fake();
  let n = 0;
  // First look: one signature; every later look: two (the partner signed during the build).
  deps.store.signatures = async () => (n++ === 0 ? [{} as never] : [{} as never, {} as never]);
  const res = await handle(form(draw()), deps);
  assertEquals(res.status, 200);
  assertEquals(calls.signedPdf, 2, "saved once per build; the second covers both");
});

// A planner is a member of the wedding but not a signer: contract_for_signing
// joins couple members only, so it returns no row for them (planner-access.md).
Deno.test("a planner (no signable row) can't sign or upload: 403, nothing stored or emailed", async () => {
  for (const fields of [draw(), { mode: "upload", contractId: CID, sha256: SHA,
    file: new File([new TextEncoder().encode("%PDF-1.4 x")], "s.pdf", { type: "application/pdf" }) }]) {
    const { deps, calls } = fake({ signable: null });
    assertEquals((await handle(form(fields), deps)).status, 403);
    assertEquals([calls.uploads.length, calls.rpc.length, calls.emails, calls.signedPdf], [0, 0, 0, 0]);
  }
});
