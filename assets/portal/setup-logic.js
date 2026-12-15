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

export const PHOTO_CAP = 60;
export const PHOTO_MAX_PX = 2400;
export const PLAN_MAX_PX = 3000;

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

export function updatedLine(at, by) {
  if (!at) return "";
  const day = new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return by ? `Updated by ${by} · ${day}` : `Updated ${day}`;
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

export function setupCardLine(plans, photos) {
  const parts = [];
  if (plans) parts.push(`${plans} floorplan${plans === 1 ? "" : "s"}`);
  if (photos) parts.push(`${photos} venue photo${photos === 1 ? "" : "s"}`);
  return parts.length ? parts.join(" · ") : null;
}
