import { assertEquals } from "jsr:@std/assert@1";
import { bearer, isAdminToken } from "./admin.ts";

const env = { url: "https://x.supabase.co", serviceKey: "svc" };

function fakeFetch(routes: Record<string, Response>): typeof fetch {
  return ((input: RequestInfo | URL) => {
    const url = String(input);
    for (const [prefix, res] of Object.entries(routes)) {
      if (url.startsWith(prefix)) return Promise.resolve(res.clone());
    }
    return Promise.resolve(new Response("not found", { status: 404 }));
  }) as typeof fetch;
}

Deno.test("bearer extracts the token", () => {
  assertEquals(bearer(new Request("http://a", { headers: { Authorization: "Bearer abc" } })), "abc");
  assertEquals(bearer(new Request("http://a")), "");
});

Deno.test("admin when the user is in admins", async () => {
  const f = fakeFetch({
    "https://x.supabase.co/auth/v1/user": Response.json({ id: "u1" }),
    "https://x.supabase.co/rest/v1/admins": Response.json([{ user_id: "u1" }]),
  });
  assertEquals(await isAdminToken("tok", env, f), true);
});

Deno.test("not admin when not in admins", async () => {
  const f = fakeFetch({
    "https://x.supabase.co/auth/v1/user": Response.json({ id: "u2" }),
    "https://x.supabase.co/rest/v1/admins": Response.json([]),
  });
  assertEquals(await isAdminToken("tok", env, f), false);
});

Deno.test("not admin when the token is invalid", async () => {
  const f = fakeFetch({ "https://x.supabase.co/auth/v1/user": new Response("bad", { status: 401 }) });
  assertEquals(await isAdminToken("tok", env, f), false);
});

Deno.test("not admin with an empty token", async () => {
  assertEquals(await isAdminToken("", env, fakeFetch({})), false);
});

Deno.test("isAdminToken answers false instead of throwing when the lookup fails", async () => {
  const boom = () => Promise.reject(new Error("network down"));
  assertEquals(await isAdminToken("t", { url: "https://x", serviceKey: "k" }, boom as typeof fetch), false);
  const badJson = () => Promise.resolve(new Response("not json", { status: 200 }));
  assertEquals(await isAdminToken("t", { url: "https://x", serviceKey: "k" }, badJson as typeof fetch), false);
});
