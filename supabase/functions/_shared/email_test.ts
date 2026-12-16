import { assertEquals } from "jsr:@std/assert@1";
import { escapeHtml } from "./email.ts";

Deno.test("escapeHtml escapes markup", () => {
  assertEquals(escapeHtml(`<b>"Ana" & 'Ben'</b>`), "&lt;b&gt;&quot;Ana&quot; &amp; &#39;Ben&#39;&lt;/b&gt;");
});
