# Setup Plan: floorplans, markers, venue photos, planner sign-in

Approved by Chris 2026-12-15. Tier 1: it adds a sign-in role and stores client files.

## What it is

A **Setup** section in the client portal, for Chris and the wedding planner, that the couple can also view:

- **Floorplans.** A wedding can have several, each named ("Ceremony lawn", "Reception hall"). A floorplan is a PDF, PNG or JPG. A PDF is turned into a picture in the browser at upload (pdf.js, vendored), with a page picker for multi-page PDFs; the original PDF is kept and downloadable.
- **Markers** on a floorplan: DJ table, speaker, sub, uplight, mic, power, other. Each has an optional short label. Drag to move, tap to rename or delete. Positions are stored as fractions (0–1) of the picture, so they hold at any screen size. Under the plan: a count ("2 Speakers · 1 DJ table").
- **Venue photos**, further down the page: a grid, full-screen viewer, optional caption, and a source tag (walkthrough, planner, venue website). Photos are shrunk in the browser to at most 2,000 px on the long side (JPEG), plus a 480 px thumbnail for the grid. At most 60 photos and 10 floorplans per wedding.
- Each floorplan shows who changed it last and when ("Updated by Danielle · Mar 4"); the photo section shows who added the latest photo.

## Who sees and does what

| | Floorplans, markers, photos |
|---|---|
| Chris (admin) | view and edit, on the Setup page itself (also from the admin preview, like the music page) |
| Planner | view and edit |
| Couple | view only, once the wedding is booked |

- **Planner role.** `client_members.role` is `couple` (default, every existing row) or `planner`. Chris picks it when adding a person in the Portal panel. A planner signs in by the same magic link.
- A planner's menu is **Home** and **Setup** only. The database enforces it: `is_member()` and `is_member_of_client()` now mean *couple* member, so every existing policy and function (music, estimates, payments, to-dos, estimate PDFs, audio uploads) refuses planners unchanged. Planners get in only through the new `is_planner_of_client()`.
- A planner sees Setup while the wedding is quoted or booked (they often join before booking is final); the couple sees it once booked. Closed, switched-off and archived weddings: nobody but Chris.
- `my_weddings()` returns planners' weddings too, with a `role` column, so the pages know which menu to show. Pages a planner may not see send them to /home.

## Data

- `setup_plans` (client_id, name, image_path, pdf_path, img_w, img_h, sort, updated_at, updated_by)
- `setup_markers` (plan_id, client_id, kind, label, x, y), with a composite key to the plan so a marker can't point at another wedding's plan
- `venue_photos` (client_id, path, thumb_path, caption, source, sort, created_at, added_by)
- Writes go straight to the tables under RLS: `is_admin() or is_planner_of_client(client_id)`. Reads: `can_view_setup(client_id)`.
- Triggers stamp `updated_at` / `updated_by` (the member's display name, or "Chris" for the admin), keep a row in its wedding and keep its stamps on later edits, and enforce the 60-photo and 10-floorplan caps.
- `my_weddings()` gives a planner no `chosen_*` values: they never learn which package was picked.
- Storage bucket `setup-files`, private, `<client id>/<uuid>.<ext>`, 15 MB per file, PDF/JPEG/PNG/WebP. Read by `can_view_setup`, written by admin or that wedding's planner. Uploads stop once the wedding's folder holds 100 MB or the bucket 400 MB (`setup_upload_room()`, admin exempt), so it and `client-audio` (475 MB) stay inside the free plan's 1 GB. `storage-watch` reports it daily (`setup_files_usage()`). Opened through 10-minute signed links, re-signed after 8 minutes. Deleting a row deletes its files from the page.

## Not in this round (TODOS.md)

- Emailing Chris when a planner changes the plan.
- Planners seeing the music program.
- Pinning a photo to a marker.
- Deleting a wedding does not yet remove its `setup-files` (same as `client-docs` today).

## Known limits

- HEIC photos: Safari can read and shrink them; other browsers may not, and the page then asks for a JPG rather than uploading the original.
- The storage room check counts finished uploads only (as for audio, ERRORS.md 2026-12-14), so a burst of parallel uploads can get a little past 100 MB.
