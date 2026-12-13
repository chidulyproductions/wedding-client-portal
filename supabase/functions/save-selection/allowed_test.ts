import { assertEquals } from "jsr:@std/assert@1";
import { isAllowedWrite } from "./allowed.ts";

Deno.test("custom moment definition is allowed", () => {
  assertEquals(isAllowedWrite("custom-def-custom-1774424489458", true), true);
});

Deno.test("admin-only rows are refused", () => {
  assertEquals(isAllowedWrite("admin-reply", true), false);
  assertEquals(isAllowedWrite("dj-setup-link", true), false);
  assertEquals(isAllowedWrite("admin-reply", false), false);
});

Deno.test("anything that is not a custom moment definition is refused", () => {
  // The client page only calls this function for custom moment definitions.
  assertEquals(isAllowedWrite("first-dance", false), false);
  assertEquals(isAllowedWrite("custom-def-custom-1", false), false);
  assertEquals(isAllowedWrite("custom-def-", true), false);
  assertEquals(isAllowedWrite("custom-def-x/../admin-reply", true), false);
  assertEquals(isAllowedWrite("", true), false);
  assertEquals(isAllowedWrite(undefined, true), false);
});
