import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { sendResend } from "../_shared/email.ts";
import { handle, type Note } from "./handler.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";

Deno.serve((req) => handle(req, {
  async claim(token, clientId) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/claim_addon_notice`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_client_id: clientId }),
    });
    if (!res.ok) return { ok: false, rows: [] };
    const rows = await res.json();
    return { ok: true, rows: Array.isArray(rows) ? rows as Note[] : [] };
  },
  send: (to, subject, html) => sendResend(RESEND_API_KEY, to, subject, html),
}));
