// Second keep-alive for the free-tier Supabase project, independent of the
// GitHub Actions one (.github/workflows/keepalive.yml). Supabase pauses a
// free project after a week with too few database requests; it asks for
// "a few user requests to the database each day". This runs a real query
// (the `keepalive` RPC) every 4 hours from Cloudflare's servers.
//
// A failed run throws, so it shows as an error under the Worker's
// "Cron Events" in the Cloudflare dashboard.

export async function ping(env, fetchImpl = fetch) {
  const res = await fetchImpl(`${env.SUPABASE_URL}/rest/v1/rpc/keepalive`, {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      Authorization: `Bearer ${env.SUPABASE_ANON_KEY}`,
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  if (!res.ok) {
    throw new Error(`Supabase keep-alive failed: HTTP ${res.status} (project may be paused)`);
  }
  return res.status;
}

export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(ping(env));
  },
};
