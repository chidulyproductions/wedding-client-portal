import { assertEquals } from "jsr:@std/assert@1";
import { handle, type Deps } from "./handler.ts";
import { normalize } from "./wave.ts";
import { INVOICE_NODE } from "./fixtures.ts";

const CID = "00000000-0000-0000-0000-0000000000c1";
const DOC = normalize(INVOICE_NODE, "invoice"); // Ana Smith and Ben Jones, $3,000, $1,500 paid

function deps(over: Partial<Deps> = {}) {
  const log: string[] = [];
  const d: Deps = {
    isAdmin: async (t) => t === "admin-token",
    getClient: async (id) => (id === CID ? { id, name: "Ana & Ben", chosen_estimate_id: null } : null),
    findDoc: async (n) => (n === "270101" ? DOC : null),
    load: async () => ({ estimates: [], payments: [] }),
    usedElsewhere: async () => false,
    storePdf: async () => { log.push("storePdf"); return `${CID}/new.pdf`; },
    removePdf: async (p) => { log.push("removePdf " + p); },
    saveEstimate: async (_c, id, row) => { log.push(`saveEstimate ${id} pdf=${row.pdf_path ?? "-"}`); return id ?? "e-new"; },
    choose: async (_c, id) => { log.push("choose " + id); return true; },
    saveLine: async (_c, id, row) => { log.push(`saveLine ${id} ${row.kind}`); },
    saveRecords: async (_c, docId, rows) => { log.push(`saveRecords ${docId} ${rows.map((r) => `${r.id}:${"held" in r ? "held" : r.amount}`).join(",")}`); return 0; },
    ...over,
  };
  return { d, log };
}
const req = (body: unknown, token = "admin-token") =>
  new Request("http://x/wave-sync", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });

Deno.test("admins only", async () => {
  const { d, log } = deps();
  assertEquals((await handle(req({ clientId: CID, number: "270101" }, "couple-token"), d)).status, 403);
  assertEquals((await handle(new Request("http://x", { method: "POST", body: "{}" }), d)).status, 403);
  assertEquals(log, []);
});

Deno.test("bad input", async () => {
  const { d } = deps();
  assertEquals((await handle(req({ clientId: "nope", number: "1" }), d)).status, 400);
  assertEquals((await handle(req({ clientId: CID, number: "  " }), d)).status, 400);
  assertEquals((await handle(req({ clientId: "00000000-0000-0000-0000-000000000000", number: "1" }), d)).status, 404);
  assertEquals((await handle(new Request("http://x", { method: "GET" }), d)).status, 405);
});

Deno.test("unknown number and Wave down change nothing", async () => {
  const { d, log } = deps({ findDoc: async () => { throw new Error("Wave answered 500"); } });
  const r = await handle(req({ clientId: CID, number: "270101" }), d);
  assertEquals(r.status, 502);
  assertEquals((await handle(req({ clientId: CID, number: "999" }), deps().d)).status, 404);
  assertEquals(log, []);
});

Deno.test("another couple's invoice needs confirming", async () => {
  const { d, log } = deps({ getClient: async (id) => ({ id, name: "Cy & Di", chosen_estimate_id: null }) });
  const r = await handle(req({ clientId: CID, number: "270101" }), d);
  assertEquals(r.status, 409);
  assertEquals((await r.json()).needsConfirm, true);
  assertEquals(log, []);
  assertEquals((await handle(req({ clientId: CID, number: "270101", confirm: true }), d)).status, 200);
});

Deno.test("full pull: PDF, estimate, pick, lines, then payment records, in that order", async () => {
  const { d, log } = deps();
  const r = await handle(req({ clientId: CID, number: "270101" }), d);
  const body = await r.json();
  assertEquals(r.status, 200);
  assertEquals([body.kind, body.estimateId, body.lines, body.chosen, body.label], ["invoice", "e-new", 2, true, "Your package"]);
  assertEquals(log, ["storePdf", `saveEstimate null pdf=${CID}/new.pdf`, "choose e-new", "saveLine null deposit", "saveLine null balance", "saveRecords inv-1 p1:1000,p2:500,p3:held"]);
});

Deno.test("a re-pull with a changed document swaps the PDF and drops the old file", async () => {
  const { d, log } = deps({
    getClient: async (id) => ({ id, name: "Ana & Ben", chosen_estimate_id: "e1" }),
    load: async () => ({ estimates: [{ id: "e1", label: "Your package", total: 3000, deposit: 1500, sort: 1, pdf_path: "old.pdf", wave_id: "inv-1", wave_kind: "invoice", wave_modified_at: "2020-01-01T00:00:00Z" }], payments: [] }),
  });
  await handle(req({ clientId: CID, number: "270101" }), d);
  assertEquals(log.slice(0, 3), ["storePdf", `saveEstimate e1 pdf=${CID}/new.pdf`, "removePdf old.pdf"]);
});

Deno.test("a PDF that won't copy is a warning, not a failure", async () => {
  const { d, log } = deps({ storePdf: async () => { throw new Error("403"); } });
  const body = await (await handle(req({ clientId: CID, number: "270101" }), d)).json();
  assertEquals(body.ok, true);
  assertEquals(body.warnings.length, 1);
  assertEquals(log[0], "saveEstimate null pdf=-");
});

Deno.test("a failed estimate save removes the new PDF and reports", async () => {
  const { d, log } = deps({ saveEstimate: async () => { throw new Error("constraint"); } });
  const r = await handle(req({ clientId: CID, number: "270101" }), d);
  assertEquals(r.status, 500);
  assertEquals(log, ["storePdf", `removePdf ${CID}/new.pdf`]);
});

Deno.test("a failed line save says to pull again", async () => {
  const { d } = deps({ saveLine: async () => { throw new Error("boom"); } });
  const r = await handle(req({ clientId: CID, number: "270101" }), d);
  assertEquals(r.status, 500);
  assertEquals((await r.json()).error.includes("Pull again"), true);
});

Deno.test("a document already in another wedding is refused", async () => {
  const { d, log } = deps({ usedElsewhere: async () => true });
  const r = await handle(req({ clientId: CID, number: "270101" }), d);
  assertEquals(r.status, 409);
  assertEquals(log, []);
});

Deno.test("Pull again refuses a number that now means another document", async () => {
  const { d, log } = deps();
  const r = await handle(req({ clientId: CID, number: "270101", waveId: "inv-OLD" }), d);
  assertEquals(r.status, 409);
  assertEquals(log, []);
  assertEquals((await handle(req({ clientId: CID, number: "270101", waveId: "inv-1" }), d)).status, 200);
});

Deno.test("a database read failure is a clear error, not a bare 500", async () => {
  const { d, log } = deps({ load: async () => { throw new Error("db down"); } });
  const r = await handle(req({ clientId: CID, number: "270101" }), d);
  assertEquals(r.status, 500);
  assertEquals((await r.json()).error.includes("Nothing was changed"), true);
  assertEquals(log, []);
});

Deno.test("if the couple picks meanwhile, no payment lines are written", async () => {
  const { d, log } = deps({ choose: async () => false });
  const body = await (await handle(req({ clientId: CID, number: "270101" }), d)).json();
  assertEquals([body.lines, body.chosen], [0, false]);
  assertEquals(log.some((l) => l.startsWith("saveLine")), false);
});

Deno.test("a failed PDF copy keeps the old modified time so the next pull retries", async () => {
  let saved: Record<string, unknown> = {};
  const { d } = deps({ storePdf: async () => { throw new Error("x"); }, saveEstimate: async (_c, _i, row) => { saved = row; return "e"; } });
  await handle(req({ clientId: CID, number: "270101" }), d);
  assertEquals("wave_modified_at" in saved, false);
});

for (const [days, due] of [[7, "2057-05-29"], [30, "2057-05-06"]] as const) Deno.test(`the wedding's date and ${days} balance days reach the plan`, async () => {
  const rows: Record<string, unknown>[] = [];
  const { d } = deps({
    getClient: async (id) => ({ id, name: "Ana & Ben", chosen_estimate_id: null, wedding_date: "2057-06-05", balance_days: days }),
    saveLine: async (_c, _id, row) => { rows.push(row); },
  });
  assertEquals((await handle(req({ clientId: CID, number: "270101" }), d)).status, 200);
  assertEquals(rows.find((r) => r.kind === "balance")?.due_date, due);
});

// ── Payment records (docs/designs/payment-records.md) ──
Deno.test("an estimate's pull records no payments", async () => {
  const { d, log } = deps({ findDoc: async () => ({ ...DOC, kind: "estimate" as const }) });
  assertEquals((await handle(req({ clientId: CID, number: "270101" }), d)).status, 200);
  assertEquals(log.some((l) => l.startsWith("saveRecords")), false);
});

Deno.test("payments are recorded even when the invoice isn't the couple's package", async () => {
  const { d, log } = deps({ getClient: async (id) => ({ id, name: "Ana & Ben", chosen_estimate_id: "other" }) });
  const body = await (await handle(req({ clientId: CID, number: "270101" }), d)).json();
  assertEquals(body.lines, 0);
  assertEquals(log.at(-1), "saveRecords inv-1 p1:1000,p2:500,p3:held");
});

Deno.test("an invoice with no payments left still syncs, so removed ones are crossed out; $0 rows are skipped", async () => {
  const none = deps({ findDoc: async () => ({ ...DOC, payments: [], unsettled: [] }) });
  await handle(req({ clientId: CID, number: "270101" }), none.d);
  assertEquals(none.log.at(-1), "saveRecords inv-1 ");
  const zero = deps({ findDoc: async () => ({ ...DOC, unsettled: [], payments: [{ id: "z", date: "2027-01-01", amount: 0, method: null }] }) });
  await handle(req({ clientId: CID, number: "270101" }), zero.d);
  assertEquals(zero.log.at(-1), "saveRecords inv-1 ");
});

Deno.test("a recorded payment that Wave no longer shows as paid is a warning", async () => {
  const { d } = deps({ saveRecords: async () => 1 });
  const { warnings } = await (await handle(req({ clientId: CID, number: "270101" }), d)).json();
  assertEquals(warnings.some((w: string) => w.includes("no longer shows a recorded payment as paid")), true);
});

Deno.test("the time sent with the records is from before Wave was read", async () => {
  let read = "", sent = "";
  const { d } = deps({
    findDoc: async () => { await new Promise((r) => setTimeout(r, 5)); read = new Date().toISOString(); return DOC; },
    saveRecords: async (_c, _d, _r, at) => { sent = at; return 0; },
  });
  await handle(req({ clientId: CID, number: "270101" }), d);
  assertEquals(sent < read, true);
});

Deno.test("Pull again on an invoice deleted in Wave says how to drop its payments", async () => {
  const { d } = deps({ findDoc: async () => null });
  const again = await (await handle(req({ clientId: CID, number: "270101", waveId: "inv-1" }), d)).json();
  assertEquals(again.error.includes("cross out its payments"), true);
  const first = await (await handle(req({ clientId: CID, number: "270101" }), d)).json();
  assertEquals(first.error.includes("cross out"), false);
});

Deno.test("a failed record save says to pull again", async () => {
  const { d } = deps({ saveRecords: async () => { throw new Error("boom"); } });
  const r = await handle(req({ clientId: CID, number: "270101" }), d);
  assertEquals(r.status, 500);
  const { error } = await r.json();
  assertEquals([error.includes("payment records"), error.includes("Pull again")], [true, true]);
});

Deno.test("a wedding invoiced in the portal takes no Wave invoice, and a pull never takes over a portal package", async () => {
  const portal = { id: "e1", label: "Pro", total: 3000, deposit: 1500, sort: 1, pdf_path: null, wave_id: null, wave_kind: null, wave_modified_at: null, number: "CD-270605-P" };
  const invoiced = deps({ load: async () => ({ estimates: [{ ...portal, kind: "invoice" }], payments: [] }) });
  assertEquals((await handle(req({ clientId: CID, number: "270101" }), invoiced.d)).status, 409);
  assertEquals(invoiced.log, []);
  const chosen = deps({ getClient: async (id) => ({ id, name: "Ana & Ben", chosen_estimate_id: "e1" }), load: async () => ({ estimates: [{ ...portal, kind: "estimate" }], payments: [] }) });
  assertEquals((await handle(req({ clientId: CID, number: "270101" }), chosen.d)).status, 200);
  assertEquals(chosen.log.some((l) => l.startsWith("saveEstimate null")), true);
});
