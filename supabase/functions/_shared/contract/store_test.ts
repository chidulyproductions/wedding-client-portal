import { assertRejects } from "jsr:@std/assert@1";
import { signedPdfBytes, type ContractRow, type SigRow, type Store } from "./store.ts";

const contract: ContractRow = {
  id: "k", client_id: "c", source: "issued", template_version: "wedding-2026-v1", terms_version: 1, body: "# T\n\nBody",
  body_sha256: "ab".repeat(32), status: "signed", issued_at: "2026-12-15T20:00:00Z", signed_at: null, unsigned_pdf_path: null, signed_pdf_path: null,
};
const sig: SigRow = {
  id: "s", contract_id: "k", member_id: "m", email: "a@test.invalid", typed_name: "Ana", signature_path: "c/contracts/sig.png",
  uploaded_pdf_path: null, method: "portal", signed_at: "2026-12-16T01:00:00Z", ip: null, user_agent: null, text_sha256: null,
};

// Regression: a signature image that failed to download was silently left out of the signed PDF.
Deno.test("a missing signature image fails the build instead of leaving a blank line", async () => {
  const store = { termsByVersion: async () => null, download: async () => null } as unknown as Store;
  await assertRejects(() => signedPdfBytes(store, contract, [sig]));
});
Deno.test("a missing Artist signature fails the build too", async () => {
  const store = {
    termsByVersion: async () => ({ artist_name: "Chris D.", artist_signature_path: "_artist/a.png" }),
    download: async () => null,
  } as unknown as Store;
  await assertRejects(() => signedPdfBytes(store, contract, []));
});
