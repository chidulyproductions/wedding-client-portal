import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { escapeHtml, isUuid, pickEmail, PICK_EMAIL_TO } from "./pick.ts";

Deno.test("isUuid", () => {
  assertEquals(isUuid("00000000-0000-0000-0000-0000000000c1"), true);
  assertEquals(isUuid("nope"), false);
  assertEquals(isUuid(undefined), false);
});

Deno.test("escapeHtml", () => {
  assertEquals(escapeHtml(`<b>"A&B"</b>`), "&lt;b&gt;&quot;A&amp;B&quot;&lt;/b&gt;");
});

Deno.test("pickEmail goes to Chris, names the pick, escapes values", () => {
  const e = pickEmail({
    name: "Ana & <Ben>", wedding_date: "2027-06-05", label: "Pro", total: 5000,
    chosen_by: "Ana", chosen_at: "2026-12-14T18:00:00Z",
  });
  assertEquals(PICK_EMAIL_TO, "chris@chiduly.com");
  assertEquals(e.subject, "Ana & <Ben> chose Pro");
  assertStringIncludes(e.html, "Ana &amp; &lt;Ben&gt;");
  assertStringIncludes(e.html, "$5,000.00");
  assertStringIncludes(e.html, "Chosen by Ana");
});
