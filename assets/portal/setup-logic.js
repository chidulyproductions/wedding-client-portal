// Pure logic for the Setup page (floorplans, markers, venue photos), kept out
// of setup.html so it can be tested. See docs/designs/setup-plan.md.
import { sectionAllowed } from "./nav.js";

// Same list, same order, as the setup_markers.kind check in the database.
export const MARKER_KINDS = [
  { kind: "dj_table", label: "DJ table", plural: "DJ tables", short: "DJ" },
  { kind: "speaker", label: "Speaker", plural: "Speakers", short: "SPK" },
  { kind: "sub", label: "Sub", plural: "Subs", short: "SUB" },
  { kind: "uplight", label: "Uplight", plural: "Uplights", short: "UP" },
  { kind: "mic", label: "Mic", plural: "Mics", short: "MIC" },
  { kind: "power", label: "Power", plural: "Power", short: "PWR" },
  { kind: "other", label: "Other", plural: "Other", short: "•" },
];

export function kindInfo(kind) {
  return MARKER_KINDS.find((k) => k.kind === kind) || MARKER_KINDS[MARKER_KINDS.length - 1];
}

// Same values as the venue_photos.source check.
export const SOURCES = [
  { value: "walkthrough", label: "Walkthrough" },
  { value: "planner", label: "From the planner" },
  { value: "venue", label: "Venue website" },
];

// These match the database: the venue_photos and setup_plans triggers, and the
// setup-files bucket's file size limit (tests/portal/setup-logic.test.js checks).
export const PHOTO_CAP = 60;
export const PLAN_CAP = 10;
export const FILE_MAX_BYTES = 15 * 1024 * 1024;

// Photos are stored at 2000 px (about half a megabyte each) with a 480 px
// thumbnail for the grid, so 60 of them fit the wedding's 100 MB and a phone
// isn't asked to decode 60 full-size pictures at once.
export const PHOTO_MAX_PX = 2000;
export const PHOTO_QUALITY = 0.82;
export const THUMB_PX = 480;
export const PLAN_MAX_PX = 3000;
// A plan picture saved as PNG over this size is saved as JPEG instead (a
// photographed plan as PNG can pass the 15 MB limit).
export const PNG_MAX_BYTES = 8 * 1024 * 1024;

// Signed links last 10 minutes; anything older than 8 is signed again first.
export const LINK_SECONDS = 600;
export const LINK_REFRESH_MS = 8 * 60 * 1000;
export function linkIsFresh(signedAt, now) {
  return typeof signedAt === "number" && now - signedAt < LINK_REFRESH_MS;
}

const round5 = (v) => Math.round(v * 1e5) / 1e5;
const clamp01 = (v) => Math.min(1, Math.max(0, v));

// A pointer position over the picture as a fraction of its size, held on the
// picture: markers are stored this way so they keep their place at any width.
export function pointToFraction(clientX, clientY, rect) {
  if (!rect.width || !rect.height) return { x: 0, y: 0 };
  return {
    x: round5(clamp01((clientX - rect.left) / rect.width)),
    y: round5(clamp01((clientY - rect.top) / rect.height)),
  };
}

export function markerSummary(markers) {
  const counts = new Map();
  for (const m of markers || []) {
    const k = kindInfo(m.kind).kind;
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  return MARKER_KINDS.filter((k) => counts.has(k.kind))
    .map((k) => `${counts.get(k.kind)} ${counts.get(k.kind) === 1 ? k.label : k.plural}`)
    .join(" · ");
}

export function updatedLine(at, by, verb = "Updated", timeZone = undefined) {
  if (!at) return "";
  const day = new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone });
  return by ? `${verb} by ${by} · ${day}` : `${verb} ${day}`;
}

// The line above the photo grid.
export function photosMeta(photos, canEdit, timeZone = undefined) {
  if (!photos.length) {
    return canEdit ? "No photos yet. Add walkthrough shots, the planner's photos or pictures from the venue's website."
      : "No venue photos yet.";
  }
  const latest = photos.reduce((a, p) => (!a || p.created_at > a.created_at ? p : a), null);
  return [`${photos.length} photo${photos.length === 1 ? "" : "s"}`,
    updatedLine(latest.created_at, latest.added_by, "Last added", timeZone)].filter(Boolean).join(" · ");
}

// What a batch upload reports.
export function photoBatchMessage(added, skipped, failed = [], cap = PHOTO_CAP) {
  const parts = [`Added ${added} photo${added === 1 ? "" : "s"}.`];
  if (skipped > 0) parts.push(`${skipped} not added: the limit is ${cap}.`);
  if (failed.length) parts.push("Didn't work: " + failed.join("; "));
  return parts.join(" ");
}

// Plan picture format: PNG keeps line drawings sharp; anything else is JPEG.
export function planPictureType(fileType) {
  return fileType === "image/png" ? "image/png" : "image/jpeg";
}

// A rendered page with nothing on it: every sampled pixel close to white.
// `rgba` is ImageData.data from a small downscaled copy.
export function looksBlank(rgba, threshold = 245) {
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] > 0 && (rgba[i] < threshold || rgba[i + 1] < threshold || rgba[i + 2] < threshold)) return false;
  }
  return true;
}

// Rejects with `message` if the promise hasn't settled in `ms`.
export function withTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// An update or delete that matched no row (removed from the wedding, or
// someone else deleted it) comes back without an error; this says so.
export function changeError(res, what = "That") {
  if (res.error) return `${what} didn't save: ${res.error.message}`;
  if (!res.data || (Array.isArray(res.data) && !res.data.length)) {
    return `${what} didn't save. It may have been deleted, or your access changed. Refresh the page.`;
  }
  return null;
}

// Arrow keys move a selected marker: 1% a press, 5% with Shift.
export function nudge(point, key, big = false) {
  const step = big ? 0.05 : 0.01;
  const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[key];
  if (!d) return null;
  return { x: round5(clamp01(point.x + d[0])), y: round5(clamp01(point.y + d[1])) };
}

// Shrink to fit inside max × max, keeping the shape; never enlarge.
export function fitWithin(w, h, max) {
  const scale = Math.min(1, max / Math.max(w, h));
  return { w: Math.round(w * scale), h: Math.round(h * scale) };
}

export function fileKind(file) {
  const type = String(file.type || "").toLowerCase();
  const name = String(file.name || "").toLowerCase();
  if (type === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (type.startsWith("image/") || /\.(jpe?g|png|webp|heic|heif)$/.test(name)) return "image";
  return null;
}

export function storagePath(clientId, ext, uuid) {
  return `${clientId}/${uuid}.${ext}`;
}

export function photoRoom(current, adding, cap = PHOTO_CAP) {
  return Math.max(0, Math.min(adding, cap - current));
}

// Who views and edits. The database decides for real; this decides what the
// page offers. Chris (admin) can always do both, as on the music page.
export function setupAccess({ role = "couple", stage, admin = false }) {
  if (admin) return { view: true, edit: true };
  const view = sectionAllowed({ stage, role }, "setup");
  return { view, edit: view && role === "planner" };
}

// The Home card's line, or null for no card. Someone who can edit always gets
// a card, because adding the first floorplan starts there.
export function setupCardLine(plans, photos, canEdit = false) {
  const parts = [];
  if (plans) parts.push(`${plans} floorplan${plans === 1 ? "" : "s"}`);
  if (photos) parts.push(`${photos} venue photo${photos === 1 ? "" : "s"}`);
  if (parts.length) return parts.join(" · ");
  return canEdit ? "Add the venue floorplans and photos" : null;
}

// The photo source a new upload starts on: the planner's own photos are
// usually from the planner.
export function defaultSource(role) {
  return role === "planner" ? "planner" : "walkthrough";
}
