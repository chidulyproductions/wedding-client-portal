import "@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildTodoEmail } from "./message.ts";
import { type Event, shouldSend } from "./decide.ts";

// Called only by the database trigger (pg_net) with {todo_id, event}. Everything else is read
// here from the database, because the URL and anon key are public. Emails Chris; never a client.
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
// Same recipient and sender as notify-dj, so both notices land in one place.
const DJ_EMAIL = "chris@chiduly.com";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method", { status: 405 });
  if (!RESEND_API_KEY) return new Response("RESEND_API_KEY not configured", { status: 500 });
  const p = await req.json().catch(() => null);
  const event = p?.event as Event;
  if (typeof p?.todo_id !== "string" || !UUID.test(p.todo_id) || !["added", "done", "reopened"].includes(event)) {
    return new Response("bad payload", { status: 400 });
  }

  const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const { data: row } = await db.from("todos")
    .select("client_id, owner, body, private, created_at, created_by, done_at, done_by")
    .eq("id", p.todo_id).maybeSingle();
  if (!shouldSend(row, event, new Date())) return new Response("refused", { status: 409 });

  const { data: client } = await db.from("clients").select("name").eq("id", row.client_id).maybeSingle();
  if (!client) return new Response("refused", { status: 409 });

  let by: string | null = null;
  if (event === "done") by = row.done_by;
  else if (event === "added") {
    const { data: m } = await db.from("client_members").select("display_name")
      .eq("client_id", row.client_id).eq("email", row.created_by).maybeSingle();
    by = m?.display_name ?? null;
  } else by = "The couple"; // nothing stored says who un-checked it

  const { subject, html } = buildTodoEmail({ event, couple: client.name, body: row.body, by });
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: "Chi Duly Productions <notifications@chiduly.com>", to: [DJ_EMAIL], subject, html }),
  });
  return new Response(res.ok ? "sent" : "send failed", { status: res.ok ? 200 : 502 });
});
