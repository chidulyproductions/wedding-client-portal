-- Upload limits on client-audio: 150 MB per wedding folder, 475 MB for the
-- whole bucket. The admin is never limited. Also: the broken notify_dj trigger
-- is gone.
begin;
select no_plan();

select hasnt_trigger('public', 'wedding_selections', 'notify_dj_trigger', 'notify_dj trigger dropped');
select hasnt_function('public', 'notify_dj_on_selection_change', 'notify_dj trigger function dropped');

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now());
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.clients (id, name, wedding_date, email, portal_on) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true),
  ('00000000-0000-0000-0000-0000000000c3', 'Ed & Flo', '2027-08-14', 'ed@test.invalid', false),
  ('00000000-0000-0000-0000-0000000000c4', 'Gus & Hal', '2027-09-04', 'gus@test.invalid', false);
insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana');

-- Existing files, written as the table owner (no policies). Sizes in bytes.
-- Ed & Flo: 149 MB, just under the per-wedding limit.
insert into storage.objects (bucket_id, name, metadata) values
  ('client-audio', 'ed---flo-2027-08-14/old1.mp3', jsonb_build_object('size', 149 * 1048576));

select ok(public.audio_upload_room('ed---flo-2027-08-14'), 'room under the per-wedding limit');
select ok(public.audio_upload_room('gus---hal-2027-09-04'), 'an empty wedding has room');

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select lives_ok($$ insert into storage.objects (bucket_id, name, metadata) values ('client-audio', 'ed---flo-2027-08-14/new1.mp3', '{"size": 2097152}') $$,
  'anon uploads while the wedding is under its limit');
-- Ed & Flo now hold 151 MB.
select ok(not public.audio_upload_room('ed---flo-2027-08-14'), 'no room once the wedding passes 150 MB');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('client-audio', 'ed---flo-2027-08-14/new2.mp3') $$,
  '42501', null, 'anon refused once the wedding is full');
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('client-audio', 'gus---hal-2027-09-04/a.mp3') $$,
  'another wedding is not affected by a full one');
reset role;

-- Fill the bucket to 475 MB with root-level (legacy) files and other weddings.
insert into storage.objects (bucket_id, name, metadata) values
  ('client-audio', 'legacy-a.mp3', jsonb_build_object('size', 140 * 1048576)),
  ('client-audio', 'legacy-b.mp3', jsonb_build_object('size', 140 * 1048576)),
  ('client-audio', 'legacy-c.mp3', jsonb_build_object('size',  44 * 1048576));
-- 151 + 140 + 140 + 44 = 475 MB

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select ok(not public.audio_upload_room('ana---ben-2027-06-05'), 'no room for anyone once the bucket holds 475 MB');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('client-audio', 'ana---ben-2027-06-05/b.mp3') $$,
  '42501', null, 'member refused when the bucket is full');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
select ok(public.audio_upload_room('ana---ben-2027-06-05'), 'the admin always has room');
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('client-audio', 'ed---flo-2027-08-14/admin.mp3') $$,
  'the admin can upload past both limits');
reset role;

-- The old insert policy was replaced, not added to (policies OR together).
select is(
  (select count(*)::int from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'client-audio insert'),
  1, 'one insert policy for client-audio');

select * from finish();
rollback;
