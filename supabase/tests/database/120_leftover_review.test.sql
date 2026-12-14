-- Leftover phase 1 review items (2026-12-13): seeding on insert, due dates that
-- follow a re-dated wedding, member_display_name grants, unique active client_key.
begin;
select no_plan();

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now());
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');

delete from public.todo_template;
insert into public.todo_template (owner, body, days_before, private, sort) values
  ('couple', 'Pick ceremony songs', 60, false, 1),
  ('chris',  'Build the crate',      7,  true,  2),
  ('couple', 'No date item',         null, false, 3);

-- 1. A wedding created already switched on gets the template too.
insert into public.clients (id, name, wedding_date, email, portal_on) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true);
select is((select count(*) from todos where client_id = '00000000-0000-0000-0000-0000000000c1')::int, 3,
  'switched-on insert seeds the template');
insert into public.clients (id, name, wedding_date, email, portal_on) values
  ('00000000-0000-0000-0000-0000000000c2', 'Cy & Di', '2027-07-10', 'cy@test.invalid', false);
select is((select count(*) from todos where client_id = '00000000-0000-0000-0000-0000000000c2')::int, 0,
  'switched-off insert seeds nothing');
update clients set portal_on = true where id = '00000000-0000-0000-0000-0000000000c2';
select is((select count(*) from todos where client_id = '00000000-0000-0000-0000-0000000000c2')::int, 3,
  'switching on later still seeds');

-- 2. Re-dating a wedding moves the open template due dates by the same number of days.
insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana');
insert into todos (client_id, owner, body, due_date, created_by) values
  ('00000000-0000-0000-0000-0000000000c1', 'couple', 'Her own item', '2027-05-01', 'ana@test.invalid'),
  ('00000000-0000-0000-0000-0000000000c1', 'chris',  'Chris added',  '2027-05-02', 'chris');
update todos set done_at = now(), done_by = 'Chris'
 where client_id = '00000000-0000-0000-0000-0000000000c1' and body = 'Build the crate';

update clients set wedding_date = '2027-06-12' where id = '00000000-0000-0000-0000-0000000000c1';
select is((select due_date from todos where client_id = '00000000-0000-0000-0000-0000000000c1' and body = 'Pick ceremony songs'),
  '2027-04-13'::date, 'open template item moves a week with the wedding');
select is((select due_date from todos where client_id = '00000000-0000-0000-0000-0000000000c1' and body = 'Build the crate'),
  '2027-05-29'::date, 'done template item keeps its date');
select is((select due_date from todos where client_id = '00000000-0000-0000-0000-0000000000c1' and body = 'Her own item'),
  '2027-05-01'::date, 'a couple''s own item keeps its date');
select is((select due_date from todos where client_id = '00000000-0000-0000-0000-0000000000c1' and body = 'Chris added'),
  '2027-05-02'::date, 'an item Chris added keeps its date');
select ok((select due_date from todos where client_id = '00000000-0000-0000-0000-0000000000c1' and body = 'No date item') is null,
  'an undated item stays undated');
select is((select due_date from todos where client_id = '00000000-0000-0000-0000-0000000000c2' and body = 'Pick ceremony songs'),
  '2027-05-11'::date, 'the other wedding is untouched');

-- A manual change Chris made to a template item's date survives a re-date as an offset.
update todos set due_date = '2027-04-20'
 where client_id = '00000000-0000-0000-0000-0000000000c1' and body = 'Pick ceremony songs';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
select admin_rename_client('00000000-0000-0000-0000-0000000000c1', null, '2027-06-05');
reset role;
select is((select due_date from todos where client_id = '00000000-0000-0000-0000-0000000000c1' and body = 'Pick ceremony songs'),
  '2027-04-13'::date, 're-dating through admin_rename_client moves it back a week');

-- Renaming without a date change moves nothing.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
select admin_rename_client('00000000-0000-0000-0000-0000000000c1', 'Ana & Benji', null);
reset role;
select is((select due_date from todos where client_id = '00000000-0000-0000-0000-0000000000c1' and body = 'Pick ceremony songs'),
  '2027-04-13'::date, 'a name-only rename leaves due dates alone');

-- 3. member_display_name is internal: nobody calls it directly.
select ok(not has_function_privilege('authenticated', 'public.member_display_name(uuid)', 'execute'),
  'authenticated cannot call member_display_name');
select ok(not has_function_privilege('anon', 'public.member_display_name(uuid)', 'execute'),
  'anon cannot call member_display_name');
-- todo_set_done still records the name through it.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select done_by from todo_set_done(
  (select id from todos where client_id = '00000000-0000-0000-0000-0000000000c1' and body = 'Her own item'), true)),
  'Ana', 'check-off still records the member''s name');
reset role;

-- 4. Two active weddings can't share a key; an archived one doesn't block a new one.
select throws_ok($$ insert into public.clients (name, wedding_date, email)
  values ('Cy & Di', '2027-07-10', 'other@test.invalid') $$, '23505', null,
  'a second active wedding with the same key is refused');
update clients set deleted_at = now() where id = '00000000-0000-0000-0000-0000000000c2';
select lives_ok($$ insert into public.clients (id, name, wedding_date, email)
  values ('00000000-0000-0000-0000-0000000000c3', 'Cy & Di', '2027-07-10', 'cy@test.invalid') $$,
  'a new wedding can reuse an archived wedding''s key');
select throws_ok($$ update clients set deleted_at = null where id = '00000000-0000-0000-0000-0000000000c2' $$,
  '23505', null, 'restoring the archived one while the new one is active is refused');

select * from finish();
rollback;
