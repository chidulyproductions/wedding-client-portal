import type { ServiceEnv } from "./admin.ts";

// The legacy load/save functions use the service key, which ignores RLS.
// They must refuse any wedding that has been switched on to the portal.
// A failed lookup counts as "on": refusing a legacy save is recoverable,
// leaking a portal wedding is not.
// No deleted_at filter: an archived wedding that was switched on stays closed.
export async function isPortalOnKey(
  clientKey: string,
  env: ServiceEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const res = await fetchImpl(
    `${env.url}/rest/v1/clients?select=id&portal_on=eq.true&client_key=eq.${encodeURIComponent(clientKey)}`,
    { headers: { apikey: env.serviceKey, Authorization: `Bearer ${env.serviceKey}` } },
  );
  if (!res.ok) return true;
  const rows = await res.json();
  return !Array.isArray(rows) || rows.length > 0;
}
