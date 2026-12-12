import { escapeHtml } from "../notify-dj/line.ts";

export type TodoEvent = { event: "added" | "done" | "reopened"; couple: string; body: string; by: string | null };

const VERB = { added: "added a to-do", done: "checked off a to-do", reopened: "un-checked a to-do" };

export function buildTodoEmail(p: TodoEvent): { subject: string; html: string } {
  const subject = `${p.couple} ${VERB[p.event]}`;
  const who = p.by ? ` (${escapeHtml(p.by)})` : "";
  const html = `<div style="font-family: Georgia, serif; color: #1a1218;">
  <p style="font-size: 15px;">${escapeHtml(p.couple)}${who} ${VERB[p.event]}:</p>
  <p style="font-size: 17px;"><strong>${escapeHtml(p.body)}</strong></p>
  <p><a href="https://clients.chiduly.com/admin" style="color: #a07840;">Open admin →</a></p>
</div>`;
  return { subject, html };
}
