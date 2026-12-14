import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { bearer } from "../_shared/admin.ts";
import { isUuid, pickEmail, PICK_EMAIL_TO, type PickRow } from "./pick.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";

const cors = {
  "Access-Control-Allow-Origin": "https://clients.chiduly.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const token = bearer(req);
  if (!token) return json({ error: "sign in first" }, 401);
  const body = await req.json().catch(() => ({}));
  if (!isUuid(body?.clientId)) return json({ error: "bad clientId" }, 400);

  // The couple's own session decides access: claim_pick_notice returns the
  // pick only to a member, and only once per pick.
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/claim_pick_notice`, {
    method: "POST",
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_client_id: body.clientId }),
  });
  if (!res.ok) return json({ error: "not allowed" }, 403);
  const rows = (await res.json()) as PickRow[];
  if (!Array.isArray(rows) || !rows.length) return json({ sent: false });

  const { subject, html } = pickEmail(rows[0]);
  const sent = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${RESEND_API_KEY}` },
    body: JSON.stringify({
      from: "Chi Duly Portal <notifications@send.chiduly.com>",
      to: [PICK_EMAIL_TO], subject, html,
    }),
  });
  // The pick is already saved and marked noticed; a failed email is logged, not retried.
  if (!sent.ok) console.error("notify-pick: Resend failed", sent.status, await sent.text());
  return json({ sent: sent.ok });
});
