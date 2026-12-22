// Service-role database and Storage calls for the two contract functions.
// Kept out of the handlers so the handlers can be tested with fakes.
import type { ServiceEnv } from "../admin.ts";
import { buildContractPdf, type PdfSigner } from "./pdf.ts";

export type Terms = {
  version: number; late_fee_pct: number; load_in_hours: number | null; extra_labor_rate: number | null; music_due_days: number | null;
  timeline_due_days: number; damage_due_days: number; cancel_free_days: number | null; cancel_refund_days: number | null; cancel_full_days: number;
  cancel_mid_pct: number; balance_due_days?: number | null; refund_due_days?: number | null; reschedule_months: number; force_majeure_months: number; artist_name: string;
  artist_signature_path: string | null;
};
export type ContractRow = {
  id: string; client_id: string; source: "issued" | "uploaded"; template_version: string | null; terms_version: number | null;
  body: string | null; body_sha256: string | null; status: "issued" | "signed" | "superseded";
  issued_at: string; signed_at: string | null; unsigned_pdf_path: string | null; signed_pdf_path: string | null;
};
export type SigRow = {
  id: string; contract_id: string; member_id: string | null; email: string | null; typed_name: string | null;
  signature_path: string | null; uploaded_pdf_path: string | null; method: "portal" | "upload" | "admin_upload";
  signed_at: string; ip: string | null; user_agent: string | null; text_sha256: string | null;
};
export type Store = {
  latestTerms(): Promise<Terms | null>;
  termsByVersion(v: number): Promise<Terms | null>;
  contractById(id: string): Promise<ContractRow | null>;
  signatures(contractId: string): Promise<SigRow[]>;
  rpc(fn: string, args: Record<string, unknown>): Promise<{ ok: boolean; status: number; data: unknown; error: string }>;
  userRpc(token: string, fn: string, args: Record<string, unknown>): Promise<{ ok: boolean; data: unknown }>;
  setSignedPdf(id: string, path: string): Promise<void>;
  upload(path: string, bytes: Uint8Array, type: string): Promise<void>;
  download(path: string): Promise<Uint8Array | null>;
  remove(path: string): Promise<void>;
};

export function makeStore(env: ServiceEnv, anonKey: string): Store {
  const svc = { apikey: env.serviceKey, Authorization: `Bearer ${env.serviceKey}` };
  const eq = (v: string | number) => `eq.${encodeURIComponent(String(v))}`;
  async function get<T>(path: string): Promise<T[]> {
    const res = await fetch(`${env.url}/rest/v1/${path}`, { headers: svc });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    return await res.json();
  }
  return {
    async latestTerms() { return (await get<Terms>("contract_terms?select=*&order=version.desc&limit=1"))[0] ?? null; },
    async termsByVersion(v) { return (await get<Terms>(`contract_terms?select=*&version=${eq(v)}`))[0] ?? null; },
    async contractById(id) { return (await get<ContractRow>(`contracts?select=*&id=${eq(id)}`))[0] ?? null; },
    async signatures(contractId) { return await get<SigRow>(`contract_signatures?select=*&contract_id=${eq(contractId)}&order=signed_at.asc`); },
    async rpc(fn, args) {
      const res = await fetch(`${env.url}/rest/v1/rpc/${fn}`, {
        method: "POST", headers: { ...svc, "Content-Type": "application/json" }, body: JSON.stringify(args),
      });
      const text = await res.text();
      let data: unknown = null; try { data = JSON.parse(text); } catch { data = text; }
      const error = res.ok ? "" : String((data as { message?: string })?.message ?? text);
      return { ok: res.ok, status: res.status, data, error };
    },
    async userRpc(token, fn, args) {
      const res = await fetch(`${env.url}/rest/v1/rpc/${fn}`, {
        method: "POST", headers: { apikey: anonKey, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(args),
      });
      return { ok: res.ok, data: res.ok ? await res.json() : null };
    },
    async setSignedPdf(id, path) {
      const res = await fetch(`${env.url}/rest/v1/contracts?id=${eq(id)}`, {
        method: "PATCH", headers: { ...svc, "Content-Type": "application/json" }, body: JSON.stringify({ signed_pdf_path: path }),
      });
      if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    },
    async upload(path, bytes, type) {
      const res = await fetch(`${env.url}/storage/v1/object/client-docs/${path}`, {
        method: "POST", headers: { ...svc, "Content-Type": type, "x-upsert": "false" }, body: bytes as BodyInit,
      });
      if (!res.ok) throw new Error(`upload ${res.status} ${await res.text()}`);
    },
    async download(path) {
      const res = await fetch(`${env.url}/storage/v1/object/client-docs/${path}`, { headers: svc });
      return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
    },
    async remove(path) {
      const res = await fetch(`${env.url}/storage/v1/object/client-docs/${path}`, { method: "DELETE", headers: svc });
      if (!res.ok) throw new Error(`remove ${res.status} ${await res.text()}`);
    },
  };
}

// The signed PDF for an issued contract, rebuilt from its frozen body and
// every portal signature so far.
export async function signedPdfBytes(store: Store, contract: ContractRow, sigs: SigRow[]): Promise<Uint8Array> {
  const terms = contract.terms_version ? await store.termsByVersion(contract.terms_version) : null;
  // A stored image that can't be fetched fails the build: a signed PDF with a
  // blank signature line would look complete and isn't.
  const need = async (path: string) => {
    const bytes = await store.download(path);
    if (!bytes) throw new Error(`signature image missing: ${path}`);
    return bytes;
  };
  const artistPng = terms?.artist_signature_path ? await need(terms.artist_signature_path) : null;
  const signers: PdfSigner[] = [];
  for (const s of sigs) {
    signers.push({
      name: s.typed_name ?? "Signed copy", email: s.email, method: s.method, signedAt: s.signed_at,
      ip: s.ip, userAgent: s.user_agent, sha256: s.text_sha256,
      png: s.signature_path ? await need(s.signature_path) : null,
    });
  }
  return buildContractPdf({
    body: contract.body ?? "", sha256: contract.body_sha256 ?? "", issuedAt: contract.issued_at,
    artist: { name: terms?.artist_name ?? "", date: new Date(contract.issued_at).toLocaleDateString("en-US",
      { timeZone: "America/Los_Angeles", month: "long", day: "numeric", year: "numeric" }), png: artistPng },
    signers,
  });
}
