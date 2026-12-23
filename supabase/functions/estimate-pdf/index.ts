// estimate-pdf: anyone signed in, for the estimates they may read. See handler.ts.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serviceEnv } from "../_shared/admin.ts";
import { cors, handle } from "./handler.ts";

const env = serviceEnv();
const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

async function rows(path: string, apikey: string, token: string) {
  const res = await fetch(`${env.url}/rest/v1/${path}`, { headers: { apikey, Authorization: `Bearer ${token}` } });
  // A refused or expired session reads as "not found", like a row it can't see.
  if (res.status === 401 || res.status === 403) return [];
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return await res.json();
}

Deno.serve((req) => handle(req, {
  async load(token, id) {
    const [doc] = await rows(`estimates?select=*&id=eq.${id}`, anon, token);
    if (!doc) return null;
    const [lines, [wedding]] = await Promise.all([
      rows(`payments?select=kind,label,amount,due_date,paid_on&client_id=eq.${doc.client_id}&order=sort`, anon, token),
      // clients is admin-only; the caller has already been shown to belong to this one.
      rows(`clients?select=name,wedding_date,venue,balance_days&id=eq.${doc.client_id}`, env.serviceKey, env.serviceKey),
    ]);
    return wedding ? { doc, lines, wedding } : null;
  },
}).catch((e) => {
  console.error("estimate-pdf failed:", e);
  return new Response(JSON.stringify({ error: "The PDF couldn't be made. Try again." }),
    { status: 500, headers: { ...cors, "Content-Type": "application/json" } });
}));
