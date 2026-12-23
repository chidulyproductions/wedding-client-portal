// Ways to pay (admin toolbar): what couples with a portal invoice see on their Booking
// page (docs/designs/next-steps-and-ways-to-pay.md). A change is live for them at once.

import { safeHttpsUrl } from "../portal/money-logic.js";

// Form values -> row, or what's wrong with them. Pure, so it can be tested.
export function wayPayload({ name, send_to, link, note }) {
  const v = Object.fromEntries(Object.entries({ name, send_to, link, note }).map(([k, s]) => [k, String(s ?? "").trim()]));
  if (!v.name) return { ok: false, error: "Give it a name, like Zelle." };
  if (!v.send_to) return { ok: false, error: "Say where to send it: an email, phone or username." };
  // The page is no place for a bank account or card number.
  const longNumber = (s) => /\d{8,}/.test(s.replace(/[\s-]/g, ""));
  const phone = /^\+?1?[\s.(-]*\d{3}[\s.)-]*\d{3}[\s.-]*\d{4}$/;
  if (longNumber(v.note) || longNumber(v.name) || (longNumber(v.send_to) && !phone.test(v.send_to))) {
    return { ok: false, error: "That looks like an account or card number. Leave those off the page." };
  }
  if (v.link && !safeHttpsUrl(v.link)) return { ok: false, error: "The link must start with https://" };
  return { ok: true, row: { name: v.name, send_to: v.send_to, link: v.link || null, note: v.note || null } };
}

export async function waysToPayPanel({ sb, el, note, dialog }, flash = "") {
  const { data: rows, error } = await sb.from("payment_methods").select("*").order("sort").order("created_at").order("id");
  if (error) return dialog.replaceChildren(note(error.message, true));
  const status = el("div", {}, flash ? note(flash) : null);
  const say = (text, isError = false) => status.replaceChildren(note(text, isError));
  const btn = (text, onClick) => el("button", { className: "action-btn", type: "button", textContent: text, on: { click: onClick } });
  const unsaved = new Set();
  // `mine` is the row being saved or deleted: its own typing isn't what would be lost.
  const ok = (mine) => ![...unsaved].some((f) => f !== mine) || confirm("Leave without saving your changes?");
  const problem = (e) => (e.code === "23505" ? "There's already one with that name." : e.message);
  const input = (label, value, maxLength, type = "text") => el("input", { type, maxLength, value: value ?? "", placeholder: label, ariaLabel: label });
  const fields = (m = {}) => ({
    name: input("Name", m.name, 40), send_to: input("Send to (email, phone or username)", m.send_to, 120),
    link: input("Link (optional)", m.link, 300, "url"), note: input("Note for couples (optional)", m.note, 200),
  });
  const read = (f) => wayPayload({ name: f.name.value, send_to: f.send_to.value, link: f.link.value, note: f.note.value });
  const line = (f, ...buttons) => el("div", { className: "maker-line", on: { input: () => unsaved.add(f) } },
    el("div", { className: "maker-row" }, f.name, f.send_to), el("div", { className: "maker-row" }, f.link, f.note), el("div", {}, ...buttons));
  const redraw = (text) => waysToPayPanel({ sb, el, note, dialog }, text);
  // A row someone else already deleted updates nothing and gives no error, so ask for it back.
  const gone = "That one is gone. Close this and open it again.";

  const list = rows.map((m, i) => {
    const f = fields(m);
    return line(f, btn("Save", async () => {
      const v = read(f);
      if (!v.ok) return say(v.error, true);
      const { data, error } = await sb.from("payment_methods").update(v.row).eq("id", m.id).select();
      if (error || !data.length) return say(error ? problem(error) : gone, true);
      unsaved.delete(f);
      say(`Saved ${v.row.name}. Couples see it now.`);
    }), i ? btn("Move to top", async () => {
      if (!ok()) return;
      const { data, error } = await sb.from("payment_methods").update({ sort: rows[0].sort - 1 }).eq("id", m.id).select();
      if (error || !data.length) return say(error ? problem(error) : gone, true);
      redraw(`${m.name} is first now.`);
    }) : null, btn("Delete", async () => {
      if (!confirm(`Take ${m.name} off every couple's Booking page?`)) return;
      if (!ok(f)) return;
      const { error } = await sb.from("payment_methods").delete().eq("id", m.id);
      if (error) return say(error.message, true);
      redraw(`Deleted ${m.name}.`);
    }));
  });
  const n = fields();
  const add = btn("Add", async () => {
    const v = read(n);
    if (!v.ok) return say(v.error, true);
    if (!ok(n)) return;
    const { error } = await sb.from("payment_methods").insert({ ...v.row, sort: rows.length ? rows.at(-1).sort + 1 : 0 });
    if (error) return say(problem(error), true);
    redraw(`Added ${v.row.name}. Couples see it now.`);
  });
  const leave = () => { dialog.oncancel = null; };
  dialog.oncancel = (ev) => { if (!ok()) ev.preventDefault(); else leave(); };  // the Esc key
  dialog.replaceChildren(el("div", { className: "maker" }, el("h2", { textContent: "Ways to pay" }),
    el("p", { textContent: "Couples with an invoice made here see these on their Booking page once the contract is signed. Never put a bank account number here." }),
    status, ...list, rows.length ? null : note("None yet. Couples are told to ask you how to pay."),
    el("h3", { textContent: "Add one" }), line(n, add),
    btn("Close", () => { if (ok()) { leave(); dialog.close(); } })));
}
