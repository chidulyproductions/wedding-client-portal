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

// The service key also ignores the lock (ws_locked_* policies), so the legacy
// save refuses a locked wedding itself. Same rule as the database:
// key_is_locked. A failed lookup counts as locked.
export async function isLockedKey(
  clientKey: string,
  env: ServiceEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const res = await fetchImpl(`${env.url}/rest/v1/rpc/key_is_locked`, {
    method: "POST",
    headers: {
      apikey: env.serviceKey, Authorization: `Bearer ${env.serviceKey}`, "Content-Type": "application/json",
    },
    body: JSON.stringify({ p_client_key: clientKey }),
  });
  if (!res.ok) return true;
  return (await res.json()) !== false;
}
