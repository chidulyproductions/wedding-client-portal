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

function renderMessage(title, text) {
  const main = document.querySelector("main") || document.body;
  main.replaceChildren();
  const h = document.createElement("h1"); h.textContent = title;
  const p = document.createElement("p"); p.textContent = text;
  const btn = document.createElement("button"); btn.className = "btn-quiet"; btn.textContent = "Sign out";
  btn.addEventListener("click", signOut);
  main.append(h, p, btn);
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

export async function requireWedding() {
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
  const pick = pickWedding(weddings || [], new URL(location.href).searchParams.get("w"));
  if (pick.none) {
    renderMessage("No wedding here yet", "This email isn't linked to a wedding right now. Ask Chris to check which address he added.");
    return never();
  }
  if (pick.choose) { renderChooser(pick.choose); return never(); }
  return { sb, session, wedding: pick.wedding, weddings };
}
