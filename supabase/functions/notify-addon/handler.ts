// notify-addon: emails Chris when a couple's add-on note changes. The couple's
// own session decides access: claim_addon_notice returns the note only to a
// member, and only once per change. Built like notify-pick.
import { bearer } from "../_shared/admin.ts";
import { CHRIS_EMAIL, escapeHtml } from "../_shared/email.ts";

export type Note = { name: string; wedding_date: string; body: string; updated_by: string | null; updated_at: string };
export type Deps = {
  claim: (token: string, clientId: string) => Promise<{ ok: boolean; rows: Note[] }>;
  send: (to: string[], subject: string, html: string) => Promise<boolean>;
  // Undo a claim whose email failed, so the next save tries again.
  release: (clientId: string, updatedAt: string) => Promise<void>;
};
export const cors = {
  "Access-Control-Allow-Origin": "https://clients.chiduly.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const token = bearer(req);
  if (!token) return json({ error: "sign in first" }, 401);
  const body = await req.json().catch(() => ({}));
  if (!UUID.test(String(body?.clientId))) return json({ error: "bad clientId" }, 400);
  const claimed = await deps.claim(token, body.clientId);
  if (!claimed.ok) return json({ error: "not allowed" }, 403);
  if (!claimed.rows.length) return json({ sent: false });
  const n = claimed.rows[0];
  const html = `<p><b>${escapeHtml(n.updated_by ?? "The couple")}</b> asked about add-ons for <b>${escapeHtml(n.name)}</b> (${escapeHtml(n.wedding_date)}):</p>` +
    `<blockquote style="white-space:pre-wrap">${escapeHtml(n.body)}</blockquote>` +
    `<p>Update their package in the admin page (in Wave, then Pull again, if it came from Wave), then press Mark handled in the admin page.</p>`;
  const sent = await deps.send([CHRIS_EMAIL], `Add-on request: ${n.name}`, html).catch(() => false);
  if (!sent) await deps.release(body.clientId, n.updated_at).catch((e) => console.error("notify-addon: release failed", e));
  return json({ sent });
}
