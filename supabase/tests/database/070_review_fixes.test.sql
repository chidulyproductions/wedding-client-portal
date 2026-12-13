begin;
select no_plan();
alter table public.wedding_selections disable trigger notify_dj_trigger;

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b9', 'other@test.invalid', now());
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.clients (id, name, wedding_date, email, portal_on, locked) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true, false),
  ('00000000-0000-0000-0000-0000000000c3', 'Ed & Flo', '2027-08-14', 'ed@test.invalid', false, false),
  ('00000000-0000-0000-0000-0000000000c4', 'Gus & Hal', '2027-09-04', 'gus@test.invalid', true, true);
insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana'),
  ('00000000-0000-0000-0000-0000000000c4', 'ana@test.invalid', 'Ana');
insert into public.spotify_playlists (client_key, section_id, playlist_id, playlist_name, playlist_url) values
  ('ana---ben-2027-06-05', 'first-dance', 'p1', 'Playlist', 'https://example.invalid/p1');
insert into storage.objects (bucket_id, name) values
  ('client-audio', 'ana---ben-2027-06-05/on.mp3'),
  ('client-audio', 'ed---flo-2027-08-14/off.mp3'),
  ('client-audio', '11111111-legacy-on.mp3'),
  ('client-audio', '22222222-legacy-off.mp3');
insert into public.wedding_selections (client_key, section_id, audio_url) values
  ('ana---ben-2027-06-05', 'first-dance', 'http://127.0.0.1:54321/storage/v1/object/public/client-audio/11111111-legacy-on.mp3'),
  ('ed---flo-2027-08-14', 'first-dance', 'http://127.0.0.1:54321/storage/v1/object/public/client-audio/22222222-legacy-off.mp3');

-- I1: spotify_playlists is admin-only
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok('select * from public.spotify_playlists', '42501', null, 'anon cannot read spotify_playlists');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select count(*) from public.spotify_playlists)::int, 0, 'a member sees no spotify_playlists rows');
select throws_ok($$ insert into public.spotify_playlists (client_key, section_id, playlist_id, playlist_name, playlist_url) values ('x', 'y', 'p', 'n', 'u') $$, '42501', null, 'a member cannot write spotify_playlists');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
select is((select count(*) from public.spotify_playlists)::int, 1, 'admin reads spotify_playlists');
select lives_ok($$ update public.spotify_playlists set playlist_name = 'Renamed' $$, 'admin writes spotify_playlists');
reset role;

-- I2: storage select matches the delete rule
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is((select count(*) from storage.objects where bucket_id = 'client-audio' and name like 'ana---ben%')::int, 0, 'anon cannot list an on wedding folder');
select is((select count(*) from storage.objects where bucket_id = 'client-audio' and name like 'ed---flo%')::int, 1, 'anon can still list an off wedding folder');
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('client-audio', 'ed---flo-2027-08-14/new.mp3') returning id $$, 'anon upload (insert returning) into an off wedding still works');
-- Storage blocks direct SQL deletes, so remove-audio is covered by visibility:
-- the delete policy and the new select policy use the same rule, and a delete
-- (which reads the row first) needs both to pass.
select is((select count(*) from storage.objects where name = '22222222-legacy-off.mp3')::int, 1, 'anon sees a legacy root object of an off wedding (remove-audio path)');
select is((select count(*) from storage.objects where name = '11111111-legacy-on.mp3')::int, 0, 'anon cannot see a legacy root object of an on wedding');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('client-audio', 'ana---ben-2027-06-05/x.mp3') returning id $$, '42501', null, 'anon still cannot upload into an on wedding');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select count(*) from storage.objects where bucket_id = 'client-audio' and name like 'ana---ben%')::int, 1, 'member lists their own folder');
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('client-audio', 'ana---ben-2027-06-05/m.mp3') returning id $$, 'member upload (insert returning) works');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b9","email":"other@test.invalid","role":"authenticated"}', true);
select is((select count(*) from storage.objects where bucket_id = 'client-audio' and name like 'ana---ben%')::int, 0, 'another signed-in person cannot list an on wedding folder');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
select is((select count(*) from storage.objects where bucket_id = 'client-audio' and name like 'ana---ben%')::int, 2, 'admin lists every folder');
reset role;

-- wedding_status reports archived weddings as they are
update public.clients set deleted_at = now() where id in
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c4');
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is((select portal_on from wedding_status('ana---ben-2027-06-05')), true, 'archived on wedding still reports portal_on');
select is((select locked from wedding_status('gus---hal-2027-09-04')), true, 'archived locked wedding still reports locked');
select is((select portal_on from wedding_status('ed---flo-2027-08-14')), false, 'off wedding reports off');
select is((select portal_on from wedding_status('nobody-nodate')), false, 'unknown key still reads as off');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select ok(not is_member('ana---ben-2027-06-05'), 'membership stays closed for the archived wedding');
reset role;

alter table public.wedding_selections enable trigger notify_dj_trigger;
select * from finish();
rollback;
