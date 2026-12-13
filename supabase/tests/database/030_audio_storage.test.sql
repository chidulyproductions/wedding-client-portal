begin;
select no_plan();
alter table public.wedding_selections disable trigger notify_dj_trigger;

-- Membership needs a confirmed auth.users row (Ruling R14).
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now());
insert into public.clients (id, name, wedding_date, email, portal_on) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true),
  ('00000000-0000-0000-0000-0000000000c3', 'Ed & Flo', '2027-08-14', 'ed@test.invalid', false);
insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana');
-- An old root-level upload that belongs to Ana & Ben
insert into public.wedding_selections (client_key, section_id, audio_url) values
  ('ana---ben-2027-06-05', 'first-dance',
   'http://127.0.0.1:54321/storage/v1/object/public/client-audio/11111111-aaaa.mp3');

select is(audio_object_client_key('ed---flo-2027-08-14/x.mp3'), 'ed---flo-2027-08-14', 'folder names the wedding');
select is(audio_object_client_key('11111111-aaaa.mp3'), 'ana---ben-2027-06-05', 'root object resolved by its selection');
select is(audio_object_client_key('99999999-orphan.mp3'), null, 'orphan has no wedding');

-- Anonymous
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('client-audio', 'ed---flo-2027-08-14/a.mp3') $$, 'anon uploads to legacy wedding folder');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('client-audio', 'ana---ben-2027-06-05/a.mp3') $$, '42501', null, 'anon cannot upload to on wedding');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('client-audio', 'made-up-key/a.mp3') $$, '42501', null, 'anon cannot upload to a key with no wedding');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('client-audio', 'rootfile.mp3') $$, '42501', null, 'new uploads need a folder');
reset role;

-- Member
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('client-audio', 'ana---ben-2027-06-05/b.mp3') $$, 'member uploads to own folder');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('client-audio', 'ed---flo-2027-08-14/zz/../b.mp3') $$, '42501', null, 'path tricks refused');
reset role;

alter table public.wedding_selections enable trigger notify_dj_trigger;
select * from finish();
rollback;
