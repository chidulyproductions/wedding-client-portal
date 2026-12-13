// Same rule as supabase/functions/_shared/admin.ts: a signed-in user listed in
// public.admins. Duplicated because Pages Functions and Edge Functions run in
// different runtimes and deploy separately.
export async function isAdminToken(token, env, fetchImpl = fetch) {
  if (!token) return false;
  // A failed lookup (network, bad JSON) means "not an admin", never a throw.
  try {
    return await lookupAdmin(token, env, fetchImpl);
  } catch (e) {
    console.error("isAdminToken lookup failed:", e);
    return false;
  }
}

async function lookupAdmin(token, env, fetchImpl) {
  const userRes = await fetchImpl(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${token}` },
  });
  if (!userRes.ok) return false;
  const user = await userRes.json();
  if (!user?.id) return false;
  const adminRes = await fetchImpl(
    `${env.SUPABASE_URL}/rest/v1/admins?select=user_id&user_id=eq.${encodeURIComponent(user.id)}`,
    { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` } },
  );
  if (!adminRes.ok) return false;
  const rows = await adminRes.json();
  return Array.isArray(rows) && rows.length > 0;
}
