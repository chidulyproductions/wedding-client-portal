// The estimate and invoice maker in a wedding's Portal panel, and the price list it picks
// from. The database numbers a package, adds it up and enforces every rule; this is the
// form. Every database value is rendered with textContent or an input's value.
import { afterSaveNotes, copyDoc, courtesyLine, editDoc, formNumber, newDoc, PACKAGES, packageState } from "/assets/admin/estimate-maker-logic.js";
import { cents, docSubhead, lineItems, pacificToday, usd } from "/assets/estimate/doc.js";
import { openEstimatePdf } from "/assets/portal/estimate-pdf.js";

const MAX_PACKAGES = 3;

// The portal-made packages of one wedding: a line each, with its buttons.
export function estimateMaker({ sb, el, note, client, clientId, estimates, payments, status, dialog, refresh, reopen, pickButton }) {
  const say = (text, isError = false) => status.replaceChildren(note(text, isError));
  const btn = (text, onClick) => el("button", { className: "action-btn", type: "button", textContent: text, on: { click: onClick } });
  const token = async () => (await sb.auth.getSession()).data.session?.access_token || "";
  const mine = estimates.filter((e) => e.number).sort((a, b) => a.sort - b.sort);
  const invoice = mine.find((e) => e.kind === "invoice");
  const labels = mine.map((e) => e.label);

  async function call(ev, fn, args) {
    ev.target.disabled = true;
    const { error } = await sb.rpc(fn, args);
    if (error) { ev.target.disabled = false; return say(error.message, true); }
    refresh();
  }
  const canAdd = mine.length < MAX_PACKAGES && !invoice;
  const rows = mine.map((e) => {
    const chosen = client.chosen_estimate_id === e.id;
    const isInv = e.kind === "invoice";
    const buttons = [
      btn("Edit", () => edit(editDoc(e), e)),
      btn("PDF", async () => { const err = await openEstimatePdf(e.id, token); if (err) say(err, true); }),
      ...(canAdd ? [btn("Copy", () => edit(copyDoc(e, labels, pacificToday())))] : []),
    ];
    if (isInv) {
      buttons.push(btn("Back to estimate", (ev) => confirm("Turn this invoice back into an estimate? Its unpaid deposit and balance lines are deleted, any you typed yourself included.") && call(ev, "unmake_portal_invoice", { p_id: e.id })));
    } else {
      if (!e.published_at) buttons.push(btn("Show to couple", (ev) => confirm(`Show ${e.label} on ${client.name}'s Booking page? No email is sent.`) && call(ev, "publish_portal_estimate", { p_id: e.id, p_show: true })));
      else if (!chosen) buttons.push(btn("Hide", (ev) => call(ev, "publish_portal_estimate", { p_id: e.id, p_show: false })));
      if (e.published_at && !invoice) {
        buttons.push(btn("Make this the invoice", (ev) => confirm(`Make ${e.label} (${usd(e.total)}) ${client.name}'s invoice? The deposit and balance lines are added. No email is sent.`) &&
          call(ev, "make_portal_invoice", { p_id: e.id })), pickButton(e));
      }
      buttons.push(btn("Delete", async (ev) => {
        if (!confirm(`Delete ${e.label} (${e.number})?${chosen ? ` ${client.name} chose it: their pick is cleared too.` : ""}`)) return;
        ev.target.disabled = true;
        const { error } = await sb.from("estimates").delete().eq("id", e.id);
        if (error) { ev.target.disabled = false; return say(error.message, true); }
        if (chosen) await sb.from("clients").update({ chosen_at: null, chosen_by: null }).eq("id", clientId);
        refresh();
      }));
    }
    return el("div", { className: "todo-row" },
      el("span", { textContent: `${chosen ? "✓ " : ""}${e.label} · ${usd(e.total)} · deposit ${usd(e.deposit)} · #${e.number} · ${packageState(e, pacificToday())}` }), ...buttons);
  });
  const add = canAdd ? btn("New package", () => edit(newDoc(labels, pacificToday()))) : null;

  // ── The form takes over the whole panel, so no other button can lose what's typed ──
  async function edit(doc, existing = null) {
    const [pRes, tRes] = await Promise.all([
      sb.from("price_list_items").select("*").order("sort").order("name"),
      existing ? { data: [] } : sb.from("package_templates").select("*").order("created_at"),
    ]);
    if (pRes.error || tRes.error) return say((pRes.error || tRes.error).message, true);
    const formStatus = el("div");
    const fail = (text) => { formStatus.replaceChildren(note(text, true)); formStatus.scrollIntoView({ block: "nearest" }); };
    let dirty = false;
    const depositPaid = existing?.kind === "invoice" && payments.some((l) => l.kind === "deposit" && l.paid_on);
    const field = (label, input) => el("label", { className: "maker-field" }, el("span", { textContent: label }), input);

    const label = el("input", { type: "text", maxLength: 80, value: doc.label, placeholder: "Package name" });
    label.setAttribute("list", "maker-packages");
    const packages = el("datalist", { id: "maker-packages" }, ...PACKAGES.map((p) => el("option", { value: p })));
    const issued = el("input", { type: "date", value: doc.issued_on });
    const expires = el("input", { type: "date", value: doc.expires_on });
    const subhead = el("input", { type: "text", maxLength: 300, value: doc.subhead, placeholder: docSubhead({}, client) });
    const memo = el("textarea", { maxLength: 3000, rows: 4, value: doc.memo });

    // Lines
    const linesBox = el("div"), offBox = el("div");
    const totals = el("div", { className: "maker-totals" });
    const deposit = el("input", { type: "number", step: "0.01", min: "0", value: depositPaid ? existing.deposit : doc.deposit ?? "", disabled: depositPaid });
    const number = (value, onInput, props = {}) => el("input", { type: "number", step: "0.01", value: value ?? "", on: { input: (ev) => { onInput(formNumber(ev.target.value)); sum(); } }, ...props });
    function drawLines() {
      linesBox.replaceChildren(...doc.items.map((item, i) => {
        const amount = el("span", { className: "maker-amount" });
        item.show = () => { amount.textContent = usd(cents((item.qty ?? 0) * (item.unitPrice ?? 0))); };
        const move = (by) => () => { doc.items.splice(i + by, 0, ...doc.items.splice(i, 1)); changed(); };
        const up = btn("↑", move(-1)), down = btn("↓", move(1));
        up.disabled = i === 0; down.disabled = i === doc.items.length - 1;
        up.setAttribute("aria-label", "Move up"); down.setAttribute("aria-label", "Move down");
        return el("div", { className: "maker-line" },
          el("div", { className: "maker-row" },
            el("input", { type: "text", maxLength: 120, value: item.name, placeholder: "Item", ariaLabel: "Item", on: { input: (ev) => { item.name = ev.target.value; } } }),
            number(item.qty, (v) => { item.qty = v; }, { ariaLabel: "Quantity", title: "Quantity" }),
            number(item.unitPrice, (v) => { item.unitPrice = v; }, { ariaLabel: "Price", title: "Price" }), amount),
          el("textarea", { maxLength: 1000, rows: 2, value: item.description, placeholder: "Description (optional)", ariaLabel: "Description", on: { input: (ev) => { item.description = ev.target.value; } } }),
          el("div", {}, up, down,
            btn("Discount this", () => { doc.items.splice(i + 1, 0, courtesyLine(item, lineItems({ items: [item] }).subtotal)); changed(); }),
            btn("Remove", () => { doc.items.splice(i, 1); changed(); })));
      }));
      offBox.replaceChildren(...doc.discounts.map((d, i) => {
        const isPct = d.percent !== undefined;
        const unit = el("select", { ariaLabel: "Discount type", on: { change: (ev) => {
          const v = isPct ? d.percent : d.amount;
          doc.discounts[i] = ev.target.value === "%" ? { name: d.name, percent: v } : { name: d.name, amount: v };
          changed();
        } } }, el("option", { value: "$", textContent: "$ off", selected: !isPct }), el("option", { value: "%", textContent: "% off", selected: isPct }));
        return el("div", { className: "maker-row" },
          el("input", { type: "text", maxLength: 120, value: d.name, placeholder: "Discount (e.g. Early booking)", ariaLabel: "Discount name", on: { input: (ev) => { d.name = ev.target.value; } } }),
          number(isPct ? d.percent : d.amount, (v) => { if (isPct) d.percent = v; else d.amount = v; }, { min: "0", ariaLabel: "Discount" }), unit,
          btn("Remove", () => { doc.discounts.splice(i, 1); changed(); }));
      }));
      sum();
    }
    const changed = () => { dirty = true; drawLines(); };
    // Shown while typing; the database works out what is saved.
    function sum() {
      for (const i of doc.items) i.show();
      const { subtotal } = lineItems(doc);
      const off = doc.discounts.reduce((s, d) => s + (d.percent !== undefined ? cents(subtotal * (d.percent ?? 0) / 100) : d.amount ?? 0), 0);
      const total = cents(subtotal - off);
      deposit.placeholder = `${cents(total / 2)} (half)`;
      totals.replaceChildren(el("div", { textContent: off ? `Subtotal ${usd(subtotal)} · discounts −${usd(off)}` : "" }), el("strong", { textContent: `Total ${usd(total)}` }));
      return total;
    }
    const picker = el("select", { ariaLabel: "Add an item", on: { change: (ev) => {
      const p = pRes.data.find((x) => x.id === ev.target.value);
      doc.items.push(p ? { name: p.name, description: p.description, qty: 1, unitPrice: Number(p.unit_price) } : { name: "", description: "", qty: 1, unitPrice: null });
      changed();
      ev.target.value = "";
    } } }, el("option", { value: "", textContent: "Add an item…" }), el("option", { value: "blank", textContent: "Blank line" }),
      ...pRes.data.map((p) => el("option", { value: p.id, textContent: `${p.name} · ${usd(p.unit_price)}` })));
    const template = tRes.data.length ? el("select", { ariaLabel: "Start from a template", on: { change: (ev) => {
      const t = tRes.data.find((x) => x.id === ev.target.value);
      if (!t || (doc.items.length && !confirm(`Replace these lines with the ${t.name} template?`))) { ev.target.value = ""; return; }
      doc.items = structuredClone(t.items); doc.discounts = structuredClone(t.discounts);
      if (t.memo) memo.value = t.memo;
      if (PACKAGES.includes(t.name)) label.value = t.name;
      changed();
    } } }, el("option", { value: "", textContent: "Start from a template…" }), ...tRes.data.map((t) => el("option", { value: t.id, textContent: t.name }))) : null;

    const lines = () => doc.items.map(({ name, description, qty, unitPrice }) => ({ name, description, qty, unitPrice }));
    const save = btn(existing ? "Save" : "Save draft", async () => {
      const total = sum();
      const typed = String(deposit.value).trim();
      save.disabled = true;
      const { data, error } = await sb.rpc("save_portal_estimate", { p_client_id: clientId, p_id: existing?.id ?? null, p_revision: existing?.revision ?? null,
        p_doc: { label: label.value, items: lines(), discounts: doc.discounts, deposit: typed === "" ? cents(total / 2) : formNumber(typed),
          subhead: subhead.value, memo: memo.value, issued_on: issued.value || null, expires_on: expires.value || null } });
      if (error) { save.disabled = false; return fail(error.code === "23514" ? "Fill in both dates and check the amounts." : error.message); }
      let contractFee = null;
      if (existing && client.chosen_estimate_id === existing.id) {
        const { data: c } = await sb.from("contracts").select("fields").eq("client_id", clientId).neq("status", "superseded").maybeSingle();
        contractFee = c?.fields?.total_fee ?? null;
      }
      leave();
      const notes = afterSaveNotes({ before: existing, after: data, payments, contractFee, usd });
      reopen([[`Saved ${data.label} (#${data.number}): ${usd(data.total)}.${data.published_at ? " The couple sees it now." : " It's a draft until you press Show to couple."}`], ...notes.map((n) => [n, true])]);
    });
    const saveTemplate = btn("Save as template", async (ev) => {
      const name = prompt("Template name", label.value)?.trim();
      if (!name) return;
      const old = (await sb.from("package_templates").select("id, name")).data?.find((t) => t.name.trim().toLowerCase() === name.toLowerCase());
      if (old && !confirm(`Replace the ${old.name} template?`)) return;
      ev.target.disabled = true;
      const row = { name, items: lines(), discounts: doc.discounts, memo: memo.value.trim() || null };
      const { error } = await (old ? sb.from("package_templates").update(row).eq("id", old.id) : sb.from("package_templates").insert(row));
      ev.target.disabled = false;
      if (error) return fail(error.message);
      formStatus.replaceChildren(note(`Saved as the ${name} template.`));
    });
    const ok = () => !dirty || confirm("Close without saving?");
    const leave = () => { dialog.oncancel = null; dialog.scrollTop = 0; };  // so the saved message is in view
    dialog.oncancel = (ev) => { if (!ok()) ev.preventDefault(); else leave(); };  // the Esc key

    const box = el("div", { className: "maker", on: { input: () => { dirty = true; } } },
      el("h2", { textContent: existing ? `Edit ${existing.label} · #${existing.number}` : `New package · ${client.name}` }),
      existing?.published_at ? el("p", { textContent: "The couple can see this. Saving changes it for them right away." }) : null,
      template, packages,
      el("div", { className: "maker-row" }, field("Package", label), field("Date", issued), field("Good until", expires)),
      field("Subtitle (blank: from the date and venue)", subhead),
      el("h3", { textContent: "Items" }), linesBox, picker,
      offBox, btn("Discount on the total", () => { doc.discounts.push({ name: "", percent: null }); changed(); }),
      totals,
      field(depositPaid ? "Deposit (already paid)" : "Deposit (blank: half the total)", deposit),
      field("Notes", memo),
      formStatus,
      el("div", {}, save, saveTemplate, btn("Cancel", () => { if (ok()) { leave(); refresh(); } })));
    drawLines();
    dialog.replaceChildren(box);
    dialog.scrollTop = 0;
  }

  return [...rows, add ? el("div", {}, add) : null].filter(Boolean);
}

// ── Price list (admin toolbar) ──
export async function priceListPanel({ sb, el, note, dialog }) {
  const [pRes, tRes] = await Promise.all([
    sb.from("price_list_items").select("*").order("sort").order("name"),
    sb.from("package_templates").select("*").order("created_at"),
  ]);
  if (pRes.error || tRes.error) return dialog.replaceChildren(note((pRes.error || tRes.error).message, true));
  const status = el("div");
  const say = (text, isError = false) => status.replaceChildren(note(text, isError));
  const btn = (text, onClick) => el("button", { className: "action-btn", type: "button", textContent: text, on: { click: onClick } });
  // Rows with typing not saved yet. Nothing redraws the panel, so other rows keep theirs.
  const unsaved = new Set();
  const ok = () => !unsaved.size || confirm("Close without saving your changes?");
  const values = (f) => ({ name: f.name.value.trim(), description: f.description.value.trim(), unit_price: formNumber(f.price.value) });
  const problem = (error) => (error.code === "23505" ? "There's already an item with that name." : error.message);
  const fields = (p = {}) => ({
    name: el("input", { type: "text", maxLength: 120, value: p.name ?? "", placeholder: "Item", ariaLabel: "Item" }),
    price: el("input", { type: "number", step: "0.01", value: p.unit_price ?? "", placeholder: "Price", ariaLabel: "Price" }),
    description: el("textarea", { maxLength: 1000, rows: 2, value: p.description ?? "", placeholder: "Description", ariaLabel: "Description" }),
  });
  const line = (f, ...buttons) => el("div", { className: "maker-line", on: { input: () => unsaved.add(f) } }, el("div", { className: "maker-row" }, f.name, f.price, ...buttons), f.description);
  const check = (v) => (!v.name ? "Give it a name." : v.unit_price === null ? "Give it a price." : "");

  const rowFor = (p) => {
    const f = fields(p);
    const row = line(f, btn("Save", async () => {
      const v = values(f), bad = check(v);
      if (bad) return say(bad, true);
      const { error } = await sb.from("price_list_items").update(v).eq("id", p.id);
      if (error) return say(problem(error), true);
      unsaved.delete(f);
      say(`Saved ${v.name}. Packages already made keep their prices.`);
    }), btn("Delete", async () => {
      if (!confirm(`Delete ${p.name} from the price list? Packages already made keep it.`)) return;
      const { error } = await sb.from("price_list_items").delete().eq("id", p.id);
      if (error) return say(error.message, true);
      unsaved.delete(f);
      row.remove();
      say(`Deleted ${p.name}.`);
    }));
    return row;
  };
  const list = el("div", {}, ...pRes.data.map(rowFor));
  let last = pRes.data.reduce((m, p) => Math.max(m, p.sort), 0);
  const n = fields();
  const add = btn("Add", async () => {
    const v = values(n), bad = check(v);
    if (bad) return say(bad, true);
    const { data, error } = await sb.from("price_list_items").insert({ ...v, sort: last + 1 }).select().single();
    if (error) return say(problem(error), true);
    last += 1;
    list.append(rowFor(data));
    for (const input of Object.values(n)) input.value = "";
    unsaved.delete(n);
    say(`Added ${v.name}.`);
  });
  const templates = tRes.data.map((t) => el("div", { className: "todo-row" },
    el("span", { textContent: `${t.name} · ${t.items.length} lines · ${usd(lineItems(t).subtotal)}` }),
    btn("Delete", async (ev) => {
      if (!confirm(`Delete the ${t.name} template?`)) return;
      const { error } = await sb.from("package_templates").delete().eq("id", t.id);
      if (error) return say(error.message, true);
      ev.target.closest(".todo-row").remove();
      say(`Deleted the ${t.name} template.`);
    })));
  const leave = () => { dialog.oncancel = null; };
  dialog.oncancel = (ev) => { if (!ok()) ev.preventDefault(); else leave(); };  // the Esc key
  dialog.replaceChildren(
    el("div", { className: "maker" }, el("h2", { textContent: "Price list" }),
      el("p", { textContent: "What the package maker picks from. Client prices only: couples can't see this list." }), status,
      list, el("h3", { textContent: "Add an item" }), line(n, add),
      el("h3", { textContent: "Package templates" }), ...templates,
      el("p", { textContent: "To add or change a template, open a package and press Save as template." }),
      btn("Close", () => { if (ok()) { leave(); dialog.close(); } })));
}
