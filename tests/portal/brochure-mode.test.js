import { assertEquals } from "jsr:@std/assert@1";
import { decideMode, showsMenu } from "../../assets/portal/brochure-mode.js";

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
Deno.test("on wedding, signed-in admin who is not a member: portal, not no-access", () => {
  assertEquals(decideMode({ status: { portal_on: true }, hasSession: true, isMember: false, isAdmin: true }), "portal");
});
Deno.test("admin without a session still signs in; admin on an off wedding is legacy", () => {
  assertEquals(decideMode({ status: { portal_on: true }, hasSession: false, isMember: false, isAdmin: true }), "signin");
  assertEquals(decideMode({ status: { portal_on: false }, hasSession: true, isMember: false, isAdmin: true }), "legacy");
});
Deno.test("menu: always in portal mode", () => {
  assertEquals(showsMenu({ mode: "portal", hasSession: true, isAdmin: false }), true);
});
Deno.test("menu: on a switched-off wedding, only for the signed-in admin", () => {
  assertEquals(showsMenu({ mode: "legacy", hasSession: true, isAdmin: true }), true);
  assertEquals(showsMenu({ mode: "legacy", hasSession: true, isAdmin: false }), false);
  assertEquals(showsMenu({ mode: "legacy", hasSession: false, isAdmin: false }), false);
  assertEquals(showsMenu({ mode: "legacy", hasSession: false, isAdmin: true }), false);
});
