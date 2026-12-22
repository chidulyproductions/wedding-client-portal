import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

// Supabase sends people back with "#error_code=otp_expired" when a link is
// old or already used. That lands on whatever redirect page the link named.
export function linkErrorFromHash(hash) {
  const p = new URLSearchParams(String(hash || "").replace(/^#/, ""));
  if (!p.get("error") && !p.get("error_code")) return null;
  return p.get("error_code") === "otp_expired" ? "expired" : "error";
}

// What to tell someone who asked for a sign-in link. 400/422 (unknown address,
// sign-ups off) stay neutral so the page never reveals who is a client; a rate
// limit and a real send failure (401/403, 5xx, or no HTTP status at all =
// network) do not.
export function signinOutcome(error) {
  if (!error) return "sent";
  if (error.status === 429) return "rate-limited";
  if (!error.status || error.status >= 500 || error.status === 401 || error.status === 403) return "failed";
  return "sent";
}

// Supabase reads the tokens out of a sign-in link's hash and leaves a bare
// "#" behind (/home#). Returns the address without it, or null if there is
// nothing to tidy.
export function urlWithoutEmptyHash(href) {
  const u = new URL(href);
  if (!href.endsWith("#") || u.hash) return null;
  return u.pathname + u.search;
}

export function pickWedding(weddings, requestedId) {
  if (!weddings.length) return { none: true };
  const asked = requestedId && weddings.find((w) => w.client_id === requestedId);
  if (asked) return { wedding: asked };
  if (weddings.length === 1) return { wedding: weddings[0] };
  return { choose: weddings };
}

// The address names a wedding the signed-in person isn't a member of. For an
// admin that means a read-only preview; for anyone else it changes nothing.
export function wantsPreview(weddings, requestedId) {
  return !!requestedId && !weddings.some((w) => w.client_id === requestedId);
}

// A clients row (admin read) in the shape my_weddings returns, so the pages
// can't tell the two apart. Only these fields: the row also holds the email.
export function previewWedding(row) {
  return {
    client_id: row.id, client_key: row.client_key, name: row.name, wedding_date: row.wedding_date,
    venue: row.venue, locked: !!row.locked, stage: row.stage, chosen_estimate_id: row.chosen_estimate_id,
    chosen_at: row.chosen_at, chosen_by: row.chosen_by, role: "couple",
    // Switched off, the couple's open music link works whatever the stage, so
    // Chris needs a way to it even while they are only quoted.
    open_music: row.portal_on === false,
  };
}

// What loadPreview does with the is_admin answer: an error is reported, not
// read as "not an admin", or Chris would see "No wedding here yet".
export function previewDecision(adminRes) {
  if (adminRes.error) return "error";
  return adminRes.data === true ? "preview" : "skip";
}

// The preview banner. It names the cases where the couple can't actually see
// this portal, so a preview is never mistaken for what they have.
// `editable` is for the one page where Chris edits from the preview (Setup).
export function previewLabel(row, editable = false) {
  const state = row.deleted_at ? "archived"
    : !row.portal_on ? "portal switched off"
    : row.stage === "closed" ? "closed" : "";
  const mode = editable ? "your changes here are saved" : "read-only";
  return `Preview of ${row.name}'s portal (${mode}${state ? " · " + state : ""})`;
}

// Where to go after sign-in. Resolving against our own origin catches the
// browser quirks ("/\\evil.test", "/<tab>/evil.test") that a startsWith check misses.
export function safeNext(next, origin) {
  if (!next) return "/home";
  try {
    const url = new URL(next, origin);
    if (url.origin !== origin) return "/home";
    if (url.pathname === "/" || url.pathname === "/index.html") return "/home";
    return url.pathname + url.search + url.hash;
  } catch {
    return "/home";
  }
}

let client = null;
export function getClient() {
  if (!client) {
    // The Supabase script comes from a CDN with an integrity pin. If it was
    // blocked or failed the check, say so rather than throwing silently.
    if (!window.supabase) throw new Error("supabase-js did not load");
    // Implicit flow on purpose: a link requested on a laptop must still work
    // when opened on a phone. PKCE would tie it to the requesting browser.
    client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "implicit" },
    });
  }
  return client;
}

export async function signOut() {
  await getClient().auth.signOut();
  location.replace("/");
}

function never() { return new Promise(() => {}); }

// admin: offer a way back to the admin page instead of Sign out, so a failed
// preview can't sign Chris out of it.
function renderMessage(title, text, { admin = false } = {}) {
  const main = document.querySelector("main") || document.body;
  main.replaceChildren();
  const h = document.createElement("h1"); h.textContent = title;
  const p = document.createElement("p"); p.textContent = text;
  let action;
  if (admin) {
    action = document.createElement("a"); action.href = "/admin"; action.textContent = "Back to admin";
    document.getElementById("out")?.remove();
  } else {
    action = document.createElement("button"); action.className = "btn-quiet"; action.textContent = "Sign out";
    action.addEventListener("click", signOut);
  }
  main.append(h, p, action);
}

function renderChooser(weddings) {
  const main = document.querySelector("main") || document.body;
  main.replaceChildren();
  const h = document.createElement("h1"); h.textContent = "Which wedding?";
  const ul = document.createElement("ul"); ul.className = "chooser";
  for (const w of weddings) {
    const li = document.createElement("li");
    const a = document.createElement("a");
    const u = new URL(location.href); u.searchParams.set("w", w.client_id);
    a.href = u.pathname + u.search;
    a.textContent = `${w.name} · ${w.wedding_date}`;
    li.append(a); ul.append(li);
  }
  main.append(h, ul);
}

export async function requireWedding({ previewEditable = false } = {}) {
  const linkError = linkErrorFromHash(location.hash);
  if (linkError) { location.replace(`/?link=${linkError}`); return never(); }

  let sb, session;
  try {
    sb = getClient();
    ({ data: { session } } = await sb.auth.getSession());
  } catch (e) {
    console.log("Session error:", e);
    renderMessage("Something went wrong", "This page didn't load properly. Refresh to try again.");
    return never();
  }
  if (!session) {
    const back = location.pathname + location.search;
    location.replace(`/?next=${encodeURIComponent(back)}`);
    return never();
  }

  const tidy = urlWithoutEmptyHash(location.href);
  if (tidy) history.replaceState(null, "", tidy);

  const { data: weddings, error } = await sb.rpc("my_weddings");
  if (error) {
    renderMessage("Something went wrong", "We couldn't load your wedding. Refresh to try again.");
    return never();
  }
  const requested = new URL(location.href).searchParams.get("w");
  if (wantsPreview(weddings || [], requested)) {
    const preview = await loadPreview(sb, requested, previewEditable);
    if (preview) return { sb, session, wedding: preview, weddings: [preview], preview: true };
  }
  const pick = pickWedding(weddings || [], requested);
  if (pick.none) {
    renderMessage("No wedding here yet", "This email isn't linked to a wedding right now. Ask Chris to check which address he added.");
    return never();
  }
  if (pick.choose) { renderChooser(pick.choose); return never(); }
  return { sb, session, wedding: pick.wedding, weddings, preview: false };
}

// Chris previewing a wedding. Only an admin can read clients; anyone else falls
// through to the normal checks. Read-only is the pages hiding their write
// controls; the database also refuses choose_estimate and the todo_* functions
// to non-members, but the admin can still write estimates, payments and the
// music page directly, so any new write control must check `preview` too.
async function loadPreview(sb, id, editable = false) {
  const admin = await sb.rpc("is_admin");
  const decision = previewDecision(admin);
  if (decision === "error") {
    console.log("is_admin error:", admin.error);
    renderMessage("Something went wrong", "We couldn't load this page. Refresh to try again.");
    return never();
  }
  if (decision === "skip") return null;
  const { data, error } = await sb.from("clients")
    .select("id, client_key, name, wedding_date, venue, locked, stage, chosen_estimate_id, chosen_at, chosen_by, portal_on, deleted_at")
    .eq("id", id).maybeSingle();
  if (error) {
    console.log("Preview error:", error);
    renderMessage("Something went wrong", "This wedding didn't load. Refresh to try again.", { admin: true });
    return never();
  }
  if (!data) {
    renderMessage("Wedding not found", "There's no wedding at this address. Go back to the admin page and open it from there.", { admin: true });
    return never();
  }
  showPreviewBanner(previewLabel(data, editable));
  return previewWedding(data);
}

// Replaces Sign out, so previewing can't sign Chris out of the admin page.
function showPreviewBanner(label) {
  const bar = document.createElement("div"); bar.className = "preview-banner";
  const text = document.createElement("span");
  text.textContent = label;
  const back = document.createElement("a"); back.href = "/admin"; back.textContent = "Back to admin";
  bar.append(text, back);
  document.body.prepend(bar);
  document.getElementById("out")?.remove();
}
