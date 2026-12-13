// Admin = a signed-in user listed in public.admins. Shared by every
// admin-only Edge Function; the email allow-list it replaces was optional.
export type ServiceEnv = { url: string; serviceKey: string };

export function bearer(req: Request): string {
  const h = req.headers.get("Authorization") ?? "";
  return h.startsWith("Bearer ") ? h.slice(7).trim() : "";
}

export async function isAdminToken(
  token: string,
  env: ServiceEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (!token) return false;
  // Any failure in the lookup (network, bad JSON) means "not an admin", never
  // an uncaught throw that surfaces as a bare 500.
  try {
    return await lookupAdmin(token, env, fetchImpl);
  } catch (e) {
    console.error("isAdminToken lookup failed:", e);
    return false;
  }
}

async function lookupAdmin(token: string, env: ServiceEnv, fetchImpl: typeof fetch): Promise<boolean> {
  const userRes = await fetchImpl(`${env.url}/auth/v1/user`, {
    headers: { apikey: env.serviceKey, Authorization: `Bearer ${token}` },
  });
  if (!userRes.ok) return false;
  const user = await userRes.json();
  if (!user?.id) return false;
  const adminRes = await fetchImpl(
    `${env.url}/rest/v1/admins?select=user_id&user_id=eq.${encodeURIComponent(user.id)}`,
    { headers: { apikey: env.serviceKey, Authorization: `Bearer ${env.serviceKey}` } },
  );
  if (!adminRes.ok) return false;
  const rows = await adminRes.json();
  return Array.isArray(rows) && rows.length > 0;
}

export function serviceEnv(): ServiceEnv {
  return {
    url: Deno.env.get("SUPABASE_URL") ?? "",
    serviceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  };
}
