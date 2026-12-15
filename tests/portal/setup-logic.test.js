import { assertEquals } from "jsr:@std/assert@1";
import {
  FILE_MAX_BYTES, LINK_REFRESH_MS, LINK_SECONDS, MARKER_KINDS, PHOTO_CAP, PLAN_CAP, SOURCES, changeError, defaultSource,
  fileKind, fitWithin, kindInfo, linkIsFresh, looksBlank, markerSummary, nudge, photoBatchMessage, photoRoom,
  photosMeta, planPictureType, pointToFraction, setupAccess, setupCardLine, storagePath, updatedLine, withTimeout,
} from "../../assets/portal/setup-logic.js";

// The page's lists and limits must match what the database enforces, so read them from the migration.
const SQL = await Deno.readTextFile(new URL("../../supabase/migrations/20261215001500_setup_plan.sql", import.meta.url));
const inList = (re) => [...SQL.match(re)[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);

Deno.test("marker kinds match the database's list, in palette order", () => {
  assertEquals(MARKER_KINDS.map((k) => k.kind), inList(/kind\s+text not null check \(kind in \(([^)]*)\)/));
  assertEquals(MARKER_KINDS.map((k) => k.kind), ["dj_table", "speaker", "sub", "uplight", "mic", "power", "other"]);
  assertEquals(kindInfo("speaker").label, "Speaker");
  assertEquals(kindInfo("nonsense").kind, "other", "an unknown kind shows as Other, never breaks the plan");
});

Deno.test("sources match the database's list", () => {
  assertEquals(SOURCES.map((s) => s.value), inList(/source in \(([^)]*)\)/));
  assertEquals(SOURCES.map((s) => s.value), ["walkthrough", "planner", "venue"]);
});

Deno.test("caps and file size match the database", () => {
  assertEquals(Number(SQL.match(/from public\.venue_photos where client_id = new\.client_id\) >= (\d+)/)[1]), PHOTO_CAP);
  assertEquals(Number(SQL.match(/from public\.setup_plans where client_id = new\.client_id\) >= (\d+)/)[1]), PLAN_CAP);
  assertEquals(Number(SQL.match(/values \('setup-files', 'setup-files', false, (\d+)/)[1]), FILE_MAX_BYTES);
});

Deno.test("pointToFraction: inside, edges, outside, rounding", () => {
  const rect = { left: 100, top: 50, width: 400, height: 200 };
  assertEquals(pointToFraction(300, 150, rect), { x: 0.5, y: 0.5 });
  assertEquals(pointToFraction(100, 50, rect), { x: 0, y: 0 });
  assertEquals(pointToFraction(900, -20, rect), { x: 1, y: 0 }, "dragged off the picture stays on its edge");
  assertEquals(pointToFraction(233.33333, 50, rect), { x: 0.33333, y: 0 });
  assertEquals(pointToFraction(10, 10, { left: 0, top: 0, width: 0, height: 0 }), { x: 0, y: 0 }, "no size: no NaN");
});

Deno.test("markerSummary counts by kind, plural, palette order", () => {
  assertEquals(markerSummary([]), "");
  assertEquals(markerSummary([{ kind: "speaker" }, { kind: "dj_table" }, { kind: "speaker" }]), "1 DJ table · 2 Speakers");
  assertEquals(markerSummary([{ kind: "uplight" }]), "1 Uplight");
  assertEquals(markerSummary([{ kind: "sub" }, { kind: "sub" }, { kind: "other" }]), "2 Subs · 1 Other");
});

Deno.test("updatedLine", () => {
  const tz = "America/Los_Angeles";
  assertEquals(updatedLine("2027-03-04T18:00:00Z", "Pat", "Updated", tz), "Updated by Pat · Mar 4");
  assertEquals(updatedLine("2027-03-04T18:00:00Z", null, "Updated", tz), "Updated Mar 4");
  assertEquals(updatedLine("2027-03-05T02:00:00Z", "Pat", "Updated", tz), "Updated by Pat · Mar 4", "the viewer's own day");
  assertEquals(updatedLine("2027-03-04T18:00:00Z", "Chris", "Last added", tz), "Last added by Chris · Mar 4");
  assertEquals(updatedLine(null, "Pat"), "");
});

Deno.test("photosMeta: count and the last one added", () => {
  const tz = "America/Los_Angeles";
  assertEquals(photosMeta([], false), "No venue photos yet.");
  assertEquals(photosMeta([], true).startsWith("No photos yet."), true);
  const photos = [{ created_at: "2027-03-01T18:00:00Z", added_by: "Pat" }, { created_at: "2027-03-04T18:00:00Z", added_by: "Chris" }];
  assertEquals(photosMeta(photos, true, tz), "2 photos · Last added by Chris · Mar 4");
  assertEquals(photosMeta(photos.slice(0, 1), false, tz), "1 photo · Last added by Pat · Mar 1");
});

Deno.test("photoBatchMessage", () => {
  assertEquals(photoBatchMessage(1, 0), "Added 1 photo.");
  assertEquals(photoBatchMessage(3, 2, [], 60), "Added 3 photos. 2 not added: the limit is 60.");
  assertEquals(photoBatchMessage(0, 0, ["a.heic: can't read it", "b.zip: not a picture"]),
    "Added 0 photos. Didn't work: a.heic: can't read it; b.zip: not a picture");
});

Deno.test("planPictureType: PNG stays PNG, everything else is JPEG", () => {
  assertEquals(planPictureType("image/png"), "image/png");
  assertEquals(planPictureType("image/jpeg"), "image/jpeg");
  assertEquals(planPictureType("image/heic"), "image/jpeg");
  assertEquals(planPictureType(""), "image/jpeg");
});

Deno.test("looksBlank: all near-white is blank, one dark pixel isn't, transparent is ignored", () => {
  assertEquals(looksBlank(new Uint8ClampedArray([255, 255, 255, 255, 251, 252, 253, 255]), 250), true);
  assertEquals(looksBlank(new Uint8ClampedArray([255, 255, 255, 255, 200, 255, 255, 255]), 250), false);
  assertEquals(looksBlank(new Uint8ClampedArray([0, 0, 0, 0]), 250), true);
});

Deno.test("withTimeout: passes results through, rejects late ones with the message", async () => {
  assertEquals(await withTimeout(Promise.resolve(7), 50, "slow"), 7);
  let message = null;
  try { await withTimeout(new Promise((r) => setTimeout(r, 200)), 10, "slow"); } catch (e) { message = e.message; }
  assertEquals(message, "slow");
  await new Promise((r) => setTimeout(r, 200));   // let the slow promise finish before the test ends
});

Deno.test("changeError: errors, and changes that matched no row", () => {
  assertEquals(changeError({ data: [{ id: 1 }], error: null }), null);
  assertEquals(changeError({ data: null, error: { message: "boom" } }, "The label"), "The label didn't save: boom");
  assertEquals(changeError({ data: [], error: null }, "The label").startsWith("The label didn't save. It may have been deleted"), true);
  assertEquals(changeError({ data: null, error: null }).startsWith("That didn't save."), true);
});

Deno.test("nudge: arrow keys move 1%, Shift 5%, and stay on the picture", () => {
  assertEquals(nudge({ x: 0.5, y: 0.5 }, "ArrowRight"), { x: 0.51, y: 0.5 });
  assertEquals(nudge({ x: 0.5, y: 0.5 }, "ArrowUp", true), { x: 0.5, y: 0.45 });
  assertEquals(nudge({ x: 0.005, y: 0.5 }, "ArrowLeft"), { x: 0, y: 0.5 });
  assertEquals(nudge({ x: 0.5, y: 0.5 }, "Enter"), null);
});

Deno.test("linkIsFresh: re-sign before the 10-minute link runs out", () => {
  assertEquals(LINK_SECONDS, 600);
  assertEquals(LINK_REFRESH_MS < LINK_SECONDS * 1000, true);
  assertEquals(linkIsFresh(1000, 1000 + LINK_REFRESH_MS - 1), true);
  assertEquals(linkIsFresh(1000, 1000 + LINK_REFRESH_MS), false);
  assertEquals(linkIsFresh(undefined, 5), false);
});

Deno.test("defaultSource: a planner's uploads start as From the planner", () => {
  assertEquals(defaultSource("planner"), "planner");
  assertEquals(defaultSource("couple"), "walkthrough");
  assertEquals(defaultSource(undefined), "walkthrough");
});

Deno.test("fitWithin keeps the shape and never enlarges", () => {
  assertEquals(fitWithin(4800, 3600, 2400), { w: 2400, h: 1800 });
  assertEquals(fitWithin(3000, 6000, 2400), { w: 1200, h: 2400 });
  assertEquals(fitWithin(800, 600, 2400), { w: 800, h: 600 });
});

Deno.test("fileKind", () => {
  assertEquals(fileKind({ type: "application/pdf", name: "plan.pdf" }), "pdf");
  assertEquals(fileKind({ type: "", name: "PLAN.PDF" }), "pdf");
  assertEquals(fileKind({ type: "image/png", name: "a.png" }), "image");
  assertEquals(fileKind({ type: "image/jpeg", name: "a.jpg" }), "image");
  assertEquals(fileKind({ type: "image/heic", name: "IMG_1.HEIC" }), "image", "HEIC is tried; the page reports if it can't be read");
  assertEquals(fileKind({ type: "", name: "IMG_1.heic" }), "image");
  assertEquals(fileKind({ type: "application/zip", name: "a.zip" }), null);
});

Deno.test("storagePath puts the file in its wedding's folder", () => {
  assertEquals(storagePath("c1", "png", "u1"), "c1/u1.png");
});

Deno.test("photoRoom: how many of a batch fit under the cap", () => {
  assertEquals(photoRoom(10, 5), 5);
  assertEquals(photoRoom(58, 5), 2);
  assertEquals(photoRoom(60, 1), 0);
  assertEquals(photoRoom(75, 1), 0);
});

Deno.test("setupAccess: who views and who edits", () => {
  assertEquals(setupAccess({ role: "planner", stage: "quoted" }), { view: true, edit: true });
  assertEquals(setupAccess({ role: "couple", stage: "booked" }), { view: true, edit: false });
  assertEquals(setupAccess({ role: "couple", stage: "quoted" }), { view: false, edit: false });
  assertEquals(setupAccess({ role: "couple", stage: "quoted", admin: true }), { view: true, edit: true },
    "Chris previewing: always, like the music page");
  assertEquals(setupAccess({ role: "planner", stage: "closed" }), { view: false, edit: false });
});

Deno.test("setupCardLine for Home", () => {
  assertEquals(setupCardLine(0, 0), null);
  assertEquals(setupCardLine(1, 0), "1 floorplan");
  assertEquals(setupCardLine(2, 14), "2 floorplans · 14 venue photos");
  assertEquals(setupCardLine(0, 1), "1 venue photo");
  assertEquals(setupCardLine(0, 0, true), "Add the venue floorplans and photos", "an editor always gets the card");
  assertEquals(setupCardLine(2, 0, true), "2 floorplans");
});
