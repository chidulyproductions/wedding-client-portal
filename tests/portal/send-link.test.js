import { assertEquals } from "jsr:@std/assert@1";
import { handleSendLink, normalizeEmail, safeRedirect } from "../../lib/send-link.js";

const env = {
  SUPABASE_URL: "https://x.supabase.co",
  SUPABASE_ANON_KEY: "anon",
  SUPABASE_SERVICE_ROLE_KEY: "svc",
  SITE_ORIGIN: "https://clients.chiduly.com",
};

function router(handlers) {
  const calls = [];
  const f = (input, init = {}) => {
    const url = String(input);
    calls.push({ url, init });
    for (const [prefix, fn] of handlers) if (url.startsWith(prefix)) return Promise.resolve(fn(url, init));
    return Promise.resolve(new Response("nf", { status: 404 }));
  };
  return { f, calls };
}

const adminOk = [
  ["https://x.supabase.co/auth/v1/user", () => Response.json({ id: "u1" })],
  ["https://x.supabase.co/rest/v1/admins", () => Response.json([{ user_id: "u1" }])],
];

function req(body, token = "tok") {
  return new Request("https://clients.chiduly.com/api/send-link", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
}

Deno.test("normalizeEmail", () => {
  assertEquals(normalizeEmail("  Ana@Test.Invalid "), "ana@test.invalid");
  assertEquals(normalizeEmail("nope"), null);
  assertEquals(normalizeEmail(""), null);
});

Deno.test("safeRedirect keeps same-origin paths only", () => {
  assertEquals(safeRedirect("/home", env.SITE_ORIGIN), "https://clients.chiduly.com/home");
  assertEquals(safeRedirect("/spotify-selections?name=A&date=2027-01-01", env.SITE_ORIGIN),
    "https://clients.chiduly.com/spotify-selections?name=A&date=2027-01-01");
  assertEquals(safeRedirect("//evil.example", env.SITE_ORIGIN), null);
  assertEquals(safeRedirect("https://evil.example", env.SITE_ORIGIN), null);
  assertEquals(safeRedirect("/\\evil.example", env.SITE_ORIGIN), null);
});

Deno.test("401 without a token", async () => {
  const { f } = router([]);
  const res = await handleSendLink(req({ email: "a@b.co", redirectPath: "/home" }, ""), env, f);
  assertEquals(res.status, 401);
});

Deno.test("403 for a non-admin", async () => {
  const { f } = router([
    ["https://x.supabase.co/auth/v1/user", () => Response.json({ id: "u9" })],
    ["https://x.supabase.co/rest/v1/admins", () => Response.json([])],
  ]);
  const res = await handleSendLink(req({ email: "a@b.co", redirectPath: "/home" }), env, f);
  assertEquals(res.status, 403);
});

Deno.test("creates the user then sends the link with redirect_to", async () => {
  const { f, calls } = router([
    ...adminOk,
    ["https://x.supabase.co/auth/v1/admin/users", () => Response.json({ id: "new" })],
    ["https://x.supabase.co/auth/v1/otp", () => Response.json({})],
  ]);
  const res = await handleSendLink(req({ email: "Ana@Test.invalid", redirectPath: "/home" }), env, f);
  assertEquals(res.status, 200);
  const create = calls.find((c) => c.url.includes("/admin/users"));
  assertEquals(JSON.parse(create.init.body), { email: "ana@test.invalid", email_confirm: true });
  assertEquals(create.init.headers.Authorization, "Bearer svc");
  const otp = calls.find((c) => c.url.includes("/otp"));
  assertEquals(otp.url, "https://x.supabase.co/auth/v1/otp?redirect_to=" + encodeURIComponent("https://clients.chiduly.com/home"));
  assertEquals(JSON.parse(otp.init.body), { email: "ana@test.invalid", create_user: false });
});

Deno.test("an existing user is fine", async () => {
  const { f } = router([
    ...adminOk,
    ["https://x.supabase.co/auth/v1/admin/users", () => Response.json({ code: 422, error_code: "email_exists" }, { status: 422 })],
    ["https://x.supabase.co/auth/v1/otp", () => Response.json({})],
  ]);
  const res = await handleSendLink(req({ email: "a@b.co", redirectPath: "/home" }), env, f);
  assertEquals(res.status, 200);
});

Deno.test("rate limit is passed through as 429", async () => {
  const { f } = router([
    ...adminOk,
    ["https://x.supabase.co/auth/v1/admin/users", () => Response.json({ id: "x" })],
    ["https://x.supabase.co/auth/v1/otp", () => Response.json({ msg: "rate limit" }, { status: 429 })],
  ]);
  const res = await handleSendLink(req({ email: "a@b.co", redirectPath: "/home" }), env, f);
  assertEquals(res.status, 429);
});

Deno.test("400 for a bad redirect", async () => {
  const { f } = router(adminOk);
  const res = await handleSendLink(req({ email: "a@b.co", redirectPath: "https://evil.example" }), env, f);
  assertEquals(res.status, 400);
});

Deno.test("a 422 that isn't 'already exists' is a failure, not a send", async () => {
  const { f, calls } = router([
    ...adminOk,
    ["https://x.supabase.co/auth/v1/admin/users", () => Response.json({ code: 422, error_code: "validation_failed", msg: "bad email" }, { status: 422 })],
    ["https://x.supabase.co/auth/v1/otp", () => Response.json({})],
  ]);
  const res = await handleSendLink(req({ email: "a@b.co", redirectPath: "/home" }), env, f);
  assertEquals(res.status, 502);
  assertEquals(calls.some((c) => c.url.includes("/auth/v1/otp")), false);
});

Deno.test("an older 'already registered' message still counts as existing", async () => {
  const { f } = router([
    ...adminOk,
    ["https://x.supabase.co/auth/v1/admin/users", () => Response.json({ msg: "A user with this email address has already been registered" }, { status: 422 })],
    ["https://x.supabase.co/auth/v1/otp", () => Response.json({})],
  ]);
  const res = await handleSendLink(req({ email: "a@b.co", redirectPath: "/home" }), env, f);
  assertEquals(res.status, 200);
});

Deno.test("an upstream send failure doesn't echo Supabase's text", async () => {
  const { f } = router([
    ...adminOk,
    ["https://x.supabase.co/auth/v1/admin/users", () => Response.json({ id: "x" })],
    ["https://x.supabase.co/auth/v1/otp", () => new Response("smtp: 535 auth failed for user secret@x", { status: 500 })],
  ]);
  const res = await handleSendLink(req({ email: "a@b.co", redirectPath: "/home" }), env, f);
  assertEquals(res.status, 502);
  const body = await res.json();
  assertEquals(body.error.includes("535"), false);
});

Deno.test("a network failure is a 502 with a message, not a bare 500", async () => {
  const f = (input) => String(input).includes("/auth/v1/user")
    ? Promise.resolve(Response.json({ id: "u1" }))
    : String(input).includes("/rest/v1/admins")
      ? Promise.resolve(Response.json([{ user_id: "u1" }]))
      : Promise.reject(new Error("network down"));
  const res = await handleSendLink(req({ email: "a@b.co", redirectPath: "/home" }), env, f);
  assertEquals(res.status, 502);
});

Deno.test("an admin lookup that throws is a 403, not a bare 500", async () => {
  const f = () => Promise.reject(new Error("network down"));
  const res = await handleSendLink(req({ email: "a@b.co", redirectPath: "/home" }), env, f);
  assertEquals(res.status, 403);
});
