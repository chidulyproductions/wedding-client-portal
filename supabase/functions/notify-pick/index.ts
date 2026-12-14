import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { handle } from "./handler.ts";
import type { PickRow } from "./pick.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";

Deno.serve((req) => handle(req, {
  async claim(token, clientId) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/claim_pick_notice`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_client_id: clientId }),
    });
    if (!res.ok) return { ok: false, rows: [] };
    const rows = await res.json();
    return { ok: true, rows: Array.isArray(rows) ? rows as PickRow[] : [] };
  },
  async send(to, subject, html) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${RESEND_API_KEY}` },
      body: JSON.stringify({ from: "Chi Duly Portal <notifications@send.chiduly.com>", to, subject, html }),
    });
    if (!res.ok) console.error("notify-pick: Resend failed", res.status, await res.text());
    return res.ok;
  },
}));
