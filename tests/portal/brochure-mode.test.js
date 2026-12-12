import { assertEquals } from "jsr:@std/assert@1";
import { decideMode } from "../../assets/portal/brochure-mode.js";

Deno.test("off wedding: legacy, signed in or not", () => {
  assertEquals(decideMode({ status: { portal_on: false }, hasSession: false, isMember: false }), "legacy");
  assertEquals(decideMode({ status: { portal_on: false }, hasSession: true, isMember: false }), "legacy");
});
Deno.test("on wedding, no session: sign in", () => {
  assertEquals(decideMode({ status: { portal_on: true }, hasSession: false, isMember: false }), "signin");
});
Deno.test("on wedding, member: portal", () => {
  assertEquals(decideMode({ status: { portal_on: true }, hasSession: true, isMember: true }), "portal");
});
Deno.test("on wedding, signed in but not a member: no access", () => {
  assertEquals(decideMode({ status: { portal_on: true }, hasSession: true, isMember: false }), "no-access");
});
Deno.test("status lookup failed: legacy (today's behaviour; RLS still guards on weddings)", () => {
  assertEquals(decideMode({ status: null, hasSession: false, isMember: false }), "legacy");
});
