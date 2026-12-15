import { assertEquals } from "jsr:@std/assert@1";
import { coupleVisible, dueLabel, groupTodos, isOverdue, openCount } from "../../assets/portal/todos-logic.js";

const today = new Date(2027, 2, 1); // Mar 1 2027
const rows = [
  { id: "1", owner: "couple", body: "a", due_date: "2027-03-10", done_at: null, created_by: "template", sort: 1 },
  { id: "2", owner: "couple", body: "b", due_date: null, done_at: null, created_by: "ana@test.invalid", sort: 2 },
  { id: "3", owner: "couple", body: "c", due_date: "2027-03-02", done_at: "2027-02-20T10:00:00Z", created_by: "template", sort: 0 },
  { id: "4", owner: "chris", body: "d", due_date: "2027-03-05", done_at: null, created_by: "chris", sort: 3 },
];

Deno.test("groups and orders: open first, then due date, nulls last", () => {
  const g = groupTodos(rows, "ana@test.invalid");
  assertEquals(g.couple.map((i) => i.id), ["1", "2", "3"]);
  assertEquals(g.chris.map((i) => i.id), ["4"]);
});

Deno.test("permissions", () => {
  const g = groupTodos(rows, "ana@test.invalid");
  const byId = Object.fromEntries([...g.couple, ...g.chris].map((i) => [i.id, i]));
  assertEquals([byId["1"].canToggle, byId["1"].canEdit], [true, false]);
  assertEquals([byId["2"].canToggle, byId["2"].canEdit], [true, true]);
  assertEquals([byId["4"].canToggle, byId["4"].canEdit], [false, false]);
});

Deno.test("open count is Couple items not done", () => {
  assertEquals(openCount(groupTodos(rows, "x@y.z")), 2);
});

Deno.test("due labels", () => {
  assertEquals(dueLabel(null, today), "");
  assertEquals(dueLabel("2027-03-01", today), "Due today");
  assertEquals(dueLabel("2027-03-06", today), "Due in 5 days");
  assertEquals(dueLabel("2027-03-02", today), "Due tomorrow");
  assertEquals(dueLabel("2027-04-20", today), "Due Apr 20");
  assertEquals(dueLabel("2027-02-27", today), "Overdue (Feb 27)");
});

Deno.test("isOverdue is decided by the date, not the label text", () => {
  const today = new Date(2027, 0, 10);
  assertEquals(isOverdue("2027-01-09", today), true);
  assertEquals(isOverdue("2027-01-10", today), false);
  assertEquals(isOverdue(null, today), false);
});

Deno.test("editPayload trims, turns an empty date into null, and rejects blank or long text", async () => {
  const { editPayload } = await import("../../assets/portal/todos-logic.js");
  assertEquals(editPayload("  Send timeline  ", "2027-05-20"), { ok: true, body: "Send timeline", due: "2027-05-20" });
  assertEquals(editPayload("Send timeline", ""), { ok: true, body: "Send timeline", due: null });
  assertEquals(editPayload("   ", "2027-05-20").ok, false);
  assertEquals(editPayload("x".repeat(501), null).ok, false);
  assertEquals(editPayload("x".repeat(500), null).ok, true);
  assertEquals(editPayload("Send timeline", "not-a-date").ok, false);
});

Deno.test("coupleVisible drops Chris's private items", () => {
  const rows = [{ id: 1, private: false }, { id: 2, private: true }, { id: 3 }];
  assertEquals(coupleVisible(rows).map((r) => r.id), [1, 3]);
  assertEquals(coupleVisible(null), []);
});
