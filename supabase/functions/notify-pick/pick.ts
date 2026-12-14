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

// Everything in it comes from the database, read with the couple's own access.
// The subject is plain text (Resend doesn't render it as HTML).
export function pickEmail(r: PickRow): { subject: string; html: string } {
  const when = new Date(r.chosen_at).toLocaleString("en-US", { timeZone: "America/Los_Angeles" });
  return {
    subject: `${r.name} chose ${r.label}`,
    html: `<div style="font-family: Georgia, serif; color: #1a1218;">
  <p><strong>${escapeHtml(r.name)}</strong> (${escapeHtml(r.wedding_date)}) chose <strong>${escapeHtml(r.label)}</strong>, ${escapeHtml(usd(r.total))}.</p>
  <p>Chosen by ${escapeHtml(r.chosen_by || "a member")} on ${escapeHtml(when)}.</p>
  <p>Admin: https://clients.chiduly.com/admin</p>
</div>`,
  };
}
