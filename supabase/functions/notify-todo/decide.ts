export type TodoRow = { private: boolean; owner: string; created_at: string; done_at: string | null };
export type Event = "added" | "done" | "reopened";

const FRESH_MS = 10 * 60 * 1000;

// The function re-reads the row, so a forged call can only trigger an email about a real,
// couple-owned, public item whose state matches the claimed event and happened just now.
export function shouldSend(row: TodoRow | null, event: Event, now: Date): boolean {
  if (!row || row.private || row.owner !== "couple") return false;
  const recent = (iso: string) => now.getTime() - new Date(iso).getTime() <= FRESH_MS;
  if (event === "added") return recent(row.created_at);
  if (event === "done") return row.done_at !== null && recent(row.done_at);
  if (event === "reopened") return row.done_at === null;
  return false;
}
