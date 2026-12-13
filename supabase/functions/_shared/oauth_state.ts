import type { ServiceEnv } from "./admin.ts";

// OAuth `state` for the Spotify connect flow. spotify-auth asks the database
// for a random one-time state (only for the signed-in admin); spotify-callback
// uses it up before storing any token. A state works once, for ten minutes, so
// nobody else's consent can replace Chris's stored token and a leaked consent
// link can't be replayed. See migration 20261213001100.

function rpc(env: ServiceEnv, name: string, body: unknown, fetchImpl: typeof fetch) {
  return fetchImpl(`${env.url}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: env.serviceKey, Authorization: `Bearer ${env.serviceKey}`, "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

// Throws if the database can't issue one: a consent link whose state the
// callback won't recognise would only fail later, after the Spotify screen.
export async function issueState(env: ServiceEnv, fetchImpl: typeof fetch = fetch): Promise<string> {
  const res = await rpc(env, "new_spotify_oauth_state", {}, fetchImpl);
  if (!res.ok) throw new Error(`new_spotify_oauth_state failed (${res.status})`);
  const state = await res.json();
  if (typeof state !== "string" || !state) throw new Error("new_spotify_oauth_state returned no state");
  return state;
}

// True only the first time a live state is presented. Anything else,
// including a failed lookup, is refused.
export async function consumeState(
  env: ServiceEnv, state: string | null, fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (!state) return false;
  try {
    const res = await rpc(env, "consume_spotify_oauth_state", { p_state: state }, fetchImpl);
    if (!res.ok) return false;
    return (await res.json()) === true;
  } catch {
    return false;
  }
}
