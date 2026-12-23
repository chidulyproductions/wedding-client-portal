// estimate-pdf: a portal-made estimate or invoice as a PDF, built when it is opened, so
// it can't go stale. The caller's own session reads the row, so the database decides who
// may see it: a couple or planner never gets a draft or another wedding's.
import { bearer } from "../_shared/admin.ts";
import { type Doc, type Line, type Wedding, buildEstimatePdf } from "../_shared/estimate/pdf.ts";

export type Deps = {
  // null: this caller can't see it, or it doesn't exist.
  load(token: string, id: string): Promise<{ doc: Doc; lines: Line[]; wedding: Wedding } | null>;
};
export const cors = {
  "Access-Control-Allow-Origin": "https://clients.chiduly.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const token = bearer(req);
  if (!token) return json({ error: "sign in first" }, 401);
  const body = await req.json().catch(() => ({}));
  if (!UUID.test(String(body?.id))) return json({ error: "bad id" }, 400);
  const found = await deps.load(token, body.id);
  if (!found || !found.doc.number) return json({ error: "That estimate was not found." }, 404);
  const pdf = await buildEstimatePdf(found.doc, found.wedding, found.lines);
  return new Response(pdf as BodyInit, {
    headers: { ...cors, "Content-Type": "application/pdf", "Cache-Control": "no-store",
      "Content-Disposition": `inline; filename="${found.doc.number}.pdf"` },
  });
}
