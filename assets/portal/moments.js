// A "picked" moment has a song link or an uploaded file. Rows that hold notes,
// replies, announcements or custom-moment definitions are not moments, and a
// row with neither link nor audio is a tombstone (a removed section).
const NOT_MOMENTS = new Set(["additional-notes", "admin-reply", "announcement"]);

export function countPickedMoments(rows) {
  return rows.filter((r) => {
    const id = r.section_id || "";
    if (NOT_MOMENTS.has(id) || id.endsWith("-notes") || id.startsWith("custom-def-")) return false;
    if (r.song_title === "__custom_def__") return false;
    return Boolean(r.spotify_url || r.audio_url);
  }).length;
}

// The Music page's standard moments (its sectionProgramMap; a test keeps the
// two lists equal). ceremony-exit is retired: the page hides it unless the
// wedding already has a song or notes there.
export const STANDARD_MOMENTS = [
  "guest-seating", "wedding-party-walk", "bride-walk", "the-kiss", "ceremony-exit",
  "cocktail-hour", "dinner-hour", "wedding-party-entrance", "grand-entrance", "first-dance",
  "father-daughter", "mother-son", "anniversary-dance", "cake-cutting", "bouquet-toss",
  "second-look-entrance", "dance-floor", "last-song-of-the-night", "last-dance-private",
];
const RETIRED = new Set(["ceremony-exit"]);

// How many moments are set, out of how many the Music page shows: the standard
// ones, plus custom moments, less removed ones (a row with no link and no
// audio), with ceremony-exit only when it has content. Same rules as the
// page's own "7 of 18" line, worked out from the rows alone.
export function musicProgress(rows) {
  const list = rows || [];
  const hasContent = (r) => Boolean(r.spotify_url || r.audio_url);
  const isMomentRow = (id) => !NOT_MOMENTS.has(id) && !id.endsWith("-notes") && !id.startsWith("custom-def-");
  const removed = new Set(list.filter((r) => isMomentRow(r.section_id || "") && !hasContent(r) && r.song_title !== "__custom_def__")
    .map((r) => r.section_id));
  const moments = new Set(STANDARD_MOMENTS.filter((id) => !RETIRED.has(id)));
  for (const r of list) {
    const id = r.section_id || "";
    if (id.startsWith("custom-def-") && r.song_title === "__custom_def__" && r.notes) moments.add(id.slice("custom-def-".length));
    if (RETIRED.has(id) && hasContent(r)) moments.add(id);
    if (id.endsWith("-notes") && RETIRED.has(id.slice(0, -"-notes".length)) && r.notes) moments.add(id.slice(0, -"-notes".length));
  }
  for (const id of removed) moments.delete(id);
  const setIds = new Set(list.filter((r) => isMomentRow(r.section_id || "") && hasContent(r)).map((r) => r.section_id));
  let set = 0;
  for (const id of moments) if (setIds.has(id)) set++;
  return { set, total: moments.size };
}

// The Music card on Home. The program is Chris's to build, so it reports
// progress rather than asking the couple to pick.
export function musicCardLine(progress) {
  if (!progress) return "Your music program";
  if (!progress.set) return "Building your perfect music program.";
  return `${progress.set} of ${progress.total} ${progress.total === 1 ? "moment" : "moments"} set`;
}

// The greeting on Home: the signed-in person's own name, as Chris typed it in
// the Portal panel. Empty when there is none, so Home never says "Welcome null".
export function welcomeLine(name) {
  const n = String(name ?? "").trim();
  return n ? `Welcome ${n}` : "";
}

function localMidnight(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }

export function daysUntil(dateStr, today = new Date()) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const target = new Date(y, m - 1, d);
  return Math.round((target - localMidnight(today)) / 86400000);
}

export function countdownLabel(days) {
  if (days > 1) return `${days} days to go`;
  if (days === 1) return "Tomorrow";
  if (days === 0) return "Today";
  return "";
}
