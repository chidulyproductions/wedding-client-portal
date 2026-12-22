import { assertEquals } from "jsr:@std/assert@1";
import { linkErrorFromHash, pickWedding, previewDecision, previewLabel, previewWedding, safeNext, signinOutcome, urlWithoutEmptyHash, wantsPreview } from "../../assets/portal/session.js";

Deno.test("expired link is recognised", () => {
  assertEquals(linkErrorFromHash("#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired"), "expired");
  assertEquals(linkErrorFromHash("#error=server_error&error_code=unexpected_failure"), "error");
  assertEquals(linkErrorFromHash("#access_token=abc&type=magiclink"), null);
  assertEquals(linkErrorFromHash(""), null);
});

const a = { client_id: "c1", name: "A" };
const b = { client_id: "c2", name: "B" };

Deno.test("one wedding is picked", () => {
  assertEquals(pickWedding([a], null), { wedding: a });
});
Deno.test("requested wedding is picked", () => {
  assertEquals(pickWedding([a, b], "c2"), { wedding: b });
});
Deno.test("several weddings, none requested: choose", () => {
  assertEquals(pickWedding([a, b], null), { choose: [a, b] });
});
Deno.test("a request for someone else's wedding is ignored", () => {
  assertEquals(pickWedding([a], "c9"), { wedding: a });
});
Deno.test("no weddings", () => {
  assertEquals(pickWedding([], null), { none: true });
});

const O = "https://clients.example.test";
Deno.test("safeNext keeps same-origin paths", () => {
  assertEquals(safeNext("/home?x=1", O), "/home?x=1");
});
Deno.test("safeNext rejects off-origin and sign-in targets", () => {
  for (const bad of ["//evil.test", "/\\evil.test", "/\t/evil.test", "/\n/evil.test", "https://evil.test/x", "/", "/index.html", "", null, undefined]) {
    assertEquals(safeNext(bad, O), "/home", String(bad));
  }
});

Deno.test("sign-in request outcome: only a real send failure is reported as one", () => {
  assertEquals(signinOutcome(null), "sent");
  assertEquals(signinOutcome({ status: 429 }), "rate-limited");
  assertEquals(signinOutcome({ status: 400 }), "sent"); // unknown address / sign-ups off: stay neutral
  assertEquals(signinOutcome({ status: 422 }), "sent");
  assertEquals(signinOutcome({ status: 500 }), "failed");
  assertEquals(signinOutcome({ status: 503 }), "failed");
  assertEquals(signinOutcome({ status: 0, name: "AuthRetryableFetchError" }), "failed");
  assertEquals(signinOutcome({ message: "Failed to fetch" }), "failed"); // network error: no status
});

Deno.test("401 and 403 mean the link was not sent", () => {
  // A bad key or a captcha refusal: nothing went out, so say so.
  assertEquals(signinOutcome({ status: 401 }), "failed");
  assertEquals(signinOutcome({ status: 403 }), "failed");
});

Deno.test("the empty hash left by a sign-in link is dropped", () => {
  assertEquals(urlWithoutEmptyHash("https://x.test/home#"), "/home");
  assertEquals(urlWithoutEmptyHash("https://x.test/todos?x=1#"), "/todos?x=1");
  assertEquals(urlWithoutEmptyHash("https://x.test/home"), null);
  assertEquals(urlWithoutEmptyHash("https://x.test/home#section"), null);
});

// Admin preview: Chris opens a wedding he is not a member of.
Deno.test("preview only when the address names a wedding you are not in", () => {
  assertEquals(wantsPreview([a, b], "c9"), true);
  assertEquals(wantsPreview([], "c9"), true);
  assertEquals(wantsPreview([a, b], "c2"), false);
  assertEquals(wantsPreview([a], null), false);
  assertEquals(wantsPreview([], ""), false);
});

Deno.test("previewWedding gives a clients row the my_weddings shape", () => {
  const row = { id: "c9", client_key: "k", name: "Ana & Bo", wedding_date: "2027-05-15", venue: "V",
    locked: null, stage: "booked", chosen_estimate_id: "e1", chosen_at: "t", chosen_by: "Ana",
    email: "secret@x.test", portal_on: false };
  assertEquals(previewWedding(row), { client_id: "c9", client_key: "k", name: "Ana & Bo", wedding_date: "2027-05-15",
    venue: "V", locked: false, stage: "booked", chosen_estimate_id: "e1", chosen_at: "t", chosen_by: "Ana", role: "couple",
    open_music: true });
  assertEquals(previewWedding({ ...row, portal_on: true }).open_music, false);
  assertEquals(previewWedding({ ...row, portal_on: undefined }).open_music, false, "not read: assume the normal rules");
});

Deno.test("previewDecision: admin previews, others skip, errors are reported", () => {
  assertEquals(previewDecision({ data: true, error: null }), "preview");
  assertEquals(previewDecision({ data: false, error: null }), "skip");
  assertEquals(previewDecision({ data: null, error: null }), "skip");
  assertEquals(previewDecision({ data: null, error: { message: "network" } }), "error");
});

Deno.test("previewLabel says when the couple can't actually see this portal", () => {
  const on = { name: "Ana & Bo", portal_on: true, deleted_at: null, stage: "booked" };
  assertEquals(previewLabel(on), "Preview of Ana & Bo's portal (read-only)");
  assertEquals(previewLabel({ ...on, portal_on: false }), "Preview of Ana & Bo's portal (read-only · portal switched off)");
  assertEquals(previewLabel({ ...on, stage: "closed" }), "Preview of Ana & Bo's portal (read-only · closed)");
  assertEquals(previewLabel({ ...on, deleted_at: "2026-01-01" }), "Preview of Ana & Bo's portal (read-only · archived)");
  assertEquals(previewLabel(on, true), "Preview of Ana & Bo's portal (your changes here are saved)", "the Setup page, where Chris edits");
});
