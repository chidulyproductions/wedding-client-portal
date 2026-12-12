import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { buildTodoEmail } from "./message.ts";

Deno.test("done email", () => {
  const m = buildTodoEmail({ event: "done", couple: "Ana & Ben", body: "Send timeline", by: "Ana" });
  assertEquals(m.subject, "Ana & Ben checked off a to-do");
  assertStringIncludes(m.html, "Send timeline");
  assertStringIncludes(m.html, "Ana");
});

Deno.test("added email", () => {
  assertEquals(buildTodoEmail({ event: "added", couple: "Ana & Ben", body: "x", by: null }).subject,
    "Ana & Ben added a to-do");
});

Deno.test("html is escaped", () => {
  const m = buildTodoEmail({ event: "added", couple: "<b>", body: "<script>", by: null });
  assertEquals(m.html.includes("<script>"), false);
  assertStringIncludes(m.html, "&lt;script&gt;");
});
