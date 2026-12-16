import { assert, assertEquals } from "jsr:@std/assert@1";
import { handle, type Deps } from "./handler.ts";

const ID = "00000000-0000-0000-0000-0000000000c1";
const note = { name: "Ana & Ben", wedding_date: "2027-06-05", body: "Uplights <please>", updated_by: "Ana", updated_at: "2026-12-14T18:00:00Z" };
function deps(over: Partial<Deps> = {}) {
  const calls = { claim: 0, html: [] as string[], released: [] as string[] };
  const d: Deps = {
    claim: async () => { calls.claim++; return { ok: true, rows: [note] }; },
    send: async (_to, _s, html) => { calls.html.push(html); return true; },
    release: async (clientId, at) => { calls.released.push(`${clientId}@${at}`); },
    ...over,
  };
  return { d, calls };
}
const post = (body: unknown, token = "tok") => new Request("https://x", {
  method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body),
});

Deno.test("no token: 401", async () => {
  const { d, calls } = deps();
  assertEquals((await handle(post({ clientId: ID }, ""), d)).status, 401);
  assertEquals(calls.claim, 0);
});
Deno.test("bad id: 400", async () => {
  const { d } = deps();
  assertEquals((await handle(post({ clientId: "x" }), d)).status, 400);
});
Deno.test("claim refused: 403", async () => {
  const { d } = deps({ claim: async () => ({ ok: false, rows: [] }) });
  assertEquals((await handle(post({ clientId: ID }), d)).status, 403);
});
Deno.test("nothing new: no email", async () => {
  const { d, calls } = deps({ claim: async () => ({ ok: true, rows: [] }) });
  assertEquals((await (await handle(post({ clientId: ID }), d)).json()).sent, false);
  assertEquals(calls.html.length, 0);
});
Deno.test("new note: one escaped email", async () => {
  const { d, calls } = deps();
  assertEquals((await (await handle(post({ clientId: ID }), d)).json()).sent, true);
  assert(calls.html[0].includes("Uplights &lt;please&gt;"));
});

// Regression: the note was marked emailed before Resend ran, so a failed send was never retried.
Deno.test("a failed send releases the claim so the next save emails again", async () => {
  const { d, calls } = deps({ send: async () => false });
  assertEquals((await (await handle(post({ clientId: ID }), d)).json()).sent, false);
  assertEquals(calls.released, [`${ID}@${note.updated_at}`]);
});
Deno.test("a successful send releases nothing", async () => {
  const { d, calls } = deps();
  await handle(post({ clientId: ID }), d);
  assertEquals(calls.released.length, 0);
});
