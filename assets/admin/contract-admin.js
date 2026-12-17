// Admin: the add-on note, standard contract terms (once, versioned), and each
// wedding's contract (fields, preview, issue, reissue, rebuild, paper copy).
// Every database value is rendered with textContent via el().
import { CURRENT_TEMPLATE, FIELDS, MissingFieldsError, TEMPLATES, contractFieldDefaults, renderContract, termFieldsFor, termsProblem } from "/assets/contract/render.js";
import { signaturePad } from "/assets/portal/signature-pad.js";

export function contractSections({ sb, el, note, client, clientId, estimates, refresh }) {
  const status = el("div");
  const say = (text, isError = false) => status.replaceChildren(note(text, isError));
  const btn = (text, onClick) => el("button", { className: "action-btn", textContent: text, on: { click: onClick } });
  const addonBox = el("div"), termsBox = el("div"), contractBox = el("div");
  // replaceChildren() prints a null argument as the text "null"; el() skips them, so do the same here.
  const fill = (box, ...kids) => box.replaceChildren(...kids.filter((k) => k != null));

  async function openPdf(path) {
    const win = window.open("", "_blank");
    const { data, error } = await sb.storage.from("client-docs").createSignedUrl(path, 600);
    if (error || !data?.signedUrl) { if (win) win.close(); return say("Couldn't open the PDF: " + (error?.message || "no link"), true); }
    if (win) { win.opener = null; win.location.href = data.signedUrl; } else location.href = data.signedUrl;
  }

  // supabase-js reports a function's non-2xx as a generic message; the reason is in the body.
  async function fnError(error) {
    const b = await error.context?.json?.().catch(() => null);
    return b?.error || error.message;
  }

  async function load() {
    const [aRes, tRes, cRes, mRes] = await Promise.all([
      sb.from("addon_requests").select("*").eq("client_id", clientId).maybeSingle(),
      sb.from("contract_terms").select("*").order("version", { ascending: false }).limit(1).maybeSingle(),
      sb.from("contracts").select("*, contract_signatures(*)").eq("client_id", clientId).order("issued_at", { ascending: false }),
      sb.from("client_members").select("display_name, email, role").eq("client_id", clientId).is("removed_at", null),
    ]);
    if (aRes.error || tRes.error || cRes.error || mRes.error) return say((aRes.error || tRes.error || cRes.error || mRes.error).message, true);
    drawAddon(aRes.data);
    drawTerms(tRes.data);
    drawContract(cRes.data || [], tRes.data, mRes.data || []);
  }

  // ── Add-on note ──
  function drawAddon(row) {
    if (!row || !row.body) return addonBox.replaceChildren(el("p", { textContent: "No add-on requests." }));
    const handled = row.handled_at && row.handled_at >= row.updated_at;
    fill(addonBox,
      el("p", { textContent: row.body, style: "white-space:pre-wrap" }),
      el("p", { textContent: `${row.updated_by || "Couple"} · ${new Date(row.updated_at).toLocaleString()}${handled ? " · handled" : ""}` }),
      handled ? null : btn("Mark handled", async () => {
        // Stamp the shown note's own time, and only if it hasn't changed since:
        // a newer edit must not show the couple "Chris has seen this".
        const { data, error } = await sb.from("addon_requests").update({ handled_at: row.updated_at })
          .eq("client_id", clientId).eq("updated_at", row.updated_at).select("client_id");
        if (error) return say(error.message, true);
        if (!data?.length) say("The couple changed their note since this loaded. Here's the new one.");
        load();
      }));
  }

  // ── Standard terms (shared by every wedding; saving adds a new version) ──
  function drawTerms(terms) {
    const inputs = {};
    const termFields = termFieldsFor(TEMPLATES[CURRENT_TEMPLATE]);  // only what the current contract uses
    const rows = termFields.map((f) => {
      inputs[f.key] = el("input", { type: f.kind === "text" ? "text" : "number", step: "any", value: terms?.[f.key] ?? "" });
      return el("label", { textContent: f.label, style: "display:block;margin:8px 0" }, el("br"), inputs[f.key]);
    });
    const canvas = el("canvas", { style: "width:320px;height:100px;border:1px dashed #999;background:#fff" });
    const save = btn("Save terms (new version)", async () => {
      const raw = Object.fromEntries(termFields.map((f) => [f.key, inputs[f.key].value.trim()]));
      const problem = termsProblem(TEMPLATES[CURRENT_TEMPLATE], raw);
      if (problem) return say(problem, true);
      const row = Object.fromEntries(termFields.map((f) => [f.key, f.kind === "text" ? raw[f.key] : Number(raw[f.key])]));
      row.artist_signature_path = terms?.artist_signature_path ?? null;
      if (!pad.isEmpty()) {
        const path = `_artist/signature-${crypto.randomUUID()}.png`;
        const { error: upErr } = await sb.storage.from("client-docs").upload(path, await pad.toBlob(), { contentType: "image/png" });
        if (upErr) return say(upErr.message, true);
        row.artist_signature_path = path;
      }
      if (!row.artist_signature_path) return say("Draw your signature in the box first.", true);
      const { error } = await sb.from("contract_terms").insert(row);
      if (error) return say(error.message, true);
      say("Terms saved."); load();
    });
    const details = el("details", {}, el("summary", { textContent: terms ? `Contract terms (version ${terms.version})` : "Contract terms (not set yet)" }),
      ...rows, el("p", { textContent: terms?.artist_signature_path ? "Your signature is saved. Draw again only to replace it." : "Draw your Artist signature:" }),
      canvas, btn("Clear", () => pad.clear()), save);
    termsBox.replaceChildren(details);
    const pad = signaturePad(canvas);
  }

  // ── This wedding's contract ──
  function drawContract(contracts, terms, members) {
    const current = contracts.find((c) => c.status !== "superseded") || null;
    const chosen = estimates.find((e) => e.id === client.chosen_estimate_id) || null;
    const planner = members.find((m) => m.role === "planner") || null;
    const defaults = contractFieldDefaults({ wedding: client, chosen, planner });
    // A reissue starts from the last contract's fields, but the fee and invoice
    // number always come from the package as it is now (it may have been re-pulled from Wave).
    const base = current?.fields && Object.keys(current.fields).length
      ? { ...current.fields, ...(chosen ? { total_fee: defaults.total_fee, wave_invoice_no: defaults.wave_invoice_no || current.fields.wave_invoice_no } : {}) }
      : defaults;
    const inputs = {};
    const form = FIELDS.filter((f) => f.key !== "contract_date").map((f) => {
      inputs[f.key] = el("input", { type: "text", value: base[f.key] ?? "", style: "width:340px" });
      return el("label", { textContent: f.label + (f.optional ? " (optional)" : ""), style: "display:block;margin:8px 0" }, el("br"), inputs[f.key]);
    });
    const values = () => Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value]));
    const preview = el("pre", { style: "white-space:pre-wrap;max-height:360px;overflow:auto;border:1px solid #ddd;padding:8px", hidden: true });
    const show = btn("Preview", () => {
      try {
        preview.textContent = renderContract(TEMPLATES[CURRENT_TEMPLATE], { ...values(), contract_date: "(the day you press Issue)" }, terms || {});
        preview.hidden = false; say("");
      } catch (e) { say(e instanceof MissingFieldsError ? e.message : String(e), true); }
    });
    const issue = btn(current ? "Reissue" : "Issue", async (ev) => {
      if (current?.status === "signed" && !confirm("This contract is signed. Reissue anyway? The signed one is kept as superseded.")) return;
      ev.target.disabled = true; say("Issuing…");
      const { error } = await sb.functions.invoke("contract-issue", { body: { action: "issue", clientId, fields: values() } });
      ev.target.disabled = false;
      if (error) return say(await fnError(error), true);
      say("Issued. Nothing was emailed: tell the couple yourself."); load();
    });

    const stateLine = !current ? "No contract yet."
      : current.status === "issued" ? `Issued ${new Date(current.issued_at).toLocaleDateString()}, waiting for a signature.`
      : `Signed ${new Date(current.signed_at).toLocaleDateString()}.`;
    const sigs = (current?.contract_signatures || []).map((s) =>
      el("li", { textContent: `${s.typed_name || s.email || "Signed copy"} · ${s.method} · ${new Date(s.signed_at).toLocaleString()}${s.ip ? " · " + s.ip : ""}` }));
    const file = el("input", { type: "file", accept: "application/pdf" });
    const attach = btn("Attach paper-signed PDF", async () => {
      const f = file.files?.[0];
      if (!f) return say("Choose the signed PDF first.", true);
      const fd = new FormData(); fd.set("action", "attach"); fd.set("clientId", clientId); fd.set("file", f);
      const { error } = await sb.functions.invoke("contract-issue", { body: fd });
      if (error) return say(await fnError(error), true);
      say("Attached as the signed contract."); load();
    });
    const rebuild = current?.status === "signed" && current.source === "issued" && !(current.contract_signatures || []).some((s) => s.method !== "portal")
      ? btn("Rebuild PDF", async () => {
          const { error } = await sb.functions.invoke("contract-issue", { body: { action: "rebuild", contractId: current.id } });
          if (error) return say(await fnError(error), true);
          say("PDF rebuilt."); load();
        }) : null;
    const old = contracts.filter((c) => c.status === "superseded").map((c) =>
      el("li", {}, el("span", { textContent: `Superseded · issued ${new Date(c.issued_at).toLocaleDateString()} ` }),
        c.signed_pdf_path ? btn("Signed PDF", () => openPdf(c.signed_pdf_path)) : null));

    fill(contractBox,
      el("p", { textContent: stateLine }),
      sigs.length ? el("ul", {}, ...sigs) : null,
      current?.unsigned_pdf_path ? btn("Unsigned PDF", () => openPdf(current.unsigned_pdf_path)) : null,
      current?.signed_pdf_path ? btn("Signed PDF", () => openPdf(current.signed_pdf_path)) : null,
      rebuild,
      el("details", {}, el("summary", { textContent: "Contract details" }), ...form, show, issue, preview),
      el("details", {}, el("summary", { textContent: "Attach a paper-signed copy" }), file, attach),
      old.length ? el("details", {}, el("summary", { textContent: "Earlier versions" }), el("ul", {}, ...old)) : null);
  }

  load();
  return [
    el("h3", { textContent: "Add-on requests" }), addonBox,
    el("h3", { textContent: "Contract" }), contractBox, termsBox,
    status,
  ];
}
