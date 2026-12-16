// contract-issue: admin-only. See handler.ts.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { isAdminToken, serviceEnv } from "../_shared/admin.ts";
import { makeStore } from "../_shared/contract/store.ts";
import { handle } from "./handler.ts";

const env = serviceEnv();
const store = makeStore(env, Deno.env.get("SUPABASE_ANON_KEY") ?? "");

Deno.serve((req) => handle(req, {
  isAdmin: (token) => isAdminToken(token, env),
  store,
  now: () => new Date(),
  uuid: () => crypto.randomUUID(),
}).catch((e) => {
  console.error("contract-issue failed:", e);
  return new Response(JSON.stringify({ error: "Something went wrong. Try again." }), { status: 500,
    headers: { "Access-Control-Allow-Origin": "https://clients.chiduly.com", "Content-Type": "application/json" } });
}));
