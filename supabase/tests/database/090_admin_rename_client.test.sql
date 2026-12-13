-- Migration 20261213000900: admin_rename_client renames a wedding and moves its
-- key-owned rows in one transaction, so its rows are never left under a key no
-- switched-on wedding owns.
begin;
select no_plan();
alter table public.wedding_selections disable trigger notify_dj_trigger;

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now());
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.clients (id, name, wedding_date, email, portal_on) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true),
  ('00000000-0000-0000-0000-0000000000c2', 'Cy & Di',   '2027-07-07', 'cy@test.invalid',  false);
insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana');
insert into public.wedding_selections (client_key, section_id, notes) values
  ('ana---ben-2027-06-05', 'additional-notes', 'hi'),
  ('ana---ben-2027-06-05', 'admin-reply', 'From Chris');
insert into public.spotify_playlists (client_key, section_id, playlist_id, playlist_name, playlist_url) values
  ('ana---ben-2027-06-05', 'dinner', 'p1', 'Dinner', 'https://open.spotify.com/playlist/p1');

-- Non-admins cannot call it.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select public.admin_rename_client('00000000-0000-0000-0000-0000000000c1', 'X & Y', null) $$,
  '42501', null, 'anon cannot rename');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select throws_ok($$ select public.admin_rename_client('00000000-0000-0000-0000-0000000000c1', 'X & Y', null) $$,
  '42501', null, 'a member cannot rename');
reset role;

-- Admin renames: everything moves together.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
select is(public.admin_rename_client('00000000-0000-0000-0000-0000000000c1', 'Ana & Bea', null),
  'ana---bea-2027-06-05', 'rename returns the new key');
select is(public.admin_rename_client('00000000-0000-0000-0000-0000000000c1', null, '2027-06-06'),
  'ana---bea-2027-06-06', 're-date returns the new key');
select is(public.admin_rename_client('00000000-0000-0000-0000-0000000000c1', 'Ana & Bea', '2027-06-06'),
  'ana---bea-2027-06-06', 'no change is a no-op');
-- Renaming onto another wedding's key is refused, and nothing moves.
select throws_like($$ select public.admin_rename_client('00000000-0000-0000-0000-0000000000c1', 'Cy & Di', '2027-07-07') $$,
  'Another wedding already uses%', 'cannot take another wedding''s key');
-- So is a key that already holds someone's song rows.
reset role;
insert into public.wedding_selections (client_key, section_id, notes) values ('ana---zed-2027-06-06', 'first-dance', 'planted');
insert into public.spotify_playlists (client_key, section_id, playlist_id, playlist_name, playlist_url) values
  ('ana---old-2027-06-06', 'dinner', 'stale', 'Stale', 'https://open.spotify.com/playlist/stale');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
select throws_like($$ select public.admin_rename_client('00000000-0000-0000-0000-0000000000c1', 'Ana & Zed', null) $$,
  'Song rows already exist%', 'cannot merge into rows already under the new key');
select throws_ok($$ select public.admin_rename_client('00000000-0000-0000-0000-000000000099', 'Z', null) $$,
  'P0002', null, 'unknown wedding');
-- Stale playlist records under the target key don't block a rename (and are cleared).
select is(public.admin_rename_client('00000000-0000-0000-0000-0000000000c1', 'Ana & Old', null),
  'ana---old-2027-06-06', 'rename onto a key with only stale playlist records');
select is(public.admin_rename_client('00000000-0000-0000-0000-0000000000c1', 'Ana & Bea', null),
  'ana---bea-2027-06-06', 'and back');
reset role;
select is((select playlist_id from public.spotify_playlists where client_key = 'ana---bea-2027-06-06'),
  'p1', 'the wedding''s own playlist record travelled with it');
select is((select count(*) from public.spotify_playlists where playlist_id = 'stale'),
  0::bigint, 'the stale record was cleared');
select is((select notes from public.wedding_selections where client_key = 'ana---zed-2027-06-06'),
  'planted', 'refused rename left the other rows alone');

select is((select client_key from public.clients where id = '00000000-0000-0000-0000-0000000000c1'),
  'ana---bea-2027-06-06', 'client has the new key');
select is((select count(*) from public.wedding_selections where client_key = 'ana---bea-2027-06-06'),
  2::bigint, 'selections moved, admin reply included');
select is((select count(*) from public.wedding_selections where client_key like 'ana---ben%'),
  0::bigint, 'nothing left under the old key');
select is((select count(*) from public.spotify_playlists where client_key = 'ana---bea-2027-06-06'),
  1::bigint, 'exported playlists moved');
select is((select client_key from public.clients where id = '00000000-0000-0000-0000-0000000000c2'),
  'cy---di-2027-07-07', 'the other wedding is untouched');

-- The member still reaches their rows under the new key.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select count(*) from public.wedding_selections where client_key = 'ana---bea-2027-06-06'),
  2::bigint, 'member sees the moved rows');
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is((select count(*) from public.wedding_selections where client_key = 'ana---bea-2027-06-06'),
  0::bigint, 'anon does not');
reset role;

alter table public.wedding_selections enable trigger notify_dj_trigger;
select * from finish();
rollback;
