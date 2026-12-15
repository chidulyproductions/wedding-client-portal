import { assertEquals } from "jsr:@std/assert@1";
import {
  MARKER_KINDS, PHOTO_CAP, SOURCES, fileKind, fitWithin, kindInfo, markerSummary, photoRoom,
  pointToFraction, setupAccess, setupCardLine, storagePath, updatedLine,
} from "../../assets/portal/setup-logic.js";

Deno.test("marker kinds match the database's list, in palette order", () => {
  assertEquals(MARKER_KINDS.map((k) => k.kind), ["dj_table", "speaker", "sub", "uplight", "mic", "power", "other"]);
  assertEquals(kindInfo("speaker").label, "Speaker");
  assertEquals(kindInfo("nonsense").kind, "other", "an unknown kind shows as Other, never breaks the plan");
});

Deno.test("sources match the database's list", () => {
  assertEquals(SOURCES.map((s) => s.value), ["walkthrough", "planner", "venue"]);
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
  assertEquals(updatedLine("2027-03-04T18:00:00Z", "Pat"), "Updated by Pat · Mar 4");
  assertEquals(updatedLine("2027-03-04T18:00:00Z", null), "Updated Mar 4");
  assertEquals(updatedLine(null, "Pat"), "");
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
  assertEquals(PHOTO_CAP, 60);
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
});
