import { daysUntil } from "./moments.js";

function compare(a, b) {
  if (!!a.done_at !== !!b.done_at) return a.done_at ? 1 : -1;
  if (a.due_date !== b.due_date) {
    if (!a.due_date) return 1;
    if (!b.due_date) return -1;
    return a.due_date < b.due_date ? -1 : 1;
  }
  return (a.sort ?? 0) - (b.sort ?? 0);
}

// Mirrors the database rules (todo_set_done / todo_edit); the database is
// still the one that enforces them.
// Chris's private items never reach a couple: RLS hides them from members, and
// this keeps the admin preview (which can read every row) showing the same list.
export function coupleVisible(rows) {
  return (rows || []).filter((r) => !r.private);
}

export function groupTodos(rows, myEmail) {
  const me = String(myEmail || "").toLowerCase();
  const decorate = (r) => ({
    ...r,
    canToggle: r.owner === "couple",
    canEdit: r.owner === "couple" && r.created_by === me,
  });
  return {
    couple: rows.filter((r) => r.owner === "couple").map(decorate).sort(compare),
    chris: rows.filter((r) => r.owner === "chris").map(decorate).sort(compare),
  };
}

export function openCount(groups) {
  return groups.couple.filter((i) => !i.done_at).length;
}

const fmt = (dateStr) => {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

export function dueLabel(dateStr, today = new Date()) {
  if (!dateStr) return "";
  const n = daysUntil(dateStr, today);
  if (n < 0) return `Overdue (${fmt(dateStr)})`;
  if (n === 0) return "Due today";
  if (n === 1) return "Due tomorrow";
  if (n <= 14) return `Due in ${n} days`;
  return `Due ${fmt(dateStr)}`;
}

export function isOverdue(dateStr, today = new Date()) {
  return !!dateStr && daysUntil(dateStr, today) < 0;
}

// Checks an edit before it is sent: the database enforces the same 1-500
// characters, this just says so before a round trip. An empty date clears it.
export function editPayload(body, due) {
  const text = String(body ?? "").trim();
  if (text.length < 1 || text.length > 500) return { ok: false, error: "A to-do needs 1 to 500 characters." };
  const date = due ? String(due) : null;
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: "That date doesn't look right." };
  return { ok: true, body: text, due: date };
}
