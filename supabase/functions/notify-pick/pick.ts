// Pure parts of notify-pick, kept apart so they can be tested.
export const PICK_EMAIL_TO = "chris@chiduly.com";

export type PickRow = {
  name: string; wedding_date: string; label: string; total: number | string;
  chosen_by: string | null; chosen_at: string;
};

export function isUuid(v: unknown): v is string {
  return typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function usd(n: number | string): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(n));
}

// "June 5, 2027". A wedding date is a calendar day, so it is read and shown in UTC.
function longDate(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" });
}

// Goes to Chris, so it says what to do next. Everything in it comes from the
// database, read with the couple's own access. The subject is plain text
// (Resend doesn't render it as HTML).
export function pickEmail(r: PickRow): { subject: string; html: string } {
  const at = new Date(r.chosen_at), timeZone = "America/Los_Angeles";
  const when = `${at.toLocaleDateString("en-US", { timeZone, year: "numeric", month: "long", day: "numeric" })} at ` +
    at.toLocaleTimeString("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).replace(/\s/g, " ");
  return {
    subject: `${r.name} chose ${r.label}. Your turn: send their contract`,
    html: `<div style="font-family: Georgia, serif; color: #1a1218;">
  <p><strong>${escapeHtml(r.name)}</strong> picked <strong>${escapeHtml(r.label)}, ${escapeHtml(usd(r.total))}</strong> for ${escapeHtml(longDate(r.wedding_date))}.</p>
  <p><strong>Next:</strong> open Portal on their wedding, make it their invoice, then issue the contract.</p>
  <p><a href="https://clients.chiduly.com/admin" style="display: inline-block; padding: 10px 18px; background: #8a5a3c; color: #ffffff; text-decoration: none; border-radius: 6px;">Open your dashboard</a></p>
  <p style="color: #6b6168;">Chosen by ${escapeHtml(r.chosen_by || "a member")} on ${escapeHtml(when)}.</p>
</div>`,
  };
}
