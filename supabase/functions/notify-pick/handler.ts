// The request handling for notify-pick, with the two outside calls passed in
// so every path can be tested without a network.
import { bearer } from "../_shared/admin.ts";
import { isUuid, pickEmail, PICK_EMAIL_TO, type PickRow } from "./pick.ts";

export type Deps = {
  // claim_pick_notice, called with the couple's own token.
  claim: (token: string, clientId: string) => Promise<{ ok: boolean; rows: PickRow[] }>;
  // One email; true when it was accepted for delivery.
  send: (to: string[], subject: string, html: string) => Promise<boolean>;
};

export const cors = {
  "Access-Control-Allow-Origin": "https://clients.chiduly.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const token = bearer(req);
  if (!token) return json({ error: "sign in first" }, 401);
  const body = await req.json().catch(() => ({}));
  if (!isUuid(body?.clientId)) return json({ error: "bad clientId" }, 400);

  // The couple's own session decides access: claim_pick_notice returns the
  // pick only to a member, and only once per pick.
  const claimed = await deps.claim(token, body.clientId);
  if (!claimed.ok) return json({ error: "not allowed" }, 403);
  if (!claimed.rows.length) return json({ sent: false });

  const { subject, html } = pickEmail(claimed.rows[0]);
  // The pick is already saved and marked noticed; a failed email is logged, not
  // retried (Chris still sees the pick in the admin panel).
  const sent = await deps.send([PICK_EMAIL_TO], subject, html);
  return json({ sent });
}
