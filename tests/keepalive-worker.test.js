const test = require("node:test");
const assert = require("node:assert");

const load = () => import("../keepalive-worker/src/index.js");
const env = { SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "anon" };

test("keep-alive posts to the keepalive RPC with the anon key", async () => {
  const { ping } = await load();
  let seen;
  const status = await ping(env, async (url, init) => {
    seen = { url, init };
    return { ok: true, status: 200 };
  });
  assert.strictEqual(status, 200);
  assert.strictEqual(seen.url, "https://example.supabase.co/rest/v1/rpc/keepalive");
  assert.strictEqual(seen.init.method, "POST");
  assert.strictEqual(seen.init.headers.apikey, "anon");
  assert.strictEqual(seen.init.headers.Authorization, "Bearer anon");
});

test("keep-alive throws on a non-2xx answer so the cron run shows as failed", async () => {
  const { ping } = await load();
  await assert.rejects(ping(env, async () => ({ ok: false, status: 503 })), /HTTP 503/);
});
