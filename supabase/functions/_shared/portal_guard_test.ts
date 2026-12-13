import { assertEquals } from "jsr:@std/assert@1";
import { isLockedKey, isPortalOnKey } from "./portal_guard.ts";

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

Deno.test("a locked wedding is detected through key_is_locked", async () => {
  let seen = "";
  let body = "";
  const f = ((input: RequestInfo | URL, init?: RequestInit) => {
    seen = String(input); body = String(init?.body);
    return Promise.resolve(Response.json(true));
  }) as typeof fetch;
  assertEquals(await isLockedKey("lo---ck-2027-06-05", env, f), true);
  assertEquals(seen, "https://x.supabase.co/rest/v1/rpc/key_is_locked");
  assertEquals(JSON.parse(body), { p_client_key: "lo---ck-2027-06-05" });
});

Deno.test("an open wedding is not locked; a failed lookup counts as locked", async () => {
  const open = (() => Promise.resolve(Response.json(false))) as typeof fetch;
  assertEquals(await isLockedKey("k", env, open), false);
  const fail = (() => Promise.resolve(new Response("x", { status: 500 }))) as typeof fetch;
  assertEquals(await isLockedKey("k", env, fail), true);
});
