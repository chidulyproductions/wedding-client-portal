-- The admin preview (/home?w=...) hides the couple's buttons, and these checks
-- are what make it truly read-only: an admin who isn't a member of a wedding
-- is refused by every couple-side write function.
begin;
select no_plan();

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now());
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');
delete from public.todo_template;
insert into public.clients (id, name, wedding_date, email, portal_on, stage) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true, 'quoted');
insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana');
insert into public.estimates (id, client_id, label, total, deposit, sort) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000c1', 'Basic', 2000, 1000, 1);
insert into public.todos (id, client_id, owner, body, created_by) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'couple', 'Pick songs', 'chris@test.invalid');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
select ok(public.is_admin(), 'Chris is admin');
select ok(not public.is_member_of_client('00000000-0000-0000-0000-0000000000c1'), 'and not a member of this wedding');
select throws_ok($$ select public.choose_estimate('00000000-0000-0000-0000-0000000000e1') $$, '42501', null, 'admin cannot choose a package as the couple');
select throws_ok($$ select public.todo_add('00000000-0000-0000-0000-0000000000c1', 'x', null) $$, '42501', null, 'admin cannot add a couple to-do');
select throws_ok($$ select public.todo_set_done('00000000-0000-0000-0000-0000000000d1', true) $$, '42501', null, 'admin cannot tick a couple to-do');
select throws_ok($$ select public.todo_edit('00000000-0000-0000-0000-0000000000d1', 'x', null) $$, '42501', null, 'admin cannot edit a couple to-do');
select throws_ok($$ select public.todo_delete('00000000-0000-0000-0000-0000000000d1') $$, '42501', null, 'admin cannot delete a couple to-do');
reset role;

select is((select chosen_estimate_id from public.clients where id = '00000000-0000-0000-0000-0000000000c1'), null, 'no package was chosen');

select * from finish();
rollback;
