-- Migration 20261213000800: audio files stay with a wedding after a rename,
-- and admin-reply / dj-setup-link rows are written by the admin only.
begin;
select no_plan();
alter table public.wedding_selections disable trigger notify_dj_trigger;

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now());
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.clients (id, name, wedding_date, email, portal_on) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true),
  ('00000000-0000-0000-0000-0000000000c3', 'Ed & Flo', '2027-08-14', 'ed@test.invalid', false);
insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana');

-- One folder upload per wedding, each referenced by its selection row.
insert into storage.objects (bucket_id, name) values
  ('client-audio', 'ana---ben-2027-06-05/song.mp3'),
  ('client-audio', 'ed---flo-2027-08-14/edit.mp3');
insert into public.wedding_selections (client_key, section_id, audio_url) values
  ('ana---ben-2027-06-05', 'first-dance',
   'http://127.0.0.1:54321/storage/v1/object/public/client-audio/ana---ben-2027-06-05/song.mp3'),
  ('ed---flo-2027-08-14', 'first-dance',
   'http://127.0.0.1:54321/storage/v1/object/public/client-audio/ed---flo-2027-08-14/edit.mp3'),
  ('ed---flo-2027-08-14', 'admin-reply', null);
update public.wedding_selections set notes = 'From Chris' where section_id = 'admin-reply';

-- Rename both weddings the way admin.html does: move the rows, then the client.
update public.wedding_selections set client_key = 'ana---bea-2027-06-05' where client_key = 'ana---ben-2027-06-05';
update public.clients set name = 'Ana & Bea' where id = '00000000-0000-0000-0000-0000000000c1';
update public.wedding_selections set client_key = 'ed---fay-2027-08-14' where client_key = 'ed---flo-2027-08-14';
update public.clients set name = 'Ed & Fay' where id = '00000000-0000-0000-0000-0000000000c3';

select is(audio_object_client_key('ana---ben-2027-06-05/song.mp3'), 'ana---bea-2027-06-05',
  'renamed switched-on wedding still owns its old-folder file');
select is(audio_object_client_key('ed---flo-2027-08-14/edit.mp3'), 'ed---flo-2027-08-14',
  'renamed switched-off wedding: folder name still answers (open either way)');
select is(audio_object_client_key('ed---fay-2027-08-14/new.mp3'), 'ed---fay-2027-08-14',
  'unreferenced folder upload is named by its folder');
select is(audio_object_client_key('99999999-orphan.mp3'), null, 'orphan root object has no wedding');

-- Anonymous
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is((select count(*) from storage.objects where name = 'ana---ben-2027-06-05/song.mp3'), 0::bigint,
  'anon cannot see (or delete) a renamed switched-on wedding''s file');
select is((select count(*) from storage.objects where name = 'ed---flo-2027-08-14/edit.mp3'), 1::bigint,
  'anon still reaches a renamed switched-off wedding''s file');
-- An open wedding pointing at the switched-on file does not take it over.
-- 'aaa-open-…' sorts before 'ana---bea-…', so only the switched-on rule can win.
select lives_ok($$ insert into public.wedding_selections (client_key, section_id, audio_url) values
  ('aaa-open-2027-01-01', 'last-dance',
   'http://x/storage/v1/object/public/client-audio/ana---ben-2027-06-05/song.mp3') $$,
  'anon can still write normal rows on an unknown key');
select is((select count(*) from storage.objects where name = 'ana---ben-2027-06-05/song.mp3'), 0::bigint,
  'an open wedding referencing a switched-on file cannot reach it');
reset role;
select is(audio_object_client_key('ana---ben-2027-06-05/song.mp3'), 'ana---bea-2027-06-05',
  'switched-on owner wins over an open row that sorts first');
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

select throws_ok($$ insert into public.wedding_selections (client_key, section_id, notes) values
  ('ed---fay-2027-08-14', 'dj-setup-link', 'x') $$, '42501', null, 'anon cannot add a dj-setup-link row');
select throws_ok($$ insert into public.wedding_selections (client_key, section_id, notes) values
  ('made-up-key', 'admin-reply', 'fake') $$, '42501', null, 'anon cannot add an admin-reply row');
select is((select count(*) from public.wedding_selections where client_key = 'ed---fay-2027-08-14' and section_id = 'admin-reply'),
  1::bigint, 'anon can still read the reply');
update public.wedding_selections set notes = 'fake' where client_key = 'ed---fay-2027-08-14' and section_id = 'admin-reply';
delete from public.wedding_selections where client_key = 'ed---fay-2027-08-14' and section_id = 'admin-reply';
reset role;
select is((select notes from public.wedding_selections where client_key = 'ed---fay-2027-08-14' and section_id = 'admin-reply'),
  'From Chris', 'anon update and delete of the reply change nothing');

-- Member of the renamed switched-on wedding
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select count(*) from storage.objects where name = 'ana---ben-2027-06-05/song.mp3'), 1::bigint,
  'member still reaches their file after the rename');
select throws_ok($$ insert into public.wedding_selections (client_key, section_id, notes) values
  ('ana---bea-2027-06-05', 'admin-reply', 'fake') $$, '42501', null, 'member cannot fake the reply');
select lives_ok($$ insert into public.wedding_selections (client_key, section_id, notes) values
  ('ana---bea-2027-06-05', 'additional-notes', 'hi') $$, 'member can still write their own notes');
reset role;

-- A row from another switched-on wedding can't take a folder's file away.
insert into storage.objects (bucket_id, name) values ('client-audio', 'ana---bea-2027-06-05/kept.mp3');
insert into public.clients (id, name, wedding_date, email, portal_on) values
  ('00000000-0000-0000-0000-0000000000c2', 'Aa & Ab', '2027-01-02', 'aa@test.invalid', true);
insert into public.wedding_selections (client_key, section_id, audio_url) values
  ('aa---ab-2027-01-02', 'first-dance', 'http://x/storage/v1/object/public/client-audio/ana---bea-2027-06-05/kept.mp3'),
  ('aa---ab-2027-01-02', 'last-dance',  'http://x/storage/v1/object/public/client-audio/ed---fay-2027-08-14/open.mp3');
select is(audio_object_client_key('ana---bea-2027-06-05/kept.mp3'), 'ana---bea-2027-06-05',
  'switched-on folder beats another switched-on wedding''s row');
select is(audio_object_client_key('ed---fay-2027-08-14/open.mp3'), 'ed---fay-2027-08-14',
  'a switched-on wedding''s row cannot claim a file in an existing wedding''s folder');
select is(audio_object_client_key('nobody/x.mp3'), 'nobody', 'unknown folder still names itself');

-- Admin
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
select lives_ok($$ insert into public.wedding_selections (client_key, section_id, notes) values
  ('ana---bea-2027-06-05', 'admin-reply', 'Real reply') on conflict (client_key, section_id) do update set notes = excluded.notes $$,
  'admin writes the reply');
select lives_ok($$ update public.wedding_selections set notes = 'Edited' where client_key = 'ed---fay-2027-08-14' and section_id = 'admin-reply' $$,
  'admin edits the reply');
select is((select notes from public.wedding_selections where client_key = 'ed---fay-2027-08-14' and section_id = 'admin-reply'),
  'Edited', 'admin edit landed');
reset role;

alter table public.wedding_selections enable trigger notify_dj_trigger;
select * from finish();
rollback;
