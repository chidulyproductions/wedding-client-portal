# TODOS

## Supabase: Move to the Home Server
**Priority:** P2 | **Effort:** L
**Depends on:** Chris's home server being ready to host it
**Decided 2026-12-13:** no Supabase Pro. Self-host on the home server long term; until then, rely on the two keep-alives.
**Not before spring 2027:** Chris will trial the home server on less important projects for a few months first (said 2026-12-13). The portal stays on free-tier Supabase until that trial goes well.

Why: the free-tier project pauses after inactivity. It was down Sep 7 - Oct 5 and again about Oct 19 - Dec 11 (2026), taking the music pages and admin with it. Only Pro guarantees no pause. Two pingers now run every 4 hours, each doing a real `keepalive` RPC query: `.github/workflows/keepalive.yml` and the Cloudflare Worker `chiduly-supabase-keepalive` (`keepalive-worker/`). That lowers the risk but doesn't remove it, so check the project is up before inviting a couple.

The move would cover Postgres plus the schema in `supabase/migrations/`, Auth (magic links over the Google Workspace SMTP), Storage (`client-audio`), and the Edge Functions. It also means updating the Supabase URL and keys in the pages, Cloudflare variables and GitHub secrets.

## Retire the Legacy load-selections / save-selection Functions
**Priority:** P3 | **Effort:** S
**Depends on:** every wedding being switched on (or past), so nothing uses the old `?name&date` path

Retire the Supabase `load-selections` / `save-selection` Edge Functions once no wedding uses the legacy path. The rest of the phase 1 deferred review list was done or closed on 2026-12-13 (Turnstile and the `is_admin()` policy speed-up closed by Chris: no real risk or gain at this size).

## Rename Follow-ups (from the atomic-rename review, 2026-12-13)
**Priority:** P3 | **Effort:** S each
**Deferred because:** older behaviour, not made worse by `admin_rename_client`.

- A couple with the brochure open during a rename keeps saving under the old key, which is open to anyone afterwards. Would need a key-alias table that `key_is_open` checks.
- The old key now comes from the stored `clients.client_key` (Postgres `lower()`) rather than the JS `deriveClientKey`. They agree for ordinary names; for unusual letters (e.g. Turkish dotted İ) they might not, and a rename would move no rows. Check if such a name ever appears.

## Storage: Hard Cap Against Parallel Upload Bursts
**Priority:** P4 | **Effort:** M
**Deferred because:** only deliberate abuse hits it, and the daily storage-watch run warns at 400 MB.

The 150 MB / 475 MB upload limit (2026-12-14) only counts finished uploads, so many uploads fired at once can pass it (see `ERRORS.md`). A hard cap needs a BEFORE INSERT trigger on `storage.objects` (check that hosted Supabase allows it) or uploads through an Edge Function.
