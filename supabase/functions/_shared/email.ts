// Emails from the portal. Only Chris is ever emailed (no couple emails).
export const CHRIS_EMAIL = "chris@chiduly.com";

export function escapeHtml(s: string): string {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

export async function sendResend(apiKey: string, to: string[], subject: string, html: string): Promise<boolean> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ from: "Chi Duly Portal <notifications@send.chiduly.com>", to, subject, html }),
  });
  if (!res.ok) console.error("Resend failed", res.status, await res.text());
  return res.ok;
}
