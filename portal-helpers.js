// Pure helpers for spotify-selections.html and admin.html. No DOM, no network — kept in their
// own file so they can be tested with `node --test tests/*.test.js` (this repo has no
// build step, so the page loads this as a plain classic script and the
// functions become globals; the module.exports line at the bottom is only for
// the tests and is a no-op in the browser).

// Short, client-facing reason for a failed save, shown in the saved pill.
// The raw error is logged and put in the pill's title for debugging — clients
// see either "it's your connection" or "try again", never a PostgREST code.
function saveErrorMessage(err, online) {
  if (online === false) return 'Offline — not saved';
  const raw = String((err && (err.message || err.code)) || err || '');
  // supabase-js reports a dropped connection as an error object whose message
  // is the fetch failure; browsers word it differently.
  if (/failed to fetch|networkerror|network request failed|load failed|connection|timed out/i.test(raw)) {
    return 'Connection error — not saved';
  }
  return 'Save failed — try again';
}

// Progress through the program. `moments` is one entry per moment the page
// knows about (standard and custom): { removed, hasLink, hasAudio }. A moment
// the couple removed — or a retired one the template hides — is not part of
// their program, so it counts toward neither number. A moment is selected when
// a link has been saved for it or a custom edit is attached (an audio-only
// moment has no link and still counts).
function momentProgress(moments) {
  let selected = 0;
  let total = 0;
  for (const m of moments || []) {
    if (!m || m.removed) continue;
    total++;
    if (m.hasLink || m.hasAudio) selected++;
  }
  return { selected, total };
}

function progressLabel(progress) {
  const { selected, total } = progress || {};
  if (!total) return '';
  if (selected >= total) return total === 1 ? 'Your moment is selected' : 'All ' + total + ' moments selected';
  return selected + ' of ' + total + (total === 1 ? ' moment' : ' moments') + ' selected';
}

// ── Output escaping ──
// wedding_selections has RLS off and the anon key ships in every page, so any
// value read back from it (notes, replies, links, titles) may have been written
// by anyone. Escape it before it reaches markup.

// HTML text content and quoted attribute values.
function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, ch => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

// A JavaScript string literal for an inline handler: onclick="fn(${jsArg(x)})".
// JSON.stringify makes it a valid JS string; esc() then keeps the quotes from
// ending the HTML attribute. The browser decodes the entities before running
// the handler, so the function receives the original string.
function jsArg(value) {
  return esc(JSON.stringify(String(value == null ? '' : value)));
}

// The URL if it is an absolute http(s) address, else ''. Stops javascript:,
// data: and other schemes from reaching an href or window.open.
function safeHttpUrl(value) {
  try {
    const url = new URL(String(value == null ? '' : value).trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch (e) {
    return '';
  }
}

// Custom-moment definition rows in build order: one anchored before another
// custom moment comes after that moment, so its anchor exists when it is
// placed. Other rows keep their order. A cycle or a missing anchor never
// drops a row; leftovers go last in their original order.
function orderCustomDefs(rows) {
  const ids = new Set((rows || []).map(r => r.section_id.replace('custom-def-', '')));
  const done = new Set();
  const out = [];
  let pending = (rows || []).slice();
  while (pending.length) {
    const next = [];
    for (const r of pending) {
      const a = r.anchor_before;
      if (a && ids.has(a) && !done.has(a)) { next.push(r); continue; }
      out.push(r);
      done.add(r.section_id.replace('custom-def-', ''));
    }
    if (next.length === pending.length) { out.push(...next); break; }   // cycle
    pending = next;
  }
  return out;
}

// Rejects if `promise` hasn't settled within `ms`, so a hung save shows an
// error instead of "Saving…" forever. `onTimeout` should abort the request
// (AbortController), so a slow write doesn't land after it was reported as
// failed.
function withTimeout(promise, ms, onTimeout) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      if (onTimeout) { try { onTimeout(); } catch (e) { /* ignore */ } }
      reject(new Error('Save timed out'));
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Where the admin page's "View Page" goes. Every active wedding opens its Home
// as a read-only preview, portal on or off (the preview banner says when it is
// switched off); an archived one keeps the music page.
function adminViewUrl(client, brochureUrl) {
  return client.deleted_at ? brochureUrl : '/home?w=' + encodeURIComponent(client.id);
}

// What the admin page shows once is_admin() has answered. The database hides
// every client from other accounts, so without this a planner or couple
// sign-in left in the same browser looks like "No clients yet".
function adminGate(res, email, isOpen) {
  if (res.error) {
    // A blip while Chris is working must not close his dashboard.
    return isOpen ? { show: 'unchanged' }
      : { show: 'login', message: "Couldn't check your account. Refresh to try again." };
  }
  if (res.data === true) return { show: 'dashboard' };
  return { show: 'login', message: "You're signed in as " + (email || 'another account')
    + ", which isn't an admin account. Sign in with your admin email to see your clients." };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { orderCustomDefs, withTimeout, saveErrorMessage, momentProgress, progressLabel, esc, jsArg, safeHttpUrl, adminViewUrl, adminGate };
}
