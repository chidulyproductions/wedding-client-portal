# Setup Plan implementation plan

Spec: `docs/designs/setup-plan.md`. Branch `feat/setup-plan`. Tests first at each step.

1. **Migration `20261215001500_setup_plan.sql`** + rollback script in `_backups/`.
   - `client_members.role` (`couple` | `planner`, default `couple`).
   - `is_member` / `is_member_of_client` gain `m.role = 'couple'`; new `is_planner_of_client`, `can_view_setup`, `can_edit_setup`.
   - `my_weddings()` adds planners and a `role` column.
   - Tables `setup_plans`, `setup_markers`, `venue_photos` with RLS; stamp + photo-cap triggers.
   - Bucket `setup-files` and its four policies.
   - pgTAP `180_setup_plan.test.sql`: planner shut out of music, estimates, payments, to-dos, PDFs; planner edits own wedding only; couple reads only when booked; cap; stamps; storage folders.
2. **Logic `assets/portal/setup-logic.js`** (deno tests): marker kinds and labels, clamp to 0–1, count summary, photo-cap check, file-kind check, resize maths, "updated by" line, storage paths.
3. **Menu and pages**: `nav.js` takes `role` (planner → Home, Setup; booked couple gets Setup too); `sectionAllowed()` guard on estimates, money, todos; home shows a Setup card; preview wedding gets `role: "couple"`.
4. **`setup.html`**: floorplans (upload, PDF page pick, rename, delete, markers with pointer drag) and venue photos (multi-upload, shrink, caption, source, viewer, delete). Read-only for the couple and for nothing-to-edit states.
5. **Admin**: role picker on "Add person"; members list shows the role.
6. **Build/docs**: `build.sh` copies `setup.html`; `check-sri.js` page list; `_redirects` `/setup`; CLAUDE.md; TODOS.md.
7. `/review`, fix, PR, merge, `supabase db push`, live QA with a test wedding and a test planner.
