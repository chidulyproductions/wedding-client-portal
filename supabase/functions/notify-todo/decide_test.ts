import { assertEquals } from "jsr:@std/assert@1";
import { shouldSend, type TodoRow } from "./decide.ts";

const now = new Date("2027-01-01T12:00:00Z");
const ago = (min: number) => new Date(now.getTime() - min * 60000).toISOString();
const row = (o: Partial<TodoRow> = {}): TodoRow => ({
  private: false, owner: "couple", created_at: ago(1), done_at: null, ...o,
});

Deno.test("accepts a fresh added item", () => assertEquals(shouldSend(row(), "added", now), true));
Deno.test("accepts a recent done", () => assertEquals(shouldSend(row({ done_at: ago(1) }), "done", now), true));
Deno.test("accepts reopened when open", () => assertEquals(shouldSend(row(), "reopened", now), true));

Deno.test("refuses missing row", () => assertEquals(shouldSend(null, "added", now), false));
Deno.test("refuses private", () => assertEquals(shouldSend(row({ private: true }), "added", now), false));
Deno.test("refuses chris-owned", () => assertEquals(shouldSend(row({ owner: "chris" }), "added", now), false));
Deno.test("refuses stale added", () => assertEquals(shouldSend(row({ created_at: ago(30) }), "added", now), false));
Deno.test("refuses done with no done_at", () => assertEquals(shouldSend(row(), "done", now), false));
Deno.test("refuses stale done", () => assertEquals(shouldSend(row({ done_at: ago(30) }), "done", now), false));
Deno.test("refuses reopened while done", () => assertEquals(shouldSend(row({ done_at: ago(1) }), "reopened", now), false));
Deno.test("refuses unknown event", () => assertEquals(shouldSend(row(), "bogus" as never, now), false));
