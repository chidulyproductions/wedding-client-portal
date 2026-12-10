import { assertEquals } from "jsr:@std/assert@1";
import { isPortalOnKey } from "./portal_guard.ts";

const env = { url: "https://x.supabase.co", serviceKey: "svc" };

Deno.test("portal-on key is detected", async () => {
  let seen = "";
  const f = ((input: RequestInfo | URL) => {
    seen = String(input);
    return Promise.resolve(Response.json([{ id: "c1" }]));
  }) as typeof fetch;
  assertEquals(await isPortalOnKey("ana---ben-2027-06-05", env, f), true);
  assertEquals(seen.includes("client_key=eq.ana---ben-2027-06-05"), true);
  assertEquals(seen.includes("portal_on=eq.true"), true);
});

Deno.test("legacy key passes", async () => {
  const f = (() => Promise.resolve(Response.json([]))) as typeof fetch;
  assertEquals(await isPortalOnKey("ed---flo-2027-08-14", env, f), false);
});

Deno.test("lookup failure counts as on (fail closed)", async () => {
  const f = (() => Promise.resolve(new Response("x", { status: 500 }))) as typeof fetch;
  assertEquals(await isPortalOnKey("k", env, f), true);
});

Deno.test("archived portal-on wedding still counts as on (no deleted_at filter)", async () => {
  let seen = "";
  const f = ((input: RequestInfo | URL) => {
    seen = String(input);
    return Promise.resolve(Response.json([{ id: "c1" }]));
  }) as typeof fetch;
  assertEquals(await isPortalOnKey("k", env, f), true);
  assertEquals(seen.includes("deleted_at"), false);
});
