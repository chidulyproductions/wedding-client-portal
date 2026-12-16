// contract-sign: a couple member signs their contract on the page, or uploads
// a signed copy. Membership is proved by contract_for_signing, called with the
// member's own token; the write is record_contract_signature (service role),
// one transaction. Time and IP come from the server, never the page.
import { bearer } from "../_shared/admin.ts";
import { escapeHtml } from "../_shared/email.ts";
import { signedPdfBytes, type Store } from "../_shared/contract/store.ts";
import { pngSize } from "../_shared/contract/pdf.ts";

export type Signable = {
  contract_id: string; client_id: string; client_name: string; wedding_date: string; body_sha256: string; status: string;
  member_id: string; member_email: string; member_name: string | null;
  already_signed: boolean; has_upload: boolean; any_signed: boolean;
};
export type Deps = { store: Store; uuid(): string; sendChris(subject: string, html: string): Promise<boolean> };

export const cors = {
  "Access-Control-Allow-Origin": "https://clients.chiduly.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STALE = { error: "Your contract was updated. Refresh to read the new version.", stale: true };
const MAX_PNG = 300 * 1024, MAX_PDF = 10 * 1024 * 1024, MAX_SIG_W = 3000, MAX_SIG_H = 1200;
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const isPng = (b: Uint8Array) => b.length > 8 && PNG_MAGIC.every((x, i) => b[i] === x);
const isPdf = (b: Uint8Array) => new TextDecoder().decode(b.slice(0, 5)) === "%PDF-";

// The signer's address for the signing record. Cloudflare (in front of
// Supabase's functions) sets cf-connecting-ip itself and replaces any value a
// caller sends; the start of X-Forwarded-For is whatever the caller wrote, so it
// is only a fallback. Checked on the deployed function: see ERRORS.md.
export function clientIp(req: Request): string | null {
  const cf = req.headers.get("cf-connecting-ip");
  if (cf) return cf.trim() || null;
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim() || null;
  return null;
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const token = bearer(req);
  if (!token) return json({ error: "sign in first" }, 401);
  // Refuse a body bigger than any real request before reading it (the caller isn't verified yet).
  if (Number(req.headers.get("content-length") ?? 0) > MAX_PDF + 1024 * 1024) return json({ error: "That file is too big." }, 413);
  const fd = await req.formData().catch(() => null);
  if (!fd) return json({ error: "bad request" }, 400);
  const mode = String(fd.get("mode") ?? "");
  const contractId = String(fd.get("contractId") ?? "");
  const sha = String(fd.get("sha256") ?? "");
  if (!UUID.test(contractId) || !/^[0-9a-f]{64}$/.test(sha) || (mode !== "draw" && mode !== "upload")) {
    return json({ error: "bad request" }, 400);
  }

  const who = await deps.store.userRpc(token, "contract_for_signing", { p_contract_id: contractId });
  const row = who.ok && Array.isArray(who.data) ? (who.data[0] as Signable | undefined) : undefined;
  if (!row) return json({ error: "You can't sign this contract." }, 403);
  if (row.status === "superseded") return json(STALE, 409);
  if (row.body_sha256 !== sha) return json(STALE, 409);
  if (row.has_upload) return json({ error: "This contract is already signed." }, 409);
  if (row.already_signed) return json({ error: "You've already signed this contract." }, 409);
  if (mode === "upload" && row.any_signed) return json({ error: "This contract is already signed." }, 409);

  const ip = clientIp(req);
  const ua = (req.headers.get("user-agent") ?? "").slice(0, 500) || null;
  let args: Record<string, unknown>;
  let stored = "";

  if (mode === "draw") {
    const typedName = String(fd.get("typedName") ?? "").trim().replace(/\s+/g, " ");
    const sig = fd.get("signature");
    if (fd.get("consent") !== "yes") return json({ error: "Tick the box to agree to sign electronically." }, 400);
    if (typedName.length < 2 || typedName.length > 120) return json({ error: "Type your full legal name." }, 400);
    if (!(sig instanceof File) || sig.size > MAX_PNG) return json({ error: "Draw your signature." }, 400);
    const png = new Uint8Array(await sig.arrayBuffer());
    if (!isPng(png)) return json({ error: "Draw your signature." }, 400);
    const size = pngSize(png);
    // The pad makes images of about 1500×450 at most; anything far bigger is not from it.
    if (!size || size.width > MAX_SIG_W || size.height > MAX_SIG_H) return json({ error: "Draw your signature." }, 400);
    const path = `${row.client_id}/contracts/sig-${deps.uuid()}.png`;
    await deps.store.upload(path, png, "image/png");
    stored = path;
    args = { p_typed_name: typedName, p_signature_path: path, p_uploaded_pdf_path: null, p_method: "portal" };
  } else {
    const file = fd.get("file");
    if (!(file instanceof File) || file.size > MAX_PDF) return json({ error: "Choose a PDF under 10 MB." }, 400);
    const pdf = new Uint8Array(await file.arrayBuffer());
    if (!isPdf(pdf)) return json({ error: "That file isn't a PDF." }, 400);
    const path = `${row.client_id}/contracts/upload-${deps.uuid()}.pdf`;
    await deps.store.upload(path, pdf, "application/pdf");
    stored = path;
    args = { p_typed_name: null, p_signature_path: null, p_uploaded_pdf_path: path, p_method: "upload" };
  }

  const r = await deps.store.rpc("record_contract_signature", {
    p_contract_id: contractId, p_member_id: row.member_id, p_email: row.member_email, p_ip: ip, p_user_agent: ua, p_sha: sha, ...args,
  });
  if (!r.ok) {
    // Nothing recorded, so the file is junk: remove it (best effort).
    await deps.store.remove(stored).catch((e) => console.error("contract-sign: cleanup failed", e));
    if (/stale/.test(r.error)) return json(STALE, 409);
    if (/closed/.test(r.error)) return json({ error: "This contract is already signed." }, 409);
    if (r.status === 409 || /duplicate|23505/.test(r.error)) return json({ error: "You've already signed this contract." }, 409);
    return json({ error: "Your signature didn't save. Try again." }, 500);
  }

  // The signature is recorded. A failed PDF or email never undoes it: admin has Rebuild PDF.
  let pdfOk = mode === "upload";
  if (mode === "draw") {
    try {
      const contract = await deps.store.contractById(contractId);
      if (contract) {
        // Partners signing at the same moment each build from the signatures they
        // can see, and the slower save wins. So after saving, look again: if a
        // signature arrived meanwhile, build once more so the PDF has everyone.
        let sigs = await deps.store.signatures(contractId);
        for (let attempt = 0; attempt < 3; attempt++) {
          const bytes = await signedPdfBytes(deps.store, contract, sigs);
          const path = `${row.client_id}/contracts/${deps.uuid()}.pdf`;
          await deps.store.upload(path, bytes, "application/pdf");
          await deps.store.setSignedPdf(contractId, path);
          const now = await deps.store.signatures(contractId);
          if (now.length === sigs.length) { pdfOk = true; break; }
          sigs = now;
        }
      }
    } catch (e) { console.error("contract-sign: PDF build failed", e); }
  }
  const name = mode === "draw" ? String(args.p_typed_name) : (row.member_name ?? row.member_email);
  const how = mode === "draw" ? "signed on the page" : "uploaded a signed copy (check it)";
  await deps.sendChris(`Contract signed: ${row.client_name}`,
    `<p><b>${escapeHtml(name)}</b> ${how} for <b>${escapeHtml(row.client_name)}</b> (${escapeHtml(row.wedding_date)}).</p>` +
    `<p>Open the wedding in the admin page to download it.</p>`).catch((e) => console.error("contract-sign: email failed", e));
  return json({ signed: true, pdf: pdfOk });
}
