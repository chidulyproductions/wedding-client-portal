import { assertEquals } from "jsr:@std/assert@1";
import { consumeState, issueState } from "./oauth_state.ts";

const env = { url: "https://x.supabase.co", serviceKey: "svc" };

function recorder(reply: () => Response) {
  const calls: { url: string; body: unknown; auth: string | null }[] = [];
  const f = ((input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      body: init?.body ? JSON.parse(String(init.body)) : null,
      auth: new Headers(init?.headers).get("Authorization"),
    });
    return Promise.resolve(reply());
  }) as typeof fetch;
  return { f, calls };
}

Deno.test("issueState asks the database for a new one-time state, with the service key", async () => {
  const { f, calls } = recorder(() => Response.json("a1b2c3"));
  assertEquals(await issueState(env, f), "a1b2c3");
  assertEquals(calls[0].url, "https://x.supabase.co/rest/v1/rpc/new_spotify_oauth_state");
  assertEquals(calls[0].auth, "Bearer svc");
});

Deno.test("issueState fails loudly rather than handing out a state the callback won't know", async () => {
  const { f } = recorder(() => new Response("x", { status: 500 }));
  let threw = false;
  try { await issueState(env, f); } catch { threw = true; }
  assertEquals(threw, true);
});

Deno.test("consumeState uses the state up and accepts it once", async () => {
  const { f, calls } = recorder(() => Response.json(true));
  assertEquals(await consumeState(env, "a1b2c3", f), true);
  assertEquals(calls[0].url, "https://x.supabase.co/rest/v1/rpc/consume_spotify_oauth_state");
  assertEquals(calls[0].body, { p_state: "a1b2c3" });
});

Deno.test("an unknown, used or expired state is refused", async () => {
  const { f } = recorder(() => Response.json(false));
  assertEquals(await consumeState(env, "a1b2c3", f), false);
});

Deno.test("a missing state is refused without asking; a failed lookup is refused", async () => {
  const { f, calls } = recorder(() => Response.json(true));
  assertEquals(await consumeState(env, null, f), false);
  assertEquals(await consumeState(env, "", f), false);
  assertEquals(calls.length, 0);
  const fail = recorder(() => new Response("x", { status: 500 }));
  assertEquals(await consumeState(env, "a1b2c3", fail.f), false);
});
