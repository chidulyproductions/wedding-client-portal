import { assertEquals } from "jsr:@std/assert@1";
import { escapeHtml, sendResend } from "./email.ts";

Deno.test("escapeHtml escapes markup", () => {
  assertEquals(escapeHtml(`<b>"Ana" & 'Ben'</b>`), "&lt;b&gt;&quot;Ana&quot; &amp; &#39;Ben&#39;&lt;/b&gt;");
});

// Regression (2026-12-16): Resend refused every portal email with 403 "send.chiduly.com
// domain is not verified". The verified Resend domain is chiduly.com; send.chiduly.com
// only holds its bounce MX and SPF records, so the sender must be @chiduly.com.
Deno.test("portal emails come from the verified chiduly.com domain", async () => {
  const realFetch = globalThis.fetch;
  let sentFrom = "";
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    sentFrom = JSON.parse(String(init.body)).from;
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
  try {
    await sendResend("key", ["chris@chiduly.com"], "s", "<p>x</p>");
  } finally {
    globalThis.fetch = realFetch;
  }
  assertEquals(sentFrom.match(/@([^>]+)>/)?.[1], "chiduly.com");
});
for (const f of ["../send-reply-email/index.ts", "../notify-pick/index.ts"]) {
  Deno.test(`${f} sends from @chiduly.com`, async () => {
    const src = await Deno.readTextFile(new URL(f, import.meta.url));
    assertEquals(src.includes("@send.chiduly.com"), false);
  });
}
