import { assertEquals } from "jsr:@std/assert@1";
import { wayPayload } from "../../assets/admin/ways-to-pay.js";

Deno.test("wayPayload: trims, and leaves blanks out", () => {
  assertEquals(wayPayload({ name: " Zelle ", send_to: " a@example.com ", link: "", note: " " }),
    { ok: true, row: { name: "Zelle", send_to: "a@example.com", link: null, note: null } });
  assertEquals(wayPayload({ name: "Venmo", send_to: "@example", link: "https://venmo.com/u/example", note: "Personal" }).row.link, "https://venmo.com/u/example");
});
Deno.test("wayPayload: refuses a missing name or address, an unsafe link and account numbers", () => {
  assertEquals(wayPayload({ name: "", send_to: "x" }).ok, false);
  assertEquals(wayPayload({ name: "Zelle", send_to: " " }).ok, false);
  assertEquals(wayPayload({ name: "Venmo", send_to: "@x", link: "javascript:alert(1)" }).ok, false);
  assertEquals(wayPayload({ name: "Venmo", send_to: "@x", link: "http://example.com" }).ok, false);
  assertEquals(wayPayload({ name: "Bank", send_to: "Account 1234 5678 9012" }).ok, false);
  assertEquals(wayPayload({ name: "Bank", send_to: "Ask", note: "routing 123456789" }).ok, false);
  assertEquals(wayPayload({ name: "Bank", send_to: "503-555-0100", note: "routing 123456789 account 000123456789" }).ok, false, "a phone number doesn't excuse the note");
});
Deno.test("wayPayload: a phone number is fine", () => {
  for (const p of ["503-555-0100", "(503) 555-0100", "+1 503 555 0100", "5035550100"]) assertEquals(wayPayload({ name: "Zelle", send_to: p }).ok, true, p);
});
