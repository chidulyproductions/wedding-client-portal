// contract-sign: see handler.ts.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serviceEnv } from "../_shared/admin.ts";
import { CHRIS_EMAIL, sendResend } from "../_shared/email.ts";
import { makeStore } from "../_shared/contract/store.ts";
import { cors, handle } from "./handler.ts";

const env = serviceEnv();
const store = makeStore(env, Deno.env.get("SUPABASE_ANON_KEY") ?? "");
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";

Deno.serve((req) => handle(req, {
  store,
  uuid: () => crypto.randomUUID(),
  sendChris: (subject, html) => sendResend(RESEND_API_KEY, [CHRIS_EMAIL], subject, html),
}).catch((e) => {
  console.error("contract-sign failed:", e);
  return new Response(JSON.stringify({ error: "Your signature didn't save. Try again." }),
    { status: 500, headers: { ...cors, "Content-Type": "application/json" } });
}));
