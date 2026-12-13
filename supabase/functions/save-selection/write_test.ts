import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { writeCustomDef } from "./write.ts";

const env = { url: "https://example.supabase.co", key: "service-key" };

function fakeFetch(status: number, body = "") {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl = (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return Promise.resolve(new Response(body, { status }));
  };
  return { calls, impl };
}

Deno.test("upserts on the (client_key, section_id) key", async () => {
  const f = fakeFetch(201);
  await writeCustomDef(env, "k", "custom-def-1", "Label", f.impl);
  assertEquals(f.calls.length, 1);
  assertEquals(
    f.calls[0].url,
    "https://example.supabase.co/rest/v1/wedding_selections?on_conflict=client_key,section_id",
  );
  const row = JSON.parse(String(f.calls[0].init.body));
  assertEquals(row.client_key, "k");
  assertEquals(row.section_id, "custom-def-1");
  assertEquals(row.song_title, "__custom_def__");
  assertEquals(row.notes, "Label");
  const h = f.calls[0].init.headers as Record<string, string>;
  assertEquals(h["Prefer"], "resolution=merge-duplicates");
  assertEquals(h["apikey"], "service-key");
  assertEquals(h["Authorization"], "Bearer service-key");
});

Deno.test("an empty label is stored as null", async () => {
  const f = fakeFetch(201);
  await writeCustomDef(env, "k", "custom-def-1", "", f.impl);
  assertEquals(JSON.parse(String(f.calls[0].init.body)).notes, null);
});

Deno.test("a failed write throws instead of reporting success", async () => {
  const f = fakeFetch(409, '{"code":"23505"}');
  await assertRejects(
    () => writeCustomDef(env, "k", "custom-def-1", "Label", f.impl),
    Error,
    "409",
  );
});
