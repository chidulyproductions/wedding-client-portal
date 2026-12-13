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
