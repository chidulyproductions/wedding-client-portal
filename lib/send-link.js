import { isAdminToken } from "./admin-check.js";

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export function normalizeEmail(s) {
  const e = String(s ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

// Only paths on our own site: "/x", never "//host" or "/\host".
export function safeRedirect(path, origin) {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return null;
  const url = new URL(path, origin);
  return url.origin === origin ? url.toString() : null;
}

// Admin-only. Makes sure the person has an account (sign-ups are closed to the
// public), then asks Supabase to email them a sign-in link. Supabase sends the
// email through the project's SMTP settings.
export async function handleSendLink(request, env, fetchImpl = fetch) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return json({ error: "Not signed in" }, 401);
  if (!(await isAdminToken(token, env, fetchImpl))) return json({ error: "Admins only" }, 403);

  let body;
  try { body = await request.json(); } catch { return json({ error: "Bad request" }, 400); }
  const email = normalizeEmail(body?.email);
  if (!email) return json({ error: "That email address doesn't look right" }, 400);
  // A missing SITE_ORIGIN would make new URL() throw a bare 500.
  const redirectTo = safeRedirect(body?.redirectPath, env.SITE_ORIGIN || "https://clients.chiduly.com");
  if (!redirectTo) return json({ error: "Bad redirect" }, 400);

  try {
    return await createAndSend(email, redirectTo, env, fetchImpl);
  } catch (e) {
    console.error("send-link failed:", e);
    return json({ error: "Couldn't reach Supabase. Nothing was sent. Try again." }, 502);
  }
}

// Supabase answers 422 for an address that already has an account, which is
// fine here, but also for other validation errors, which are not.
async function alreadyExists(res) {
  const body = await res.json().catch(() => ({}));
  return body?.error_code === "email_exists" || /already been registered/i.test(body?.msg || "");
}

async function createAndSend(email, redirectTo, env, fetchImpl) {
  const svc = {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    "Content-Type": "application/json",
  };
  const created = await fetchImpl(`${env.SUPABASE_URL}/auth/v1/admin/users`, {
    method: "POST", headers: svc, body: JSON.stringify({ email, email_confirm: true }),
  });
  if (!created.ok && !(created.status === 422 && await alreadyExists(created))) {
    return json({ error: `Could not create the account (${created.status})` }, 502);
  }

  const otp = await fetchImpl(`${env.SUPABASE_URL}/auth/v1/otp?redirect_to=${encodeURIComponent(redirectTo)}`, {
    method: "POST",
    headers: { apikey: env.SUPABASE_ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email, create_user: false }),
  });
  if (otp.status === 429) return json({ error: "Too many emails just now. Try again in a few minutes." }, 429);
  if (!otp.ok) {
    // The detail can carry SMTP internals; it goes to the log, not the page.
    console.error("send-link otp failed:", otp.status, (await otp.text()).slice(0, 500));
    return json({ error: `Email not sent (${otp.status}). Check the Supabase auth logs.` }, 502);
  }
  return json({ ok: true });
}
