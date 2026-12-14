import { assertEquals } from "jsr:@std/assert@1";
import { handle, type Deps } from "./handler.ts";

const ID = "00000000-0000-0000-0000-0000000000c1";
const row = { name: "Ana & Ben", wedding_date: "2027-06-05", label: "Pro", total: 5000, chosen_by: "Ana", chosen_at: "2026-12-14T18:00:00Z" };

function deps(over: Partial<Deps> = {}) {
  const calls = { claim: 0, send: 0, to: [] as string[] };
  const d: Deps = {
    claim: async () => { calls.claim++; return { ok: true, rows: [row] }; },
    send: async (to) => { calls.send++; calls.to.push(...to); return true; },
    ...over,
  };
  return { d, calls };
}
const post = (body: unknown, token = "tok") => new Request("https://x/notify-pick", {
  method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body),
});

Deno.test("only POST", async () => {
  const { d } = deps();
  assertEquals((await handle(new Request("https://x", { method: "GET" }), d)).status, 405);
});

Deno.test("no token: 401 and nothing claimed", async () => {
  const { d, calls } = deps();
  assertEquals((await handle(post({ clientId: ID }, ""), d)).status, 401);
  assertEquals(calls.claim, 0);
});

Deno.test("bad clientId: 400", async () => {
  const { d, calls } = deps();
  assertEquals((await handle(post({ clientId: "nope" }), d)).status, 400);
  assertEquals((await handle(new Request("https://x", { method: "POST", headers: { Authorization: "Bearer t" }, body: "not json" }), d)).status, 400);
  assertEquals(calls.claim, 0);
});

Deno.test("claim refused: 403, no email", async () => {
  const { d, calls } = deps({ claim: async () => ({ ok: false, rows: [] }) });
  assertEquals((await handle(post({ clientId: ID }), d)).status, 403);
  assertEquals(calls.send, 0);
});

Deno.test("nothing to claim: sent false, no email", async () => {
  const { d, calls } = deps({ claim: async () => ({ ok: true, rows: [] }) });
  const res = await handle(post({ clientId: ID }), d);
  assertEquals(await res.json(), { sent: false });
  assertEquals(calls.send, 0);
});

Deno.test("a pick emails Chris only, once", async () => {
  const { d, calls } = deps();
  const res = await handle(post({ clientId: ID }), d);
  assertEquals(await res.json(), { sent: true });
  assertEquals(calls.to, ["chris@chiduly.com"]);
  assertEquals(calls.send, 1);
});

Deno.test("a failed send answers 200 sent:false and is not retried", async () => {
  let sends = 0;
  const { d, calls } = deps({ send: async () => { sends++; return false; } });
  const res = await handle(post({ clientId: ID }), d);
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { sent: false });
  assertEquals(calls.claim, 1);
  assertEquals(sends, 1);
});
