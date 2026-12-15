begin;
select no_plan();

-- a1 Chris (admin), b1 Ana (couple of c1), p1 Pat (planner of c1), p2 Quinn (planner of c2)
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000d1', 'pat@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000d2', 'quinn@test.invalid', now());
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.clients (id, name, wedding_date, email, portal_on, stage) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true, 'quoted'),
  ('00000000-0000-0000-0000-0000000000c2', 'Cy & Di', '2027-07-10', 'cy@test.invalid', true, 'booked');
insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana');
insert into public.client_members (client_id, email, display_name, role) values
  ('00000000-0000-0000-0000-0000000000c1', 'pat@test.invalid', 'Pat', 'planner'),
  ('00000000-0000-0000-0000-0000000000c2', 'quinn@test.invalid', 'Quinn', 'planner');

select is((select role from public.client_members where email = 'ana@test.invalid'), 'couple', 'role defaults to couple');
select throws_ok($$ insert into public.client_members (client_id, email, display_name, role)
  values ('00000000-0000-0000-0000-0000000000c2', 'x@test.invalid', 'X', 'boss') $$, '23514', null, 'role is couple or planner');

-- Things a planner must never see.
insert into public.estimates (client_id, label, total, deposit) values ('00000000-0000-0000-0000-0000000000c1', 'Basic', 2000, 1000);
insert into public.payments (client_id, kind, label, amount) values ('00000000-0000-0000-0000-0000000000c1', 'deposit', 'Deposit', 1000);
insert into public.wedding_selections (client_key, section_id, spotify_url)
  select client_key, 'first-dance', 'https://open.spotify.com/track/x' from public.clients where id = '00000000-0000-0000-0000-0000000000c1';
insert into public.todos (client_id, body, owner, created_by) values ('00000000-0000-0000-0000-0000000000c1', 'Pick songs', 'couple', 'chris');
insert into storage.objects (bucket_id, name) values ('client-docs', '00000000-0000-0000-0000-0000000000c1/est.pdf');

-- ── Pat, planner of c1 (quoted) ───────────────────────────────────────────
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","email":"pat@test.invalid","role":"authenticated"}', true);
select is(public.is_member_of_client('00000000-0000-0000-0000-0000000000c1'), false, 'a planner is not a couple member');
select is(public.is_planner_of_client('00000000-0000-0000-0000-0000000000c1'), true, 'planner of own wedding');
select is(public.is_planner_of_client('00000000-0000-0000-0000-0000000000c2'), false, 'not planner of another wedding');
select is((select role from public.my_weddings()), 'planner', 'my_weddings lists the planner''s wedding with its role');
select is((select count(*)::int from public.estimates), 0, 'planner reads no estimates');
select is((select count(*)::int from public.payments), 0, 'planner reads no payments');
select is((select count(*)::int from public.todos), 0, 'planner reads no to-dos');
select is((select count(*)::int from public.wedding_selections where client_key like 'ana-%'), 0, 'planner reads no music');
select is((select count(*)::int from storage.objects where bucket_id = 'client-docs'), 0, 'planner reads no estimate PDFs');
select throws_ok($$ select public.todo_add('00000000-0000-0000-0000-0000000000c1', 'x') $$, '42501', null, 'planner cannot add to-dos');

select lives_ok($$ insert into public.setup_plans (id, client_id, name, image_path, img_w, img_h)
  values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', 'Reception',
          '00000000-0000-0000-0000-0000000000c1/plan.png', 1200, 800) $$, 'planner adds a floorplan while quoted');
select is((select updated_by from public.setup_plans where id = '00000000-0000-0000-0000-0000000000f1'), 'Pat', 'plan stamped with the planner''s name');
select throws_ok($$ insert into public.setup_plans (client_id, name, image_path, img_w, img_h)
  values ('00000000-0000-0000-0000-0000000000c2', 'Theirs', '00000000-0000-0000-0000-0000000000c2/p.png', 10, 10) $$,
  '42501', null, 'planner cannot add to another wedding');
select throws_ok($$ insert into public.setup_plans (client_id, name, image_path, img_w, img_h)
  values ('00000000-0000-0000-0000-0000000000c1', 'Sneaky', '00000000-0000-0000-0000-0000000000c2/p.png', 10, 10) $$,
  '23514', null, 'a plan''s file must sit in its own wedding''s folder');
select throws_ok($$ insert into public.setup_plans (client_id, name, image_path, img_w, img_h, updated_by)
  values ('00000000-0000-0000-0000-0000000000c1', '', '00000000-0000-0000-0000-0000000000c1/p.png', 10, 10, 'x') $$,
  '23514', null, 'a plan needs a name');
select lives_ok($$ insert into public.setup_markers (plan_id, client_id, kind, label, x, y)
  values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', 'dj_table', 'Main', 0.5, 0.25) $$,
  'planner adds a marker');
select throws_ok($$ insert into public.setup_markers (plan_id, client_id, kind, x, y)
  values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', 'speaker', 1.5, 0.2) $$,
  '23514', null, 'markers stay on the picture');
select throws_ok($$ insert into public.setup_markers (plan_id, client_id, kind, x, y)
  values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', 'confetti_cannon', 0.1, 0.2) $$,
  '23514', null, 'marker kinds are a fixed list');
select lives_ok($$ update public.setup_markers set x = 0.6 where plan_id = '00000000-0000-0000-0000-0000000000f1' $$, 'planner moves a marker');
select lives_ok($$ insert into public.venue_photos (client_id, path, caption, source)
  values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1/ph.jpg', 'Load-in door', 'planner') $$,
  'planner adds a photo');
select is((select added_by from public.venue_photos), 'Pat', 'photo stamped with the planner''s name');
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('setup-files', '00000000-0000-0000-0000-0000000000c1/a.png') $$,
  'planner uploads to own wedding''s folder');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('setup-files', '00000000-0000-0000-0000-0000000000c2/a.png') $$,
  '42501', null, 'planner cannot upload to another wedding''s folder');
reset role;

-- The admin edits; a marker on someone else's plan is refused by the key.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
select lives_ok($$ insert into public.setup_markers (plan_id, client_id, kind, x, y)
  values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', 'speaker', 0.1, 0.1) $$, 'admin adds a marker');
select is((select updated_by from public.setup_plans where id = '00000000-0000-0000-0000-0000000000f1'), 'Chris', 'a marker change re-stamps its plan');
select throws_ok($$ insert into public.setup_markers (plan_id, client_id, kind, x, y)
  values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c2', 'speaker', 0.1, 0.1) $$,
  '23503', null, 'a marker belongs to its plan''s wedding');
reset role;

-- ── Ana, the couple ───────────────────────────────────────────────────────
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select role from public.my_weddings()), 'couple', 'the couple''s role');
select is((select count(*)::int from public.setup_plans), 0, 'couple sees no setup while quoted');
reset role;
update public.clients set stage = 'booked' where id = '00000000-0000-0000-0000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from public.setup_plans), 1, 'couple sees the setup once booked');
select is((select count(*)::int from public.setup_markers), 2, 'and its markers');
select is((select count(*)::int from public.venue_photos), 1, 'and its photos');
select is((select count(*)::int from storage.objects where bucket_id = 'setup-files'), 1, 'and its files');
select throws_ok($$ insert into public.setup_markers (plan_id, client_id, kind, x, y)
  values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', 'mic', 0.3, 0.3) $$,
  '42501', null, 'couple cannot add markers');
select is_empty($$ update public.setup_markers set x = 0.9 returning id $$, 'couple cannot move markers');
select is_empty($$ delete from public.venue_photos returning id $$, 'couple cannot delete photos');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('setup-files', '00000000-0000-0000-0000-0000000000c1/b.png') $$,
  '42501', null, 'couple cannot upload');
reset role;

-- ── Quinn, planner of c2: nothing of c1 ───────────────────────────────────
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d2","email":"quinn@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from public.setup_plans), 0, 'another wedding''s planner sees nothing');
select is((select count(*)::int from storage.objects where bucket_id = 'setup-files'), 0, 'nor its files');
select is_empty($$ delete from public.setup_plans returning id $$, 'nor deletes its plans');
reset role;

-- ── Anon ──────────────────────────────────────────────────────────────────
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select count(*) from public.setup_plans $$, '42501', null, 'anon cannot read plans');
select is((select count(*)::int from storage.objects where bucket_id = 'setup-files'), 0, 'anon sees no files');
reset role;

-- ── Photo cap: 60 per wedding ─────────────────────────────────────────────
insert into public.venue_photos (client_id, path)
  select '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1/' || g || '.jpg' from generate_series(1, 59) g;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","email":"pat@test.invalid","role":"authenticated"}', true);
select throws_ok($$ insert into public.venue_photos (client_id, path)
  values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1/61.jpg') $$,
  'P0001', 'This wedding already has 60 photos. Delete one to add another.', 'the 61st photo is refused');
reset role;

-- ── Closed: the planner loses access ──────────────────────────────────────
update public.clients set stage = 'closed' where id = '00000000-0000-0000-0000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","email":"pat@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from public.setup_plans), 0, 'closed: planner sees nothing');
select is((select count(*)::int from public.my_weddings()), 0, 'closed: not in my_weddings');
reset role;

select is((select public from storage.buckets where id = 'setup-files'), false, 'setup-files is private');

select * from finish();
rollback;
