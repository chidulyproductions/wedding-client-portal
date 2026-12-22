import { assertEquals } from "jsr:@std/assert@1";
import { guardTarget, homeUrl, navFor, navItems, sectionAllowed, weddingParam } from "../../assets/portal/nav.js";

const music = { name: "Mike & Clare", date: "2027-07-19" };
const labels = (items) => items.map((i) => i.label);

Deno.test("quoted: Home and Booking only", () => {
  assertEquals(labels(navItems({ stage: "quoted", current: "home", music })), ["Home", "Booking"]);
});

Deno.test("booked: all four, in order", () => {
  assertEquals(labels(navItems({ stage: "booked", current: "home", music })),
    ["Home", "Booking", "Music", "Setup"]);
});

Deno.test("closed or unknown stage: Home only", () => {
  assertEquals(labels(navItems({ stage: "closed", current: "home", music })), ["Home"]);
  assertEquals(labels(navItems({ stage: undefined, current: "home", music })), ["Home"]);
  assertEquals(labels(navItems({ stage: "something-new", current: "home", music })), ["Home"]);
});

Deno.test("marks only the current page", () => {
  const items = navItems({ stage: "booked", current: "booking", music });
  assertEquals(items.filter((i) => i.current).map((i) => i.label), ["Booking"]);
});

Deno.test("single wedding: plain addresses", () => {
  const items = navItems({ stage: "booked", current: "home", music });
  assertEquals(items.map((i) => i.href), [
    "/home", "/booking",
    "/music?name=Mike%20%26%20Clare&date=2027-07-19", "/setup",
  ]);
});

Deno.test("several weddings: every portal page keeps the chosen wedding", () => {
  const items = navItems({ stage: "booked", current: "home", weddingId: "abc-123", music });
  assertEquals(items.filter((i) => i.key !== "music").map((i) => i.href),
    ["/home?w=abc-123", "/booking?w=abc-123", "/setup?w=abc-123"]);
});

Deno.test("wedding id is encoded, not pasted raw", () => {
  const [home] = navItems({ stage: "quoted", current: "home", weddingId: "a&b=c" });
  assertEquals(home.href, "/home?w=a%26b%3Dc");
});

Deno.test("booked but no name or date: no Music link rather than a broken one", () => {
  assertEquals(labels(navItems({ stage: "booked", current: "home" })), ["Home", "Booking", "Setup"]);
  assertEquals(labels(navItems({ stage: "booked", current: "home", music: { name: "X" } })),
    ["Home", "Booking", "Setup"]);
});

const base = { client_id: "c1", stage: "booked", name: "Ana & Bo", wedding_date: "2027-05-15" };

Deno.test("navFor: one wedding, no ?w=, music from the wedding's own name and date", () => {
  const items = navFor({ wedding: base, weddings: [base], current: "music" });
  assertEquals(items.map((i) => i.href), [
    "/home", "/booking", "/music?name=Ana%20%26%20Bo&date=2027-05-15", "/setup",
  ]);
  assertEquals(items.find((i) => i.current).label, "Music");
});

Deno.test("navFor: several weddings carry the current one's id", () => {
  const other = { ...base, client_id: "c2" };
  const [home] = navFor({ wedding: base, weddings: [other, base], current: "home" });
  assertEquals(home.href, "/home?w=c1");
});

Deno.test("navFor: quoted wedding stays at two links", () => {
  const q = { ...base, stage: "quoted" };
  assertEquals(labels(navFor({ wedding: q, weddings: [q], current: "booking" })), ["Home", "Booking"]);
});

Deno.test("preview: links carry ?w= even for a single wedding", () => {
  const items = navFor({ wedding: base, weddings: [base], current: "home", preview: true });
  assertEquals(items.find((i) => i.label === "Home").href, `/home?w=${base.client_id}`);
  assertEquals(items.find((i) => i.label === "Booking").href, `/booking?w=${base.client_id}`);
});

Deno.test("weddingParam: id only when several weddings or preview", () => {
  assertEquals(weddingParam({ wedding: base, weddings: [base] }), null);
  assertEquals(weddingParam({ wedding: base, weddings: [base, { ...base, client_id: "c2" }] }), base.client_id);
  assertEquals(weddingParam({ wedding: base, weddings: [base], preview: true }), base.client_id);
});

Deno.test("planner: the couple's menu, plus Setup while quoted", () => {
  assertEquals(labels(navItems({ stage: "quoted", role: "planner", current: "home", music })), ["Home", "Booking", "Setup"]);
  assertEquals(labels(navItems({ stage: "booked", role: "planner", current: "home", music })), ["Home", "Booking", "Music", "Setup"]);
  assertEquals(labels(navItems({ stage: "closed", role: "planner", current: "home", music })), ["Home"]);
});

Deno.test("an unknown role gets Home only", () => {
  assertEquals(labels(navItems({ stage: "booked", role: "vendor", current: "home", music })), ["Home"]);
});

Deno.test("navFor reads the role from the wedding row", () => {
  const wedding = { client_id: "w1", stage: "booked", role: "planner", name: "A & B", wedding_date: "2027-01-01" };
  assertEquals(labels(navFor({ wedding, weddings: [wedding], current: "setup" })), ["Home", "Booking", "Music", "Setup"]);
  assertEquals(labels(navFor({ wedding: { ...wedding, role: "vendor" }, weddings: [wedding], current: "setup" })), ["Home"]);
});

Deno.test("sectionAllowed: what a planner may open", () => {
  const planner = { stage: "booked", role: "planner" };
  for (const key of ["booking", "music", "setup"]) assertEquals(sectionAllowed(planner, key), true, key);
  assertEquals(sectionAllowed({ stage: "quoted", role: "planner" }, "music"), false);
  for (const key of ["booking", "setup"]) assertEquals(sectionAllowed({ stage: "quoted", role: "planner" }, key), true, "quoted: " + key);
  assertEquals(sectionAllowed(planner, "home"), true);
  assertEquals(sectionAllowed({ stage: "quoted", role: "couple" }, "setup"), false);
  assertEquals(sectionAllowed({ stage: "booked" }, "setup"), true, "no role means couple (preview rows)");
  assertEquals(sectionAllowed({ stage: "quoted", role: "couple" }, "booking"), true);
  assertEquals(sectionAllowed({ stage: "booked", role: "couple" }, "estimates"), false, "old key gone");
  assertEquals(sectionAllowed({ stage: "booked", role: "couple" }, "money"), false, "old key gone");
});

Deno.test("guardTarget: who gets sent Home from a section, and where", () => {
  const planner = { stage: "booked", role: "planner" };
  assertEquals(guardTarget(planner, "booking"), null);
  assertEquals(guardTarget({ stage: "quoted", role: "planner" }, "music"), "/home");
  assertEquals(guardTarget({ stage: "quoted", role: "planner" }, "music", "c 1"), "/home?w=c%201");
  assertEquals(guardTarget(planner, "setup"), null);
  assertEquals(guardTarget({ stage: "quoted", role: "couple" }, "setup"), "/home");
  assertEquals(guardTarget({ stage: "booked", role: "couple" }, "setup"), null);
  assertEquals(guardTarget({ stage: "booked", role: "boss" }, "booking"), "/home", "an unknown role gets Home only");
  assertEquals(homeUrl(), "/home");
});

Deno.test("a switched-off wedding's preview always has Music: its open link works at every stage", () => {
  for (const stage of ["quoted", "booked", "closed"]) {
    const wedding = { client_id: "c1", name: "Ana & Bo", wedding_date: "2027-05-15", stage, role: "couple", open_music: true };
    const keys = navFor({ wedding, weddings: [wedding], current: "home", preview: true }).map((i) => i.key);
    assertEquals(keys.includes("music"), true, stage);
    assertEquals(keys.includes("setup"), stage === "booked", stage + ": only Music is opened up");
  }
  assertEquals(sectionAllowed({ stage: "quoted", role: "couple" }, "music"), false, "a couple's own rows are unchanged");
});

Deno.test("To-dos is hidden from everyone, and its address goes Home (Chris, 2026-12-22)", () => {
  for (const role of ["couple", "planner"]) for (const stage of ["quoted", "booked", "closed"]) {
    assertEquals(sectionAllowed({ stage, role }, "todos"), false, `${role}, ${stage}`);
    assertEquals(guardTarget({ stage, role }, "todos"), "/home");
  }
  const preview = { ...base, role: "couple", open_music: true };
  assertEquals(navFor({ wedding: preview, weddings: [preview], current: "home", preview: true }).some((i) => i.key === "todos"), false);
});
