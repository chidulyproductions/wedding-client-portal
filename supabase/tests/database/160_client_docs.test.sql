begin;
select no_plan();

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now());
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.clients (id, name, wedding_date, email, portal_on) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true),
  ('00000000-0000-0000-0000-0000000000c2', 'Cy & Di', '2027-07-10', 'cy@test.invalid', true);
insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana');

select is((select public from storage.buckets where id = 'client-docs'), false, 'client-docs is private');
select is((select file_size_limit from storage.buckets where id = 'client-docs'), 10485760::bigint, '10 MB limit');

insert into storage.objects (bucket_id, name) values
  ('client-docs', '00000000-0000-0000-0000-0000000000c1/a.pdf'),
  ('client-docs', '00000000-0000-0000-0000-0000000000c2/b.pdf'),
  ('client-docs', 'not-a-uuid/c.pdf');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from storage.objects where bucket_id = 'client-docs'), 1, 'member sees only own folder');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('client-docs', '00000000-0000-0000-0000-0000000000c1/x.pdf') $$,
  '42501', null, 'member cannot upload');
-- The Storage API sets this before it deletes; with it on, only the policy stands in the way.
select set_config('storage.allow_delete_query', 'true', true);
select is_empty($$ delete from storage.objects where bucket_id = 'client-docs' returning name $$, 'member cannot delete');
select is_empty($$ update storage.objects set name = name || 'x' where bucket_id = 'client-docs' returning name $$, 'member cannot rename');
reset role;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is((select count(*)::int from storage.objects where bucket_id = 'client-docs'), 0, 'anon sees nothing');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('client-docs', '00000000-0000-0000-0000-0000000000c1/y.pdf') $$,
  '42501', null, 'anon cannot upload');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from storage.objects where bucket_id = 'client-docs'), 3, 'admin sees everything');
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('client-docs', '00000000-0000-0000-0000-0000000000c2/y.pdf') $$,
  'admin uploads');
reset role;

select is((select allowed_mime_types from storage.buckets where id = 'client-docs'), array['application/pdf', 'image/png'], 'PDFs, plus PNG signature images (booking migration)');

update public.clients set stage = 'closed' where id = '00000000-0000-0000-0000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from storage.objects where bucket_id = 'client-docs'), 0, 'closed: no PDFs');
reset role;

select * from finish();
rollback;
