# Handoff — client portal session, 2026-11-03 to 2026-11-05

Written 2026-12-04. Check `git log` and the PRs before trusting anything here; this file is
history, not a spec. This repo is public and GitHub Pages serves this file, so it holds no
secrets or client details.

## Where things stand

Updated 2026-12-11:
- Chris reviewed and merged [#36](https://github.com/chidulyproductions/wedding-client-portal/pull/36) into `main`.
- [#37](https://github.com/chidulyproductions/wedding-client-portal/pull/37) now targets `main` directly and is marked ready for review.
- Chris's review commit (`b242b07`) is on the branch: it removes couple names from comments, orders the storage-watch paging, and logs the non-blocking findings in `TODOS.md`.
- `main` was merged into the branch to clear the `CLAUDE.md` / `TODOS.md` conflict. The "Merge or close PR #36" and duplicate Netlify TODOs were dropped as done or merged.

Merging #37 deploys to clients through GitHub Pages within about a minute. **Never push to `main` directly.**

## Done this session (PR #37, oldest first)

| Commit | What |
|---|---|
| `8b09240` | Saved pill: **Saving…** (muted, dashed), **✓ Saved**, and a filled brick-red error with plain wording ("Connection error — not saved"). Notes and the announcement use it too. The announcement used to say Saved even when the save failed. |
| `0338a8c` | `@media print`: only the brochure prints, black Playfair Display on white, two Letter pages. Unchosen moments print "— —". |
| `457a345` | Lock overlay fonts are now Playfair Display / DM Sans. |
| `2608547` | Brochure progress line, "7 of 18 moments selected", with a thin bar. It stays hidden until the saved program has loaded. |
| `039ddc0` | Removing Dance Floor Must Plays now hides it on the brochure. The brochure element's id didn't match the section's. |
| `f85f909` | The lock overlay's contact link was a dead Cloudflare email-protection stub. It is now a `mailto:hello@chidulyproductions.com`. |
| `d7f6179` | TODO cleanup (removed shipped items, rewrote the Netlify one), a 500 MB budget for the audio bucket, and current fonts in `DESIGN.md`. |
| `c9fda2c` | **Security:** the admin dashboard escapes client notes, replies and the Serato link. A planted note used to run script in the signed-in admin session. |
| `4bd92f7` | Daily storage check. `scripts/storage-watch.js` is run by `.github/workflows/storage-watch.yml`, fails at 400 MB, and lists files no row points at. |
| `b43f426` | **Security:** the client page escapes stored titles, custom-moment labels and ids, and the `?name=` link parameter. |

The helpers `esc()`, `jsArg()`, `safeHttpUrl()`, `saveErrorMessage()`, `momentProgress()` and
`progressLabel()` are in `portal-helpers.js`. Both pages load it as a plain script; there is no
build step.

## How it was checked

- `node --test tests/*.test.js` passes 14 of 14 (`portal-helpers` and `storage-watch`).
- Each change was run in headless Chromium against the real pages, with **every Supabase
  request stubbed** and fake data only. The security fixes were checked before and after:
  - on the old code, the planted payloads ran;
  - with the fixes, none ran.
- **Not checked:**
  - Safari or Firefox, a phone, or a real print dialog. The print rules use `:has()`, which
    needs Safari 15.4+ / Firefox 121+.
  - A real admin login.
  - The live bucket.
  - The Deno function tests: the cloud proxy blocked `deno.land`, and no function was
    touched.

## Waiting on Chris

- **Merge #37.** A Safari and phone check first is worth the five minutes.
- **Contact address:** does `hello@chidulyproductions.com` still receive mail? `notify-dj`
  sends to a `chiduly.com` address instead.
- **Dashboard redesign:** needs answers to four questions before anything is built.
  - Light (cream, like the brochure) or dark?
  - Which actions are used weekly, and which rarely?
  - Phone or desk?
  - Design for other DJs now, or later?

  The proposal was a reskin to the portal's tokens, then a restructure: Upcoming / This month /
  Past groups, and each row shows days until the wedding, the progress count and an
  unread-note marker. Rarer actions would move into a client detail panel, together with the
  per-client audio list.
- **Netlify:** disconnect the Netlify site (`clinquant-starlight-9bcdfa`) in its dashboard, then the legacy `netlify/`
  functions can be deleted.

## Next up (no decisions needed)

1. **Possible bug, not yet reproduced:**
   - **Steps:** take a moment that only has a custom edit, remove the edit, then type a song
     name.
   - **Why it might fail:** `saveManualTitle` saves with a null `spotify_url` and no audio. That
     row looks like a tombstone, so the moment may disappear on reload.
   - **Next step:** reproduce it before changing anything.
2. **Per-client uploaded-audio list** in `admin.html` (`TODOS.md`, P3, small).
3. **Lock overlay colours** to the `:root` tokens (`TODOS.md`, P3, tiny).

## Watch-outs

- `wedding_selections` has RLS off and the anon key is public. Treat every value read from it
  as hostile and escape it (see the Gotchas in `CLAUDE.md`).
- The storage watch only runs on schedule once it is on `main`. GitHub runs scheduled
  workflows from the default branch only. It can be run by hand from the Actions tab.
- `dance-floor-must-plays` is a separate orphan `section_id` in old data, handled in
  `spotify-export` and `notify-dj`. The brochure fix renamed only a DOM id; leave the backend
  alone.
- **Testing without touching production:** load the page in Playwright, route
  `*.supabase.co` to canned JSON, and serve `cdn.jsdelivr.net`'s supabase-js from the npm
  package. jsdelivr is blocked by the cloud proxy.

## Side work: chiduly.com (`chi-duly-website`)

- **Archive hover art:** draft PR
  [chi-duly-website#3](https://github.com/chidulyproductions/chi-duly-website/pull/3) made
  hover art show on the Archive page and set 6ixKong's year to 2015.
  - Its base PR #2 has since merged, and `main` fixed hover art separately (`3990c27`) and
    added stills for We Ready and Built for the Bold.
  - #3 now conflicts. The only thing it still adds is **6ixKong `year:'2015'`**, which `main`
    still lacks.
  - **Recommended:** close #3 and make that one-line change in a fresh PR against `main`.
    That repo now deploys through Cloudflare Pages and asks for `.claude/STATE.md` to be
    updated with each change.
- **Vault 2027:** connecting the external drive through Remote Control was abandoned at
  Chris's request.
