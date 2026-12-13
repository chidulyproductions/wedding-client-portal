-- Migration 20261213001000: lock enforced in the database (active row wins),
-- rename key moves leave entered_by alone, storage usage totals.
begin;
select no_plan();
alter table public.wedding_selections disable trigger notify_dj_trigger;

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now());
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.clients (id, name, wedding_date, email, portal_on, locked) values
  ('00000000-0000-0000-0000-0000000000c1', 'Lo & Ck', '2027-06-05', 'lo@test.invalid', false, true),
  ('00000000-0000-0000-0000-0000000000c2', 'Op & En', '2027-07-07', 'op@test.invalid', false, false);
-- An archived, locked duplicate of the open wedding's key.
insert into public.clients (id, name, wedding_date, email, portal_on, locked, deleted_at) values
  ('00000000-0000-0000-0000-0000000000c3', 'Op & En', '2027-07-07', 'op@test.invalid', false, true, now());

select is(public.key_is_locked('lo---ck-2027-06-05'), true, 'a locked active wedding is locked');
select is(public.key_is_locked('op---en-2027-07-07'), false, 'an archived duplicate does not lock the active wedding');
select is((select locked from public.wedding_status('op---en-2027-07-07')), false, 'wedding_status agrees');
select is(public.key_is_locked('nobody-2000-01-01'), false, 'an unknown key is not locked');

-- Anon (the old link) cannot write a locked wedding, can write an open one.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ insert into public.wedding_selections (client_key, section_id, spotify_url)
  values ('lo---ck-2027-06-05', 'first-dance', 'https://open.spotify.com/track/x') $$,
  '42501', null, 'anon cannot add to a locked wedding');
select lives_ok($$ insert into public.wedding_selections (client_key, section_id, spotify_url)
  values ('op---en-2027-07-07', 'first-dance', 'https://open.spotify.com/track/x') $$,
  'anon can still add to an open wedding');
reset role;

-- The admin can still write a locked wedding.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
select lives_ok($$ insert into public.wedding_selections (client_key, section_id, notes)
  values ('lo---ck-2027-06-05', 'admin-reply', 'Locked, see you there') $$,
  'admin can write a locked wedding');
reset role;

-- A rename's key move keeps entered_by.
select is((select entered_by from public.wedding_selections
  where client_key = 'op---en-2027-07-07' and section_id = 'first-dance'), 'client', 'anon row is the client''s');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
select lives_ok($$ select public.admin_rename_client('00000000-0000-0000-0000-0000000000c2', 'Op & Ens', null) $$,
  'admin renames the open wedding');
reset role;
select is((select entered_by from public.wedding_selections
  where client_key = 'op---ens-2027-07-07' and section_id = 'first-dance'), 'client', 'moved row is still the client''s');

-- Usage totals are callable with the public key and count every object.
insert into storage.objects (bucket_id, name, metadata) values
  ('client-audio', 'op---ens-2027-07-07/a.mp3', '{"size": 1000}'),
  ('client-audio', 'stray.mp3', '{"size": 500}');
update public.wedding_selections
  set audio_url = 'https://lfnlftxqdelcrmbceiob.supabase.co/storage/v1/object/public/client-audio/op---ens-2027-07-07/a.mp3'
  where client_key = 'op---ens-2027-07-07' and section_id = 'first-dance';
set local role anon;
select is((select total_bytes from public.client_audio_usage()) >= 1500, true, 'anon sees the total');
select is((select unreferenced_bytes from public.client_audio_usage()) >= 500, true, 'the stray file is unreferenced');
reset role;

-- The lock covers the audio folder: anon can't upload to or delete from it.
insert into storage.objects (bucket_id, name, metadata) values
  ('client-audio', 'lo---ck-2027-06-05/kept.mp3', '{"size": 10}');
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('client-audio', 'lo---ck-2027-06-05/new.mp3') $$,
  '42501', null, 'anon cannot upload to a locked wedding''s folder');
-- The Storage API sets this before its own deletes; without it a trigger
-- refuses every direct delete and RLS is never reached.
select set_config('storage.allow_delete_query', 'true', true);
delete from storage.objects where bucket_id = 'client-audio' and name = 'lo---ck-2027-06-05/kept.mp3';
reset role;
select is((select count(*)::int from storage.objects where name = 'lo---ck-2027-06-05/kept.mp3'), 1,
  'anon cannot delete a locked wedding''s audio');

select * from finish();
rollback;
