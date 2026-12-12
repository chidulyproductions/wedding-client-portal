begin;
select no_plan();
alter table public.todos disable trigger notify_chris_on_todo_change;

-- Membership needs confirmed auth.users rows (Ruling R14).
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b2', 'ben@test.invalid', now());
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.clients (id, name, wedding_date, email, portal_on) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', false),
  ('00000000-0000-0000-0000-0000000000c2', 'Cy & Di',  '2027-07-10', 'cy@test.invalid',  true);
insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana'),
  ('00000000-0000-0000-0000-0000000000c1', 'ben@test.invalid', 'Ben'),
  ('00000000-0000-0000-0000-0000000000c2', 'cy@test.invalid',  'Cy');

delete from public.todo_template;
insert into public.todo_template (owner, body, days_before, private, sort) values
  ('couple', 'Pick ceremony songs', 60, false, 1),
  ('chris',  'Build the crate',      7,  true,  2);

-- Seeding on switch-on
update clients set portal_on = true where id = '00000000-0000-0000-0000-0000000000c1';
select is((select count(*) from todos where client_id = '00000000-0000-0000-0000-0000000000c1')::int, 2, 'template seeded');
select is((select due_date from todos where body = 'Pick ceremony songs'), '2027-04-06'::date, 'due = wedding - 60 days');
update clients set portal_on = false where id = '00000000-0000-0000-0000-0000000000c1';
update clients set portal_on = true  where id = '00000000-0000-0000-0000-0000000000c1';
select is((select count(*) from todos where client_id = '00000000-0000-0000-0000-0000000000c1')::int, 2, 'not seeded twice');
insert into todos (client_id, owner, body, created_by) values
  ('00000000-0000-0000-0000-0000000000c1', 'chris', 'Confirm load-in', 'chris');
select throws_ok($$ insert into todos (client_id, owner, body, private, created_by)
  values ('00000000-0000-0000-0000-0000000000c1', 'couple', 'x', true, 'chris') $$, '23514', null, 'couple items cannot be private');

-- A to-do in the other wedding, so the isolation check below can actually fail.
insert into todos (client_id, owner, body, created_by) values
  ('00000000-0000-0000-0000-0000000000c2', 'couple', 'Other wedding item', 'template');

-- Ana (member)
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select count(*) from todos)::int, 2, 'Ana sees shared items only (private hidden, other wedding hidden)');
select ok((select owner from todo_add('00000000-0000-0000-0000-0000000000c1', 'Send timeline', '2027-05-20')) = 'couple', 'Ana adds a Couple item');
select is((select created_by from todos where body = 'Send timeline'), 'ana@test.invalid', 'created_by is her email');
select ok((select done_by from todo_set_done((select id from todos where body = 'Pick ceremony songs'), true)) = 'Ana', 'check-off records Ana');
select ok((select done_at from todos where body = 'Pick ceremony songs') is not null, 'done_at set');
select ok((select done_at from todo_set_done((select id from todos where body = 'Pick ceremony songs'), false)) is null, 'can un-check');
select throws_ok($$ select todo_set_done((select id from todos where body = 'Confirm load-in'), true) $$, '42501', null, 'cannot check off Chris item');
select throws_ok($$ select todo_edit((select id from todos where body = 'Pick ceremony songs'), 'changed', null) $$, '42501', null, 'cannot edit an item she did not add');
select lives_ok($$ select todo_edit((select id from todos where body = 'Send timeline'), 'Send final timeline', null) $$, 'edits her own item');
select throws_ok($$ select todo_add('00000000-0000-0000-0000-0000000000c2', 'sneaky', null) $$, '42501', null, 'cannot add to another wedding');
select throws_ok($$ select todo_add('00000000-0000-0000-0000-0000000000c1', '   ', null) $$, '23514', null, 'blank item rejected');
select throws_ok($$ update todos set body = 'direct' $$, '42501', null, 'no direct writes');
select throws_ok($$ select admin_todo_upsert(null, '00000000-0000-0000-0000-0000000000c1', 'couple', 'x', null, false) $$, '42501', null, 'member cannot call admin_todo_upsert');
select throws_ok($$ select admin_todo_set_done((select id from todos where body = 'Confirm load-in'), true) $$, '42501', null, 'member cannot call admin_todo_set_done');
select throws_ok($$ select admin_todo_delete((select id from todos where body = 'Confirm load-in')) $$, '42501', null, 'member cannot call admin_todo_delete');
reset role;

-- Ben cannot edit or delete Ana's item, but can check Couple items
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"ben@test.invalid","role":"authenticated"}', true);
select throws_ok($$ select todo_delete((select id from todos where body = 'Send final timeline')) $$, '42501', null, 'Ben cannot delete Ana''s item');
select ok((select done_by from todo_set_done((select id from todos where body = 'Send final timeline'), true)) = 'Ben', 'Ben checks it off');
reset role;

-- Anonymous
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
-- anon has no grant at all, so the read is refused rather than returning zero rows.
select throws_ok($$ select count(*) from todos $$, '42501', null, 'anon cannot read todos');
reset role;

-- Admin sees everything
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
select ok((select count(*) from todos where private) = 1, 'admin sees private items');
select lives_ok($$ select admin_todo_upsert(null, '00000000-0000-0000-0000-0000000000c1', 'chris', 'Admin made', null, false) $$, 'admin calls admin_todo_upsert');
select lives_ok($$ select admin_todo_set_done((select id from todos where body = 'Admin made'), true) $$, 'admin calls admin_todo_set_done');
select lives_ok($$ select admin_todo_delete((select id from todos where body = 'Admin made')) $$, 'admin calls admin_todo_delete');
-- Chris re-owns Ana's item to himself and makes it private
select lives_ok($$ select admin_todo_upsert((select id from todos where body = 'Send final timeline'),
  '00000000-0000-0000-0000-0000000000c1', 'chris', 'Send final timeline', null, true) $$, 'admin re-owns an item');
reset role;

-- Ana can no longer touch the re-owned item. The id is looked up as postgres first:
-- under RLS she cannot see the now-private row, and a null id would fail for the wrong reason.
select set_config('t.reowned', (select id::text from todos where body = 'Send final timeline'), false);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select throws_ok($$ select todo_edit(current_setting('t.reowned')::uuid, 'x', null) $$, '42501', null, 're-owned item: creator cannot edit');
select throws_ok($$ select todo_delete(current_setting('t.reowned')::uuid) $$, '42501', null, 're-owned item: creator cannot delete');
reset role;

alter table public.todos enable trigger notify_chris_on_todo_change;
select * from finish();
rollback;
