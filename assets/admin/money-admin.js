// Admin sections for phase 2: stage, estimates (made here, pulled from Wave or typed) and
// payment lines. Every database value is rendered with textContent via el().

import { estimateMaker } from "/assets/admin/estimate-maker.js";
import { defaultDeposit, estimatePayload, orderEstimates } from "/assets/portal/estimates-logic.js";
import { formatUSD, lineAmount, markPaidChanges, orderLines, paidWithoutAmount, paymentPayload, recordGaps, recordLine, recordSources } from "/assets/portal/money-logic.js";

const STAGES = [["quoted", "Quoted"], ["booked", "Booked"], ["closed", "Closed"]];
const KINDS = [["deposit", "Deposit"], ["balance", "Balance"], ["extra", "Extra"]];

export function moneySections({ sb, el, note, client, clientId, estimates, payments, records, status, dialog, refresh, waveFlash, reopen }) {
  const say = (text, isError = false) => status.replaceChildren(note(text, isError));
  const btn = (text, onClick) => el("button", { className: "action-btn", textContent: text, on: { click: onClick } });
  const options = (pairs, current) => pairs.map(([v, t]) => el("option", { value: v, textContent: t, selected: v === current }));

  // ── Stage ──
  const stage = el("select", {}, ...options(STAGES, client.stage));
  const saveStage = btn("Save stage", async () => {
    if (stage.value === "closed" && !confirm(`Close ${client.name}? Their sign-in stops working. Nothing is deleted.`)) return;
    const { error } = await sb.from("clients").update({ stage: stage.value }).eq("id", clientId);
    if (error) return say(error.message, true);
    refresh();
  });

  // ── Pull from Wave (Edge Function wave-sync) ──
  // The function checks the Wave customer against the wedding and asks first
  // when they don't match; it never emails anyone.
  const waveStatus = el("div");
  const flash = (lines) => waveStatus.replaceChildren(...lines.map(([t, isErr]) => note(t, isErr)));
  if (waveFlash) flash(waveFlash);
  let pulling = false; // Enter twice must not start two pulls
  async function pullWave(number, button, confirmed = false, waveId = null) {
    number = String(number || "").trim();
    if (pulling && !confirmed) return;
    if (!number) return flash([["Type the Wave invoice or estimate number.", true]]);
    if (button) button.disabled = true;
    pulling = true;
    flash([[`Pulling #${number} from Wave…`]]);
    const { data, error } = await sb.functions.invoke("wave-sync", { body: { clientId, number, confirm: confirmed, waveId } });
    if (error) {
      const body = await error.context?.json?.().catch(() => null);
      if (body?.needsConfirm && confirm(`${body.error} Pull it into ${client.name} anyway?`)) return pullWave(number, button, true, waveId);
      if (button) button.disabled = false;
      pulling = false;
      return flash([[body?.error || error.message || "The pull failed.", true]]);
    }
    const what = `${data.kind === "invoice" ? "Invoice" : "Estimate"} #${data.number}: ${formatUSD(data.total)}`;
    const done = [[`Pulled ${what}${data.lines ? `, ${data.lines} payment line${data.lines === 1 ? "" : "s"}` : ""}${data.chosen ? ", set as their package" : ""}.`]];
    reopen([...done, ...(data.warnings || []).map((w) => [w, true])]);
  }
  const waveNumber = el("input", { type: "text", placeholder: "Wave invoice or estimate #", maxLength: 40, style: "width:200px" });
  const pullBtn = btn("Pull from Wave", (ev) => pullWave(waveNumber.value, ev.target));
  waveNumber.addEventListener("keydown", (ev) => { if (ev.key === "Enter") pullWave(waveNumber.value, pullBtn); });

  // ── Estimates ──
  async function openPdf(path) {
    const win = window.open("", "_blank");
    const { data, error } = await sb.storage.from("client-docs").createSignedUrl(path, 600);
    if (error || !data?.signedUrl) { if (win) win.close(); return say("Couldn't open the PDF: " + (error?.message || "no link"), true); }
    if (win) { win.opener = null; win.location.href = data.signedUrl; }
  }
  async function uploadPdf(file) {
    if (!file) return { path: null };
    if (file.type !== "application/pdf") return { error: "Pick a PDF file." };
    const path = `${clientId}/${crypto.randomUUID()}.pdf`;
    const { error } = await sb.storage.from("client-docs").upload(path, file, { contentType: "application/pdf", upsert: false });
    return error ? { error: error.message } : { path };
  }
  // A failed removal leaves a file the couple can still open, so say so.
  async function removePdf(path) {
    if (!path) return;
    const { error } = await sb.storage.from("client-docs").remove([path]);
    if (error) say(`The old PDF couldn't be removed (${error.message}). Delete it from the client-docs bucket by hand.`, true);
  }

  const pickButton = (e) => client.chosen_estimate_id === e.id
    ? btn("Clear pick", async () => {
        const { error } = await sb.from("clients").update({ chosen_estimate_id: null, chosen_at: null, chosen_by: null }).eq("id", clientId);
        if (error) return say(error.message, true);
        refresh();
      })
    : btn("Set as chosen", async () => {
        // pick_notified_at = chosen_at: Chris's own pick never emails Chris.
        const now = new Date().toISOString();
        const { error } = await sb.from("clients").update({ chosen_estimate_id: e.id, chosen_at: now, chosen_by: "Chris", pick_notified_at: now }).eq("id", clientId);
        if (error) return say(error.message, true);
        refresh();
      });
  // Once a portal package is the invoice, the pick is settled.
  const portalInvoice = estimates.some((e) => e.kind === "invoice");
  const maker = estimateMaker({ sb, el, note, client, clientId, estimates, payments, status, dialog, refresh, reopen, pickButton });

  const estimateRows = orderEstimates(estimates.filter((e) => !e.number)).map((e) => {
    const row = el("div", { className: "todo-row" });
    const chosen = client.chosen_estimate_id === e.id;
    const view = () => row.replaceChildren(
      el("span", { textContent: `${chosen ? "✓ " : ""}${e.label} · ${formatUSD(e.total)} · deposit ${formatUSD(e.deposit)}` +
        (e.wave_number ? ` · Wave ${e.wave_kind === "invoice" ? "invoice" : "estimate"} #${e.wave_number}` : "") }),
      ...(e.wave_number ? [btn("Pull again", (ev) => pullWave(e.wave_number, ev.target, false, e.wave_id))] : []),
      e.pdf_path ? btn("PDF", () => openPdf(e.pdf_path)) : el("span", { textContent: " (no PDF)" }),
      ...(portalInvoice ? [] : [pickButton(e)]),
      btn("Edit", edit),
      btn("Delete", async () => {
        const warn = chosen ? ` It's the package ${client.name} chose: their pick will be cleared and the balance will show "Amount to come".` : "";
        if (!confirm(`Delete the ${e.label} estimate${e.pdf_path ? " and its PDF" : ""}?${warn}`)) return;
        const { error } = await sb.from("estimates").delete().eq("id", e.id);
        if (error) return say(error.message, true);
        if (chosen) await sb.from("clients").update({ chosen_at: null, chosen_by: null }).eq("id", clientId);
        await removePdf(e.pdf_path);
        refresh();
      }),
    );
    function edit() {
      const label = el("input", { type: "text", value: e.label, maxLength: 80 });
      const total = el("input", { type: "number", step: "0.01", min: "0", value: e.total, style: "width:110px" });
      const deposit = el("input", { type: "number", step: "0.01", min: "0", value: e.deposit, style: "width:110px" });
      const file = el("input", { type: "file", accept: "application/pdf", title: "Replace the PDF (optional)" });
      row.replaceChildren(label, total, deposit, file,
        btn("Save", async (ev) => {
          const p = estimatePayload({ label: label.value, total: total.value, deposit: deposit.value });
          if (!p.ok) return say(p.error, true);
          ev.target.disabled = true;
          const up = await uploadPdf(file.files[0]);
          if (up.error) { ev.target.disabled = false; return say(up.error, true); }
          const changes = up.path ? { ...p.row, pdf_path: up.path } : p.row;
          const { error } = await sb.from("estimates").update(changes).eq("id", e.id);
          if (error) { await removePdf(up.path); ev.target.disabled = false; return say(error.message, true); }
          if (up.path) await removePdf(e.pdf_path);
          refresh();
        }),
        btn("Cancel", view),
      );
    }
    view();
    return row;
  });

  const eFile = el("input", { type: "file", accept: "application/pdf" });
  const eLabel = el("input", { type: "text", placeholder: "Name (e.g. Pro)", maxLength: 80 });
  const eTotal = el("input", { type: "number", step: "0.01", min: "0", placeholder: "Total", style: "width:110px" });
  const eDeposit = el("input", { type: "number", step: "0.01", min: "0", placeholder: "Deposit", style: "width:110px" });
  let depositTouched = false;
  eDeposit.addEventListener("input", () => { depositTouched = true; });
  eTotal.addEventListener("input", () => { if (!depositTouched && eTotal.value !== "") eDeposit.value = defaultDeposit(eTotal.value); });
  const addEstimate = btn("Add estimate", async (ev) => {
    const p = estimatePayload({ label: eLabel.value, total: eTotal.value, deposit: eDeposit.value });
    if (!p.ok) return say(p.error, true);
    ev.target.disabled = true;
    const up = await uploadPdf(eFile.files[0]);
    if (up.error) { ev.target.disabled = false; return say(up.error, true); }
    const sort = (estimates.reduce((m, x) => Math.max(m, x.sort ?? 0), 0)) + 1;
    const { error } = await sb.from("estimates").insert({ ...p.row, client_id: clientId, pdf_path: up.path, sort });
    if (error) { await removePdf(up.path); ev.target.disabled = false; return say(error.message, true); }
    refresh();
  });

  // ── Payments ──
  const chosen = estimates.find((x) => x.id === client.chosen_estimate_id);
  const chosenTotal = chosen ? Number(chosen.total) : null;
  const lines = orderLines(payments);
  const paymentRows = lines.map((l) => {
    const row = el("div", { className: "todo-row" });
    const view = () => {
      const amount = lineAmount(l, lines, chosenTotal);
      row.replaceChildren(
        el("span", { textContent:
          `${l.label} · ${amount === null ? "amount to come" : formatUSD(amount)}${l.kind === "balance" && l.amount === null ? " (auto)" : ""}` +
          `${l.due_date ? " · due " + l.due_date : ""}${l.paid_on ? " · PAID " + l.paid_on : ""}${l.wave_url ? " · Wave link" : ""}` }),
        l.paid_on
          ? btn("Mark unpaid", async () => {
              const { error } = await sb.from("payments").update({ paid_on: null }).eq("id", l.id);
              if (error) return say(error.message, true);
              refresh();
            })
          : btn("Mark paid", async () => {
              const day = prompt("Paid on (YYYY-MM-DD)", new Date().toLocaleDateString("en-CA"));
              if (!day) return;
              if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return say("That date doesn't look right.", true);
              const { error } = await sb.from("payments").update(markPaidChanges(l, lines, chosenTotal, day)).eq("id", l.id);
              if (error) return say(error.message, true);
              refresh();
            }),
        btn("Edit", edit),
        btn("Delete", async () => {
          if (!confirm(`Delete the ${l.label} line?`)) return;
          const { error } = await sb.from("payments").delete().eq("id", l.id);
          if (error) return say(error.message, true);
          refresh();
        }),
      );
    };
    function edit() {
      const f = paymentFields(l);
      row.replaceChildren(...f.nodes,
        btn("Save", async (ev) => {
          const p = paymentPayload(f.values());
          if (!p.ok) return say(p.error, true);
          ev.target.disabled = true;
          const { error } = await sb.from("payments").update(p.row).eq("id", l.id);
          if (error) { ev.target.disabled = false; return say(error.message, true); }
          refresh();
        }),
        btn("Cancel", view),
      );
    }
    view();
    return row;
  });

  function paymentFields(l = {}) {
    const kind = el("select", {}, ...options(KINDS, l.kind || "deposit"));
    const label = el("input", { type: "text", maxLength: 80, value: l.label || "", placeholder: "Label" });
    const amount = el("input", { type: "number", step: "0.01", min: "0", value: l.amount ?? "", placeholder: "Amount (blank = auto balance)", style: "width:120px" });
    const due = el("input", { type: "date", value: l.due_date || "", title: "Due date" });
    const wave = el("input", { type: "url", value: l.wave_url || "", placeholder: "Wave invoice link (https://…)" });
    const paid = el("input", { type: "date", value: l.paid_on || "", title: "Paid on (blank = not paid)" });
    const noteIn = el("input", { type: "text", maxLength: 500, value: l.note || "", placeholder: "Note for the couple (optional)" });
    kind.addEventListener("change", () => { if (!label.value) label.value = KINDS.find(([v]) => v === kind.value)[1]; });
    return {
      nodes: [kind, label, amount, due, wave, paid, noteIn],
      values: () => ({ kind: kind.value, label: label.value, amount: amount.value, due: due.value, wave: wave.value, paid: paid.value, note: noteIn.value }),
    };
  }
  const newLine = paymentFields();
  const addLine = btn("Add payment line", async (ev) => {
    const p = paymentPayload(newLine.values());
    if (!p.ok) return say(p.error, true);
    ev.target.disabled = true;
    const sort = (payments.reduce((m, x) => Math.max(m, x.sort ?? 0), 0)) + 1;
    const { error } = await sb.from("payments").insert({ ...p.row, client_id: clientId, sort });
    if (error) { ev.target.disabled = false; return say(error.message, true); }
    refresh();
  });

  // ── Payment records: what actually arrived. Read-only; never shown to the couple. ──
  // records is null when they couldn't be loaded (the panel says so), which must
  // not read as "Wave has nothing".
  const gaps = records ? recordGaps(lines, records, chosenTotal) : [];
  const waveName = (doc) => {
    const inv = estimates.find((e) => e.wave_id === doc);
    return `Wave invoice${inv?.wave_number ? " #" + inv.wave_number : " (its estimate was deleted here)"}`;
  };
  const sources = recordSources(records || []);
  const recordRow = (r) => el("div", { className: "todo-row" }, el("span", { textContent: recordLine(r) }),
    ...(r.voided_at ? [] : [btn("Cross out", async () => {
      const reason = prompt("Why? (for example: also in Wave)");
      if (!reason?.trim()) return;
      const { error } = await sb.rpc("cross_out_payment_record", { p_id: r.id, p_reason: reason });
      if (error) return say(error.message, true);
      refresh();
    })]));
  const recordRows = [
    ...gaps.map((g) => {
      return note(`${formatUSD(g.marked)} is marked paid on ${waveName(g.doc)}, but the payment records have ${formatUSD(g.recorded)} from Wave. ` +
        `If a payment isn't in Wave yet, record it there. Then press Pull again on that invoice above.`, true);
    }),
    ...paidWithoutAmount(lines).map((l) => note(`${l.label} is marked paid but has no amount, so it isn't recorded. Press Edit and type what was paid.`, true)),
    sources.length ? note(`Payments are recorded from more than one place: ${sources.map((s) => `${s.doc ? waveName(s.doc) : "lines you marked paid"} ${formatUSD(s.total)}`).join(", ")}. ` +
      "If the same payment is in two of them, cross one out.") : null,
    ...(records || []).map(recordRow),
    records && !records.length ? el("p", { textContent: "No payments recorded yet." }) : null,
  ];

  return [
    el("h3", { textContent: "Stage" }), stage, saveStage,
    el("h3", { textContent: "Estimates" }),
    waveStatus,
    client.chosen_at ? el("p", { textContent: `Chosen ${new Date(client.chosen_at).toLocaleString()}${client.chosen_by ? " by " + client.chosen_by : ""}` }) : null,
    ...maker,
    ...estimateRows,
    el("details", {}, el("summary", { textContent: "Pull from Wave, or add one with your own PDF" }),
      el("div", {}, waveNumber, pullBtn), el("div", {}, eFile, eLabel, eTotal, eDeposit, addEstimate)),
    el("h3", { textContent: "Payments" }),
    ...paymentRows,
    el("div", {}, ...newLine.nodes, addLine),
    el("h3", { textContent: "Payment records" }), ...recordRows,
  ].filter(Boolean);
}
