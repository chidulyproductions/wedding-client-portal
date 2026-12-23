// Admin panels for the client portal: members and invites, the portal switch,
// venue, money, the contract and add-on notes (contract-admin.js), the wedding's
// to-dos (including private ones), and the template.
// Every user-entered string is rendered with textContent.

import { editPayload } from "/assets/portal/todos-logic.js";
import { moneySections } from "/assets/admin/money-admin.js";
import { priceListPanel } from "/assets/admin/estimate-maker.js";
import { contractSections } from "/assets/admin/contract-admin.js";
import { waysToPayPanel } from "/assets/admin/ways-to-pay.js";

const sb = window.__adminSb;
const dlg = () => document.getElementById("portal-dialog");

function el(tag, props = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "on") for (const [ev, fn] of Object.entries(v)) n.addEventListener(ev, fn);
    else if (k in n) n[k] = v; else n.setAttribute(k, v);
  }
  n.append(...children.filter((c) => c != null));
  return n;
}

function note(text, isError = false) {
  return el("p", { className: "modal-msg" + (isError ? " error" : ""), textContent: text });
}

async function token() {
  const { data: { session } } = await sb.auth.getSession();
  return session?.access_token || "";
}

async function sendInvite(member) {
  const res = await fetch("/api/send-link", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + (await token()) },
    body: JSON.stringify({ email: member.email, redirectPath: "/home" }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || "Send failed (" + res.status + ")");
  }
  const { error } = await sb.from("client_members").update({ invited_at: new Date().toISOString() }).eq("id", member.id);
  // The email has gone; only the record of it failed. Say exactly that, so a
  // second click isn't taken as the first invite.
  if (error) throw new Error(`Link sent to ${member.email}, but the "invited" date didn't save: ${error.message}`);
}

// Refreshing a panel calls showModal again; on an already-open dialog that
// throws in some browsers (older Safari), so open it only once.
function openDialog(d) {
  if (!d.open) d.showModal();
}

// waveFlash: what the last Wave pull or package save reported, shown again after the redraw.
window.openPortalPanel = async function openPortalPanel(clientId, waveFlash = null) {
  const d = dlg();
  d.replaceChildren(el("p", { textContent: "Loading…" }));
  openDialog(d);

  const [{ data: client, error: cErr }, { data: members, error: mErr }, { data: todos, error: tErr },
         { data: estimates, error: eErr }, { data: payments, error: pErr },
         { data: records, error: rErr }] = await Promise.all([
    sb.from("clients").select("*").eq("id", clientId).single(),
    sb.from("client_members").select("*").eq("client_id", clientId).is("removed_at", null).order("created_at"),
    sb.from("todos").select("*").eq("client_id", clientId).order("sort"),
    sb.from("estimates").select("*").eq("client_id", clientId),
    sb.from("payments").select("*").eq("client_id", clientId),
    sb.from("payment_records").select("*").eq("client_id", clientId).order("received_on").order("id"),
  ]);
  if (cErr) { d.replaceChildren(note("Couldn't load: " + cErr.message, true)); return; }
  const status = el("div");
  // An empty list must mean "none", never "the query failed".
  const loadErrors = [mErr && "people: " + mErr.message, tErr && "to-dos: " + tErr.message,
    eErr && "estimates: " + eErr.message, pErr && "payments: " + pErr.message,
    rErr && "payment records: " + rErr.message].filter(Boolean);
  if (loadErrors.length) status.append(note("Couldn't load " + loadErrors.join("; ") + ". Close and reopen to retry.", true));
  const loadedRecords = rErr ? null : records || []; // null: not loaded, which isn't "none"
  const refresh = () => window.openPortalPanel(clientId);

  // Header + switch
  const sw = el("button", {
    className: "action-btn",
    textContent: client.portal_on ? "Switch portal OFF" : "Switch portal ON",
    on: { click: async () => {
      const text = client.portal_on
        ? `Switch the portal off for ${client.name}? Their old link will open without sign-in again.`
        : `Switch the portal on for ${client.name}? Their old link will ask for sign-in, and the template to-dos are added. No email is sent.`;
      if (!confirm(text)) return;
      const { error } = await sb.from("clients").update({ portal_on: !client.portal_on }).eq("id", clientId);
      if (error) return status.replaceChildren(note(error.message, true));
      refresh();
    } },
  });

  // Venue
  const venue = el("input", { type: "text", value: client.venue || "", placeholder: "Venue" });
  const saveVenue = el("button", { className: "action-btn", textContent: "Save venue", on: { click: async () => {
    const { error } = await sb.from("clients").update({ venue: venue.value.trim() || null }).eq("id", clientId);
    status.replaceChildren(note(error ? error.message : "Venue saved", !!error));
  } } });

  // Members
  const memberRows = (members || []).map((m) => el("div", { className: "member-row" },
    el("span", { textContent: `${m.display_name} <${m.email}>${m.role === "planner" ? " · planner" : ""}` }),
    el("span", { textContent: m.invited_at ? `  invited ${new Date(m.invited_at).toLocaleDateString()}` : "  not invited" }),
    el("button", { className: "action-btn", textContent: m.invited_at ? "Resend" : "Invite", disabled: !client.portal_on,
      title: client.portal_on ? "" : "Switch the portal on first",
      on: { click: async (e) => {
        if (!confirm(`Email a sign-in link to ${m.email} now?`)) return;
        e.target.disabled = true;
        try { await sendInvite(m); status.replaceChildren(note(`Sent to ${m.email}`)); refresh(); }
        catch (err) { status.replaceChildren(note(err.message, true)); e.target.disabled = false; }
      } } }),
    el("button", { className: "action-btn", textContent: "Remove", on: { click: async () => {
      if (!confirm(`Remove ${m.email}? They lose access at once.`)) return;
      const { error } = await sb.from("client_members").update({ removed_at: new Date().toISOString() }).eq("id", m.id);
      if (error) return status.replaceChildren(note(error.message, true));
      refresh();
    } } }),
  ));
  const newName = el("input", { type: "text", placeholder: "Name (e.g. Ana)" });
  const newEmail = el("input", { type: "email", placeholder: "email@example.com" });
  // A planner sees everything the couple does (couples often hand them the
  // card), edits the Setup Plan, and can't sign the contract (the database
  // enforces it). docs/designs/planner-access.md.
  const newRole = el("select", { title: "Couple sees everything and signs; planner sees everything, edits Setup, can't sign" },
    el("option", { value: "couple", textContent: "Couple" }),
    el("option", { value: "planner", textContent: "Planner (all but signing)" }));
  const addMember = el("button", { className: "action-btn", textContent: "Add person", on: { click: async () => {
    const email = newEmail.value.trim().toLowerCase();
    const name = newName.value.trim();
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return status.replaceChildren(note("Name and a valid email, please", true));
    const { error } = await sb.from("client_members").insert({ client_id: clientId, email, display_name: name, role: newRole.value });
    if (error) return status.replaceChildren(note(error.message, true));
    refresh();
  } } });

  // To-dos (all, including private)
  const todoRows = (todos || []).map((t) => {
    const row = el("div", { className: "todo-row" });
    const view = () => row.replaceChildren(
      el("input", { type: "checkbox", checked: !!t.done_at, on: { change: async (e) => {
        const { error } = await sb.rpc("admin_todo_set_done", { p_id: t.id, p_done: e.target.checked });
        if (error) status.replaceChildren(note(error.message, true));
        refresh();
      } } }),
      el("span", { textContent: ` [${t.owner === "chris" ? "Chris" : "Couple"}${t.private ? ", private" : ""}] ${t.body}${t.due_date ? " · " + t.due_date : ""}${t.done_by ? " · done by " + t.done_by : ""}` }),
      el("button", { className: "action-btn", textContent: "Edit", on: { click: edit } }),
      el("button", { className: "action-btn", textContent: "Delete", on: { click: async () => {
        if (!confirm("Delete this to-do?")) return;
        const { error } = await sb.rpc("admin_todo_delete", { p_id: t.id });
        if (error) return status.replaceChildren(note(error.message, true));
        refresh();
      } } }),
    );
    // Text and due date only; owner and private stay as they are.
    function edit() {
      const eBody = el("input", { type: "text", maxLength: 500, value: t.body });
      const eDue = el("input", { type: "date", value: t.due_date || "" });
      row.replaceChildren(eBody, eDue,
        el("button", { className: "action-btn", textContent: "Save", on: { click: async (e) => {
          const p = editPayload(eBody.value, eDue.value);
          if (!p.ok) return status.replaceChildren(note(p.error, true));
          e.target.disabled = true;
          const { error } = await sb.rpc("admin_todo_upsert", {
            p_id: t.id, p_client_id: clientId, p_owner: t.owner, p_body: p.body,
            p_due: p.due, p_private: t.private });
          if (error) { e.target.disabled = false; return status.replaceChildren(note(error.message, true)); }
          refresh();
        } } }),
        el("button", { className: "action-btn", textContent: "Cancel", on: { click: view } }),
      );
      eBody.focus();
    }
    view();
    return row;
  });
  const tBody = el("input", { type: "text", placeholder: "New to-do" });
  const tOwner = el("select", {}, el("option", { value: "chris", textContent: "Chris" }), el("option", { value: "couple", textContent: "Couple" }));
  const tPrivate = el("input", { type: "checkbox" });
  const tDue = el("input", { type: "date" });
  const addTodo = el("button", { className: "action-btn", textContent: "Add to-do", on: { click: async () => {
    if (!tBody.value.trim()) return;
    if (tPrivate.checked && tOwner.value !== "chris") return status.replaceChildren(note("Only Chris items can be private", true));
    const { error } = await sb.rpc("admin_todo_upsert", {
      p_id: null, p_client_id: clientId, p_owner: tOwner.value, p_body: tBody.value,
      p_due: tDue.value || null, p_private: tPrivate.checked });
    if (error) return status.replaceChildren(note(error.message, true));
    refresh();
  } } });

  d.replaceChildren(
    el("h2", { textContent: `${client.name} · portal ${client.portal_on ? "ON" : "off"}` }), sw,
    el("h3", { textContent: "Venue" }), venue, saveVenue,
    ...moneySections({ sb, el, note, client, clientId, estimates: estimates || [], payments: payments || [], records: loadedRecords, status, dialog: d, refresh, waveFlash,
      reopen: (flash) => window.openPortalPanel(clientId, flash) }),
    ...contractSections({ sb, el, note, client, clientId, estimates: estimates || [], payments: payments || [], refresh }),
    el("h3", { textContent: "People" }), ...memberRows, newName, newEmail, newRole, addMember,
    el("h3", { textContent: "To-dos" }), ...todoRows,
    el("div", {}, tBody, tOwner, el("label", {}, tPrivate, " private"), tDue, addTodo),
    status,
    el("p", {}, el("button", { className: "action-btn", textContent: "Close", on: { click: () => d.close() } })),
  );
};

window.openPriceListPanel = async function openPriceListPanel() {
  const d = dlg();
  d.replaceChildren(el("p", { textContent: "Loading…" }));
  openDialog(d);
  await priceListPanel({ sb, el, note, dialog: d });
};

window.openWaysToPayPanel = async function openWaysToPayPanel() {
  const d = dlg();
  d.replaceChildren(el("p", { textContent: "Loading…" }));
  openDialog(d);
  await waysToPayPanel({ sb, el, note, dialog: d });
};

window.openTemplatePanel = async function openTemplatePanel() {
  const d = dlg();
  d.replaceChildren(el("p", { textContent: "Loading…" }));
  openDialog(d);
  const { data: rows, error } = await sb.from("todo_template").select("*").order("sort");
  if (error) { d.replaceChildren(note(error.message, true)); return; }
  const status = el("div");
  const refresh = () => window.openTemplatePanel();

  const list = rows.map((r) => {
    const body = el("input", { type: "text", value: r.body, style: "width:55%" });
    const days = el("input", { type: "number", min: "0", value: r.days_before ?? "", style: "width:70px", title: "days before the wedding" });
    return el("div", { className: "todo-row" },
      el("span", { textContent: `[${r.owner === "chris" ? "Chris" : "Couple"}${r.private ? ", private" : ""}] ` }), body, days,
      el("button", { className: "action-btn", textContent: "Save", on: { click: async () => {
        const { error } = await sb.from("todo_template").update({
          body: body.value.trim(), days_before: days.value === "" ? null : Number(days.value) }).eq("id", r.id);
        status.replaceChildren(note(error ? error.message : "Saved", !!error));
      } } }),
      el("button", { className: "action-btn", textContent: "Delete", on: { click: async () => {
        if (!confirm("Delete this template item? Weddings already switched on keep theirs.")) return;
        const { error } = await sb.from("todo_template").delete().eq("id", r.id);
        if (error) return status.replaceChildren(note(error.message, true));
        refresh();
      } } }),
    );
  });
  const nBody = el("input", { type: "text", placeholder: "New template item" });
  const nOwner = el("select", {}, el("option", { value: "couple", textContent: "Couple" }), el("option", { value: "chris", textContent: "Chris" }));
  const nPrivate = el("input", { type: "checkbox" });
  const nDays = el("input", { type: "number", min: "0", placeholder: "days before", style: "width:110px" });
  const add = el("button", { className: "action-btn", textContent: "Add", on: { click: async () => {
    if (!nBody.value.trim()) return;
    if (nPrivate.checked && nOwner.value !== "chris") return status.replaceChildren(note("Only Chris items can be private", true));
    const { error } = await sb.from("todo_template").insert({
      owner: nOwner.value, body: nBody.value.trim(), private: nPrivate.checked,
      days_before: nDays.value === "" ? null : Number(nDays.value),
      sort: (rows.at(-1)?.sort ?? 0) + 1 });
    if (error) return status.replaceChildren(note(error.message, true));
    refresh();
  } } });

  d.replaceChildren(
    el("h2", { textContent: "To-do template" }),
    el("p", { textContent: "Copied into a wedding's list the first time you switch its portal on." }),
    ...list, el("div", {}, nBody, nOwner, el("label", {}, nPrivate, " private"), nDays, add),
    status,
    el("p", {}, el("button", { className: "action-btn", textContent: "Close", on: { click: () => d.close() } })),
  );
};
