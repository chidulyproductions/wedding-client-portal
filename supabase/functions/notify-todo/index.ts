import "@supabase/functions-js/edge-runtime.d.ts";
import { buildTodoEmail, type TodoEvent } from "./message.ts";

// Called only by the database trigger (pg_net). Emails Chris; never a client.
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
// Same recipient and sender as notify-dj, so both notices land in one place.
const DJ_EMAIL = "chris@chiduly.com";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method", { status: 405 });
  if (!RESEND_API_KEY) return new Response("RESEND_API_KEY not configured", { status: 500 });
  const p = (await req.json()) as TodoEvent;
  if (!p?.event || !p?.couple || !p?.body) return new Response("bad payload", { status: 400 });
  const { subject, html } = buildTodoEmail(p);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: "Chi Duly Productions <notifications@chiduly.com>", to: [DJ_EMAIL], subject, html }),
  });
  return new Response(res.ok ? "sent" : "send failed", { status: res.ok ? 200 : 502 });
});
